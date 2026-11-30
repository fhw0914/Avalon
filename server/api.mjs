import {assertFreeHosting, primaryDB, guarded, sizeRoom, MAX_ROOM_BYTES, ACTIVE_ROOM_LEASE, accountStatic, authorizeOwner, ownerResources, manageOwnerRooms} from './resource-access.mjs';
import { attachRoomChannel, roomChanged } from './room-channel.mjs';
import { handleVoice } from './voice.mjs';
import {advanceBots} from './bots.mjs';
import { createRoom, joinRoom, applyAction, viewRoom, touchPlayer, reconcileHost } from './game.mjs';

import {lifecycleIndexChanges, readLifecycleRoom, newLifecycle, nextLifecycle, insertLifecycleRoom, updateLifecycleRoom, markRoomClosed, maybeSweepLifecycle, roomLifecycleView} from './lifecycle.mjs';
const HEARTBEAT_INTERVAL = 20_000;
const MAX_BODY = 8192;
const MAX_ATTEMPTS = 16;
// Read-only scheduler checks for the same authoritative snapshot may arrive from
// ten independent clients at once. Memoize only a no-work observation; never
// cache a private view or use this map as a source of game state.
const idleChecks = new Map();
const IDLE_RECHECK_MS = 350;
function tickOnRead(room, revision, now, heartbeat) {
  const previous=idleChecks.get(room.code);
  const nextDeadline=Math.min(room.revealState?.endsAt ?? Infinity,room.playbackGate?.endsAt ?? Infinity,
    room.phase==='discussion' ? room.speechEndsAt ?? Infinity : Infinity);
  if (!heartbeat && previous?.phase===room.phaseId && previous.rev===revision &&
      now < Math.min(previous.retryAt,nextDeadline)) return false;
  const changed=advanceBots(room,now);
  if (!changed) {
    if (idleChecks.size >= 512) idleChecks.delete(idleChecks.keys().next().value);
    idleChecks.set(room.code,{phase:room.phaseId,rev:revision,retryAt:now+IDLE_RECHECK_MS});
  }
  return changed;
}
const REPLAY_WINDOW = 64;
const ENCODER = new TextEncoder();

const errorStatuses = Object.freeze({
  REMOVED:403, ROOM_BANNED:403, IDENTITY_REQUIRED:409, HOST_TRANSFER_PENDING:409, HOST_TRANSFER_EXPIRED:409,
  ACCESS: 403, BAD_INPUT: 400, INVALID_CONFIG: 400, ROOM_FULL: 409,
  ROOM_STARTED: 409, NAME_TAKEN: 409, HOST_ONLY: 403, WRONG_PHASE: 409,
  STALE_PHASE: 409, NOT_READY: 409, NOT_LEADER: 403, ILLEGAL_TEAM: 400,
  ILLEGAL_QUEST: 400, DUPLICATE: 409, NOT_MEMBER_OF_TEAM: 403,
  GOOD_CANNOT_FAIL: 403, NOT_HOLDER: 403, ILLEGAL_TARGET: 400,
  NOT_ASSASSIN: 403, CHAT_TOO_FAST: 429, ROOM_NOT_FOUND: 404, BUSY: 503,
  SEAT_CHANGED: 409, SEAT_PENDING: 409, SEAT_EXPIRED: 409,
  QUOTA_STOPPED:503, QUOTA_CREATE:503, QUOTA_ADMISSION:503, QUOTA_OPTIONAL:503, QUOTA_ROOMS:503, QUOTA_ROOM_DORMANT:503,
  UNAVAILABLE: 503, RATE_LIMIT: 429, ORIGIN: 403, METHOD: 405
});

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

function json(data, headers, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const responseHeaders = { Vary: 'Origin' };
  if (!origin) return responseHeaders;
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(entry => entry.trim()).filter(Boolean);
  if (origin === 'null' || (allowed.length && origin !== new URL(request.url).origin && !allowed.includes(origin))) fail('ORIGIN');
  // Bearer credentials only. The API deliberately never accepts ambient cookies.
  return {
    ...responseHeaders,
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Avalon-Identity',
    'Access-Control-Max-Age': '600'
  };
}

