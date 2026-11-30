import test from 'node:test';
import assert from 'node:assert/strict';
import {publicAttempts,renderRecordPanel,recordLauncher,clampWidth} from '../public/match-records.js';
import {roomText} from '../public/play-i18n.js';

const proposal=(id,quest,yes,team=['p2','p4'])=>({
  id,quest,team,initialTeam:['p1','p4'],leaderId:'p2',approved:yes,
  votes:yes?{p1:true,p2:true,p3:true,p4:false,p5:false}:{p1:false,p2:false,p3:true,p4:false,p5:true},
  // Unknown/untrusted extra fields from a hypothetical adapter must never reach the ledger.
  roles:{p1:'SECRET_ROLE'},cards:{p2:'SECRET_CHOICE'},inspection:'SECRET_LOYALTY'
});
const mission=(id,quest,success,failCount)=>({
  id,quest,success,failCount,successCount:2-failCount,team:['p2','p4'],cardsByPlayer:{p2:'SECRET_SUBMITTER'}
});
function makeState(history,results,lang='en'){
 const players=Array.from({length:5},(_,i)=>({id:'p'+(i+1),seat:i+1,name:i===1?'<b>A</b>':'P'+(i+1)}));
 return {ctx:{lang},v:{players,phase:'mission',history,results,chat:[],private:{knownRoles:{p2:'SECRET_ALLY'}}},
   t:(key,data)=>roomText(lang,key,data),records:new Set(),closedRecords:new Set(),tab:'proposals',drawer:false,narrow:false};
}
test('attempt ledger links quests by attempt ID with targeting, retains rejection numbers and computes running scores',()=>{
 const history=[proposal('x',2,false),proposal('y',1,true),proposal('z',2,true)];
 const results=[mission('y',1,true,0),mission('z',2,false,1)];
 const rows=publicAttempts(history,results);
 assert.deepEqual(rows.map(({quest,attempt,questIndex})=>[quest,attempt,questIndex]),[[2,1,-1],[1,2,0],[2,1,1]]);
 assert.deepEqual(rows.map(r=>[r.yes,r.no]),[[2,3],[3,2],[3,2]]);
 assert.equal(rows[0].mission,null);assert.deepEqual(rows[1].mission.score,[1,0]);assert.deepEqual(rows[2].mission.score,[1,1]);
 assert.doesNotMatch(JSON.stringify(rows),/SECRET/);
});
test('legacy saves preserve missing initial nominations and match only an approved team to its anonymous result',()=>{
 const first=proposal(undefined,4,false),second=proposal(undefined,4,true);
 delete first.initialTeam;delete second.initialTeam;
 const result=mission(undefined,4,true,1);
 const v=makeState([first,second],[result],'zh'),rows=publicAttempts(v.v.history,v.v.results);
 assert.equal(rows[0].initialTeam,null);assert.equal(rows[0].mission,null);assert.equal(rows[1].mission.failCount,1);
 const html=renderRecordPanel(v,'');
 assert.match(html,/未记录/);assert.doesNotMatch(html,/SECRET/);
 assert.match(html,/data-record-field="failCount">1/);
 assert.match(html,/data-record-field="successCount">1/);
 assert.match(html,/data-record-field="score"/);
 assert.match(html,/data-record-seat="4" data-record-vote="no"/);
 assert.doesNotMatch(html,/\bcardsByPlayer\b|data-(mission|card)-(seat|player|submitter)/);
});
test('overview and details select the same proposal, distinguish failed quests from rejected teams, escape nicknames and preserve privacy',()=>{
 const s=makeState([proposal('r',1,false),proposal('s',1,true)],[mission('s',1,false,1)]);
 s.tab='overview';
 const overview=renderRecordPanel(s,'');
 assert.match(overview,/data-overview-index="1"/);assert.match(overview,/data-ledger-link="1"/);
 assert.match(overview,/data-records-latest/);assert.match(overview,/&lt;b&gt;A&lt;\/b&gt;/);assert.doesNotMatch(overview,/<b>A<\/b>|SECRET/);
 s.tab='proposals';s.closedRecords.add('1');s.records.add('0');
 const detail=renderRecordPanel(s,'');assert.match(detail,/data-record="0" open/);assert.doesNotMatch(detail,/data-record="1" open/);
 for(const f of ['initial','final','leader','yes','no','members','successCount','failCount','score'])
   assert.match(detail,new RegExp('data-record-field="'+f+'"'));
 assert.equal((detail.match(/data-open-mission="0"/g)??[]).length,2);
 assert.match(recordLauncher(s),/data-records-open/);
});
test('panel has exactly three accessible tabs, selects one, keeps notes distinct, and clamps resize',()=>{
 const s=makeState([],[]);s.tab='chat';s.narrow=true;s.drawer=true;
 const panel=renderRecordPanel(s,'<p>authorized room chat</p>');
 assert.equal((panel.match(/role="tab"/g)??[]).length,3);
 assert.equal((panel.match(/aria-selected="true"/g)??[]).length,1);
 assert.match(panel,/role="dialog" aria-modal="true"/);assert.match(panel,/authorized room chat/);assert.match(panel,/data-records-notes/);
 assert.equal(clampWidth(0),33.33);assert.equal(clampWidth(-450),26);assert.equal(clampWidth(800),46);
 assert.ok(!renderRecordPanel(makeState([],[]),'secret draft').includes('secret draft'));
});

test('live draft and settled proposals identify the players added and removed without inferring unknown legacy lineups',()=>{
  for(const lang of ['en','zh']){
    const saved=proposal('saved',1,true),same=proposal('same',2,false,['p4','p1']);
    const s=makeState([saved,same],[],lang);
    const rows=publicAttempts(s.v.history,s.v.results);
    assert.deepEqual(rows[0].changes,{added:['p2'],removed:['p1']});
    assert.deepEqual(rows[1].changes,{added:[],removed:[]});
    Object.assign(s.v,{phase:'discussion',settings:{voiceMode:'free'},leaderId:'p2',quest:3,attempt:2,
      initialTeam:['p1','p4'],team:['p3','p4']});
    const html=renderRecordPanel(s,'');
    const live=html.split('data-active-proposal')[1].split('</section>')[0];
    assert.match(live,/data-record-field="added"[^<]*><span[^>]*><b>3<\/b>/);
    assert.match(live,/data-record-field="removed"[^<]*><span[^>]*><b>1<\/b>/);
    assert.ok(html.includes(lang==='en'?'Same players':'队员未变'));
    assert.ok(!html.includes('SECRET'));
    delete saved.initialTeam;
    assert.equal(publicAttempts([saved])[0].changes,null);
  }
});
