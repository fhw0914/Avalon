import {DEFAULT_LIFECYCLE, validatedLifecycle} from './lifecycle-policy.mjs';

// Project-side reservations. Only a provider-enforced free plan can cap charges
// for traffic that reaches the edge before this code begins executing.
const DAY = 86_400_000;
const MAX_ALLOCATIONS = Object.freeze({workerRequests:60_000, readRows:2_000_000,
  writeRows:60_000, storageBytes:192 * 1024 * 1024});
export const QUOTA_ROOM_HARD_MAX = 128;
const thresholds = {warn:70, restrict:85, optional:90, admit:95};
const defaultPolicy = {pauseCreate:false, pauseOnline:false, pauseRelay:false,
  disableOptional:false, maxRooms:24, thresholds, lifecycle:DEFAULT_LIFECYCLE};
const daily = ['workerRequests','readRows','writeRows'];
const allowedOps = new Set(['create','join','start','voice','voice-inbox','optional','state','action','connect','ingress','static','persist','maintenance','admin']);
const denied = new WeakMap();
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const resetTime = now => (Math.floor(now / DAY) + 1) * DAY;
const owned = (obj,key) => Object.prototype.hasOwnProperty.call(obj,key);
const errorStage = {QUOTA_STOPPED:'stopped', QUOTA_CREATE:'restrict', QUOTA_OPTIONAL:'optional', QUOTA_ADMISSION:'admission'};
function quotaError(code,resetAt,reason=code) {
  return Object.assign(new Error(code),{code,resetAt,reason,stage:errorStage[code]??'stopped'});
}
function limits(env) {
  try {
    const values=typeof env.QUOTA_LIMITS==='string'?JSON.parse(env.QUOTA_LIMITS):env.QUOTA_LIMITS??{};
    if(!record(values)||Object.entries(values).some(([k,v])=>!owned(MAX_ALLOCATIONS,k)||
      !Number.isSafeInteger(v)||v<0||v>MAX_ALLOCATIONS[k])) throw Error();
    return {...MAX_ALLOCATIONS,...values};
  } catch { throw quotaError('QUOTA_STOPPED',null,'invalid-configuration'); }
}
// Leave a small share of each daily allocation for authenticated status/controls.
// Small simulations still preserve most of the allocation for game traffic.
function publicLimits(hard) {
  const control = {workerRequests:2,readRows:3310,writeRows:8};
  return Object.fromEntries(daily.map(k=>[k,hard[k]-Math.min(Math.floor(hard[k]/4),
    Math.max(control[k],Math.ceil(hard[k]*0.02)))]));
}
function classify(percent,policy) {
  if(policy.pauseOnline || percent>=100)return 'stopped';
  if(percent>=policy.thresholds.admit)return 'admission';
  if(percent>=policy.thresholds.optional||policy.disableOptional)return 'optional';
  if(percent>=policy.thresholds.restrict||policy.pauseCreate)return 'restrict';
  return percent>=policy.thresholds.warn?'warning':'normal';
}
function snapshot(row,hard,now,measured) {
  const stored=JSON.parse(row.policy);
  const policy={...stored,lifecycle:{...DEFAULT_LIFECYCLE,...stored.lifecycle}};
  const storageKnown=measured!=null||row.storage_floor>0;
  const size=(measured??row.storage_floor)+row.storage_pending;
  const used={workerRequests:row.worker_requests,readRows:row.read_rows,writeRows:row.write_rows,storageBytes:size};
  const pub=publicLimits(hard);
  const pressure=Math.max(...Object.entries(used).map(([k,v])=>hard[k]?100*v/hard[k]:100));
  const hit=daily.some(k=>used[k]>=pub[k]);
  const stage=classify(hit?100:pressure,policy);
  const resetAt=resetTime(Math.max(now,row.day*DAY));
  return {stage,reason:policy.pauseOnline?'paused':(stage==='normal'?null:stage),resetAt,policy,
    resources:Object.entries(hard).map(([key,limit])=>({key,used:key==='storageBytes'&&!storageKnown?null:used[key],
      remaining:key==='storageBytes'&&!storageKnown?null:Math.max(0,limit-used[key]),limit,
      period:key==='storageBytes'?'continuous':'day',resetAt:key==='storageBytes'?null:resetAt,
      source:key==='storageBytes'?(storageKnown?'measured+reserved':'unavailable'):'reserved'})),activityAvailable:true};
}
export function defaultQuota(env={},now=Date.now()) {
  let hard;
  try{hard=limits(env);}catch{hard=Object.fromEntries(Object.keys(MAX_ALLOCATIONS).map(k=>[k,0]));}
  const result=snapshot({day:Math.floor(now/DAY),worker_requests:0,read_rows:0,write_rows:0,storage_floor:0,
    storage_pending:0,policy:JSON.stringify(defaultPolicy)},hard,now);
  return {...result,stage:'stopped',reason:'unverified',resetAt:null,activityAvailable:false,
    resources:result.resources.map(r=>({...r,used:null,remaining:null,source:'unavailable'}))};
}

