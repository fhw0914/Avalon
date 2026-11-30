import test from 'node:test';
import assert from 'node:assert/strict';
import {openLocalDatabase} from '../server/local.mjs';
import {newLifecycle,nextLifecycle,readLifecycleRoom,insertLifecycleRoom,updateLifecycleRoom,roomLifecycleView,
  markRoomClosed,sweepLifecycle,maybeSweepLifecycle,lifecycleReport} from '../server/lifecycle.mjs';
import {validatedLifecycle} from '../server/lifecycle-policy.mjs';

const T=Date.UTC(2026,10,30,5),M=60_000;
const makeRoom=(phase='lobby')=>({phase,players:[{id:'human',lastSeenAt:T},{id:'bot',isBot:true,lastSeenAt:T}]});
const pack=room=>JSON.stringify({room,sessions:{token:{id:'human'}}});
async function fixture(t,settings={}){
  const db=openLocalDatabase(':memory:');t.after(()=>db.close());
  const env={DB:db,...settings};const room=makeRoom(),code='123456';
  const create=async(code,now,policy={})=>{
    const life=newLifecycle(room,now,policy);
    const result=await insertLifecycleRoom(db,{code,payload:pack(room),updatedAt:now,life});
    assert.equal(result.meta.changes,1);
    return readLifecycleRoom(db,code);
  };
  return {db,env,room,code,create,row:await create(code,T)};
}
async function persist(db,row,room,now,active=false){
  const life=nextLifecycle(row,room,now,{active});
  return updateLifecycleRoom(db,row,{life,now,payload:pack(room),updatedAt:now});
}

test('empty lease, genuine human activity, heartbeats, AI ticks and the hard deadline follow distinct clocks',()=>{
  const room=makeRoom();let now=T,life=newLifecycle(room,T);
  assert.equal(life.expiresAt,T+35_000+10*M);
  assert.equal(life.visibleDeadline,T+30*M);
  room.players.at(-1).lastSeenAt=T+20*M;
  life=nextLifecycle({life},room,T+4*M);
  assert.equal(life.humanUntil,T+35_000);
  for(let i=1;i<=29;i++){
    now=T+i*M;room.players[0].lastSeenAt=now;
    life=nextLifecycle({life},room,now);
  }
  assert.equal(life.activityAt,T);
  const warning=roomLifecycleView(life,T+25*M);
  assert.equal(warning.expiresAt,T+30*M);assert.equal(warning.reason,'idle');assert.equal(warning.canExtend,true);
  assert.equal(roomLifecycleView(life,T+29*M).canExtend,true);
  now=T+29*M;life=nextLifecycle({life},room,now,{active:true});
  assert.equal(life.activityAt,now);assert.equal(life.visibleDeadline,now+30*M);
  room.phase='vote';now+=M;room.players[0].lastSeenAt=now;
  life=nextLifecycle({life},room,now,{active:true});
  assert.equal(life.idleAt,now+30*M);assert.equal(life.idleCloseAt,now+60*M);
  const afterDiscussion=now+29*M;
  room.players[0].lastSeenAt=afterDiscussion;
  life=nextLifecycle({life},room,afterDiscussion,{active:true}); // legitimate voice activity
  assert.equal(life.idleCloseAt,afterDiscussion+60*M);
  for(let i=60;i<720;i++){
    const at=T+i*M;room.players[0].lastSeenAt=at;life=nextLifecycle({life},room,at,{active:true});
  }
  assert.equal(life.visibleDeadline,T+720*M);
  assert.equal(roomLifecycleView(life,T+719*M).reason,'max-age');
  assert.equal(roomLifecycleView(life,T+719*M).canExtend,false);
});

test('the lobby has a two-hour limit, completed games get thirty minutes and voluntary departure starts the empty period',()=>{
  const room=makeRoom(),initial=newLifecycle(room,T);
  const recently=T+118*M;room.players[0].lastSeenAt=recently;
  const lobby=nextLifecycle({life:initial},room,recently,{active:true});
  assert.equal(lobby.visibleDeadline,T+120*M);assert.equal(lobby.visibleReason,'lobby-age');
  room.phase='ended';
  const ending=nextLifecycle({life:lobby},room,recently+M);
  assert.equal(ending.visibleDeadline,recently+31*M);
  room.phase='lobby';const again=nextLifecycle({life:ending},room,recently+2*M,{active:true});
  assert.equal(again.visibleReason,'idle');
  room.players[0].accessRevoked=true;
  const empty=nextLifecycle({life:lobby},room,recently+1000);
  assert.equal(empty.humanUntil,recently+1000);
  const game={...room,phase:'discussion'};
  assert.equal(nextLifecycle({life:empty},game,recently+5000).humanUntil,empty.humanUntil);
});

test('expiration is fenced by generation and revision, and cannot be refreshed even without physical cleanup',async t=>{
  const {db,room,code,row}=await fixture(t);
  const expire=row.life.expiresAt;
  room.players[0].lastSeenAt=expire;
  assert.equal((await persist(db,row,room,expire,true)).meta.changes,0);
  assert.equal(await markRoomClosed(db,row,expire-1,true),false);
  assert.equal(await markRoomClosed(db,row,expire,true),true);
  const tomb=await readLifecycleRoom(db,code);
  assert.equal(tomb.life.closedAt,expire);assert.equal(tomb.expiry_reason,'empty');
  assert.deepEqual(JSON.parse(tomb.payload),{room:{players:[]},sessions:{}});
  assert.equal((await persist(db,row,room,expire+1,true)).meta.changes,0);
  assert.equal(await markRoomClosed(db,row,expire+1,true),false);
});

