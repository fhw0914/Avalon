import {DEFAULT_LIFECYCLE} from './lifecycle-policy.mjs';
import {reserveQuota} from './quota.mjs';
import {roomChanged} from './room-channel.mjs';

const MINUTE=60_000;
const ONLINE_LEASE=35_000;
const sweeps=new WeakMap();
const columns='code,revision,generation,created_at,activity_at,human_until,phase_group,phase_at,has_started,expires_at,expiry_reason,closed_at,life_policy';
const group=phase=>phase==='lobby'||phase==='ended'?phase:'game';

function deadlines(life){
  const p=life.policy;
  life.hardAt=life.createdAt+p.maxMinutes*MINUTE;
  life.idleAt=(life.phaseGroup==='ended'?Math.max(life.activityAt,life.phaseAt):life.activityAt)+p.idleMinutes*MINUTE;
  life.idleCloseAt=life.phaseGroup==='game'?life.activityAt+p.gameIdleMinutes*MINUTE:life.idleAt;
  const limits=[['max-age',life.hardAt],['idle',life.idleCloseAt]];
  if(life.phaseGroup==='lobby'&&!life.hasStarted)limits.push(['lobby-age',life.createdAt+p.lobbyMaxMinutes*MINUTE]);
  const earliest=options=>options.reduce((a,b)=>a[1]<=b[1]?a:b);
  [life.visibleReason,life.visibleDeadline]=earliest(limits);
  limits.push(['empty',life.humanUntil+p.emptyMinutes*MINUTE]);
  [life.reason,life.expiresAt]=earliest(limits);
  return life;
}

export function newLifecycle(room,now,policy={}){
  const phaseGroup=group(room.phase);
  return deadlines({generation:crypto.randomUUID(),createdAt:now,activityAt:now,humanUntil:now+ONLINE_LEASE,
    phaseGroup,phaseAt:now,hasStarted:phaseGroup!=='lobby',closedAt:null,policy:{...DEFAULT_LIFECYCLE,...policy.lifecycle}});
}

function fromRow(row){
  const life=deadlines({generation:row.generation,createdAt:row.created_at,activityAt:row.activity_at,humanUntil:row.human_until,
    phaseGroup:row.phase_group,phaseAt:row.phase_at,hasStarted:!!row.has_started,closedAt:row.closed_at,policy:JSON.parse(row.life_policy)});
  life.reason=row.expiry_reason;
  life.expiresAt=row.expires_at;
  return life;
}

export function nextLifecycle(row,room,now,{active=false}={}){
  const prior=row.life??fromRow(row);
  const phaseGroup=group(room.phase);
  const latest=room.players.reduce((max,p)=>{
    if(!p.isBot&&!p.botControlled&&!p.accessRevoked&&Number.isFinite(p.lastSeenAt))return Math.max(max,p.lastSeenAt);
    return max;
  },-Infinity);
  // A deliberate departure can remove the only online member immediately.
  // Repeated bot ticks while empty cannot move the start of the empty period.
  const humanUntil=latest+ONLINE_LEASE>now ? latest+ONLINE_LEASE : Math.min(now,prior.humanUntil);
  return deadlines({...prior,activityAt:active?Math.max(prior.activityAt,now):prior.activityAt,humanUntil,
    phaseGroup,phaseAt:phaseGroup!==prior.phaseGroup?now:prior.phaseAt,hasStarted:prior.hasStarted||phaseGroup!=='lobby'});
}

export function roomLifecycleView(life,now=Date.now()){
  const empty=life.humanUntil<=now;
  const expiresAt=life.closedAt!==null||empty?life.expiresAt:life.visibleDeadline;
  const reason=life.closedAt!==null||empty?life.reason:life.visibleReason;
  const idle=life.phaseGroup==='game'&&now>=life.idleAt;
  return {generation:life.generation,createdAt:life.createdAt,lastActivityAt:life.activityAt,expiresAt,reason,hardAt:life.hardAt,idleAt:life.idleAt,idle,
    canExtend:life.closedAt===null&&now<expiresAt&&reason==='idle'&&(idle||expiresAt-now<=5*MINUTE)};
}