// Evaluate both the predicted work and policy inside the same primary write.
// Rejected attempts charge the ledger check itself when public headroom remains.
// An exhausted isolate briefly remembers rejections; there is no positive cache.
const RESERVE_SQL = `
WITH old AS MATERIALIZED (
 SELECT *,MAX(day,?1) AS current_day,
   CASE WHEN day<?1 THEN 0 ELSE worker_requests END AS w,
   CASE WHEN day<?1 THEN 0 ELSE read_rows END AS r,
   CASE WHEN day<?1 THEN 0 ELSE write_rows END AS z
 FROM avalon_quota WHERE id=1
), forecast AS MATERIALIZED (
 SELECT old.*, MAX((w+?2)*100.0/MAX(1,?6),(r+?3)*100.0/MAX(1,?7),
   (z+?4)*100.0/MAX(1,?8),(storage_pending+?5)*100.0/MAX(1,?9)) AS pressure
 FROM old
), verdict AS MATERIALIZED (
 SELECT forecast.*, CASE
 WHEN w+?2>?10 OR r+?3>?11 OR z+?4>?12 OR (?5>0 AND storage_pending+?5>?9) THEN 'QUOTA_STOPPED'
 WHEN ?13 IN ('admin','static','ingress') THEN ''
 WHEN json_extract(policy,'$.pauseOnline') THEN 'QUOTA_STOPPED'
 WHEN ?13 IN ('create','join','start') AND pressure>=json_extract(policy,'$.thresholds.admit') THEN 'QUOTA_ADMISSION'
 WHEN ?13='create' AND (json_extract(policy,'$.pauseCreate') OR pressure>=json_extract(policy,'$.thresholds.restrict')) THEN 'QUOTA_CREATE'
 WHEN ?13 IN ('voice','voice-inbox','optional','maintenance') AND (json_extract(policy,'$.disableOptional') OR pressure>=json_extract(policy,'$.thresholds.optional')) THEN 'QUOTA_OPTIONAL'
 ELSE '' END AS refusal FROM forecast
)
UPDATE avalon_quota SET day=verdict.current_day,decision=refusal,
 worker_requests=w+CASE WHEN refusal='' THEN ?2 ELSE MIN(?2,1) END,
 read_rows=r+CASE WHEN refusal='' THEN ?3 ELSE ?14 END,
 write_rows=z+CASE WHEN refusal='' THEN ?4 ELSE 1 END,
 storage_pending=verdict.storage_pending+CASE WHEN refusal='' THEN ?5 ELSE 0 END
FROM verdict WHERE avalon_quota.id=verdict.id AND
 w+MIN(?2,1)<=?10 AND r+?14<=?11 AND z+1<=?12 RETURNING *`;

