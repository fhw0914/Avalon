import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLocalServer, openLocalDatabase } from '../server/local.mjs';
import { handleApi } from '../server/api.mjs';
import { applyAction } from '../server/game.mjs';
import { sweepLifecycle } from '../server/lifecycle.mjs';

async function serve(t, options = {}) {
  const app = createLocalServer({ databasePath: ':memory:', ...options });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const origin = 'http://127.0.0.1:' + app.address().port;
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    const event = once(app, 'close');
    app.close();
    app.closeAllConnections();
    await event;
  }
  t.after(close);
  return { origin, close };
}
function client(send) {
  async function request(route, token, body) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await send('/api/rooms' + route, {
      headers, method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined
    });
    return { status: response.status, body: await response.json() };
  }
  async function ok(promise) {
    const response = await promise;
    assert.ok([200,201].includes(response.status), JSON.stringify(response));
    return response.body;
  }
  const action = (seat, act, id = crypto.randomUUID()) =>
    request('/' + seat.code + '/action', seat.token, { action: act, requestId: id });
  const get = seat => request('/' + seat.code + '/state', seat.token);
  return { request, ok, action, get,
    create: (name = 'Host', settings) => ok(request('', null, { name, settings })),
    join: (code, name) => ok(request('/' + code + '/join', null, { name })),
    act: (seat, act, id) => ok(action(seat, act, id)),
    state: async seat => (await ok(get(seat))).state
  };
}
const http = origin => client((pathname, init) => fetch(origin + pathname, init));
async function startGame(c, seats) {
  await Promise.all(seats.map(seat => c.act(seat, { type:'ready',ready:true })));
  const lobby = await c.state(seats[0]);
  await c.act(seats[0], { type:'start',phaseId:lobby.phaseId });
  const views = await Promise.all(seats.map(s => c.state(s)));
  for (const v of views) {
    assert.ok(v.private.role);
    assert.equal(v.revealed, null);
    assert.ok(v.players.every(p => !Object.hasOwn(p, 'role')));
  }
  await Promise.all(seats.map((seat,i) => c.act(seat, {type:'confirm',phaseId:views[i].phaseId})));
  return views;
}
const byId = (seats, id) => seats.find(seat => seat.playerId === id);

async function runDiscussion(c,seats,initial) {
  assert.equal(initial.phase,'discussion');
  let v=initial;
  if(v.settings.voiceMode==='sequential') {
    const expected=v.players.map(p=>p.id);
    const leader=expected.indexOf(v.leaderId);
    const order=expected.map((_,i)=>expected[(leader+i+1)%expected.length]);
    assert.deepEqual(v.discussion.order,order);
    for(const id of order.slice(0,-1)) {
      assert.equal(v.discussion.speakerId,id);
      const seat=byId(seats,id);
      v=(await c.act(seat,{type:'endVoiceTurn',phaseId:v.phaseId,epoch:v.voice.epoch})).state;
    }
  }
  if(v.phase==='discussion'||v.phase==='freeDiscussion') {
    v=(await c.act(byId(seats,v.leaderId),{type:'finishDiscussion',phaseId:v.phaseId})).state;
  }
  assert.equal(v.phase,'finalTeam');
  assert.equal(v.discussion.speakerId,v.leaderId);
  return v;
}


