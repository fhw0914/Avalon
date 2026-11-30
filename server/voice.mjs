import { voiceView, eligibleVoicePeer } from './voice-rules.mjs';
import {ACTIVE_ROOM_LEASE} from './resource-access.mjs';
import {readLifecycleRoom} from './lifecycle.mjs';

const LEASE = 20_000;
const REFRESH = 8_000;
const SIGNAL_TTL = 90_000;
const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function fail(code) { throw Object.assign(new Error(code), { code }); }
function check(ok) { if (!ok) fail('BAD_INPUT'); }
function fields(object, keys) { return Object.keys(object).every(key => keys.includes(key)); }

function validateSignal(item) {
  check(plain(item) && fields(item,['to','toClient','kind','data','key']) &&
    typeof item.to === 'string' && item.to.length <= 128 &&
    UUID.test(item.toClient) && UUID.test(item.key));
  if (item.kind === 'ice') {
    const d = item.data;
    check(plain(d) && fields(d,['candidate','sdpMLineIndex','sdpMid','usernameFragment']) &&
      typeof d.candidate === 'string' && d.candidate.length <= 2048 &&
      (d.candidate === '' || /^candidate:[^\r\n]+$/.test(d.candidate)));
    for (const key of ['sdpMid','usernameFragment']) {
      check(d[key] == null || (typeof d[key] === 'string' && d[key].length <= 256));
    }
    check(d.sdpMLineIndex == null || d.sdpMLineIndex === 0);
  } else {
    check(['offer','answer'].includes(item.kind) && typeof item.data === 'string' &&
      item.data.length <= 32_768 && /^v=0\r?\n/.test(item.data) && !/\r(?!\n)|\0/.test(item.data));
    const media = item.data.split(/\r?\n/).filter(line => /^m=/i.test(line));
    check(media.length === 1 && /^m=audio\s/.test(media[0]));
  }
}

function permitsTurnDescription(sdp,canSend) {
  // RFC 8866 §6.7: the audio section overrides the session default. validateSignal
  // has already restricted this description to exactly one audio media section.
  const direction={session:null,audio:null};
  let scope='session';
  for(const line of sdp.split(/\r?\n/)){
    if(/^m=/i.test(line)){scope='audio';continue;}
    const attribute=/^a=(sendrecv|sendonly|recvonly|inactive)$/i.exec(line);
    if(!attribute)continue;
    if(direction[scope]!==null)return false;
    direction[scope]=attribute[1].toLowerCase();
  }
  const effective=direction.audio??direction.session??'sendrecv';
  return effective==='inactive'||effective===(canSend?'sendonly':'recvonly');
}

function validateRequest(body) {
  check(plain(body) && fields(body,['clientId','join','config','epoch','after','signals','leave','speaking']) &&
    UUID.test(body.clientId) && typeof body.epoch === 'string' && body.epoch.length <= 240 &&
    Number.isSafeInteger(body.after ?? 0) && (body.after ?? 0) >= 0);
  for (const field of ['join','config','leave','speaking']) check(body[field] === undefined || typeof body[field] === 'boolean');
  check(Array.isArray(body.signals ?? []) && (body.signals ?? []).length <= 36);
  for (const signal of body.signals ?? []) validateSignal(signal);
  check(!body.leave || !body.signals?.length);
}

function serverList(value, pattern) {
  return (value ?? '').split(',').map(s => s.trim()).filter(s => pattern.test(s)).slice(0,6);
}

export async function voiceIceServers(env, room, player, now) {
  const stun = serverList(env.STUN_COST_MODE==='unmetered' ? env.STUN_URLS??'stun:stun.cloudflare.com:3478' : 'stun:stun.cloudflare.com:3478', /^stuns?:[^\s@]+$/i);
  const iceServers = stun.length ? [{urls:stun}] : [];
  const turn = serverList(env.TURN_URLS, /^turns?:[^\s@]+$/i);
  if (env.TURN_COST_MODE==='unmetered' && env.TURN_SHARED_SECRET && turn.length) {
    const expiry = Math.floor(now / 1000) + 3600;
    const username = expiry + ':' + room + ':' + player;
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', encoder.encode(env.TURN_SHARED_SECRET),
      {name:'HMAC',hash:'SHA-1'}, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(username));
    iceServers.push({urls:turn, username, credential:btoa(String.fromCharCode(...new Uint8Array(mac)))});
  }
  return iceServers;
}

