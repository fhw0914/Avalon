import test from 'node:test';
import assert from 'node:assert/strict';
import {getDeck,createRoom,joinRoom,applyAction,viewRoom} from '../server/game.mjs';
import {assessBot,decideBot,botSpeech} from '../server/strategy.mjs';

const expert={difficulty:'expert',personality:'analytical',rng:()=>.5};
function roomFor(capacity=10,preset='recommended') {
  const r=createRoom('345789','p1','Seat 1',{capacity,preset},100);
  for(let i=2;i<=capacity;i++)joinRoom(r,'p'+i,'Seat '+i,100);
  for(const p of r.players)applyAction(r,p.id,{type:'ready',ready:true},101);
  applyAction(r,'p1',{type:'start',phaseId:r.phaseId},102);
  const deck=getDeck(r.settings);
  r.roles=Object.fromEntries(r.players.map((p,i)=>[p.id,deck[i]]));
  for(const p of r.players)applyAction(r,p.id,{type:'confirm',phaseId:r.phaseId},103);
  return r;
}
const idOf=(r,role)=>Object.keys(r.roles).find(id=>r.roles[id]===role);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);
const seed=initial=>{let state=initial>>>0;return()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/2**32;};};
const publicQuest=(quest,team,failCount)=>({quest,team,leaderId:team[0],success:failCount===0 || (quest===4&&failCount===1),failCount,successCount:team.length-failCount});