test('five independent HTTP sessions play a complete match, with sealed ballots and reconnects', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const { origin } = await serve(t);
  const c = http(origin);
  const host = await c.create('房主',{voiceMode:'sequential'});
  assert.match(host.code, /^\d{6}$/);
  assert.equal(host.token.length, 64);
  const seats = [host, ...await Promise.all(['二','三','Four','Five'].map(name => c.join(host.code, name)))];
  const roles = await startGame(c, seats);
  const reloaded = await c.state({ code:host.code, token:host.token });
  assert.deepEqual(reloaded.private, roles[0].private);
  assert.equal((await c.request('/'+host.code+'/join',null,{name:'Late'})).body.error, 'ROOM_STARTED');
  // Disconnect the host mid-game; others still read and chat. Reconnecting restores that seat.
  await c.act(host, {type:'leave'});
  assert.equal((await c.state(seats[1])).players.find(p => p.id === host.playerId).online, false);
  await c.act(byId(seats,reloaded.leaderId), {type:'chat', text:'Hello, 圆桌!',phaseId:reloaded.phaseId});
  assert.equal((await c.state(host)).players.find(p => p.id === host.playerId).online, true);

  for (let k = 0; k < 3; k++) {
    const proposal = await c.state(host);
    const leader = byId(seats, proposal.leaderId);
    const other = seats.find(s => s.playerId !== leader.playerId);
    const team = seats.slice(0,proposal.questSizes[k]).map(s => s.playerId);
    const nomination = {type:'initialTeam',quest:k+1,team,phaseId:proposal.phaseId};
    assert.equal((await c.action(other, nomination)).body.error, 'NOT_LEADER');
    let view = (await c.act(leader, nomination)).state;
    view=await runDiscussion(c,seats,view);
    view=(await c.act(leader,{type:'finalTeam',quest:k+1,team,phaseId:view.phaseId})).state;
    const vote = {type:'vote',approve:true,phaseId:view.phaseId};
    const key = crypto.randomUUID();
    await c.act(host, vote, key);
    await c.act(host, vote, key);
    assert.equal((await c.action(host, vote)).body.error, 'DUPLICATE');
    view = await c.state(other);
    assert.equal(view.history.length,k);
    assert.equal(Object.hasOwn(view,'votes'), false);
    assert.equal(view.players.filter(p=>p.voted).length,1);
    await Promise.all(seats.slice(1).map(s=>c.act(s,vote)));
    view = await c.state(host);
    assert.equal(view.phase,'voteReveal');
    assert.equal(view.reveal.endsAt-Date.now(),8000);
    assert.equal(Object.keys(view.reveal.votes).length,5);
    t.mock.timers.tick(8001);
    view=await c.state(host);
    assert.equal(view.phase,'mission');
    assert.equal(Object.keys(view.history.at(-1).votes).length,5);
    const card = {type:'mission',success:true,phaseId:view.phaseId};
    assert.equal((await c.action(seats.at(-1),card)).body.error,'NOT_MEMBER_OF_TEAM');
    await Promise.all(team.map(id=>c.act(byId(seats,id),card)));
    view = await c.state(other);
    const result = view.results.at(-1);
    assert.equal(result.successCount,team.length);
    assert.equal(view.phase,'missionReveal');
    assert.equal(view.reveal.failCount,0);
    assert.equal(view.reveal.threshold,1);
    assert.equal('cards' in result,false);
    assert.equal('votes' in result,false);
    t.mock.timers.tick(8001);
  }
  const assassin = seats[roles.findIndex(v=>v.private.role==='assassin')];
  const merlin = seats[roles.findIndex(v=>v.private.role==='merlin')];
  const finale = await c.state(assassin);
  assert.equal(finale.phase, 'assassinate');
  const kill = {type:'assassinate',target:merlin.playerId, phaseId:finale.phaseId};
  assert.equal((await c.action(merlin,kill)).body.error,'NOT_ASSASSIN');
  const result = (await c.act(assassin,kill)).state;
  assert.equal(result.winner,'evil');
  assert.equal(result.ending,'merlinFound');
  assert.equal(Object.keys(result.revealed).length,5);
  await c.act(assassin,{type:'rematch',phaseId:result.phaseId});
  const lobby = await c.state(merlin);
  assert.equal(lobby.phase,'lobby');
  assert.equal(lobby.private.role,null);
  assert.deepEqual(lobby.history,[]);
});

test('room isolation, revoked seats, restricted browser origins and bounded input', async t => {
  const { origin } = await serve(t, {allowedOrigins:'https://example.github.io'});
  const c = http(origin);
  const [a,b] = await Promise.all([c.create('A'),c.create('B')]);
  assert.notEqual(a.code,b.code);
  assert.equal((await c.request('/'+a.code+'/state',b.token)).body.error,'ACCESS');
  assert.equal((await c.request('/'+a.code+'/state',null)).body.error,'ACCESS');
  const joined = await c.join(a.code,'玩家');
  assert.equal((await c.state(b)).players.length,1);
  assert.equal((await c.action(joined,{type:'settings',settings:{capacity:10}})).body.error,'HOST_ONLY');
  await c.act(a,{type:'kick',target:joined.playerId});
  assert.equal((await c.get(joined)).body.error,'REMOVED');
  const text = JSON.stringify(await c.state(a));
  assert.equal(text.includes(a.token),false);
  assert.equal(text.includes(joined.token),false);
  assert.equal((await c.request('',null,{name:'X'.repeat(8500)})).body.error,'BAD_INPUT');
  const preflight = await fetch(origin+'/api/rooms',{method:'OPTIONS',headers:{Origin:'https://example.github.io'}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),'https://example.github.io');
  const denied = await fetch(origin+'/api/rooms',{method:'OPTIONS',headers:{Origin:'https://different.test'}});
  assert.equal(denied.status,403);
  assert.equal(denied.headers.get('access-control-allow-origin'),null);
  const left = await c.act(a,{type:'leave'});
  assert.equal(left.state,null);
  assert.equal((await c.get(a)).body.error,'ROOM_NOT_FOUND');
});