test('concurrent expiry checks, CAS renewal and manual or stale closure cannot corrupt active rooms',async t=>{
  const {db,env,room,code,row,create}=await fixture(t);
  const now=row.life.expiresAt-1;room.players[0].lastSeenAt=now;
  assert.equal((await persist(db,row,room,now,true)).meta.changes,1);
  assert.equal(await markRoomClosed(db,row,now+1,true),false);
  const newer=await readLifecycleRoom(db,code);
  assert.equal((await sweepLifecycle(db,env,{now:now+100})).closed,0);
  assert.equal(await markRoomClosed(db,newer,now+200,false),true);
  const totals=await Promise.all([sweepLifecycle(db,env,{now:now+300}),sweepLifecycle(db,env,{now:now+300})]);
  assert.equal(totals.reduce((n,r)=>n+r.reclaimed,0),1);
  assert.equal(await readLifecycleRoom(db,code),null);
  const recycled=await create(code,now+400);
  assert.notEqual(recycled.generation,row.generation);
  assert.equal((await persist(db,row,room,now+500,true)).meta.changes,0);
  assert.equal(await markRoomClosed(db,row,now+500,false),false);
  assert.equal((await lifecycleReport(db,now+500)).reclaimedToday,0);
});

test('bounded budgeted batches remove membership and signal rows before physically reclaiming a room',async t=>{
  const {db,env,code,row}=await fixture(t),edge=row.life.expiresAt;
  await db.prepare('INSERT INTO avalon_voice_members(room,player,client,epoch,seen) VALUES(?,?,?,?,?)').bind(code,'human','client','test',T).run();
  const q=db.prepare("INSERT INTO avalon_voice_signals(room,epoch,source,source_client,target,target_client,nonce,kind,data,expires) VALUES(?,'e','p','c','q','d',?,'ice','{}',?)");
  for(let i=0;i<73;i++)await q.bind(code,String(i),edge+M).run();
  const first=await sweepLifecycle(db,env,{now:edge,code});
  assert.deepEqual(first,{closed:1,reclaimed:0,pending:1});
  assert.equal((await db.prepare('SELECT count(*) AS n FROM avalon_voice_signals').bind().first()).n,9);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM avalon_voice_members').bind().first()).n,0);
  assert.equal((await lifecycleReport(db,edge)).reclaimedToday,1);
  const second=await sweepLifecycle(db,env,{now:edge+1,code});
  assert.equal(second.reclaimed,1);
  assert.equal(await readLifecycleRoom(db,code),null);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM avalon_voice_signals').bind().first()).n,0);
  assert.equal((await lifecycleReport(db,edge+1)).reclaimedToday,1);
});

test('background traffic coalesces the indexed sweep and an exhausted budget defers physical removal',async t=>{
  const {db,room,env,row}=await fixture(t);
  const reads=async()=>(await db.prepare('SELECT read_rows AS n FROM avalon_quota').bind().first()).n;
  await maybeSweepLifecycle(db,env,T);
  const before=await reads();await Promise.all(Array.from({length:8},()=>maybeSweepLifecycle(db,env,T+M)));
  assert.equal(await reads(),before);
  const edge=row.life.expiresAt;
  const restricted={DB:db,QUOTA_LIMITS:{workerRequests:1,readRows:24,writeRows:1}};
  await assert.rejects(sweepLifecycle(db,restricted,{now:edge}),{code:'QUOTA_STOPPED'});
  room.players[0].lastSeenAt=edge;
  assert.equal((await persist(db,row,room,edge,true)).meta.changes,0);
  // A fresh UTC admission window is eventually available.
  const next=edge+86_400_000;
  assert.equal((await sweepLifecycle(db,env,{now:next})).reclaimed,1);
  assert.equal((await lifecycleReport(db,next)).reclaimedToday,1);
});

test('configured deadlines apply to newly created rooms and stable admin metadata never includes private game state',async t=>{
  const {db,create,row}=await fixture(t);
  const policy=validatedLifecycle(null,{emptyMinutes:3,idleMinutes:8,gameIdleMinutes:12,maxMinutes:120});
  assert.throws(()=>validatedLifecycle(policy,{emptyMinutes:0}),{code:'BAD_INPUT'});
  assert.throws(()=>validatedLifecycle(policy,{gameIdleMinutes:5}),{code:'BAD_INPUT'});
  const second=await create('222333',T,{lifecycle:policy});
  assert.equal(second.life.expiresAt,T+35_000+3*M);assert.equal(row.life.expiresAt,T+35_000+10*M);
  const info=await lifecycleReport(db,T);
  assert.equal(info.total,2);assert.equal(info.lobby,2);assert.equal(info.expiring,1);
  assert.ok(!/human|token|sessions|payload/.test(JSON.stringify(info)));
});
