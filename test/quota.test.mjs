import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openLocalDatabase} from '../server/local.mjs';
import {reserveQuota,finishQuota,readQuota,updateQuota,defaultQuota} from '../server/quota.mjs';

const day=Date.UTC(2026,10,28);
const next=day+86_400_000;
function setup(t,limits={}) {
  const raw=openLocalDatabase(':memory:');
  t.after(()=>raw.close());
  const model={size:64_000,checks:0};
  const db={prepare(sql){
    const p=raw.prepare(sql);
    return {bind(...args){
      const s=p.bind(...args);
      return {...s,async all(){
        if(sql.startsWith('\nWITH old'))model.checks++;
        const response=await s.all();
        return {...response,meta:{size_after:model.size}};
      }};
    }};
  }};
  const env={DB:db,QUOTA_LIMITS:JSON.stringify(limits)};
  const reserve=(op,costs={},when=day)=>reserveQuota(db,env,op,costs,when);
  const row=()=>raw.prepare('SELECT * FROM avalon_quota').bind().first();
  return {db,env,raw,model,reserve,row};
}
const denied=(fn,code)=>assert.rejects(fn,e=>e.code===code);
test('global forecasts throttle new games and optional work before spending their budgets',async t=>{
  const {reserve,row}=setup(t,{workerRequests:100});
  assert.equal((await reserve('state',{workerRequests:69})).stage,'normal');
  assert.equal((await reserve('state')).stage,'warning');
  await reserve('state',{workerRequests:14});
  await denied(()=>reserve('create'),'QUOTA_CREATE');
  assert.equal((await row()).worker_requests,85);
  assert.equal((await reserve('state',{workerRequests:4})).stage,'restrict');
  await denied(()=>reserve('voice'),'QUOTA_OPTIONAL');
  assert.equal((await reserve('action',{workerRequests:4})).stage,'optional');
  await denied(()=>reserve('join'),'QUOTA_ADMISSION');
  assert.equal((await reserve('state')).stage,'admission');
  assert.ok(await reserve('connect'));
  await denied(()=>reserve('action',{workerRequests:2}),'QUOTA_STOPPED');
});
test('independent admits cannot overbook a shared day and cold budgets reopen at UTC midnight',async t=>{
  const {db,reserve,row,model}=setup(t,{workerRequests:30});
  const attempts=await Promise.allSettled(Array.from({length:40},()=>reserve('state')));
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,28);
  assert.equal((await row()).worker_requests,28);
  const cold={DB:{},QUOTA_LIMITS:'{"workerRequests":30}'};
  await denied(()=>reserveQuota(db,cold,'action',{workerRequests:1},day),'QUOTA_STOPPED');
  // Once the guard itself cannot be afforded on this isolate, rejections of
  // arbitrary op sizes do not fan out new database activity.
  const prior=model.checks;
  for(const op of ['state','voice','create','join'])await denied(()=>reserve(op,{workerRequests:2}),'QUOTA_STOPPED');
  assert.equal(model.checks,prior);
  const restored=await reserve('create',{},next);
  assert.equal(restored.stage,'normal');
  assert.equal(restored.resetAt,next+86_400_000);
  assert.equal((await row()).worker_requests,1);
  await reserve('state',{},day);
  assert.equal((await row()).worker_requests,2);
});
test('bounded control access survives service pause; independent operator patches persist',async t=>{
  const {db,env,reserve,row}=setup(t);
  await Promise.all([updateQuota(db,env,{pauseOnline:true},day),updateQuota(db,env,{pauseRelay:true},day)]);
  await denied(()=>reserve('state'),'QUOTA_STOPPED');
  await denied(()=>reserve('connect'),'QUOTA_STOPPED');
  assert.ok(await reserve('static'));assert.ok(await reserve('ingress'));
  const info=await readQuota(db,env,day);
  assert.equal(info.stage,'stopped');
  assert.equal(info.policy.pauseRelay,true);
  await updateQuota(db,env,{pauseOnline:false,pauseCreate:true,disableOptional:true},day);
  assert.ok(await reserve('action'));
  await assert.rejects(()=>reserve('create'),e=>e.code==='QUOTA_CREATE'&&e.resetAt===null);
  await assert.rejects(()=>reserve('maintenance'),e=>e.code==='QUOTA_OPTIONAL'&&e.resetAt===null);
  await denied(()=>updateQuota(db,env,{thresholds:{warn:79}},day),'BAD_INPUT');
  await denied(()=>updateQuota(db,env,{maxRooms:129},day),'BAD_INPUT');
  await denied(()=>updateQuota(db,env,{workerRequests:1000000},day),'BAD_INPUT');
  const saved=JSON.parse((await row()).policy);
  assert.equal(saved.pauseOnline,false);assert.equal(saved.pauseCreate,true);
  assert.equal(saved.disableOptional,true);assert.equal(saved.pauseRelay,true);
});
test('tiny remaining read share permits only the lean admin report and never an unreserved stats scan',async t=>{
  const {db,env}=setup(t,{readRows:1000});
  const first=await readQuota(db,env,day);
  assert.equal(first.activityAvailable,false);
  const changed=await updateQuota(db,env,{maxRooms:5},day);
  assert.equal(changed.activityAvailable,false);assert.equal(changed.policy.maxRooms,5);
});
test('held storage reservations span rooms and UTC resets, then settle once against actual primary size',async t=>{
  const {db,model,reserve,row}=setup(t,{storageBytes:1_000_000});
  model.size=100_000;
  const first=await reserve('persist',{storageBytes:650_000});
  assert.equal((await row()).storage_pending,650_000);
  await assert.rejects(()=>reserve('persist',{storageBytes:300_000},next),e=>e.code==='QUOTA_STOPPED'&&e.resetAt===null);
  assert.equal((await row()).storage_pending,650_000);
  await assert.rejects(()=>reserve('persist',{storageBytes:301_000},next),e=>e.code==='QUOTA_STOPPED'&&e.resetAt===null);
  model.size=320_000;
  await finishQuota(db,first);await finishQuota(db,first);
  const saved=await row();
  assert.equal(saved.storage_floor,320_000);assert.equal(saved.storage_pending,0);
  const another=await reserve('action',{storageBytes:600_000},next);
  await finishQuota(db,another);
  model.size=999_999;
  await denied(()=>reserve('state',{storageBytes:2},next),'QUOTA_STOPPED');
  assert.ok(await reserve('state',{},next));
  // Storage has no daily reset. Verified compaction on the primary, however,
  // should reopen admissions after the short negative cache expires.
  model.size=95_000;
  const reopened=await reserve('create',{storageBytes:200_000},next+16_000);
  assert.equal(reopened.stage,'normal');
  await finishQuota(db,reopened);
  assert.equal((await row()).storage_floor,95_000);
});
test('new or missing provider size fails safely before the first business write',async t=>{
  const {model,reserve,row}=setup(t,{storageBytes:1_000_000});
  model.size=860_000;
  await denied(()=>reserve('create',{storageBytes:1000}),'QUOTA_CREATE');
  assert.equal((await row()).storage_pending,0);
  model.size=null;
  await denied(()=>reserve('persist',{storageBytes:2000}),'QUOTA_STOPPED');
  assert.equal((await row()).storage_pending,0);
});
test('database enforces retained room capacity atomically and records successful games by UTC day',async t=>{
  const {raw,env,db,row}=setup(t);
  await updateQuota(db,env,{maxRooms:2},day);
  const create=(code,at)=>raw.prepare('INSERT INTO avalon_rooms(code,payload,updated_at) VALUES(?,?,?)')
    .bind(code,JSON.stringify({room:{gameId:null}}),at).run();
  await create('999999',day-8*86_400_000);
  const attempts=await Promise.allSettled(['000001','000002','000003'].map(id=>create(id,day)));
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,2);
  assert.match(attempts.find(r=>r.status==='rejected').reason.message,/QUOTA_ROOMS/);
  const start=(gameId,at)=>raw.prepare('UPDATE avalon_rooms SET payload=?, updated_at=? WHERE code=?')
    .bind(JSON.stringify({room:{gameId}}),at,'000001').run();
  await start('first',day);await start('first',day);await start(null,day);await start('second',day);
  assert.equal((await row()).games_today,2);
  await start('after-midnight',next);assert.equal((await row()).games_today,1);
});
test('invalid allocations fail closed without a D1 lookup and cannot exceed server ceilings',async t=>{
  const {db,model}=setup(t);
  for(const value of ['{"readRows":2000001}','{"unknown":0}','[]','bogus']){
    await denied(()=>reserveQuota(db,{QUOTA_LIMITS:value},'state',{},day),'QUOTA_STOPPED');
  }
  assert.equal(model.checks,0);
  assert.ok(defaultQuota({},day).resources.every(r=>r.used===null&&r.remaining===null));
});