test('closing and reopening the local server preserves the same authenticated room', async t => {
  const directory = await mkdtemp(path.join(tmpdir(),'avalon-database-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const databasePath = path.join(directory,'game.db');
  const first = await serve(t,{ databasePath });
  const c = http(first.origin);
  const host = await c.create('Host');
  const peer = await c.join(host.code,'Peer');
  await c.act(peer,{type:'ready',ready:true});
  await first.close();
  const bytes = await readFile(databasePath);
  assert.equal(bytes.includes(Buffer.from(host.token)),false);
  assert.equal(bytes.includes(Buffer.from(peer.token)),false);
  const next = await serve(t,{ databasePath });
  const view = await http(next.origin).state(peer);
  assert.equal(view.players.length,2);
  assert.equal(view.players.find(p=>p.id===peer.playerId).ready,true);
  assert.equal(view.me,peer.playerId);
});

test('host fill recalculates open seats when a join commits during the request', async t => {
  const db = openLocalDatabase(':memory:');
  t.after(() => db.close());
  const connect = database => client((route, init) =>
    handleApi(new Request('https://game.example' + route, init), {DB: database}));
  const c = connect(db);
  const host = await c.create('Host', {capacity: 10, botCount: 1});
  const peers = await Promise.all(['Two','Three','Four','Five'].map(name => c.join(host.code, name)));
  assert.equal((await c.action(peers[0], {type: 'fillBots'})).body.error, 'HOST_ONLY');
  const originalBot = host.state.players.find(p => p.isBot).id;

  // Let a sixth human commit after fill reads the room and before its first conditional write.
  let lateSeat;
  const racing = connect({...db,prepare(sql) {
    const prepared = db.prepare(sql);
    if (!sql.startsWith('UPDATE avalon_rooms')) return prepared;
    return {bind(...args) {
      const write = prepared.bind(...args);
      return {async run() {
        if (!lateSeat) lateSeat = await c.join(host.code, 'Six');
        return write.run();
      }};
    }};
  }});
  const {state: full} = await racing.act(host, {type: 'fillBots'});
  assert.ok(full.players.some(p => p.id === lateSeat.playerId));
  assert.ok(full.players.some(p => p.id === originalBot));
  assert.equal(full.players.length, 10);
  assert.equal(full.settings.botCount, 4);
  assert.equal(full.players.filter(p => p.isBot).length, 4);
  assert.equal((await c.action(host, {type: 'settings', settings: {botCount: 5}})).body.error, 'INVALID_CONFIG');

  await Promise.all([host, ...peers, lateSeat].map(p => c.act(p, {type:'ready', ready:true})));
  const {state: again} = await c.act(host, {type: 'fillBots'});
  assert.deepEqual(again.players.map(p => p.id), full.players.map(p => p.id));
  assert.deepEqual(again.chat, full.chat);
  assert.ok(again.players.every(p => p.ready));
  await c.act(host, {type:'start', phaseId:again.phaseId});
  assert.equal((await c.action(host, {type:'fillBots'})).body.error, 'WRONG_PHASE');
});

test('racing ten simultaneous commands retry stale updates against real SQLite', async t => {
  const db = openLocalDatabase(':memory:');
  t.after(()=>db.close());
  let conflicts = 0;
  const delayed = {
    ...db,
    prepare(sql) { return { bind(...args) {
      const statement = db.prepare(sql).bind(...args);
      return {
        ...statement,
        async first() {
          const snapshot = await statement.first();
          await new Promise(r=>setTimeout(r,3));
          return snapshot;
        },
        async run() {
          const result = await statement.run();
          if (sql.startsWith('UPDATE avalon_rooms') && !result.meta.changes) conflicts++;
          return result;
        }
      };
    }}; }
  };
  const c = client((pathname,init)=>handleApi(new Request('https://game.example'+pathname,init),{DB:delayed}));
  const host = await c.create('seat 1',{capacity:10,preset:'recommended'});
  const seats = [host,...await Promise.all(Array.from({length:9},(_,i)=>c.join(host.code,'seat '+(i+2))))];
  const roles = await startGame(c,seats);
  assert.equal(roles.filter(v=>v.private.faction === "evil").length,4);
  const proposed = await c.state(host);
  const leader = byId(seats,proposed.leaderId);
  const team = seats.slice(0,3).map(s=>s.playerId);
  const initial=(await c.act(leader,{type:'initialTeam',quest:1,team,phaseId:proposed.phaseId})).state;
  const final=await runDiscussion(c,seats,initial);
  const vote = (await c.act(leader,{type:'finalTeam',quest:1,team,phaseId:final.phaseId})).state;
  const ballot = {type:'vote',approve:true,phaseId:vote.phaseId};
  const retries = crypto.randomUUID();
  await Promise.all([...seats.map(s=>c.act(s,ballot,s===host ? retries : undefined)),c.act(host,ballot,retries)]);
  const finished = await c.state(host);
  assert.equal(finished.phase,'voteReveal');
  assert.equal(finished.history.length,1);
  assert.equal(Object.keys(finished.history[0].votes).length,10);
  assert.ok(conflicts>0);
});

test('private playback is disclosed only to its audience; ACK cannot impersonate another listener or block a room indefinitely',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const db=openLocalDatabase(':memory:');
  t.after(()=>db.close());
  const c=client((route,init)=>handleApi(new Request('https://example.test'+route,init),{DB:db}));
  const host=await c.create('Good',{capacity:5,botCount:1,botSpeech:'tts',preset:'recommended'});
  const [first,second,third]=await Promise.all(['Evil','Good2','Good3'].map(name=>c.join(host.code,name)));
  await Promise.all([host,first,second,third].map(s=>c.act(s,{type:'setPlayback',enabled:true})));
  const row=await db.prepare('SELECT payload FROM avalon_rooms WHERE code=?').bind(host.code).first();
  const doc=JSON.parse(row.payload), {room}=doc;
  const bot=room.players.find(p=>p.isBot);
  // Construct a controlled legal 3:2 endgame and publish using the same bot action
  // validated during ordinary play; exercise disclosure and ACKs through authenticated HTTP.
  Object.assign(room,{phase:'assassinate',phaseId:crypto.randomUUID(),phaseSince:Date.now(),
    roles:{[host.playerId]:'merlin',[first.playerId]:'assassin',[second.playerId]:'percival',
      [third.playerId]:'loyal',[bot.id]:'morgana'}});
  function say(){
    applyAction(room,bot.id,{type:'botChat',phaseId:room.phaseId,channel:'evil',
      bilingual:{en:'Check seat two.',zh:'留意二号。'}},Date.now(),'bot');
    return room.playbackGate.messageId;
  }
  async function store(){await db.prepare('UPDATE avalon_rooms SET payload=?,revision=revision+1 WHERE code=?')
    .bind(JSON.stringify(doc),host.code).run();}
  const id=say();await store();
  const [red,blue]=await Promise.all([c.state(first),c.state(host)]);
  assert.equal(red.playback.messageId,id);assert.equal(red.playback.needsAck,true);
  assert.equal(blue.playback,null);
  assert.equal(JSON.stringify(blue).includes(id),false);
  const ack={type:'playbackAck',messageId:id,phaseId:red.phaseId,playerId:first.playerId};
  assert.equal((await c.action(host,ack)).body.error,'ACCESS');
  assert.equal((await c.action(first,{...ack,phaseId:'stale'})).body.error,'STALE_PHASE');
  assert.equal((await c.act(first,ack)).state.playback,null);
  // Re-instate the same test audience for an unresponsive listener, maintaining its
  // heartbeat while moving beyond the two-minute maximum playback wait.
  room.playbackGate=null;
  const secondLine=say();await store();
  for(let i=0;i<5;i++){
    t.mock.timers.tick(20_000);
    assert.equal((await c.state(first)).playback.messageId,secondLine);
  }
  t.mock.timers.tick(20_100);
  assert.equal((await c.state(first)).playback,null);
});

test('a saved pre-upgrade match restores its existing private seat and legacy phase',async t=>{
  const db=openLocalDatabase(':memory:');
  t.after(()=>db.close());
  const c=client((route,init)=>handleApi(new Request('https://example.test'+route,init),{DB:db}));
  const host=await c.create('Host');
  const seats=[host,...await Promise.all(['Two','Three','Four','Five'].map(name=>c.join(host.code,name)))];
  const row=await db.prepare('SELECT payload FROM avalon_rooms WHERE code=?').bind(host.code).first();
  const doc=JSON.parse(row.payload),r=doc.room;
  delete r.flowVersion;
  for (const p of r.players)delete p.seat;
  r.phase='propose';r.phaseId=crypto.randomUUID();r.leaderId=host.playerId;
  r.settings.voiceMode='free';
  r.roles=Object.fromEntries(seats.map((p,i)=>[p.playerId,['merlin','assassin','minion','loyal','loyal'][i]]));
  await db.prepare('UPDATE avalon_rooms SET payload=?,revision=revision+1 WHERE code=?')
    .bind(JSON.stringify(doc),host.code).run();
  const v=await c.state(seats[1]);
  assert.equal(v.private.role,'assassin');
  assert.deepEqual(v.private.known,[seats[2].playerId]);assert.equal(v.phase,'propose');
  assert.deepEqual(v.players.map(p=>p.seat),[1,2,3,4,5]);
  const result=await c.act(host,{type:'propose',team:seats.slice(0,2).map(x=>x.playerId),quest:1,phaseId:v.phaseId});
  assert.equal(result.state.phase,'vote');
});

test('concurrent HTTP chair claims yield one winner; consent is private, reproducible on reconnect and atomic', async t => {
  const {origin} = await serve(t);
  const c = http(origin);
  const host = await c.create('Host',{capacity:6});
  const [alice,bob,other] = await Promise.all(['Alice','Bob','Other'].map(name=>c.join(host.code,name)));
  const phaseId = host.state.phaseId;
  const claim = {type:'takeSeat',seat:6,occupant:null,phaseId};
  const claims = await Promise.all([c.action(alice,claim),c.action(bob,claim)]);
  assert.deepEqual(claims.map(r=>r.status).sort(),[200,409]);
  assert.equal(claims.find(r=>r.status===409).body.error,'SEAT_CHANGED');
  const before = await c.state(host);
  assert.equal(before.players.filter(p=>p.seat===6).length,1);
  assert.equal(new Set(before.players.map(p=>p.seat)).size,4);
  const aSeat = before.players.find(p=>p.id===alice.playerId).seat;
  const bSeat = before.players.find(p=>p.id===bob.playerId).seat;
  const command = {type:'requestSeatSwap',target:bob.playerId,seat:bSeat,phaseId};
  const [proposalA,proposalB] = await Promise.all([c.action(alice,command),c.action(alice,command)]);
  assert.deepEqual([proposalA,proposalB].map(r=>r.status).sort(),[200,409]);
  assert.equal([proposalA,proposalB].find(r=>r.status===409).body.error,'SEAT_PENDING');
  const p = (await c.state(alice)).private.seatRequest;
  const reconnect = await c.state({code:host.code,token:bob.token});
  assert.deepEqual(reconnect.private.seatRequest,p);
  assert.equal(JSON.stringify(await c.state(host)).includes(p.id),false);
  const respond = {type:'respondSeatRequest',id:p.id,accept:true,phaseId};
  assert.equal((await c.action(other,respond)).body.error,'SEAT_EXPIRED');
  assert.equal((await c.action(alice,respond)).body.error,'ACCESS');
  const requestId = crypto.randomUUID();
  const accepted = await Promise.all([c.action(bob,respond,requestId),c.action(bob,respond,requestId)]);
  assert.ok(accepted.every(packet=>packet.status===200));
  const after = await c.state(other);
  assert.equal(after.players.find(x=>x.id===alice.playerId).seat,bSeat);
  assert.equal(after.players.find(x=>x.id===bob.playerId).seat,aSeat);
  assert.equal(after.chat.length,before.chat.length);
  assert.equal((await c.state(alice)).private.seatRequest,null);
  assert.equal((await c.action(bob,respond)).body.error,'SEAT_EXPIRED');

  const retry = await c.act(alice,{...command,seat:aSeat});
  const raceId = retry.state.private.seatRequest.id;
  const [cancel,accept] = await Promise.all([
    c.action(alice,{type:'cancelSeatRequest',id:raceId,phaseId}),
    c.action(bob,{...respond,id:raceId}),
  ]);
  assert.deepEqual([cancel.status,accept.status].sort(),[200,409]);
  assert.equal([cancel,accept].find(r=>r.status===409).body.error,'SEAT_EXPIRED');
  const final = await c.state(host);
  assert.equal(final.players.find(x=>x.id===alice.playerId).seat,accept.status===200?aSeat:bSeat);
  assert.equal(final.players.find(x=>x.id===bob.playerId).seat,accept.status===200?bSeat:aSeat);
});

test('HTTP shuffle ballots bind to the roster, close at expiry, and do not disclose a pending pair after a deal', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {origin} = await serve(t);
  const c = http(origin);
  const host = await c.create('Host');
  const alice = await c.join(host.code,'Alice');
  const phaseId = host.state.phaseId;
  const shuffle = {type:'shuffleSeats',phaseId};
  const sh = (await c.act(host,shuffle)).state.private.seatRequest;
  const bob = await c.join(host.code,'Bob');
  const reply = (request,accept) => ({type:'respondSeatRequest',id:request.id,accept,phaseId});
  assert.equal((await c.state(alice)).private.seatRequest,null);
  assert.equal((await c.action(alice,reply(sh,true))).body.error,'SEAT_EXPIRED');

  const p = (await c.act(host,shuffle)).state.private.seatRequest;
  await c.act(alice,reply(p,true));
  const current = await c.state(bob);
  assert.deepEqual(current.private.seatRequest.accepted,[host.playerId,alice.playerId]);
  t.mock.timers.setTime(p.expiresAt);
  assert.equal((await c.state(bob)).private.seatRequest,null);
  assert.equal((await c.action(bob,reply(p,true))).body.error,'SEAT_EXPIRED');
  const soFar = state => state.players.map(p=>[p.id,p.seat]);
  assert.deepEqual(soFar(await c.state(host)),soFar(current));

  await c.act(host,{type:'fillBots'});
  const initial = await c.state(host);
  const aSeat = initial.players.find(p=>p.id===alice.playerId).seat;
  const swap = (await c.act(bob,{type:'requestSeatSwap',target:alice.playerId,seat:aSeat,phaseId})).state.private.seatRequest;
  for (const seat of [host,alice,bob]) await c.act(seat,{type:'ready',ready:true});
  await c.act(host,{type:'start',phaseId});
  assert.equal((await c.action(alice,reply(swap,true))).body.error,'WRONG_PHASE');
  assert.deepEqual(soFar(await c.state(host)),soFar(initial));
  for (const seat of [host,alice,bob]) assert.equal((await c.state(seat)).private.seatRequest,null);
});