function authorized(payload, key, now) {
  const {room,sessions,revoked=[]} = JSON.parse(payload);
  if(revoked.includes(key)) fail('REMOVED');
  const id = sessions[key]?.id;
  const seat = room.players.find(p => p.id === id);
  if (!seat || seat.isBot || seat.botControlled || seat.accessRevoked) fail('ACCESS');
  return {room,id,voice:voiceView(room,id,now)};
}

async function readRoom(db, code, now) {
  const row=await readLifecycleRoom(db,code);
  if (!row || row.life.closedAt!=null || row.life.expiresAt<=now) fail('ROOM_NOT_FOUND');
  // Reopen a dormant room through its authenticated state endpoint and atomic
  // concurrency trigger before accepting any standalone signaling.
  if(now-row.updated_at>ACTIVE_ROOM_LEASE)fail('STALE_PHASE');
  return row;
}

async function peersAndEnrollment(db, env, code, id, body, now, players, generation, key) {
  const query=db.prepare('SELECT player,client,epoch,seen FROM avalon_voice_members WHERE room=? AND player IN (SELECT value FROM json_each(?))');
  const roster=(await query.bind(code,JSON.stringify(players.map(p=>p.id))).all()).results;
  const own = roster.find(m => m.player === id);
  const current = own && own.epoch === body.epoch && own.client === body.clientId;
  if (!body.join && !current) fail('ACCESS');
  if (!current || own.seen <= now - REFRESH) {
    // A heartbeat cannot bring back a tab after its newer replacement has enrolled.
    const inserted = body.join
      ? await db.prepare('INSERT INTO avalon_voice_members(room,player,client,epoch,seen) SELECT ?,?,?,?,? WHERE EXISTS (' +
        "SELECT 1 FROM avalon_rooms WHERE code=? AND generation=? AND closed_at IS NULL AND expires_at>? AND json_extract(payload,'$.sessions.'||?||'.id')=?) " +
        'ON CONFLICT(room,player) DO UPDATE SET client=excluded.client,epoch=excluded.epoch,seen=excluded.seen')
        .bind(code,id,body.clientId,body.epoch,now,code,generation,now,key,id).run()
      : await db.prepare('UPDATE avalon_voice_members SET seen=? WHERE room=? AND player=? AND client=? AND epoch=?')
        .bind(now,code,id,body.clientId,body.epoch).run();
    if (!inserted.meta.changes) fail('ACCESS');
    const sweep=async reserve=>{
      const cutoff=now-600_000;
      // Both EXISTS stop on the first expiry-index entry. An idle voice
      // heartbeat has already reserved these two lookups and performs no sweep.
      const due=await db.prepare(`SELECT
        EXISTS(SELECT 1 FROM avalon_voice_members WHERE seen<=?) AS members,
        EXISTS(SELECT 1 FROM avalon_voice_signals WHERE expires<=?) AS signals`).bind(cutoff,now).first();
      if(!due.members&&!due.signals)return;
      const {members,signals}=await reserve({scanMembers:!!due.members,scanSignals:!!due.signals},async()=>({
        members:due.members?(await db.prepare('SELECT rowid AS id FROM avalon_voice_members WHERE seen<=? LIMIT 16').bind(cutoff).all()).results:[],
        signals:due.signals?(await db.prepare('SELECT id FROM avalon_voice_signals WHERE expires<=? LIMIT 48').bind(now).all()).results:[],
      }));
      if(!members.length&&!signals.length)return;
      await reserve({members:members.length,signals:signals.length},async()=>{
        if(members.length)await db.prepare('DELETE FROM avalon_voice_members WHERE rowid IN (SELECT value FROM json_each(?)) AND seen<=?')
          .bind(JSON.stringify(members.map(m=>m.id)),cutoff).run();
        if(signals.length)await db.prepare('DELETE FROM avalon_voice_signals WHERE id IN (SELECT value FROM json_each(?)) AND expires<=?')
          .bind(JSON.stringify(signals.map(m=>m.id)),now).run();
      });
    };
    if(env.maintainVoice)await env.maintainVoice(sweep);else await sweep((_cost,perform)=>perform());
  }
  return roster.filter(m => m.player !== id && m.epoch === body.epoch && m.seen > now-LEASE);
}