const GUARD_READS = 16;
const sizeAfter = r => Number.isSafeInteger(r?.meta?.size_after)&&r.meta.size_after>=0?r.meta.size_after:null;
function charge(costs,key,fallback) {
  const value=costs[key]??fallback;
  if(!Number.isSafeInteger(value)||value<0||value>2**40)throw Error('Invalid server quota estimate');
  return value;
}
function scopes(db,env) {
  const key=env.DB??db;
  if(!denied.has(key))denied.set(key,new Map());
  return denied.get(key);
}
export async function reserveQuota(db,env,operation,costs={},now=Date.now()) {
  if(!allowedOps.has(operation))throw Error('Unknown server quota operation');
  const hard=limits(env),admin=operation==='admin',usable=admin?hard:publicLimits(hard);
  const w=charge(costs,'workerRequests',1), growth=charge(costs,'storageBytes',0);
  const r=GUARD_READS+charge(costs,'readRows',0)+(growth?4:0);
  const z=1+charge(costs,'writeRows',0)+(growth?1:0);
  const exclusions=scopes(db,env);
  const key=operation+'|'+[w,r,z,growth].join('.');
  for(const [k,entry] of exclusions)if(now>=entry.until)exclusions.delete(k);
  const cached=exclusions.get('*')??exclusions.get(key);
  if(!admin&&cached&&now<cached.until)throw quotaError(cached.code,cached.resetAt,cached.reason);
  let result;
  try {
    result=await db.prepare(RESERVE_SQL).bind(Math.floor(now/DAY),w,r,z,growth,hard.workerRequests,hard.readRows,
      hard.writeRows,hard.storageBytes,usable.workerRequests,usable.readRows,usable.writeRows,operation,GUARD_READS).all();
  } catch {
    const failure={code:'QUOTA_STOPPED',reason:'meter-unavailable',resetAt:null,until:now+30_000};
    exclusions.set('*',failure);
    throw quotaError(failure.code,failure.resetAt,failure.reason);
  }
  const row=result.results?.[0];
  let code=row?.decision??'QUOTA_STOPPED', reason=row?.decision?'policy-or-budget':'budget';
  const measured=sizeAfter(result);
  const policy=row&&JSON.parse(row.policy);
  // The atomic write reserves all in-flight growth. Its own primary response
  // gives the database's committed size at that exact point, so a compaction
  // can release capacity without racing any other in-flight writer.
  const storageForecast=row?(measured??row.storage_floor)+row.storage_pending+(row.decision?growth:0):0;
  if(row && !['admin','static','ingress'].includes(operation)){
    const percent=100*storageForecast/Math.max(1,hard.storageBytes);
    let storageCode;
    if(growth && storageForecast>hard.storageBytes)storageCode='QUOTA_STOPPED';
    else if(['create','join','start'].includes(operation)&&percent>=policy.thresholds.admit)storageCode='QUOTA_ADMISSION';
    else if(operation==='create'&&percent>=policy.thresholds.restrict)storageCode='QUOTA_CREATE';
    else if(['voice','voice-inbox','optional','maintenance'].includes(operation)&&percent>=policy.thresholds.optional)storageCode='QUOTA_OPTIONAL';
    if(storageCode && (!code || code===storageCode)){code=storageCode;reason='storage';}
  }
  if(row && !row.decision && growth>0){
    if(measured===null||measured+row.storage_pending>hard.storageBytes){
      code='QUOTA_STOPPED';reason=measured===null?'storage-unverified':'storage';
    }
    if(code){
      // Only the ledger was changed. No business work has started.
      await db.prepare('UPDATE avalon_quota SET storage_pending=storage_pending-?,storage_floor=? WHERE id=1')
        .bind(growth,measured??row.storage_floor).run();
    }
  }
  if(code){
    const paused=policy?.pauseOnline || operation==='create'&&policy?.pauseCreate ||
      ['optional','voice','maintenance'].includes(operation)&&policy?.disableOptional;
    if(paused)reason='paused';
    const resetAt=reason.startsWith('storage')||paused?null:resetTime(Math.max(now,(row?.day??0)*DAY));
    if(!admin) {
      // If the check itself no longer fits, reject all public work on this
      // isolate until the UTC reset. A larger estimate alone only blocks that
      // operation briefly; an existing game may still fit.
      if(exclusions.size>=128)exclusions.delete(exclusions.keys().next().value);
      exclusions.set(!row?'*':key,{code,reason,resetAt,until:!row?resetTime(now):Math.min(now+15_000,resetAt??Infinity)});
    }
    throw quotaError(code,resetAt,reason);
  }
  const answer=snapshot(row,hard,now,measured);
  return {...answer,level:answer.stage,policyVersion:row.policy_version,storageTicket:growth?{bytes:growth,settled:false}:null};
}
export async function finishQuota(db,admission) {
  const t=admission?.storageTicket;
  if(!t||t.settled)return;
  t.settled=true;
  // Use a fresh primary observation *after* the business mutation. Concurrent
  // unfinished work remains in storage_pending. A crashed invocation leaks its
  // reservation conservatively instead of releasing space that might be in use.
  const sample=await db.prepare('SELECT id FROM avalon_quota WHERE id=1').bind().all();
  const physical=sizeAfter(sample);
  if(physical===null)return;
  await db.prepare('UPDATE avalon_quota SET storage_floor=?,storage_pending=storage_pending-? WHERE id=1 AND storage_pending>=?')
    .bind(physical,t.bytes,t.bytes).run();
}

