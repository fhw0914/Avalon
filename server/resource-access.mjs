import {lifecycleReport,markRoomClosed,sweepLifecycle} from './lifecycle.mjs';
import {reserveQuota, finishQuota, readQuota, updateQuota, defaultQuota} from './quota.mjs';

// Created by the Node SQLite adapter. A string environment value can never
// classify a production Worker/D1 binding as an unmetered local database.
export const LOCAL_DATABASE = Symbol('local SQLite adapter');
export const SITES_WINDOW_END = Date.UTC(2027, 0, 30);
export const MAX_ROOM_BYTES = 768 * 1024;
// Keep this lease in sync with both concurrency triggers in 0002_quota.sql.
export const ACTIVE_ROOM_LEASE = 120_000;
// D1 limits a complete row to 2,000,000 bytes. Reserve room for the other
// columns and SQLite serialization when updating unusually large older saves.
const LEGACY_ROOM_BYTES = 1_999_900;
const encoder = new TextEncoder();
const stageNames = {restrict:'restricted', optional:'optional-off', admission:'admission-closed'};
const verifiedModes = new Set(['local','sites-free-window','verified-free']);
const staticReservations = new WeakMap();

export function resourceMode(env, now=Date.now()) {
  if (env.DB?.[LOCAL_DATABASE]) return 'local';
  if (env.FREE_QUOTA_MODE === 'sites-free-window') return now < SITES_WINDOW_END ? 'sites-free-window' : 'sites-window-ended';
  return env.FREE_QUOTA_MODE === 'verified-free' ? 'verified-free' : 'unverified';
}
function stop(reason, resetAt=null) {
  throw Object.assign(new Error('QUOTA_STOPPED'),{code:'QUOTA_STOPPED',reason,resetAt});
}
export function assertFreeHosting(env) {
  const mode=resourceMode(env);
  if(!verifiedModes.has(mode)) stop(mode);
  if(!env.DB) stop('storage-unavailable');
  return mode;
}
export function sizeRoom(value,previous) {
  const text=JSON.stringify(value), bytes=encoder.encode(text).length;
  if(bytes>MAX_ROOM_BYTES) {
    const old=previous?encoder.encode(previous).length:0;
    if(old<=MAX_ROOM_BYTES||bytes>Math.max(old,LEGACY_ROOM_BYTES))stop('room-storage-limit');
  }
  return {text,bytes};
}

// These per-operation envelopes include every business statement, index updates,
// the successful CAS and its failed retries. Only authenticated polls can reach
// voice writes. The meter separately reserves its own control-plane operations.
export function resourceCost(op, body, workerRequests=1) {
  const signals=Math.min(36,Array.isArray(body?.signals)?body.signals.length:0);
  let readRows=0,writeRows=0,storageBytes=0;
  switch(op) {
    case 'create':
      readRows=1000;writeRows=246;storageBytes=128*1024;break;
    case 'join':
      readRows=84;writeRows=10;storageBytes=2*MAX_ROOM_BYTES;break;
    case 'action': case 'start':
      readRows=80;writeRows=8;storageBytes=2*MAX_ROOM_BYTES;break;
    case 'state':
      readRows=4;break;
    case 'persist':
      // The room row and its old/new activity and expiry index entries. A failed CAS
      // changes none; the reserve also covers reading the next retry snapshot.
      writeRows=1+(body?.updatedAtChanged===false?0:2)+(body?.expiryChanged===false?0:2);
      readRows=body?.reactivate?320:8;
      storageBytes=body?.growth??(2*MAX_ROOM_BYTES);break;
    case 'voice':
      // Inbox inspects at most 48 indexed destination rows; see voice.mjs.
      readRows=56+(signals?1400+signals*5:0);
      writeRows=3+signals*5;
      storageBytes=32768+Math.min(128*1024,encoder.encode(JSON.stringify(body?.signals??[])).length)*3;
      break;
    case 'voice-inbox':
      readRows=272;break;
    case 'maintenance': {
      // The candidate scans use covering expiry indexes. Deletes can only touch
      // those row IDs; recheck TTL so a renewed voice enrollment survives.
      const members=body?.members??0, expiredSignals=body?.signals??0;
      readRows=4+(body?.scanMembers?32:0)+(body?.scanSignals?96:0)+4*(members+expiredSignals);
      writeRows=3*members+5*expiredSignals;
      break;
    }
  }
  return {workerRequests,readRows,writeRows,storageBytes};
}
export function primaryDB(env) {
  const mode=assertFreeHosting(env);
  const db=env.DB.withSession?env.DB.withSession('first-primary'):env.DB;
  if(mode!=='sites-free-window')return db;
  // An already admitted HTTP request or open socket can straddle the hosting
  // cutoff. Recheck at the actual D1 dispatch, including cleanup/settlement.
  return {prepare(sql){return {bind(...args){
    const run=method=>{
      assertFreeHosting(env);
      return db.prepare(sql).bind(...args)[method]();
    };
    return {first:()=>run('first'),all:()=>run('all'),run:()=>run('run')};
  }};}};
}
export async function guarded(db,env,op,body,workerRequests,perform,publicStatus=false) {
  assertFreeHosting(env);
  let reserved;
  try { reserved=await reserveQuota(db,env,op,resourceCost(op,body,workerRequests)); }
  catch(error) { if(error.code?.startsWith('QUOTA_'))throw error;stop('meter-unavailable'); }
  try {
    const result=await perform(reserved.policy);
    if(!publicStatus)return result;
    return {...result,quota:{stage:stageNames[reserved.stage]??reserved.stage,resetAt:reserved.resetAt}};
  }
  finally {
    if(reserved.storageTicket) {
      // Committed business writes keep their idempotency key. A lost settlement
      // holds capacity in the database and can only reduce the next admission.
      try {await finishQuota(db,reserved);}catch{/* keep the outstanding hold */}
    }
  }
}

