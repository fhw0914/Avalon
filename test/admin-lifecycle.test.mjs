import test from 'node:test';
import assert from 'node:assert/strict';
import {handleApi} from '../server/api.mjs';
import {openLocalDatabase} from '../server/local.mjs';

const owner='local-owner-admin-test-only-value-with-32-characters';
const resources='/api/admin/resources';
const rooms='/api/admin/rooms';
const time=Date.UTC(2026,10,30,7);

function fixture(t){
  t.mock.timers.enable({apis:['Date'],now:time});
  const db=openLocalDatabase(':memory:');
  t.after(()=>db.close());
  const env={DB:db,OWNER_ADMIN_TOKEN:owner};
  async function call(path,method='GET',body,token=owner){
    const options={method,headers:{'Content-Type':'application/json'}};
    if(token)options.headers.Authorization='Bearer '+token;
    if(body)options.body=JSON.stringify(body);
    const result=await handleApi(new Request('https://game.test'+path,options),env);
    return {status:result.status,...await result.json()};
  }
  const create=name=>call('/api/rooms','POST',{name,settings:{botCount:4}},null);
  return {db,call,create};
}

test('room management is owner-only, reports public metadata and fences closure by generation',async t=>{
  const {call,create}=fixture(t);
  const host=await create('Hidden host');
  const dashboard=await call(resources);
  assert.equal(dashboard.lifecycle.total,1);
  const room=dashboard.lifecycle.rooms[0];
  assert.equal(room.code,host.code);
  assert.equal(room.createdAt,time);
  assert.equal(room.lastActivityAt,time);
  assert.ok(room.expiresAt>time);
  assert.equal(dashboard.lifecycle.lobby,1);
  for(const privateField of ['Hidden host',host.token,host.playerId,'"sessions"','"role"']){
    assert.ok(!JSON.stringify(dashboard.lifecycle).includes(privateField));
  }
  const command={action:'close',code:host.code,generation:room.generation};
  for(const token of [host.token,null]){
    assert.equal((await call(rooms,'POST',command,token)).error,'ACCESS');
    assert.equal((await call(resources,'GET',undefined,token)).error,'ACCESS');
  }
  assert.equal((await call(rooms,'POST',{...command,generation:crypto.randomUUID()})).error,'ROOM_NOT_FOUND');
  assert.equal((await call(rooms,'POST',{action:'sweep',code:host.code})).error,'BAD_INPUT');
  assert.equal((await call(resources,'PATCH',{pauseOnline:true})).stage,'stopped');
  const result=await call(rooms,'POST',command);
  assert.deepEqual(result,{status:200,closed:1,reclaimed:1,pending:0});
  const after=await call(resources);
  assert.equal(after.lifecycle.total,0);
  assert.equal(after.lifecycle.reclaimedToday,0);
  assert.equal((await call(rooms,'POST',command)).error,'ROOM_NOT_FOUND');
  await call(resources,'PATCH',{pauseOnline:false});
  assert.equal((await call('/api/rooms/'+host.code+'/state','GET',undefined,host.token)).error,'ROOM_NOT_FOUND');
});

test('lifecycle settings only affect future room timers and stored capacity is enforced for all new rooms',async t=>{
  const {call,create}=fixture(t);
  const first=await create('First');
  assert.equal(first.state.lifecycle.hardAt,time+720*60_000);
  const updated=await call(resources,'PATCH',{lifecycle:{maxMinutes:8,maxStoredRooms:2}});
  assert.equal(updated.policy.lifecycle.maxMinutes,8);
  assert.equal(updated.policy.lifecycle.idleMinutes,30);
  assert.equal((await call(resources,'PATCH',{lifecycle:{gameIdleMinutes:2}})).error,'BAD_INPUT');
  assert.equal((await call(resources,'PATCH',{lifecycle:{maxStoredRooms:129}})).error,'BAD_INPUT');
  assert.equal((await call(resources,'PATCH',{lifecycle:{free:true}})).error,'BAD_INPUT');
  assert.equal((await call('/api/rooms/'+first.code+'/state','GET',undefined,first.token)).state.lifecycle.hardAt,time+720*60_000);
  const results=await Promise.all([create('Second'),create('Third')]);
  assert.equal(results.filter(r=>r.status===201).length,1);
  assert.equal(results.find(r=>r.status===201).state.lifecycle.hardAt,time+8*60_000);
  assert.equal(results.find(r=>r.status!==201).error,'QUOTA_ROOMS');
});

test('manual sweeps are metered, bounded, ignore live rooms and recover the expired backlog idempotently',async t=>{
  const {call,db,create}=fixture(t);
  await call(resources,'PATCH',{lifecycle:{emptyMinutes:1}});
  for(let i=0;i<3;i++)assert.equal((await create('Host'+i)).status,201);
  await call(resources,'PATCH',{lifecycle:{emptyMinutes:10}});
  const live=await create('Playing');
  t.mock.timers.tick(95_001);
  const sweep=()=>call(rooms,'POST',{action:'sweep'});
  const batches=await Promise.all([sweep(),sweep()]);
  assert.ok(batches.every(x=>x.status===200&&x.reclaimed<=2));
  await sweep();
  const report=await call(resources);
  assert.equal(report.lifecycle.total,1);
  assert.equal(report.lifecycle.reclaimedToday,3);
  assert.equal(report.lifecycle.rooms[0].code,live.code);
  assert.deepEqual(await sweep(),{status:200,closed:0,reclaimed:0,pending:0});
  t.mock.timers.tick(10*60_000);
  await db.prepare('UPDATE avalon_quota SET write_rows=60000 WHERE id=1').bind().run();
  assert.equal((await sweep()).error,'QUOTA_STOPPED');
  const leftover=await db.prepare('SELECT closed_at FROM avalon_rooms WHERE code=?').bind(live.code).first();
  assert.equal(leftover.closed_at,null);
});
