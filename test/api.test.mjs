import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLocalServer, openLocalDatabase } from '../server/local.mjs';
import { handleApi } from '../server/api.mjs';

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

test('five independent HTTP sessions play a complete match, with sealed ballots and reconnects', async t => {
  const { origin } = await serve(t);
  const c = http(origin);
  const host = await c.create('房主');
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
  await c.act(seats[1], {type:'chat', text:'Hello, 圆桌!'});
  assert.equal((await c.state(host)).players.find(p => p.id === host.playerId).online, true);

  for (let k = 0; k < 3; k++) {
    const proposal = await c.state(host);
    const leader = byId(seats, proposal.leaderId);
    const other = seats.find(s => s.playerId !== leader.playerId);
    const team = seats.slice(0,proposal.questSizes[k]).map(s => s.playerId);
    const nomination = {type:'propose',quest:k+1,team,phaseId:proposal.phaseId};
    assert.equal((await c.action(other, nomination)).body.error, 'NOT_LEADER');
    let view = (await c.act(leader, nomination)).state;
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
    assert.equal(view.phase,'mission');
    assert.equal(Object.keys(view.history.at(-1).votes).length,5);
    const card = {type:'mission',success:true,phaseId:view.phaseId};
    assert.equal((await c.action(seats.at(-1),card)).body.error,'NOT_MEMBER_OF_TEAM');
    await Promise.all(team.map(id=>c.act(byId(seats,id),card)));
    view = await c.state(other);
    const result = view.results.at(-1);
    assert.equal(result.successCount,team.length);
    assert.deepEqual(Object.keys(result).sort(),['failCount','leaderId','quest','success','successCount','team'].sort());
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
  assert.equal((await c.get(joined)).body.error,'ACCESS');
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

test('racing ten simultaneous commands retry stale updates against real SQLite', async t => {
  const db = openLocalDatabase(':memory:');
  t.after(()=>db.close());
  let conflicts = 0;
  const delayed = {
    prepare(sql) { return { bind(...args) {
      const statement = db.prepare(sql).bind(...args);
      return {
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
  const vote = (await c.act(leader,{type:'propose',quest:1,team,phaseId:proposed.phaseId})).state;
  const ballot = {type:'vote',approve:true,phaseId:vote.phaseId};
  const retries = crypto.randomUUID();
  await Promise.all([...seats.map(s=>c.act(s,ballot,s===host ? retries : undefined)),c.act(host,ballot,retries)]);
  const finished = await c.state(host);
  assert.equal(finished.phase,'mission');
  assert.equal(finished.history.length,1);
  assert.equal(Object.keys(finished.history[0].votes).length,10);
  assert.ok(conflicts>0);
});
