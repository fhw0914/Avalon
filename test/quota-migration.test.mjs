import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openLocalDatabase} from '../server/local.mjs';
import {handleApi} from '../server/api.mjs';
import {ACTIVE_ROOM_LEASE,MAX_ROOM_BYTES} from '../server/resource-access.mjs';

test('a V4 database over its new active-room cap migrates intact, including large saves and old authenticated seats',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'avalon-quota-upgrade-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'old.sqlite'),before=new DatabaseSync(file);
  before.exec('CREATE TABLE local_migrations(name TEXT PRIMARY KEY)');
  for(const name of ['0000_avalon_rooms.sql','0001_room_voice.sql']){
    before.exec(await readFile(new URL('../drizzle/'+name,import.meta.url),'utf8'));
    before.prepare('INSERT INTO local_migrations VALUES (?)').run(name);
  }
  const old=JSON.parse(await readFile(new URL('./fixtures/v0-sealed-vote.json',import.meta.url),'utf8'));
  const token=randomBytes(32).toString('hex'),hash=createHash('sha256').update(token).digest('hex');
  const at=Date.now();
  t.mock.timers.enable({apis:['Date'],now:at});
  const write=before.prepare('INSERT INTO avalon_rooms(code,payload,revision,updated_at) VALUES(?,?,9,?)');
  const codes=[];
  for(let i=0;i<25;i++){
    const code=String(710000+i);
    codes.push(code);
    const room={...old,code};
    if(i===0)room.archivedReplay='é'.repeat(MAX_ROOM_BYTES/2+16_384);
    write.run(code,JSON.stringify({room,sessions:{[hash]:{id:old.hostId,recent:[]}}}),at);
  }
  before.close();
  const db=openLocalDatabase(file);t.after(()=>db.close());
  const owner='migration-owner-only-test-32-characters';
  const env={DB:db,OWNER_ADMIN_TOKEN:owner};
  async function api(url,method='GET',body,bearer=token){
    const request=new Request('https://game.test/api/'+url,{method,headers:{Authorization:'Bearer '+bearer,
      'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    return (await handleApi(request,env)).json();
  }
  assert.equal((await db.prepare('SELECT count(*) n FROM avalon_rooms').bind().first()).n,25);
  assert.equal((await api('rooms','POST',{name:'new'})).error,'QUOTA_ROOMS');
  const active=await api('rooms/'+codes[0]+'/state');
  assert.equal(active.state.me,old.hostId);
  assert.equal(active.state.phaseId,old.phaseId);
  assert.equal(active.state.private.role,old.roles[old.hostId]);
  assert.equal(active.revision,10);
  const saved=await db.prepare('SELECT payload FROM avalon_rooms WHERE code=?').bind(codes[0]).first();
  assert.equal(JSON.parse(saved.payload).room.archivedReplay.length,MAX_ROOM_BYTES/2+16_384);
  assert.ok(!JSON.stringify(active).includes('archivedReplay'));

  // The historical rooms remain recoverable for seven days, but do not take up
  // a live slot after their two-minute presence lease elapses.
  t.mock.timers.tick(ACTIVE_ROOM_LEASE+1);
  await api('admin/resources','PATCH',{maxRooms:1},owner);
  const race=await Promise.all([api('rooms/'+codes[0]+'/state'),api('rooms/'+codes[1]+'/state')]);
  assert.equal(race.filter(v=>v.state).length,1);
  assert.equal(race.filter(v=>v.error==='QUOTA_ROOM_DORMANT').length,1);
  const blocked=codes[race.findIndex(v=>v.error)];
  t.mock.timers.tick(ACTIVE_ROOM_LEASE+1);
  const restored=await api('rooms/'+blocked+'/state');
  assert.equal(restored.state.phaseId,old.phaseId);
  assert.equal(restored.state.private.role,old.roles[old.hostId]);
  assert.equal((await db.prepare('SELECT count(*) n FROM avalon_rooms').bind().first()).n,25);
});