async function readJson(request, limit = MAX_BODY) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
      Number(request.headers.get('Content-Length')) > limit || !request.body) fail('BAD_INPUT');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        fail('BAD_INPUT');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('BAD_INPUT');
    return value;
  } catch {
    fail('BAD_INPUT');
  } finally {
    reader.releaseLock();
  }
}

const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const digest = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', ENCODER.encode(value))));

async function anonymousHash(code, identity) {
  if (identity == null) return null; // Existing clients can still use an ordinary seat.
  if (typeof identity !== 'string' || !/^[a-f0-9]{64}$/.test(identity)) fail('BAD_INPUT');
  return digest('avalon-room/' + code + '/' + identity);
}

// Server-generated changes, device preferences and idempotent actions never
// extend an idle deadline. Check the fields a repeatable user action can change.
function activityMarker(room, player, action) {
  switch (action.type) {
    case 'ready': return player.ready;
    case 'draft': return JSON.stringify(room.team);
    case 'settings': case 'fillBots': case 'botProfile':
      return JSON.stringify([room.settings,room.players.map(p=>[p.id,p.difficulty,p.personality])]);
    case 'takeSeat': case 'moveSeat': case 'shuffleSeats': case 'requestSeatSwap':
    case 'respondSeatRequest': case 'cancelSeatRequest':
      return JSON.stringify([room.players.map(p=>[p.id,p.seat]),room.seatRequests]);
    default: return null;
  }
}

function hasHumanActivity(room, player, action, before) {
  if (['leave','setPlayback','playbackAck'].includes(action.type)) return false;
  if (action.type==='chat') {
    const messages=action.channel==='evil'?room.evilChat:room.chat;
    const own=messages.filter(m=>m.playerId===player.id && m.text && !m.botSpeech).slice(-4);
    return own.length>0 && !own.slice(0,-1).some(m=>m.text===own.at(-1).text);
  }
  return before===null || before!==activityMarker(room,player,action);
}

async function newSeat() {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  return { token, key: await digest(token), id: crypto.randomUUID() };
}

function newCode() {
  // Rejection sampling gives each six-digit room code equal probability.
  const range = 1_000_000;
  const limit = 0x100000000 - (0x100000000 % range);
  let n;
  do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= limit);
  return String(n % range).padStart(6, '0');
}

async function readKey(request) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') || '');
  if (!match) fail('ACCESS');
  return digest(match[1]);
}

async function admit(db, request, now) {
  const window = Math.floor(now / 600_000);
  // Cloudflare supplies this header at its network edge; the local adapter replaces it.
  const address = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = await digest(window + ':' + address);
  const result = await db.prepare(
    'INSERT INTO avalon_limits (bucket,hits,expires_at) VALUES (?,1,?) ' +
    'ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits<100'
  ).bind(key, (window + 1) * 600_000).run();
  if (!result.meta.changes) fail('RATE_LIMIT');
}

async function prune(db, now) {
  // Bound cleanup to keep a single user action short, even after periods of inactivity.
  // Empty child tables before removing a room. A cascading delete of an old
  // room's entire signaling backlog cannot be bounded by the room row count.
  await db.prepare('DELETE FROM avalon_voice_signals WHERE id IN (SELECT id FROM avalon_voice_signals WHERE expires<=? LIMIT 12)').bind(now).run();
  await db.prepare('DELETE FROM avalon_voice_members WHERE rowid IN (SELECT rowid FROM avalon_voice_members WHERE seen<=? LIMIT 8)').bind(now-600_000).run();
  await db.prepare('DELETE FROM avalon_limits WHERE bucket IN (SELECT bucket FROM avalon_limits WHERE expires_at < ? LIMIT 32)')
    .bind(now).run();
}

function visible(room, id, revision, now, life) {
  return {
    code: room.code,
    playerId: id,
    revision,
    state: room.players.some(p => p.id === id && !p.accessRevoked) ? {...viewRoom(room, id, now), lifecycle: {...roomLifecycleView(life,now),generation:life.generation}} : null
  };
}

