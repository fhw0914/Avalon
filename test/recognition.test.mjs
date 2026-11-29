import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoom,joinRoom,applyAction,viewRoom,touchPlayer,activateCaretakers,advanceClock} from '../server/game.mjs';
import {assessBot} from '../server/strategy.mjs';

const time=1_950_000_000_000;
const allies=new Set(['assassin','morgana','mordred','minion']);
const ct=(r,id,type,data={},at=time)=>{
  const p=r.players.find(p=>p.id===id);
  applyAction(r,id,{type,phaseId:r.phaseId,...data},at,p.isBot||p.botControlled?'bot':'human');
};
function table(n,preset='recommended') {
  const r=createRoom('654321','host','Host',{capacity:n,botCount:Math.floor(n/2),
    preset,voiceMode:'free',lady:true,takeover:true,takeoverSeconds:15},time);
  while(r.players.length<n){
    const number=r.players.length+1;
    joinRoom(r,'h'+number,'Reader '+number,time);
  }
  for(const p of r.players) if(!p.isBot) ct(r,p.id,'ready',{ready:true});
  return r;
}
function expected(r,id) {
  if(!allies.has(r.roles[id]))return {};
  return Object.fromEntries(Object.entries(r.roles).filter(([other,role])=>other!==id && allies.has(role)));
}
function publicView(r,id,at=time) {
  const {me,private:own,...pub}=viewRoom(r,id,at);
  return pub;
}
function roleId(r,role) {return Object.keys(r.roles).find(id=>r.roles[id]===role);}

test('V3 custom role recognition covers all seats, roles, human/bot combinations, player counts and AI difficulties',()=>{
  const humanRoles=new Set(), botRoles=new Set();
  for(const n of [5,6,7,8,9,10]) for(const preset of ['basic','recommended']) {
    const r=table(n,preset);
    assert.deepEqual(viewRoom(r,r.hostId,time).private.knownRoles,{});
    ct(r,'host','start');
    const deck=Object.values(r.roles);
    for(let rotation=0;rotation<n;rotation++) {
      r.roles=Object.fromEntries(r.players.map((p,i)=>[p.id,deck[(i+rotation)%n]]));
      const pub=publicView(r,r.hostId);
      for(const p of r.players) {
        const v=viewRoom(r,p.id,time), role=v.private.role;
        (p.isBot?botRoles:humanRoles).add(role);
        assert.deepEqual(v.private.knownRoles,expected(r,p.id));
        assert.ok(!Object.hasOwn(v.private.knownRoles,p.id));
        assert.deepEqual(publicView(r,p.id),pub);
        assert.equal(v.revealed,null);
        assert.equal(JSON.stringify(pub).includes('"knownRoles"'),false);
        if (allies.has(role)) assert.deepEqual(Object.keys(v.private.knownRoles),v.private.known);
        if(role==='oberon') assert.deepEqual(v.private.known,[]);
        if(role==='merlin') {
          assert.deepEqual(v.private.known, r.players.filter(s=>['morgana','assassin','minion','oberon'].includes(r.roles[s.id])).map(s=>s.id));
        }
        if(role==='percival') {
          assert.deepEqual(v.private.known,r.players.filter(s=>['merlin','morgana'].includes(r.roles[s.id])).map(s=>s.id));
        }
      }
    }
    if(n===10 && preset==='recommended') {
      const morgana=roleId(r,'morgana');
      for(const id of Object.keys(r.roles).filter(id=>allies.has(r.roles[id]))) {
        const view=viewRoom(r,id,time);
        for(const difficulty of ['easy','normal','hard','expert']) {
          const belief=assessBot(view,{difficulty}).players;
          assert.ok(Math.abs(belief[morgana].morgana-1)<1e-8);
          assert.ok(Object.entries(belief).filter(([i])=>i!==morgana).every(([,v])=>v.morgana<1e-8));
        }
      }
    }
  }
  assert.equal(botRoles.size,8);
  assert.deepEqual(botRoles,humanRoles);
});

test('swapping roles indistinguishable to Merlin, Percival, Oberon or an ordinary loyal player preserves the entire authorized packet and AI beliefs',()=>{
  const r=table(10);
  ct(r,'host','start');
  for(const [observer,one,two] of [['merlin','assassin','morgana'],['percival','merlin','morgana'],
    ['oberon','assassin','mordred'],['loyal','assassin','loyal']]) {
    const id=roleId(r,observer), a=roleId(r,one);
    const b=Object.keys(r.roles).find(i=>i!==id && r.roles[i]===two);
    const before=structuredClone(viewRoom(r,id,time));
    [r.roles[a],r.roles[b]]=[r.roles[b],r.roles[a]];
    const after=viewRoom(r,id,time);
    assert.deepEqual(after,before);
    assert.deepEqual(assessBot(after,{difficulty:'expert'}),assessBot(before,{difficulty:'expert'}));
    [r.roles[a],r.roles[b]]=[r.roles[b],r.roles[a]];
  }
});

