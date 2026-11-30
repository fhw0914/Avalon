import test from 'node:test';
import assert from 'node:assert/strict';
import {handleApi} from '../server/api.mjs';
import {openLocalDatabase} from '../server/local.mjs';
import {DEFAULT_LIFECYCLE} from '../server/lifecycle-policy.mjs';
import {readLifecycleRoom} from '../server/lifecycle.mjs';

const T=Date.UTC(2026,10,30,5),M=60_000;
async function roomApi(t,lifecycle={}){
  t.mock.timers.enable({apis:['Date'],now:T});
  const db=openLocalDatabase(':memory:');t.after(()=>db.close());
  const env={DB:db};
  await db.prepare("UPDATE avalon_quota SET policy=json_set(policy,'$.lifecycle',json(?)) WHERE id=1")
    .bind(JSON.stringify({...DEFAULT_LIFECYCLE,...lifecycle})).run();
  async function send(path,body,token){
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const request=new Request('https://game.test/api/rooms'+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
    const result=await handleApi(request,env);
    return {status:result.status,...await result.json()};
  }
  const host=await send('',{name:'Host'});assert.equal(host.status,201,JSON.stringify(host));
  const state=()=>send('/'+host.code+'/state',null,host.token);
  const act=(action,requestId=crypto.randomUUID())=>send('/'+host.code+'/action',{action,requestId},host.token);
  const clientId=crypto.randomUUID();
  const voice=(extra={})=>send('/'+host.code+'/voice',{clientId,epoch:host.state.voice.epoch,signals:[],...extra},host.token);
  return {db,env,send,state,act,voice,host};
}

test('public state projects five- and one-minute idle warnings, heartbeat and duplicate ready leave the deadline intact, and a human can renew',async t=>{
  const {state,act,host}=await roomApi(t,{idleMinutes:8,gameIdleMinutes:12,lobbyMaxMinutes:25,maxMinutes:35});
  const keep={type:'keepRoom',phaseId:host.state.phaseId};
  assert.equal(host.state.lifecycle.expiresAt,T+8*M);
  assert.equal((await act(keep)).error,'WRONG_PHASE');
  t.mock.timers.tick(3*M);
  const early=(await state()).state.lifecycle;
  assert.equal(early.lastActivityAt,T);assert.equal(early.expiresAt-Date.now(),5*M);assert.ok(early.canExtend);
  assert.equal((await act({type:'ready',ready:false})).state.lifecycle.lastActivityAt,T);
  t.mock.timers.tick(4*M);
  const late=(await state()).state.lifecycle;
  assert.equal(late.expiresAt-Date.now(),M);assert.ok(late.canExtend);
  const renewed=(await act(keep)).state.lifecycle;
  assert.equal(renewed.lastActivityAt,Date.now());assert.equal(renewed.expiresAt,T+15*M);
  assert.equal(renewed.canExtend,false);
  t.mock.timers.tick(8*M);
  assert.equal((await state()).error,'ROOM_NOT_FOUND');
});

test('quota denial blocks keepRoom before the idle timestamp is extended',async t=>{
  const {state,act,host,db}=await roomApi(t,{idleMinutes:8});
  t.mock.timers.tick(3*M);assert.ok((await state()).state.lifecycle.canExtend);
  await db.prepare('UPDATE avalon_quota SET write_rows=58000 WHERE id=1').bind().run();
  const rejected=await act({type:'keepRoom',phaseId:host.state.phaseId});
  assert.match(rejected.error,/^QUOTA_/);
  assert.equal((await readLifecycleRoom(db,host.code)).activity_at,T);
});

test('an expired room rejects every seat, new joins, and voice requests even when another sweep was just completed',async t=>{
  const {db,send,state,voice,host}=await roomApi(t,{emptyMinutes:2});
  await voice({join:true});
  t.mock.timers.tick(35_000+2*M);
  assert.equal((await state()).error,'ROOM_NOT_FOUND');
  assert.equal((await send('/'+host.code+'/join',{name:'Late'})).error,'ROOM_NOT_FOUND');
  assert.equal((await voice({speaking:true})).error,'ROOM_NOT_FOUND');
  // The five-minute courtesy sweep is coalesced; no endpoint can use the
  // underlying row in the interim, including an old browser with a valid token.
  t.mock.timers.tick(3*M);
  assert.equal((await state()).error,'ROOM_NOT_FOUND');
  assert.equal(await readLifecycleRoom(db,host.code),null);
});

test('authenticated speech can extend a deadline in allowed phases, while passive signaling and revoked grants cannot',async t=>{
  const {db,voice,host}=await roomApi(t);
  assert.equal((await voice({join:true})).status,200);
  t.mock.timers.tick(M);
  assert.equal((await voice()).status,200);
  assert.equal((await readLifecycleRoom(db,host.code)).activity_at,T);
  const speech=await voice({speaking:true});assert.equal(speech.status,200,JSON.stringify(speech));
  const preserved=await readLifecycleRoom(db,host.code);
  assert.equal(preserved.activity_at,T+M);
  assert.equal(preserved.human_until,T+M+35000);
  assert.equal(preserved.updated_at,T+M);
  const next=T+M+1000;t.mock.timers.tick(1000);
  assert.equal((await voice({speaking:true})).status,200);
  assert.equal((await readLifecycleRoom(db,host.code)).activity_at,T+M);
  const payload=JSON.parse(preserved.payload);
  Object.assign(payload.room,{phase:'vote',phaseId:crypto.randomUUID(),phaseSince:next});
  await db.prepare('UPDATE avalon_rooms SET payload=?,revision=revision+1 WHERE code=?').bind(JSON.stringify(payload),host.code).run();
  t.mock.timers.tick(M);
  assert.equal((await voice({speaking:true})).error,'STALE_PHASE');
  assert.equal((await readLifecycleRoom(db,host.code)).activity_at,T+M);
});