export async function authorizeOwner(request,env) {
  const expected=env.OWNER_ADMIN_TOKEN;
  const presented=request.headers.get('Authorization')?.match(/^Bearer ([^\s]{32,512})$/)?.[1];
  if(typeof expected!=='string'||expected.length<32||expected.length>512||!presented)
    throw Object.assign(new Error('ACCESS'),{code:'ACCESS'});
  const hash=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
  const [a,b]=await Promise.all([hash(presented),hash(expected)]);
  let differences=0;
  for(let i=0;i<a.length;i++)differences|=a[i]^b[i];
  if(differences!==0)throw Object.assign(new Error('ACCESS'),{code:'ACCESS'});
}

function externalResource(key,period,source) {
  const disabled=source==='disabled';
  return {key,period,source,used:disabled?0:null,limit:disabled?0:null,remaining:disabled?0:null,resetAt:null};
}
export async function ownerResources(env,patch) {
  const now=Date.now(),mode=resourceMode(env),verified=verifiedModes.has(mode);
  let meter,lifecycle=null,activity={onlinePlayers:null,activeRooms:null,gamesToday:null};
  if(verified) {
    if(!env.DB)stop('storage-unavailable');
    const db=primaryDB(env);
    if(!db)stop('storage-unavailable');
    meter=patch===null?await readQuota(db,env,now):await updateQuota(db,env,patch,now);
    if(meter.activityAvailable!==false){
      // Do not fetch names, seat IDs, tokens, chat or roles into the admin response.
      const row=await db.prepare(`WITH active AS MATERIALIZED (
        SELECT code,payload FROM avalon_rooms WHERE updated_at>=? ORDER BY updated_at DESC LIMIT 129)
        SELECT (SELECT count(*) FROM active) AS activeRooms,
        (SELECT COUNT(*) FROM active r,json_each(r.payload,'$.room.players') p
         WHERE coalesce(json_extract(p.value,'$.isBot'),0)=0 AND coalesce(json_extract(p.value,'$.botControlled'),0)=0
         AND json_extract(p.value,'$.lastSeenAt')>=?) AS onlinePlayers`).bind(now-ACTIVE_ROOM_LEASE,now-35_000).first();
      const games=await db.prepare('SELECT CASE WHEN games_day=? THEN games_today ELSE 0 END AS value FROM avalon_quota WHERE id=1')
        .bind(Math.floor(now/86400000)).first();
      lifecycle=await lifecycleReport(db,now);
      const complete=row.activeRooms<=128;
      activity={onlinePlayers:complete?Number(row.onlinePlayers):null,activeRooms:complete?Number(row.activeRooms):null,gamesToday:Number(games.value)};
    }
  } else {
    if(patch!==null)stop(mode);
    meter={...defaultQuota(env,now),stage:'stopped',reason:mode,resetAt:null};
  }
  const relay=env.TURN_COST_MODE==='unmetered' && !!env.TURN_URLS && !!env.TURN_SHARED_SECRET && !meter.policy.pauseRelay && !meter.policy.disableOptional && !['optional','admission','stopped'].includes(meter.stage);
  return {...meter,stage:stageNames[meter.stage]??meter.stage,mode,providerVerified:verified&&mode!=='local',
    freeWindowEndsAt:mode.startsWith('sites-')?SITES_WINDOW_END:null,now,activity,lifecycle,
    resources:[...meter.resources,externalResource('durableObjectRequests','day','disabled'),externalResource('durableObjectCompute','day','disabled'),
      externalResource('relayBytes','continuous',relay?'operator-unmetered':'disabled'),externalResource('sfu','continuous','disabled'),
      externalResource('aiCalls','month','disabled'),externalResource('githubPages','month','external-unavailable'),
      externalResource('githubActions','month','external-unavailable')],
    possiblePaidServices:['external-account-usage',...(mode.startsWith('sites-')?['sites-after-free-window']:[])],relayEnabled:relay};
}