test('subscribers see every draft edit, including empty teams, the locked ballot and recorded replacements', {timeout:10000}, async t=>{
  const {origin}=await serve(t),c=http(origin);
  const host=await c.create('Captain',{voiceMode:'free',revealSeconds:2});
  const seats=[host,...await Promise.all(['North','South','West','East'].map(name=>c.join(host.code,name)))];
  await startGame(c,seats);
  const initial=await c.state(host),leader=byId(seats,initial.leaderId);
  const viewers=seats.filter(p=>p!==leader).slice(0,2), peers=[];
  t.after(()=>peers.forEach(ws=>ws.terminate()));
  let serial=1;
  function receive(ws,accept) {
    return new Promise(resolve=>{
      const onMessage=raw=>{const msg=JSON.parse(raw);
        if (!accept(msg)) return;
        ws.off('message',onMessage);resolve(msg);
      };
      ws.on('message',onMessage);
    });
  }
  for(const viewer of viewers) {
    const ws=new WebSocket(origin.replace('http:','ws:')+'/api/rooms/'+host.code+'/events');
    peers.push(ws);await once(ws,'open');
    const res=receive(ws,m=>m.id===serial);
    ws.send(JSON.stringify({op:'open',id:serial,token:viewer.token}));
    assert.equal((await res).result.state.me,viewer.playerId); serial++;
  }
  async function observed(type,team,prior) {
    const notifications=peers.map(ws=>receive(ws,m=>m.changed));
    const result=await c.act(leader,{type,team,quest:1,phaseId:prior.phaseId,teamRevision:prior.teamRevision});
    for(const note of await Promise.all(notifications)) assert.equal(note.changed,result.revision);
    const states=await Promise.all(peers.map(ws=>{
      const id=serial++,response=receive(ws,m=>m.id===id);
      ws.send(JSON.stringify({op:'state',id}));return response;
    }));
    for (const [index,{result:copy}] of states.entries()) {
      assert.equal(copy.state.me,viewers[index].playerId);
      assert.deepEqual(copy.state.team,team);
      for (const field of ['teamRevision','initialTeam','finalTeam','teamChanges','phase','phaseId'])
        assert.deepEqual(copy.state[field],result.state[field]);
      assert.equal(copy.state.revealed,null);
    }
    return result.state;
  }
  const [a,b,d]=initial.players.map(p=>p.id);
  let view=await observed('draft',[a,b],initial);
  view=await observed('draft',[],view);
  const outOfDate=await c.action(leader,{type:'draft',quest:1,team:[a,b],phaseId:initial.phaseId,teamRevision:initial.teamRevision});
  assert.equal(outOfDate.body.error,'STALE_PHASE');
  view=await observed('initialTeam',[a,b],view);
  assert.deepEqual(view.initialTeam,[a,b]);assert.deepEqual(view.finalTeam,[]);
  view=await observed('draft',[d],view);
  view=await observed('draft',[b,d],view);
  assert.deepEqual(view.teamChanges,{removed:[a],added:[d]});
  view=await observed('finalTeam',[b,d],view);
  assert.deepEqual(view.finalTeam,[b,d]);
  assert.equal(view.phase,'vote');
  assert.equal((await c.action(leader,{type:'draft',quest:1,team:[],phaseId:view.phaseId})).body.error,'WRONG_PHASE');
  for(const seat of seats) await c.act(seat,{type:'vote',phaseId:view.phaseId,approve:false});
  const verdict=await c.state(viewers[0]);
  assert.equal(verdict.history.length,1);
  assert.deepEqual(verdict.reveal.initialTeam,[a,b]);
  assert.deepEqual(verdict.reveal.finalTeam,[b,d]);
  assert.deepEqual(verdict.history[0].teamChanges,{added:[d],removed:[a]});
  for (const ws of peers) ws.terminate();
});