async function create(db, env, request, body, policy) {
  const now = Date.now();
  await admit(db, request, now);
  const seat = await newSeat();
  await maybeSweepLifecycle(db,env,now);
  await prune(db, now);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const code = newCode();
    const room = createRoom(code, seat.id, body.name, body.settings ?? {}, now, await anonymousHash(code,body.identity));
    const sessions = { [seat.key]: { id: seat.id, recent: [] } };
    const life=newLifecycle(room,now,policy);
    const result=await insertLifecycleRoom(db,{code,payload:sizeRoom({room,sessions}).text,updatedAt:now,life});
    if (result.meta.changes) return { ...visible(room, seat.id, 1, now,life), token: seat.token };
  }
  fail('BUSY');
}

async function roomOperation(db, env, request, code, op, body) {
  const joining = op === 'join';
  let seat, key;
  if (joining) {
    await admit(db, request, Date.now());
    seat = await newSeat();
  } else {
    key = await readKey(request);
  }
  const identity=await anonymousHash(code,joining?body.identity:request.headers.get('X-Avalon-Identity'));
  if (op === 'action' && (!body.action || typeof body.action !== 'object' || Array.isArray(body.action) ||
      typeof body.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(body.requestId))) fail('BAD_INPUT');

  // A state refresh can reserve storage before persisting a heartbeat. Keep
  // even a pathological series of conflicts below D1's 50-query request cap.
  const maxAttempts=op==='state'?6:MAX_ATTEMPTS;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const now = Date.now();
    const row=await readLifecycleRoom(db,code);
    if (!row || row.life.closedAt!=null || row.life.expiresAt<=now) {
      if(row && row.life.closedAt==null) await maybeSweepLifecycle(db,env,now);
      fail('ROOM_NOT_FOUND');
    }
    const {room,sessions,revoked=[]}=JSON.parse(row.payload);
    let active=joining;
    const dormant=now-row.updated_at>ACTIVE_ROOM_LEASE;
    let id;
    let notifyPeers = op !== 'state';
    if (joining) {
      id = seat.id;
      if(body.generation && body.generation!==row.generation) fail('ROOM_NOT_FOUND');
      if(room.bans?.length && !identity) fail('IDENTITY_REQUIRED');
      reconcileHost(room,now);
      joinRoom(room, id, body.name, now,identity);
      sessions[seat.key] = { id, recent: [] };
    } else {
      const session = sessions[key];
      if (!session || !room.players.some(p => p.id === session.id && !p.accessRevoked)) {
        if(revoked.includes(key)) fail('REMOVED');
        if(!room.players.length) fail('ROOM_NOT_FOUND');
        fail('ACCESS');
      }
      id = session.id;
      const player = room.players.find(p => p.id === id);
      const hostChanged = reconcileHost(room,now);
      const binding=identity && !player.identityHash;
      if(binding) player.identityHash=identity;
      if (op === 'state') {
        // Refresh well before the 35-second online deadline, and also before a
        // short optional AI-takeover timer could mistake this seat for absent.
        const interval=room.settings.takeover?Math.min(HEARTBEAT_INTERVAL,room.settings.takeoverSeconds*650):HEARTBEAT_INTERVAL;
        const heartbeat=dormant||player.botControlled||player.lastSeenAt===null||now-player.lastSeenAt>=interval;
        if (heartbeat) touchPlayer(room,id,now);
        const progressed = tickOnRead(room,row.revision,now,heartbeat);
        notifyPeers = progressed || hostChanged;
        if (!heartbeat && !notifyPeers && !binding) return visible(room,id,row.revision,now,row.life);
      } else {
        if(session.recent.includes(body.requestId)){
          if(dormant && body.action.type!=='leave'){
            return guarded(db,env,'state',null,0,()=>roomOperation(db,env,request,code,'state',null));
          }
          return visible(room,id,row.revision,now,row.life);
        }
        touchPlayer(room, id, now);
        reconcileHost(room,now);
        const action=body.action;
        if(action.type==='closeRoom'){
          if(id!==room.hostId) fail('HOST_ONLY');
          if(!['lobby','ended'].includes(room.phase)) fail('WRONG_PHASE');
          if(action.phaseId!==room.phaseId) fail('STALE_PHASE');
          if(!await markRoomClosed(db,row,now,false)) continue;
          idleChecks.delete(code);
          await maybeSweepLifecycle(db,env,now);
          return {code,closed:true,state:null};
        }
        if(action.type==='keepRoom'){
          if(action.phaseId!==room.phaseId) fail('STALE_PHASE');
          if(!roomLifecycleView(row.life,now).canExtend) fail('WRONG_PHASE');
          active=true;
        }else{
          const before=activityMarker(room,player,action);
          applyAction(room,id,action,now);
          active=hasHumanActivity(room,player,action,before);
        }
        session.recent.push(body.requestId);
        if (session.recent.length > REPLAY_WINDOW) session.recent.shift();
        // Remove credentials atomically with the seat they controlled.
        for (const [hash, record] of Object.entries(sessions)) {
          if (!room.players.some(p => p.id===record.id && !p.accessRevoked)) {
            if(body.action.type==='kick' && body.action.target===record.id){
              revoked.push(hash);
              if(revoked.length>64) revoked.shift();
            }
            delete sessions[hash];
          }
        }
      }
    }
    const nextRevision = row.revision + 1;
    const life=nextLifecycle(row,room,now,{active});
    const payload=sizeRoom({room,sessions,...(revoked.length?{revoked}:{})},row.payload);
    // The first reservation covers normal action writes. Reopening an old
    // room needs a bounded slot check, and large historic payloads need more
    // physical headroom. Acquire those before attempting the conditional write.
    const dormantLeave=dormant && op==='action' && body.action.type==='leave';
    const reactivate=room.players.length!==0 && dormant && !dormantLeave;
    const updatedAt=room.players.length?(dormantLeave?row.updated_at:now):0;
    const growth=op==='state'?2*payload.bytes+32768:Math.max(0,2*(payload.bytes-MAX_ROOM_BYTES));
    const commit=async()=>{
      try {
        return await updateLifecycleRoom(db,row,{payload:payload.text,updatedAt,life,now:Date.now()});
      } catch(error) {
        if(reactivate && String(error.message).includes('QUOTA_ROOMS')){
          throw Object.assign(new Error('QUOTA_ROOM_DORMANT'),{code:'QUOTA_ROOM_DORMANT',reason:'room-capacity',resetAt:now+ACTIVE_ROOM_LEASE});
        }
        throw error;
      }
    };
    // Use a tombstone on the last exit. Indexed TTL pruning later clears it
    // without an unbounded cascade through a busy room's old voice signals.
    const result=op==='state'||reactivate||growth ? await guarded(db,env,'persist',{growth,reactivate,...lifecycleIndexChanges(row,updatedAt,life)},0,commit) : await commit();
    if (result.meta.changes) {
      if (notifyPeers) roomChanged(code,nextRevision,room.players,body?.action?.type==='kick'?'REMOVED':'ACCESS',row.generation);
      if(op==='state' && !active) await maybeSweepLifecycle(db,env,now);
      const view = visible(room, id, nextRevision, now,life);
      return joining ? { ...view, token: seat.token } : view;
    }
    // Concurrent commands retry against the newer authoritative state.
    await new Promise(resolve => setTimeout(resolve, 3 + Math.random() * 12 * (attempt + 1)));
  }
  fail('BUSY');
}