export async function readLifecycleRoom(db,code){
  const row=await db.prepare('SELECT '+columns+',payload,updated_at FROM avalon_rooms WHERE code=?').bind(code).first();
  if(row)row.life=fromRow(row);
  return row;
}

export function insertLifecycleRoom(db,{code,payload,updatedAt,life}){
  return db.prepare(`INSERT INTO avalon_rooms(code,payload,updated_at,generation,created_at,activity_at,human_until,
    phase_group,phase_at,has_started,expires_at,expiry_reason,life_policy)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM avalon_rooms WHERE code=?) ON CONFLICT(code) DO NOTHING`)
    .bind(code,payload,updatedAt,life.generation,life.createdAt,life.activityAt,life.humanUntil,life.phaseGroup,life.phaseAt,
      Number(life.hasStarted),life.expiresAt,life.reason,JSON.stringify(life.policy),code).run();
}

// Several seats often renew presence against the same expiry/lease. Omit
// unchanged indexed columns from SET so SQLite leaves their indexes alone.
export function lifecycleIndexChanges(row,updatedAt,life){
  return {updatedAtChanged:row.updated_at!==updatedAt,expiryChanged:row.expires_at!==life.expiresAt};
}

export function updateLifecycleRoom(db,row,{payload,updatedAt,life,now}){
  const {updatedAtChanged,expiryChanged}=lifecycleIndexChanges(row,updatedAt,life);
  const fields=['payload=?','revision=revision+1','activity_at=?','human_until=?','phase_group=?','phase_at=?','has_started=?','expiry_reason=?'];
  const args=[payload,life.activityAt,life.humanUntil,life.phaseGroup,life.phaseAt,Number(life.hasStarted),life.reason];
  if(updatedAtChanged){fields.push('updated_at=?');args.push(updatedAt);}
  if(expiryChanged){fields.push('expires_at=?');args.push(life.expiresAt);}
  return db.prepare('UPDATE avalon_rooms SET '+fields.join(',')+
    ' WHERE code=? AND generation=? AND revision=? AND closed_at IS NULL AND expires_at>?')
    .bind(...args,row.code,row.generation,row.revision,now).run();
}

// Release private state and credentials in the same CAS that closes access.
// Keep only a generation fence while the bounded voice backlog is draining.
export async function markRoomClosed(db,row,now=Date.now(),automatic=false){
  const condition=automatic?' AND expires_at<=?':'';
  const args=[now,now,automatic?row.expiry_reason:'closed',row.code,row.generation,row.revision];
  if(automatic)args.push(now);
  const result=await db.prepare(`UPDATE avalon_rooms SET closed_at=?,expires_at=?,expiry_reason=?,updated_at=0,revision=revision+1,
    payload='{"room":{"players":[]},"sessions":{}}' WHERE code=? AND generation=? AND revision=? AND closed_at IS NULL`+condition)
    .bind(...args).run();
  if(result.meta.changes)roomChanged(row.code,row.revision+1,[],'ROOM_NOT_FOUND',row.generation);
  return !!result.meta.changes;
}

async function meter(db,env,admin,now,readRows,writeRows=0){
  await reserveQuota(db,env,admin?'admin':'persist',{workerRequests:0,readRows,writeRows},now);
}