async function deliver(db, code, id, body, items, now, generation, key) {
  if (!items.length) return;
  // Use one bounded statement for simultaneous ICE updates to several targets. A stale
  // instance on either side cannot send/receive after it has been replaced.
  const q = `INSERT INTO avalon_voice_signals(room,epoch,source,source_client,target,target_client,nonce,kind,data,expires)
    SELECT ?,?,?,?, dst.player,dst.client, json_extract(s.value,'$.key'),
      json_extract(s.value,'$.kind'),s.value -> '$.data',?
    FROM json_each(?) AS s
    JOIN avalon_voice_members AS dst ON dst.room=? AND dst.epoch=? AND dst.seen>?
      AND dst.player=json_extract(s.value,'$.to') AND dst.client=json_extract(s.value,'$.toClient')
    WHERE EXISTS(SELECT 1 FROM avalon_voice_members WHERE room=? AND epoch=? AND player=? AND client=?)
    AND EXISTS (SELECT 1 FROM avalon_rooms WHERE code=? AND generation=? AND closed_at IS NULL AND expires_at>?
      AND json_extract(payload,'$.sessions.'||?||'.id')=?)
    AND (SELECT COUNT(*) FROM (SELECT 1 FROM avalon_voice_signals WHERE room=? AND epoch=? AND source=? AND source_client=? AND expires>? LIMIT 512)) < 512
    ON CONFLICT(room,epoch,source,source_client,nonce) DO NOTHING`;
  await db.prepare(q).bind(code,body.epoch,id,body.clientId,now+SIGNAL_TTL,JSON.stringify(items),
    code,body.epoch,now-LEASE,code,body.epoch,id,body.clientId,code,generation,now,key,id,code,body.epoch,id,body.clientId,now).run();
}

async function inbox(db, env, code, body, id, now) {
  // When there is nothing to deliver, this index probe reads at most one row.
  // Charge the complete page envelope only if a message actually exists.
  const args=[code,body.epoch,id,body.clientId,body.after??0];
  const pending=await db.prepare('SELECT id FROM avalon_voice_signals WHERE room=? AND epoch=? AND target=? AND target_client=? AND id>? LIMIT 1').bind(...args).first();
  if(!pending)return {cursor:body.after??0,messages:[]};
  // First bound the indexed page, then check enrollment, freshness, and source.
  // Otherwise old epochs/instances can cause unbounded scans at small LIMITs.
  const q=`SELECT s.id,s.source,s.source_client,s.kind,s.data,s.nonce,s.expires,
      EXISTS(SELECT 1 FROM avalon_voice_members m WHERE m.room=? AND m.player=s.source
        AND m.epoch=? AND m.client=s.source_client AND m.seen>?) AS fresh
    FROM (SELECT id,source,source_client,kind,data,nonce,expires FROM avalon_voice_signals
      WHERE room=? AND epoch=? AND target=? AND target_client=? AND id>? ORDER BY id LIMIT 48) AS s
    WHERE EXISTS(SELECT 1 FROM avalon_voice_members WHERE room=? AND player=? AND epoch=? AND client=?)
    ORDER BY s.id`;
  const read=()=>db.prepare(q).bind(code,body.epoch,now-LEASE,...args,code,id,body.epoch,body.clientId).all();
  const rows=(env.readInbox?await env.readInbox(read):await read()).results;
  return {cursor:rows.at(-1)?.id??(body.after??0),messages:rows.filter(s=>s.fresh&&s.expires>now)
    .map(s=>({id:s.id,from:s.source,fromClient:s.source_client,key:s.nonce,kind:s.kind,data:JSON.parse(s.data)}))};
}