test('HTTP moderation revokes the seat and voice session, enforces room-scoped bans and transfers on consent', async t=>{
  const {origin}=await serve(t);
  const c=http(origin);
  const a=await c.create('A');
  const identity='ab'.repeat(32);
  const join=(code,name)=>c.request('/'+code+'/join',null,{name,identity});
  const b=await c.ok(join(a.code,'B')), d=await c.join(a.code,'D');
  const voice=(seat,client,epoch,extra={})=>c.request('/'+seat.code+'/voice',seat.token,{clientId:client,epoch,...extra});
  const clientA=crypto.randomUUID(), clientB=crypto.randomUUID(), phaseId=a.state.phaseId, epoch=a.state.voice.epoch;
  await c.ok(voice(a,clientA,epoch,{join:true}));
  await c.ok(voice(b,clientB,epoch,{join:true}));
  assert.deepEqual((await c.ok(voice(a,clientA,epoch))).peers.map(p=>p.id),[b.playerId]);
  assert.equal((await c.action(d,{type:'kick',target:b.playerId,phaseId})).body.error,'HOST_ONLY');
  const removed=(await c.act(a,{type:'kick',target:b.playerId,ban:true,phaseId})).state;
  assert.ok(removed.players.every(p=>p.id!==b.playerId));
  assert.equal((await c.get(b)).body.error,'REMOVED');
  assert.equal((await c.action(b,{type:'ready',ready:true})).body.error,'REMOVED');
  assert.equal((await voice(b,clientB,epoch)).status,403);
  assert.deepEqual((await c.ok(voice(a,clientA,epoch))).peers,[]);
  assert.equal((await join(a.code,'Different name')).body.error,'ROOM_BANNED');
  assert.equal((await c.request('/'+a.code+'/join',null,{name:'No identity'})).body.error,'IDENTITY_REQUIRED');
  const other=await c.create('Second room');
  await c.ok(join(other.code,'Different name'));
  const ban=removed.private.bans[0];
  assert.equal((await c.state(d)).private.bans,undefined);
  assert.equal((await c.action(d,{type:'unban',target:ban.id})).body.error,'HOST_ONLY');
  const proposed=(await c.act(a,{type:'requestHostTransfer',target:d.playerId,phaseId})).state;
  const invite=(await c.state(d)).private.hostTransfer;
  assert.equal(proposed.hostId,a.playerId);
  assert.equal(invite.from,a.playerId);
  assert.equal((await c.action(a,{type:'respondHostTransfer',accept:true,id:invite.id,phaseId})).body.error,'ACCESS');
  const transferred=(await c.act(d,{type:'respondHostTransfer',accept:true,id:invite.id,phaseId})).state;
  assert.equal(transferred.hostId,d.playerId);
  assert.deepEqual(transferred.players.map(p=>[p.id,p.seat]),removed.players.map(p=>[p.id,p.seat]));
  assert.equal((await c.action(a,{type:'unban',target:ban.id})).body.error,'HOST_ONLY');
  await c.act(d,{type:'unban',target:ban.id});
  const returned=await c.ok(join(a.code,'Returned'));
  assert.notEqual(returned.token,b.token);
  assert.equal(returned.state.players.find(p=>p.id===returned.playerId).seat,b.state.players.find(p=>p.id===b.playerId).seat);
});