export async function sweepLifecycle(db,env,{now=Date.now(),code,limit=2,admin=false}={}){
  const count=Math.min(2,Math.max(1,Math.trunc(limit)||1));
  await meter(db,env,admin,now,4+count);
  const base='SELECT code,generation,revision,expiry_reason,closed_at FROM avalon_rooms WHERE expires_at<=?';
  const due=code?(await db.prepare(base+' AND code=?').bind(now,code).all()).results:
    (await db.prepare(base+' ORDER BY expires_at,code LIMIT ?').bind(now,count).all()).results;
  let closed=0,reclaimed=0,pending=0;
  for(const row of due){
    if(row.closed_at===null){
      await meter(db,env,admin,now,5,8);
      if(!await markRoomClosed(db,row,now,true))continue;
      closed++;
    }
    // Each child table has a room-prefixed index. Enumerate first to reserve
    // exactly the bounded worst-case index writes before deleting any rows.
    await meter(db,env,admin,now,120);
    const signals=(await db.prepare('SELECT id FROM avalon_voice_signals WHERE room=? LIMIT 64').bind(row.code).all()).results;
    const members=(await db.prepare('SELECT rowid AS id FROM avalon_voice_members WHERE room=? LIMIT 16').bind(row.code).all()).results;
    await meter(db,env,admin,now,12+4*(signals.length+members.length),4+signals.length*5+members.length*3);
    const fence='EXISTS(SELECT 1 FROM avalon_rooms WHERE code=? AND generation=? AND closed_at IS NOT NULL)';
    if(signals.length)await db.prepare('DELETE FROM avalon_voice_signals WHERE room=? AND id IN(SELECT value FROM json_each(?)) AND '+fence)
      .bind(row.code,JSON.stringify(signals.map(s=>s.id)),row.code,row.generation).run();
    if(members.length)await db.prepare('DELETE FROM avalon_voice_members WHERE room=? AND rowid IN(SELECT value FROM json_each(?)) AND '+fence)
      .bind(row.code,JSON.stringify(members.map(s=>s.id)),row.code,row.generation).run();
    // Avoid a potentially unbounded FK cascade even if an older Worker has
    // just inserted a signal or a previous batch has not drained the backlog.
    const deleted=await db.prepare(`DELETE FROM avalon_rooms WHERE code=? AND generation=? AND closed_at IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM avalon_voice_signals WHERE room=?)
      AND NOT EXISTS(SELECT 1 FROM avalon_voice_members WHERE room=?)`).bind(row.code,row.generation,row.code,row.code).run();
    if(deleted.meta.changes)reclaimed++;else pending++;
  }
  return {closed,reclaimed,pending};
}

export async function maybeSweepLifecycle(db,env,now=Date.now()){
  const next=sweeps.get(env.DB);
  if(next!==undefined&&now<next)return;
  sweeps.set(env.DB,now+5*MINUTE);
  try{return await sweepLifecycle(db,env,{now,limit:1});}
  catch(error){if(!error.code?.startsWith('QUOTA_'))throw error;}
}

// Called inside an authenticated and metered admin request. Project only room
// metadata. A legacy database can contain more than the new admission cap.
export async function lifecycleReport(db,now=Date.now()){
  const rows=(await db.prepare('SELECT '+columns+' FROM avalon_rooms INDEXED BY avalon_rooms_open WHERE closed_at IS NULL ORDER BY code LIMIT 129').bind().all()).results;
  const counts=await db.prepare('SELECT CASE WHEN day=? THEN total ELSE 0 END AS n FROM avalon_reclamation WHERE id=1')
    .bind(Math.floor(now/86400000)).first();
  const rooms=rows.slice(0,128).map(row=>{
    const life=fromRow(row), view=roomLifecycleView(life,now);
    return {code:row.code,generation:life.generation,phase:life.phaseGroup,createdAt:life.createdAt,lastActivityAt:life.activityAt,
      expiresAt:life.expiresAt,reason:life.reason,empty:life.humanUntil<=now,idle:view.idle||now>=life.idleAt};
  });
  return {total:rooms.length,truncated:rows.length>128,lobby:rooms.filter(r=>r.phase==='lobby').length,
    playing:rooms.filter(r=>r.phase==='game').length,ended:rooms.filter(r=>r.phase==='ended').length,empty:rooms.filter(r=>r.empty).length,
    idle:rooms.filter(r=>r.idle).length,expiring:rooms.filter(r=>r.expiresAt<=now+5*MINUTE).length,reclaimedToday:counts.n,rooms};
}
