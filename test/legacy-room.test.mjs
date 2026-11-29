import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {openLocalDatabase} from '../server/local.mjs';
import {handleApi} from '../server/api.mjs';

// Both room snapshots were serialized directly by server/game.mjs at commit df8bd62.
// Credentials are created anew for each test using the same v0 hash/session envelope.
async function oldRoom(t,name) {
  const legacy=JSON.parse(await readFile(new URL('./fixtures/v0-'+name+'.json',import.meta.url),'utf8'));
  const db=openLocalDatabase(':memory:');
  t.after(()=>db.close());
  const sessions={}, tokens={};
  for (const p of legacy.players) {
    const token=randomBytes(32).toString('hex');
    tokens[p.id]=token;
    sessions[createHash('sha256').update(token).digest('hex')]={id:p.id,recent:[]};
  }
  await db.prepare('INSERT INTO avalon_rooms(code,payload,updated_at) VALUES(?,?,?)')
    .bind(legacy.code,JSON.stringify({room:legacy,sessions}),Date.now()).run();
  async function req(id,action) {
    const headers={Authorization:'Bearer '+tokens[id]};
    if (action) headers['Content-Type']='application/json';
    const url='https://legacy-room.invalid/api/rooms/'+legacy.code+'/'+(action?'action':'state');
    const response=await handleApi(new Request(url, {headers,method:action?'POST':'GET',
      body:action?JSON.stringify({action,requestId:crypto.randomUUID()}):undefined}),{DB:db});
    return [response.status,await response.json()];
  }
  async function ok(id,action) {
    const [status,payload]=await req(id,action);
    assert.equal(status,200,JSON.stringify(payload));
    return payload.state;
  }
  return {legacy,req,ok};
}

test('unedited v0 lobby resumes through HTTP, receives new defaults, can fill with bots and start',async t=>{
  const {legacy,ok}=await oldRoom(t,'lobby');
  const view=await ok('old1');
  assert.equal(view.phaseId,legacy.phaseId);
  assert.equal(view.settings.botCount,0);
  assert.equal(view.settings.voiceEnabled,true);
  assert.equal(view.me,legacy.hostId);
  assert.equal(view.players[0].isBot,false);
  assert.equal(view.voice.channel,'public');
  const changed=await ok('old1',{type:'settings',settings:{botCount:4}});
  assert.equal(changed.players.filter(p=>p.isBot && p.ready).length,4);
  await ok('old1',{type:'ready',ready:true});
  const reveal=await ok('old1',{type:'start',phaseId:view.phaseId});
  assert.equal(reveal.phase,'reveal');
  assert.ok(reveal.private.role);
});

test('unedited v0 in-progress room resumes from sealed vote through normal HTTP, preserving identity and prior chat',async t=>{
  const {legacy,req,ok}=await oldRoom(t,'sealed-vote');
  const v=await ok('old1'), outsider=await ok('old2');
  assert.equal(v.phase,'vote');
  assert.equal(v.gameId,legacy.gameId);
  assert.equal(v.phaseId,legacy.phaseId);
  assert.equal(v.private.role,legacy.roles.old1);
  assert.equal(v.private.voted,true);
  const [assassin,minion,merlin,loyal]=await Promise.all(['old4','old3','old1','old2'].map(id=>ok(id)));
  assert.deepEqual(assassin.private.knownRoles,{old3:'minion'});
  assert.deepEqual(minion.private.knownRoles,{old4:'assassin'});
  assert.deepEqual(merlin.private.knownRoles,{});
  assert.deepEqual(loyal.private.knownRoles,{});
  assert.equal(v.revealed,null);
  assert.equal(v.history.length,0);
  assert.equal(outsider.private.voted,false);
  assert.ok(!Object.hasOwn(v,'votes'));
  assert.ok(v.chat.some(x=>x.text==='Do we agree on this team?' && !x.channel));
  assert.equal(v.voice.channel,'off');
  assert.equal((await req('old1',{type:'vote',approve:true,phaseId:v.phaseId}))[1].error,'DUPLICATE');
  for(const p of legacy.players.slice(1)) await ok(p.id,{type:'vote',approve:true,phaseId:v.phaseId});
  const mission=await ok('old5');
  assert.equal(mission.phase,'mission');
  assert.equal(mission.history[0].votes.old1,false);
  assert.equal(mission.settings.takeover,false);
  for(const id of mission.team) await ok(id,{type:'mission',success:true,phaseId:mission.phaseId});
  const next=await ok('old1');
  assert.equal(next.phase,'propose');
  assert.equal(next.results[0].successCount,2);
  assert.equal(next.private.role,legacy.roles.old1);
  assert.equal(next.private.submitted,false);
});

test('a resumed unversioned table keeps V1 through game end and starts its rematch on V2',async t=>{
  const {legacy,ok}=await oldRoom(t,'sealed-vote');
  let v=await ok('old1');
  for(const p of legacy.players.slice(1)) v=await ok(p.id,{type:'vote',approve:false,phaseId:v.phaseId});
  for(let rejection=2;rejection<=5;rejection++) {
    assert.equal(v.phase,'propose');
    v=await ok(v.leaderId,{type:'propose',quest:1,team:['old1','old2'],phaseId:v.phaseId});
    for (const p of legacy.players) v=await ok(p.id,{type:'vote',approve:false,phaseId:v.phaseId});
  }
  assert.equal(v.flowVersion,1);
  assert.equal(v.phase,'ended');
  assert.equal(v.ending,'fiveRejections');
  v=await ok('old1',{type:'rematch',phaseId:v.phaseId});
  assert.equal(v.flowVersion,2);
  assert.equal(v.phase,'lobby');
  assert.deepEqual(v.players.map(p=>p.seat),[1,2,3,4,5]);
  for(const p of legacy.players) await ok(p.id,{type:'ready',ready:true});
  v=await ok('old1',{type:'start',phaseId:v.phaseId});
  for(const p of legacy.players) v=await ok(p.id,{type:'confirm',phaseId:v.phaseId});
  assert.equal(v.phase,'initialTeam');
  assert.equal(v.discussion.order.at(-1),v.leaderId);
  assert.notEqual(v.gameId,legacy.gameId);
});