test('closing a room fences its credentials, deletes its voice rows and allows safe six-digit code reuse', async t=>{
  const db=openLocalDatabase(':memory:');t.after(()=>db.close());
  const env={DB:db};
  const c=client((route,init)=>handleApi(new Request('https://avalon.test'+route,init),env));
  const random=crypto.getRandomValues.bind(crypto);
  // Reuse only the six-digit display code; credentials, player IDs and room generations remain distinct.
  t.mock.method(crypto,'getRandomValues',buf=>{
    if(buf instanceof Uint32Array && buf.length===1){buf[0]=987654;return buf;}
    return random(buf);
  });
  const first=await c.create('Host before close'), guest=await c.join(first.code,'Friend');
  const oldEpoch=first.state.voice.epoch;
  const v=(seat,clientId,extra)=>c.request('/'+seat.code+'/voice',seat.token,{clientId,epoch:oldEpoch,...extra});
  const device=crypto.randomUUID(), peer=crypto.randomUUID();
  await c.ok(v(first,device,{join:true}));
  await c.ok(v(guest,peer,{join:true}));
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM avalon_voice_members WHERE room=?').bind(first.code).first()).n,2);
  assert.equal((await c.action(guest,{type:'closeRoom',phaseId:first.state.phaseId})).body.error,'HOST_ONLY');
  await c.act(first,{type:'closeRoom',phaseId:first.state.phaseId});
  assert.equal((await c.get(guest)).body.error,'ROOM_NOT_FOUND');
  assert.equal((await v(first,device,{})).body.error,'ROOM_NOT_FOUND');
  assert.equal((await c.request('/'+first.code+'/join',null,{name:'Late'})).body.error,'ROOM_NOT_FOUND');
  await sweepLifecycle(db,env,{code:first.code});
  for (const [table,col] of [['avalon_rooms','code'],['avalon_voice_members','room'],['avalon_voice_signals','room']]) {
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM '+table+' WHERE '+col+'=?').bind(first.code).first()).n,0);
  }
  const second=await c.create('Host after code reuse');
  assert.equal(second.code,first.code);assert.notEqual(second.playerId,first.playerId);
  assert.notEqual(second.state.phaseId,first.state.phaseId);
  assert.equal((await c.get(first)).body.error,'ACCESS');
  assert.equal((await c.action(guest,{type:'ready',ready:true})).body.error,'ACCESS');
  assert.equal((await v(first,device,{join:true})).status,403);
  assert.deepEqual((await c.state(second)).players.map(p=>p.id),[second.playerId]);
});