const maintenanceAt = new WeakMap();
function media(db,env,code,key,body,workerRequests) {
  return guarded(db,env,'voice',body,workerRequests,policy=>handleVoice(db,{...env,
    async recordSpeech(row,id,now) {
      // Only metadata of an authenticated, currently eligible speaker is renewed.
      // If another request already committed activity, the revision CAS loses harmlessly.
      const stored=JSON.parse(row.payload);
      touchPlayer(stored.room,id,now);
      const life=nextLifecycle(row,stored.room,now,{active:true});
      const payload=sizeRoom(stored,row.payload);
      await guarded(db,env,'persist',{growth:payload.bytes*2+32768,...lifecycleIndexChanges(row,now,life)},0,()=>updateLifecycleRoom(db,row,{payload:payload.text,updatedAt:now,life,now:Date.now()}));
    },
    readInbox:read=>guarded(db,env,'voice-inbox',null,0,read),
    TURN_COST_MODE:policy.pauseRelay||policy.disableOptional?'off':env.TURN_COST_MODE,
    async maintainVoice(sweep) {
      const now=Date.now();
      if((maintenanceAt.get(env.DB)??0)>now)return;
      maintenanceAt.set(env.DB,now+45_000);
      try{await sweep((cost,perform)=>guarded(db,env,'maintenance',cost,0,perform));}
      catch(error){if(!error.code?.startsWith('QUOTA_'))throw error;}
    }},code,key,body),true);
}