export async function readQuota(db,env,now=Date.now()) {
  try{return await reserveQuota(db,env,'admin',{readRows:3304},now);}
  catch(e){
    if(e.code!=='QUOTA_STOPPED'||!['budget','policy-or-budget'].includes(e.reason))throw e;
    const status=await reserveQuota(db,env,'admin',{},now);
    return {...status,activityAvailable:false};
  }
}
function validated(previous,patch){
  const bad=()=>{throw Object.assign(new Error('BAD_INPUT'),{code:'BAD_INPUT'});};
  if(!record(patch)||!Object.keys(patch).length||Object.keys(patch).some(k=>!owned(defaultPolicy,k)))bad();
  for(const k of ['pauseOnline','pauseCreate','pauseRelay','disableOptional']){
    if(owned(patch,k)&&typeof patch[k]!=='boolean')bad();
  }
  if(owned(patch,'maxRooms')&&(!Number.isInteger(patch.maxRooms)||patch.maxRooms<1||patch.maxRooms>QUOTA_ROOM_HARD_MAX))bad();
  if(owned(patch,'thresholds')&&(!record(patch.thresholds)||Object.keys(patch.thresholds).some(k=>!owned(thresholds,k))))bad();
  const lifecycle=owned(patch,'lifecycle')?validatedLifecycle(previous.lifecycle,patch.lifecycle):previous.lifecycle;
  const merged={...previous,...patch,lifecycle,thresholds:{...previous.thresholds,...patch.thresholds}};
  let prior=0;
  for(const [k,ceiling] of Object.entries(thresholds)){
    const v=merged.thresholds[k];
    if(!Number.isInteger(v)||v<=prior||v>ceiling)bad();
    prior=v;
  }
  return merged;
}
export async function updateQuota(db,env,patch,now=Date.now()) {
  // A version check prevents two owners' concurrent edits to different settings
  // from replacing one another. Every retry reserves its own control work.
  for(let i=0;i<4;i++){
    let admission;
    try{admission=await reserveQuota(db,env,'admin',{readRows:3307,writeRows:1},now);}
    catch(e){
      if(e.code!=='QUOTA_STOPPED'||!['budget','policy-or-budget'].includes(e.reason))throw e;
      admission=await reserveQuota(db,env,'admin',{readRows:3,writeRows:1},now);
      admission.activityAvailable=false;
    }
    const next=validated(admission.policy,patch);
    const result=await db.prepare('UPDATE avalon_quota SET policy=?,policy_version=policy_version+1 WHERE id=1 AND policy_version=? RETURNING *')
      .bind(JSON.stringify(next),admission.policyVersion).all();
    if(result.results.length){
      scopes(db,env).clear();
      return {...snapshot(result.results[0],limits(env),now,sizeAfter(result)),activityAvailable:admission.activityAvailable};
    }
  }
  throw Object.assign(new Error('BUSY'),{code:'BUSY'});
}