test('during a game the API requires a separate end-game action before closing and revokes a removed human with an AI seat',async t=>{
  const {origin}=await serve(t);
  const c=http(origin), a=await c.create('Host',{takeover:true});
  const seats=[a];
  for(let i=1;i<5;i++) seats.push(await c.join(a.code,'P'+i));
  await startGame(c,seats);
  const before=await c.state(a), b=seats[1];
  assert.equal((await c.action(a,{type:'closeRoom',phaseId:before.phaseId})).body.error,'WRONG_PHASE');
  const after=(await c.act(a,{type:'kick',target:b.playerId,phaseId:before.phaseId})).state;
  assert.equal(after.phaseId,before.phaseId);
  assert.equal(after.players.length,5);assert.equal(after.leaderId,before.leaderId);
  assert.ok(after.players.find(p=>p.id===b.playerId).botControlled);
  assert.equal((await c.get(b)).body.error,'REMOVED');
  const oldVoice=await c.request('/'+b.code+'/voice',b.token,{clientId:crypto.randomUUID(),epoch:before.voice.epoch,join:true});
  assert.equal(oldVoice.status,403);
  const ended=(await c.act(a,{type:'endGame',phaseId:after.phaseId})).state;
  assert.equal(ended.phase,'ended');assert.equal(ended.ending,'hostEnded');assert.equal(ended.winner,null);
  await c.act(a,{type:'closeRoom',phaseId:ended.phaseId});
  assert.equal((await c.get(seats[2])).body.error,'ROOM_NOT_FOUND');
});