export function connectRoomChannel(socket, request, env, code) {
  corsHeaders(request,env);
  assertFreeHosting(env);
  const db=primaryDB(env);
  const headers = (token,identity) => new Request(request.url,{headers:{Authorization:'Bearer '+token,...(identity?{'X-Avalon-Identity':identity}:{})}});
  attachRoomChannel(socket,code,
    (token,identity) => guarded(db,env,'state',null,0,()=>roomOperation(db,env,headers(token,identity),code,'state',null),true),
    async (token,body) => media(db,env,code,await readKey(headers(token)),body,0));
}

export function accountWorkerAsset(env) {return accountStatic(env);}
export function admitSocket(request,env){
  corsHeaders(request,env);
  assertFreeHosting(env);
  return guarded(primaryDB(env),env,'connect',null,1,()=>true);
}

export async function handleApi(request, env) {
  let headers = { Vary: 'Origin' },metered=false;
  try {
    headers = corsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      await accountStatic(env);
      return new Response(null, { status: 204, headers });
    }
    const path = new URL(request.url).pathname;
    if(path==='/api/admin/rooms'){
      await authorizeOwner(request,env);
      if(request.method!=='POST')fail('METHOD');
      const command=await readJson(request,512);
      metered=true;
      const result=await manageOwnerRooms(env,command);
      if(command.action==='close' && result.closed){
        idleChecks.delete(command.code);
      }
      return json(result,headers);
    }
    if(path==='/api/admin/resources'){
      await authorizeOwner(request,env);
      if(!['GET','PATCH'].includes(request.method))fail('METHOD');
      const patch=request.method==='PATCH'?await readJson(request,2048):null;
      metered=true;
      return json(await ownerResources(env,patch),headers);
    }
    assertFreeHosting(env);
    const socketRoute = /^\/api\/rooms\/(\d{6})\/events$/.exec(path);
    if (socketRoute && request.method==='GET' && request.headers.get('Upgrade')?.toLowerCase()==='websocket' && typeof WebSocketPair!=='undefined') {
      metered=true;await admitSocket(request,env);
      const [client,server]=Object.values(new WebSocketPair());
      server.accept();
      connectRoomChannel(server,request,env,socketRoute[1]);
      return new Response(null,{status:101,webSocket:client});
    }
    const match = /^\/api\/rooms\/(\d{6})\/(join|state|action|voice)$/.exec(path);
    if (path !== '/api/rooms' && !match) fail('ROOM_NOT_FOUND');
    const op = match?.[2] || 'create';
    if (request.method !== (op === 'state' ? 'GET' : 'POST')) fail('METHOD');
    const body = op === 'state' ? null : await readJson(request, op === 'voice' ? 120 * 1024 : MAX_BODY);
    if (!env.DB) fail('UNAVAILABLE');
    // Force fresh reads if the operator enabled D1 read replicas.
    const db=primaryDB(env);
    if(op==='voice'){
      const key=await readKey(request);
      metered=true;return json(await media(db,env,match[1],key,body,1),headers);
    }
    const kind=op==='action' && ['start','rematch','keepRoom'].includes(body?.action?.type)?'start':op;
    metered=true;
    const output=await guarded(db,env,kind,body,1,policy=>op==='create'
      ? create(db,env,request,body,policy) : roomOperation(db,env,request,match[1],op,body),true);
    return json(output, headers, op === 'create' ? 201 : 200);
  } catch (error) {
    if(!metered)await accountStatic(env);
    const message=String(error?.message);
    const providerLimit=/exceeded.*(?:free tier|daily row|storage limit)|database or disk is full/i.test(message);
    const code=message.includes('QUOTA_ROOMS')?'QUOTA_ROOMS':providerLimit?'QUOTA_STOPPED':
      Object.hasOwn(errorStatuses,error?.code)?error.code:'UNAVAILABLE';
    const quota=code.startsWith('QUOTA_');
    return json(quota?{error:code,resetAt:error.resetAt??null,reason:error.reason??code}:{error:code},
      headers,errorStatuses[code]);
  }
}