// The API authenticates the owner before dispatch. Each destructive step receives
// its own bounded reservation. The generation comes from the displayed report.
export async function manageOwnerRooms(env,body,now=Date.now()) {
  const db=primaryDB(env);
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  if(body?.action==='sweep' && Object.keys(body).length===1){
    await reserveQuota(db,env,'admin',{workerRequests:1},now);
    return sweepLifecycle(db,env,{now,admin:true});
  }
  if(body?.action!=='close'||!/^\d{6}$/.test(body.code)||typeof body.code!=='string'||
    typeof body.generation!=='string'||!/^(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(body.generation)||
    Object.keys(body).length!==3)fail('BAD_INPUT');
  let closed=false;
  for(let attempt=0;attempt<3;attempt++){
    await reserveQuota(db,env,'admin',{workerRequests:attempt===0?1:0,readRows:8,writeRows:8},now);
    const row=await db.prepare('SELECT code,generation,revision,closed_at,expires_at,expiry_reason FROM avalon_rooms WHERE code=?')
      .bind(body.code).first();
    if(!row||row.generation!==body.generation)fail('ROOM_NOT_FOUND');
    if(row.closed_at!==null)break;
    closed=await markRoomClosed(db,row,now,row.expires_at<=now);
    if(closed)break;
    if(attempt===2)fail('BUSY');
  }
  try{
    const result=await sweepLifecycle(db,env,{now,code:body.code,admin:true});
    return {...result,closed:Number(closed)+result.closed};
  }catch(error){
    // Access is already revoked. Cleanup can resume in a later metered batch.
    if(error.code?.startsWith('QUOTA_'))return {closed:Number(closed),reclaimed:0,pending:1};
    throw error;
  }
}

// The Worker receives static traffic before app code can run. Reserve small
// batches for the embedded Sites static fallback. Pages serves files independently
// of D1. No contact with D1 once an operator's verified free window has ended.
export async function accountStatic(env) {
  if(!verifiedModes.has(resourceMode(env))||!env.DB)return;
  const now=Date.now(),day=Math.floor(now/86400000);
  let lease=staticReservations.get(env.DB);
  if(lease?.day!==day){lease={day,remaining:0,pending:null,blockedUntil:0};staticReservations.set(env.DB,lease);}
  // A concurrent batch waits for the same reservation, consuming one unique
  // prepaid request after it resolves. An idle isolate can only overestimate.
  while(lease.remaining===0 && lease.blockedUntil<=now){
    if(!lease.pending)lease.pending=(async()=>{
      try{
        await reserveQuota(primaryDB(env),env,'static',resourceCost('static',null,16));
        lease.remaining=16;
      }catch{lease.blockedUntil=now+60_000;}
    })().finally(()=>{lease.pending=null;});
    await lease.pending;
  }
  if(lease.remaining>0)lease.remaining--;
}