// This module only admits signaling. No microphone audio passes through these handlers.
export async function handleVoice(db, env, code, key, body) {
  validateRequest(body);
  const now = Date.now();
  const row = await readRoom(db,code,now);
  const {room,id,voice} = authorized(row.payload,key,now);
  if (body.leave) {
    await db.prepare('DELETE FROM avalon_voice_members WHERE room=? AND player=? AND client=? AND epoch=?')
      .bind(code,id,body.clientId,body.epoch).run();
    return {voice,peers:[],signals:[]};
  }
  if (body.epoch !== voice.epoch) fail('STALE_PHASE');
  if (!voice.canReceive) {
    if (body.signals?.length) fail('ACCESS');
    return {voice,peers:[],signals:[]};
  }
  const outgoing = body.signals ?? [];
  for (const item of outgoing) {
    if (!eligibleVoicePeer(room,id,item.to,voice,now)) fail('ACCESS');
    if (voice.speakerId && item.kind !== 'ice' && !permitsTurnDescription(item.data,voice.canSend)) fail('ACCESS');
  }
  const roster = await peersAndEnrollment(db,env,code,id,body,now,room.players,row.generation,key);
  await deliver(db,code,id,body,outgoing,now,row.generation,key);
  const {cursor,messages}=await inbox(db,env,code,body,id,now);

  // A sender can enroll and publish an offer after the first roster read.
  // When returning messages, read their updated peer list and the room revision
  // together, before handing the cursor to the client. Idle polls verify only
  // the caller's registration; each lookup is bounded by the ten occupied seats.
  const checkTime=Date.now();
  // Join against the current persisted seats. A new lobby player can both join
  // the game and publish their first offer after the original room snapshot.
  const memberFilter=messages.length
    ? "m.player IN (SELECT json_extract(value,'$.id') FROM json_each(r.payload,'$.room.players'))"
    : 'm.player=?';
  const params=messages.length?[body.epoch,checkTime-LEASE,code]:[body.epoch,id,checkTime-LEASE,code];
  const checked=(await db.prepare(`SELECT r.revision,m.player,m.client,m.seen
    FROM avalon_rooms r LEFT JOIN avalon_voice_members m ON m.room=r.code AND m.epoch=?
      AND ${memberFilter} AND m.seen>?
    WHERE r.code=? AND r.generation=? AND r.closed_at IS NULL AND r.expires_at>?`).bind(...params,row.generation,checkTime).all()).results;
  if(!checked.length) fail('ROOM_NOT_FOUND');
  const fresh=checked[0].revision!==row.revision
    ? authorized((await readRoom(db,code,checkTime)).payload,key,checkTime)
    : {room,id,voice:voiceView(room,id,checkTime)};
  if(fresh.voice.epoch!==voice.epoch) fail('STALE_PHASE');
  if(!checked.some(m=>m.player===id && m.client===body.clientId)) fail('ACCESS');
  const finalRoster=messages.length?checked:roster;
  const allowed=finalRoster.filter(m=>m.seen>checkTime-LEASE && eligibleVoicePeer(fresh.room,id,m.player,fresh.voice,checkTime))
    .map(m=>({id:m.player,clientId:m.client}));
  const visible=new Map(allowed.map(p=>[p.id,p.clientId]));
  const response={voice:fresh.voice,peers:allowed,cursor,
    relayAllowed:env.TURN_COST_MODE==='unmetered'&&!!env.TURN_URLS&&!!env.TURN_SHARED_SECRET,
    signals:messages.filter(s=>visible.get(s.from)===s.fromClient)};
  if(body.speaking && fresh.voice.canSend && checkTime-row.life.activityAt>=60_000 && env.recordSpeech){
    await env.recordSpeech(row,id,checkTime);
  }
  if (body.config) response.iceServers = await voiceIceServers(env,code,id,now);
  return response;
}