test('public attempt records retain both teams and every revealed vote; missions discard individual cards and the Lady reveals only to her holder',()=>{
  const r=table(10);
  ct(r,'host','start');
  for(const p of r.players)ct(r,p.id,'confirm');
  const ids=r.players.map(p=>p.id);
  let now=time;
  for(let attempt=1;attempt<=3;attempt++) {
    const v=viewRoom(r,'host',now),q=v.quest,leader=r.leaderId,n=v.questSizes[q-1];
    const initial=ids.slice(0,n),sabotage=roleId(r,'assassin');
    const final=[sabotage,...ids.filter(id=>id!==sabotage).slice(-n+1)];
    ct(r,leader,'initialTeam',{quest:q,team:initial},now);
    while(r.phase==='discussion') {
      const v=viewRoom(r,leader,now);
      ct(r,v.discussion.speakerId,'endVoiceTurn',{epoch:v.voice.epoch},now);
    }
    ct(r,leader,'finalTeam',{quest:q,team:final},now);
    const ballot=Object.fromEntries(ids.map((id,i)=>[id,attempt===1?i<5:i<6]));
    for(const id of ids.slice(0,-1)) ct(r,id,'vote',{approve:ballot[id]},now);
    for(const id of ids) {
      const snapshot=viewRoom(r,id,now);
      assert.equal(snapshot.history.length,attempt-1);
      assert.ok(!Object.hasOwn(snapshot,'votes'));
      assert.ok(snapshot.players.every(p=>!Object.hasOwn(p,'approve')));
    }
    ct(r,ids.at(-1),'vote',{approve:ballot[ids.at(-1)]},now);
    const h=r.history.at(-1);
    assert.equal(h.quest,q);
    assert.equal(h.attempt,attempt===2?2:1);
    assert.equal(h.leaderId,leader);
    assert.deepEqual(h.initialTeam,initial);
    assert.deepEqual(h.team,final);
    assert.deepEqual(h.votes,ballot);
    assert.equal(h.yes,attempt===1?5:6);
    assert.equal(h.no,attempt===1?5:4);
    assert.equal(h.approved,attempt!==1);
    now=r.revealState.endsAt;
    advanceClock(r,now);
    if(attempt===1)continue;
    for(const id of final) ct(r,id,'mission',{success:attempt===2||id!==sabotage},now);
    assert.deepEqual(r.cards,{});
    const result=r.results.at(-1);
    assert.deepEqual(Object.keys(result).sort(),['quest','team','leaderId','success','failCount','successCount',
      'id','attempt','threshold','goodScore','evilScore','nextPhase','nextLeaderId'].sort());
    assert.equal(result.id,h.id);
    assert.deepEqual(result.team,final);
    assert.equal(result.failCount,attempt===3?1:0);
    assert.equal(result.successCount,n-result.failCount);
    assert.equal(result.goodScore,1);
    assert.equal(result.evilScore,attempt===3?1:0);
    for(const p of r.players) assert.deepEqual(viewRoom(r,p.id,now).results.at(-1),result);
    now=r.revealState.endsAt;advanceClock(r,now);
  }
  assert.equal(r.phase,'lady');
  const holder=r.ladyId,target=r.players.find(p=>p.id!==holder).id;
  ct(r,holder,'inspect',{target},now);
  for(const p of r.players) {
    const v=viewRoom(r,p.id,now);
    assert.equal(v.private.inspections.length,p.id===holder?1:0);
    assert.deepEqual(v.chat.findLast(m=>m.event==='ladyPassed').data,{from:holder,target});
    assert.deepEqual(v.private.knownRoles,expected(r,p.id));
  }
});

test('reconnect recovers exactly the human seat’s own role map after temporary AI control',()=>{
  const r=table(10);
  ct(r,'host','start');
  const id='host', evil=roleId(r,'assassin');
  [r.roles[id],r.roles[evil]]=[r.roles[evil],r.roles[id]];
  const seen=viewRoom(r,id,time).private.knownRoles;
  assert.equal(Object.keys(seen).length,2);
  ct(r,id,'leave',{},time+1);
  for(const p of r.players.filter(p=>!p.isBot&&p.id!==id))touchPlayer(r,p.id,time+16_000);
  activateCaretakers(r,time+16_000);
  const caretaker=viewRoom(r,id,time+16_000);
  assert.ok(caretaker.players.find(p=>p.id===id).botControlled);
  assert.deepEqual(caretaker.private.knownRoles,seen);
  const restored=JSON.parse(JSON.stringify(r));
  touchPlayer(restored,id,time+18_000);
  assert.deepEqual(viewRoom(restored,id,time+18_000).private.knownRoles,seen);
  assert.deepEqual(viewRoom(restored,roleId(r,'oberon'),time+18_000).private.knownRoles,{});
});