test('all projected seats infer normalized faction and special-role distributions',()=>{
  for(const n of [5,6,7,8,9,10])for(const preset of ['basic','recommended']){
    const r=roomFor(n,preset);
    for(const p of r.players){
      const v=viewRoom(r,p.id);
      const model=assessBot(v,expert);
      const rows=Object.values(model.players);
      near(rows.reduce((s,a)=>s+a.evil,0),v.deck.filter(x=>!['merlin','percival','loyal'].includes(x)).length);
      near(rows.reduce((s,a)=>s+a.merlin,0),1);
      near(rows.reduce((s,a)=>s+a.morgana,0),Number(v.deck.includes('morgana')));
      near(model.players[v.me][v.private.faction],1);
      for(const a of rows){near(a.good+a.evil,1);assert.ok(a.merlin<=a.good+1e-10 && a.morgana<=a.evil+1e-10);}
    }
  }
});
test('expert respects Mordred and Oberon blind spots, Percival ambiguity and private Lady results',()=>{
  const r=roomFor();
  for(const role of ['merlin','percival','assassin','morgana','mordred','oberon','loyal']){
    const v=viewRoom(r,idOf(r,role));
    const m=assessBot(v,expert).players;
    if(role==='merlin'){
      for(const id of v.private.known)near(m[id].evil,1);
      assert.ok(m[idOf(r,'mordred')].evil<.5);
    }
    if(role==='assassin')assert.ok(m[idOf(r,'oberon')].evil<.5);
    if(role==='percival'){
      for(const c of v.private.known){near(m[c].merlin,.5);near(m[c].morgana,.5);}
      assert.ok(Object.entries(m).every(([id,row])=>v.private.known.includes(id) || row.merlin===0 && row.morgana===0));
    }
    if(role==='oberon') assert.ok(m[idOf(r,'assassin')].evil<.6);
  }
  const v=viewRoom(r,idOf(r,'loyal'));
  v.private.inspections=[{target:idOf(r,'morgana'),faction:'evil'}];
  near(assessBot(v,expert).players[idOf(r,'morgana')].evil,1);
  assert.ok(assessBot(viewRoom(r,idOf(r,'oberon')),expert).players[idOf(r,'morgana')].evil<.6);
});
test('identical legal observations give identical beliefs and seeded choices irrespective of unobserved roles',()=>{
  const r=roomFor(), id=idOf(r,'loyal');
  r.leaderId=id;
  const baseline=structuredClone(viewRoom(r,id));
  [r.roles.p1,r.roles.p8]=[r.roles.p8,r.roles.p1];
  r.cards={p1:false}; r.inspections.p9=[{target:'p1',faction:'evil'}];
  const second=viewRoom(r,id);
  // A count of already submitted cards is public in a mission. It cannot affect this proposal.
  for(const key of ['revealed','roles','cards','votes','secrets','notes','inspections','token']){
    Object.defineProperty(second,key,{get(){throw new Error('Accessed non-strategic field '+key);}});
  }
  assert.deepEqual(assessBot(baseline,expert),assessBot(second,expert));
  assert.deepEqual(decideBot(baseline,{...expert,rng:seed(42)}),decideBot(second,{...expert,rng:seed(42)}));
  assert.deepEqual(botSpeech(baseline,{...expert,rng:seed(42)}),botSpeech(second,{...expert,rng:seed(42)}));
});
test('public card totals constrain possibilities, including a successful fourth Quest with a single Fail',()=>{
  const r=roomFor(7);
  const v=viewRoom(r,idOf(r,'loyal'));
  const target=v.players.find(p=>p.id!==v.me).id;
  const team=[v.me,...v.players.filter(p=>p.id!==v.me).slice(0,3).map(p=>p.id)];
  v.team=team;
  v.results=[publicQuest(4,team,1)];
  const after=assessBot(v,expert);
  assert.ok(team.reduce((s,id)=>s+after.players[id].evil,0)>=1-1e-8);
  const one=assessBot({...v,quest:1},expert).teamRisk;
  const two=assessBot({...v,quest:4},expert).teamRisk;
  assert.ok(one>two);
  // On a genuine two-person first Quest an ordinary Good seat can infer that
  // their teammate submitted the only Fail. A Success alone does not clear them.
  v.results=[publicQuest(1,[v.me,target],1)];
  near(assessBot(v,expert).players[target].evil,1);
  v.results=[publicQuest(1,[v.me,target],0)];
  const inferred=assessBot(v,expert);
  assert.ok(inferred.players[target].evil>0 && inferred.players[target].evil<1);
});
test('reads bilingual public claims and checks stated voting intentions against revealed ballots',()=>{
  const r=roomFor(7);
  const v=viewRoom(r,idOf(r,'loyal'));
  const other=v.players.find(p=>p.id!==v.me).id;
  const prefer=v.players.filter(p=>p.id!==v.me && p.id!==other)[0];
  v.history=[{quest:1,leaderId:other,team:[v.me,other],votes:Object.fromEntries(v.players.map(p=>[p.id,false])),approved:false}];
  v.chat=[{at:120,playerId:other,text:'I support this team.'},{at:121,event:'teamRejected'},
    {at:122,playerId:prefer.id,text:'我是梅林。'}];
  const easy=assessBot(v,{difficulty:'easy'}).players;
  assert.equal(easy[other].contradictions,1);
  const withClaim=easy[prefer.id].merlin;
  const without=assessBot({...v,chat:v.chat.slice(0,2)},{difficulty:'easy'}).players[prefer.id].merlin;
  assert.ok(withClaim>without);
});
test('each difficulty and independent temperament alter beliefs or behavior at the same information boundary',()=>{
  const r=roomFor(7);
  const v=viewRoom(r,idOf(r,'loyal'));
  const target=v.players.find(p=>p.id!==v.me).id, others=v.players.filter(p=>p.id!==v.me && p.id!==target);
  v.results=[publicQuest(1,[target,others[1].id],1),publicQuest(2,[v.me,others[2].id,others[3].id],0)];
  v.history=[{quest:1,leaderId:target,team:[target,others[1].id],votes:Object.fromEntries(v.players.map((p,i)=>[p.id,i%2===0])),approved:true}];
  const probabilities=['easy','normal','hard','expert'].map(d=>assessBot(v,{difficulty:d}).players[target].evil.toFixed(8));
  assert.equal(new Set(probabilities).size,4);
  v.phase='vote'; v.team=[others[1].id,target,others[4].id]; v.leaderId=otherId(v,v.me);
  function otherId(view,exclude){return view.players.find(p=>p.id!==exclude).id;}
  const resultFor=personality=>Array.from({length:100},(_,i)=>decideBot(v,{difficulty:'normal',personality,rng:()=>i/100}).approve).filter(Boolean).length;
  // Compare all proposals, avoiding a single result so compelling both styles agree.
  let differences=0;
  for(const a of others){for(const b of others){if(a.id===b.id)continue;v.team=[v.me,a.id,b.id];differences+=Number(resultFor('aggressive')!==resultFor('cautious'));if(differences)break;}if(differences)break;}
  assert.ok(differences>0);
});
test('role-conditioned mission play, final rejection, Lady selection and assassination stay legal',()=>{
  const r=roomFor();
  for(const p of r.players){
    const v=viewRoom(r,p.id);
    v.phase='mission';v.team=[p.id];
    const outcome=decideBot(v,{...expert,rng:()=>.99});
    assert.equal(outcome.type,'mission');
    if(v.private.faction==='good')assert.equal(outcome.success,true);
    v.private.submitted=true;assert.equal(decideBot(v,expert),null);
    v.private.submitted=false;v.phase='vote';v.rejections=4;v.leaderId=v.me;
    assert.equal(decideBot(v,expert).approve,v.private.faction==='good');
    v.phase='lady';v.ladyId=v.me;v.ladyUsed=v.players.filter(x=>x.id!==v.me).slice(0,8).map(x=>x.id);
    const legal=v.players.find(x=>x.id!==v.me && !v.ladyUsed.includes(x.id)).id;
    assert.equal(decideBot(v,expert).target,legal);
    v.phase='assassinate';v.private.assassinTargets=r.players.filter(x=>['merlin','loyal','percival'].includes(r.roles[x.id])).map(x=>x.id);
    if(v.private.role==='assassin')assert.ok(v.private.assassinTargets.includes(decideBot(v,expert).target));
    else assert.equal(decideBot(v,expert),null);
  }
});
test('assassination discussion is private; vote, mission, reveal and Lady stages are silent',()=>{
  const r=roomFor();
  for(const p of r.players){
    const v=viewRoom(r,p.id);
    for(const phase of ['vote','mission','reveal','lady','ended'])assert.equal(botSpeech({...v,phase},expert),null);
    v.phase='assassinate';
    assert.equal(botSpeech(v,expert),null);
    const phrase=botSpeech(v,{...expert,channel:'evil'});
    if(v.private.faction==='evil')assert.ok(phrase.zh && phrase.en);
    else assert.equal(phrase,null);
  }
});
test('Evil teammates can debate Merlin after the third success; the same guess in a different phase has no weight',()=>{
  const r=roomFor(7), id=idOf(r,'assassin'), supposed=idOf(r,'loyal');
  r.phase='assassinate';
  const v=viewRoom(r,id);
  const before=assessBot(v,expert).players[supposed].merlin;
  v.chat.push({playerId:idOf(r,'morgana'),channel:'evil',at:120,bilingual:{en:'I lean toward seat '+v.players.find(p=>p.id===supposed).seat+'.'}});
  assert.ok(assessBot(v,expert).players[supposed].merlin>before);
  v.phase='propose';
  const withPrivate=assessBot(v,expert).players;
  v.chat=[];
  assert.deepEqual(assessBot(v,expert).players,withPrivate);
});
test('every role can use each approach, so public phrasing is not a hidden-role fingerprint',()=>{
  const r=roomFor(), target=r.players[0].id;
  for(const p of r.players){
    const v=viewRoom(r,p.id);
    v.leaderId=target;
    const styles=new Set();
    for(let i=0;i<8;i++){
      // Selection includes proposed subject, a shared-approach draw and final line.
      let calls=0;
      const rng=()=>{
        calls++;
        if(calls===v.players.length)return (i+.2)/8;
        if(calls===v.players.length+1)return .45;
        return .4;
      };
      const text=botSpeech(v,{difficulty:'hard',personality:'analytical',rng});
      styles.add(text.en.replace(/seat \d+/gi,'seat X'));
      assert.ok(text.zh.length && text.en.length<300);
    }
    assert.equal(styles.size,8);
  }
});
