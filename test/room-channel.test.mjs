import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {createLocalServer} from '../server/local.mjs';

test('a seat subscribes to its own room, receives change notices and loses access on removal', {timeout:12000}, async t=>{
  const app=createLocalServer({databasePath:':memory:'});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  const origin='http://127.0.0.1:'+app.address().port;
  const sockets=[];
  t.after(async()=>{
    for(const socket of sockets)socket.terminate();
    const done=once(app,'close');app.close();app.closeAllConnections();await done;
  });
  async function post(path,body,token) {
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const r=await fetch(origin+'/api/rooms'+path,{method:'POST',headers,body:JSON.stringify(body)});
    assert.ok(r.ok);return r.json();
  }
  async function open(code,token) {
    const ws=new WebSocket(origin.replace('http:','ws:')+'/api/rooms/'+code+'/events');
    sockets.push(ws);await once(ws,'open');
    const first=once(ws,'message');
    ws.send(JSON.stringify({id:1,op:'open',token}));
    return {ws,first:JSON.parse((await first)[0])};
  }
  const host=await post('',{name:'Host'}),foreign=await post('',{name:'Elsewhere'});
  const path='/'+host.code;
  const {ws,first}=await open(host.code,host.token);
  assert.equal(first.result.playerId,host.playerId);
  assert.equal(first.result.state.me,host.playerId);
  const denied=await open(host.code,foreign.token);
  assert.equal(denied.first.error,'ACCESS');
  const change=once(ws,'message');
  const guest=await post(path+'/join',{name:'Guest'});
  assert.deepEqual(JSON.parse((await change)[0]),{changed:guest.revision});
  const read=once(ws,'message');
  ws.send(JSON.stringify({id:2,op:'state'}));
  assert.equal(JSON.parse((await read)[0]).result.state.players.length,2);
  const invited=await open(host.code,guest.token);
  const left=once(invited.ws,'close');
  await post(path+'/action',{requestId:crypto.randomUUID(),action:{type:'leave'}},guest.token);
  assert.equal((await left)[0],1008);
  const second=await post(path+'/join',{name:'Second guest'});
  const removed=await open(host.code,second.token);
  const kicked=once(removed.ws,'close');
  await post(path+'/action',{requestId:crypto.randomUUID(),action:{type:'kick',target:second.playerId,phaseId:first.result.state.phaseId}},host.token);
  const [kickCode,kickReason]=await kicked;
  assert.equal(kickCode,1008);assert.equal(kickReason.toString(),'REMOVED');
  assert.equal((await open(host.code,second.token)).first.error,'REMOVED');
  const closed=once(ws,'close');
  await post(path+'/action',{requestId:crypto.randomUUID(),action:{type:'closeRoom',phaseId:first.result.state.phaseId}},host.token);
  const [closeCode,closeReason]=await closed;
  assert.equal(closeCode,1008);assert.equal(closeReason.toString(),'ROOM_NOT_FOUND');
  assert.equal((await open(host.code,host.token)).first.error,'ROOM_NOT_FOUND');
});
