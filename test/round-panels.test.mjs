import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAction,createRoom,joinRoom,viewRoom,advanceClock} from '../server/game.mjs';
import {roomText} from '../public/play-i18n.js';
import {numberedTable,seatReadback,privateClues,secretKnowledge,discussionPanel,roundResult,resultRecord,teamPhase} from '../public/round-panels.js';

const time=1_900_000_000_000;
function create(capacity=10,settings={}) {
  const room=createRoom('012345','p1','First <player>',{capacity,preset:'recommended',...settings},time);
  for(let i=2;i<=capacity;i++)joinRoom(room,'p'+i,'Guest '+i,time);
  return room;
}
function act(room,id,type,payload={}) {
  applyAction(room,id,{type,phaseId:room.phaseId,...payload},time);
}
function start(room) {
  for(const p of room.players)act(room,p.id,'ready',{ready:true});
  act(room,room.hostId,'start');
}
function state(room,id,lang='en',extra={}) {
  return {v:viewRoom(room,id,time),t:(key,args)=>roomText(lang,key,args),ctx:{lang},...extra};
}
function attr(html,key){return [...html.matchAll(new RegExp(' '+key+'="([^"]*)"', 'g'))].map(m=>m[1]);}

test('waiting table preserves the seat numbers of everyone around a real empty seat',()=>{
  const r=create(5);
  act(r,'p3','leave');
  const html=numberedTable(state(r,'p1'));
  assert.deepEqual(attr(html,'data-seat-number'),['1','2','3','4','5']);
  assert.match(html,/class="rt-seat empty" data-seat-number="3"/);
  assert.ok(html.includes('First &lt;player&gt;'));assert.ok(!html.includes('First <player>'));
  act(r,'p1','takeSeat',{seat:3,occupant:null});
  const moved=numberedTable(state(r,'p1','zh'));
  assert.match(moved,/data-seat-id="p1" data-seat-number="3"/);
  assert.match(moved,/class="rt-seat empty" data-seat-number="1"/);
});

test('all table sizes pair each outer nickname with a separate clockwise brass number',()=>{
  for(let n=5;n<=10;n++) {
    const r=create(n), table=numberedTable(state(r,'p1'));
    const seats=Array.from({length:n},(_,i)=>String(i+1));
    assert.deepEqual(attr(table,'data-plaque-seat'),seats);
    assert.deepEqual(attr(table,'data-seat-number'),seats);
    assert.deepEqual(attr(table,'data-public-seat'),r.players.map(p=>p.id));
    for(const clutter of ['rt-avatar','data-seat-mic','rt-human-badge','rt-online','rt-seat-meta']){
      assert.ok(!table.includes(clutter));
    }
    start(r);
    for(const p of r.players)act(r,p.id,'confirm');
    const s=state(r,r.leaderId);
    const editable=numberedTable(s);
    assert.deepEqual(attr(editable,'data-plaque-player'),r.players.map(p=>p.id));
    assert.deepEqual(attr(editable,'data-draft-seat'),r.players.map(p=>p.id));
    assert.deepEqual(attr(editable,'data-public-seat'),[]);
    const first=r.players[0].id;
    act(r,r.leaderId,'draft',{quest:1,team:[first]});
    const draft=numberedTable(state(r,r.leaderId));
    assert.match(draft,/data-plaque-player="[^"]+" aria-label="[^"]*" aria-pressed="true"/);
    assert.ok(draft.includes('data-draft-seat="'+first+'" aria-pressed="true"'));
    assert.ok(!draft.match(/<button[^>]*data-draft-seat[^>]*>[^<]*<button/));
    assert.equal(seatReadback(s,'missing'),null);
    assert.ok(seatReadback(s,first)[1].includes('First &lt;player&gt;'));
  }
});

test('private role panel, prominent banner and seat marks show only each player’s legally visible seats',()=>{
  const seen=new Set();
  for(const preset of ["basic","recommended"]){
   const r=create(10,{preset});start(r);
   for(const me of r.players){
    for(const lang of ['zh','en']){
      const s=state(r,me.id,lang),{role,known,knownType}=s.v.private;
      seen.add(role);
      const actual=s.v.players.filter(p=>known.includes(p.id)).map(p=>String(p.seat));
      assert.deepEqual(attr(privateClues(s),'data-clue-seat'),actual);
      const ownBoard=numberedTable(s);
      assert.deepEqual(attr(ownBoard,'data-own-role'),[role]);
      const ownSeat=ownBoard.split('data-seat-id="'+me.id+'"')[1].split('</div>')[0];
      assert.ok(ownSeat.includes('data-room-action="showCard" data-own-role="'+role+'"'));
      assert.deepEqual(attr(secretKnowledge(s),'data-known-seat'),actual);
      assert.deepEqual(attr(numberedTable(s),'data-private-seat-mark'),actual.map(()=>knownType));
      const authorized=known.map(id=>s.v.private.knownRoles[id]).filter(Boolean);
      const card=secretKnowledge(s),banner=privateClues(s),board=numberedTable(s);
      assert.deepEqual(attr(card,'data-known-role'),authorized);
      assert.deepEqual(attr(banner,'data-known-role'),authorized);
      assert.deepEqual(attr(board,'data-private-seat'),known);
      assert.deepEqual(attr(card,'data-known-player'),known);
      assert.deepEqual(attr(board,'data-known-role'),[]);
      for(const name of authorized){
        assert.ok(banner.includes(s.t(name)));assert.ok(card.includes(s.t(name)));
      }
      if(['merlin','percival','loyal','oberon'].includes(role))assert.equal(authorized.length,0);
      else assert.equal(authorized.length,known.length);
      assert.equal(attr(privateClues({...s,cluesHidden:true}),'data-clue-seat').length,0);
      assert.equal(attr(numberedTable({...s,cluesHidden:true}),'data-private-seat-mark').length,0);
      assert.ok(privateClues(s).includes('data-private-clues'));
      if(role==='percival'){
        const html=secretKnowledge(s);
        assert.equal(actual.length,2);
        assert.equal(html.split('<small>'+s.t('candidateRow')+'</small>').length-1,2);
      }
      if(role==='oberon')assert.ok(privateClues(s).includes(s.t('oberonIsolation')));
    }
  }
  }
  assert.equal(seen.size,8);
});

test('initial/final actions and clockwise order use the same authoritative view with microphone disabled',()=>{
  const r=create(5,{voiceMode:'sequential',voiceEnabled:false,voiceTurnSeconds:30});
  start(r);
  const players=r.players.map(p=>p.id),leader=r.leaderId, team=players.slice(0,2);
  for(const id of players)act(r,id,'confirm');
  assert.ok(teamPhase(state(r,leader)).includes('data-room-action="initialTeam"'));
  act(r,leader,'initialTeam',{quest:1,team});
  const order=state(r,leader).v.discussion.order;
  assert.equal(order.at(-1),leader);
  for(const id of order.slice(0,-1)){
    const s=state(r,id);
    assert.equal(s.v.voice.channel,'off');assert.equal(s.v.discussion.speakerId,id);
    const html=discussionPanel(s);
    const table=numberedTable(s);
    assert.deepEqual(attr(table,'data-current-speaker'),[id]);
    assert.deepEqual(attr(table,'data-speaker-time'),[id]);
    assert.ok(!html.includes('data-turn-seat'));
    assert.ok(html.includes('data-room-action="endVoiceTurn"'));
    assert.ok(!discussionPanel(state(r,leader)).includes('data-room-action="endVoiceTurn"'));
    assert.ok(!html.includes('data-room-action="finalTeam"'));
    act(r,id,'endVoiceTurn',{epoch:s.v.voice.epoch});
  }
  assert.equal(r.phase,'finalTeam');assert.ok(teamPhase(state(r,leader)).includes('data-room-action="finalTeam"'));
  assert.ok(!teamPhase(state(r,players.find(p=>p!==leader))).includes('data-room-action="finalTeam"'));
});

test('reveal shows all named team ballots together and only anonymous quest totals; records reopen',()=>{
  const r=create(5,{voiceMode:'free',revealSeconds:8});start(r);
  const ids=r.players.map(p=>p.id),l=r.leaderId,team=ids.slice(0,2);
  for(const id of ids)act(r,id,'confirm');
  act(r,l,'initialTeam',{quest:1,team});
  act(r,l,'finalTeam',{quest:1,team});
  for(const id of ids.slice(0,-1))act(r,id,'vote',{approve:true});
  assert.equal(state(r,l).v.reveal,null);
  act(r,ids.at(-1),'vote',{approve:false});
  const s=state(r,l),ballot=roundResult(s,s.v.reveal,true);
  assert.deepEqual(attr(ballot,'data-vote-seat'),['1','2','3','4','5']);
  assert.ok(ballot.includes('4</b>'));assert.ok(ballot.includes('Team approved'));
  assert.equal(resultRecord(s,'vote',0).yes,4);
  advanceClock(r,time+8000);assert.equal(r.phase,'mission');
  for(const id of ids){
    const table=numberedTable(state(r,id));
    assert.deepEqual(attr(table,'data-team-state'),['final']);
    assert.deepEqual(attr(table,'data-team-seat'),['1','2']);
  }
  for(const id of team)act(r,id,'mission',{success:true});
  const next=state(r,l),result=roundResult(next,next.v.reveal,true);
  assert.deepEqual(attr(numberedTable(next),'data-team-seat'),['1','2']);
  assert.ok(result.includes('Quest succeeded'));assert.ok(result.includes(next.t('anonymousOnly')));
  assert.equal(attr(result,'data-vote-seat').length,0);
  assert.ok(!result.includes('individualCards'));assert.equal(resultRecord(next,'mission',0).successCount,2);
});

test('every viewer sees the same live initial and final lineup, shield markers and count through voting and rejection',()=>{
  for(const mode of ['sequential','free']){
    const r=create(8,{voiceMode:mode,targeting:true,revealSeconds:2,voiceTurnSeconds:60});
    start(r);
    const leader=r.leaderId,ids=r.players.map(p=>p.id);
    for(const id of ids)act(r,id,'confirm');
    const action=(type,team)=>act(r,leader,type,{quest:2,team:team.map(n=>'p'+n)});
    function verify(stage,seats){
      for(const [index,id] of ids.entries()){
        const s=state(r,id,index%2?'en':'zh'),html=numberedTable(s);
        assert.deepEqual(attr(html,'data-team-state'),[stage]);
        assert.deepEqual(attr(html,'data-team-seat'),seats.map(String));
        assert.equal((html.match(/ data-team-shield\b/g)||[]).length,seats.length);
        assert.equal((html.match(/\bin-team\b/g)||[]).length,2*seats.length);
        assert.ok(html.includes('>'+seats.length+' / '+s.v.questSizes[s.v.quest-1]+'</small>'));
        if(mode==='free'){
          assert.deepEqual(attr(html,'data-current-speaker'),[]);assert.deepEqual(attr(html,'data-speaker-time'),[]);
          if(r.phase==='discussion'){
            assert.equal(attr(html,'data-draft-seat').length,id===leader?8:0);
            const controls=discussionPanel(s);
            assert.equal(controls.includes('data-room-action="finalTeam"'),id===leader);
            assert.ok(!controls.includes('endVoiceTurn'));
            if(id===leader)assert.equal(controls.includes(' disabled'),seats.length!==4);
          }
        }
      }
    }
    verify('draft',[]);
    action('draft',[8,5]);verify('draft',[5,8]);
    action('initialTeam',[8,3,5,7]);verify('initial',[3,5,7,8]);
    if(mode==='sequential'){
      while(r.phase==='discussion'){
        const v=viewRoom(r,leader,time);act(r,v.discussion.speakerId,'endVoiceTurn',{epoch:v.voice.epoch});
      }
      verify('revising',[3,5,7,8]);
    }
    action('draft',[3,5,8]);verify('revising',[3,5,8]);
    action('draft',[3,5,6,8]);verify('revising',[3,5,6,8]);
    action('finalTeam',[3,5,6,8]);verify('final',[3,5,6,8]);
    for(const id of ids)act(r,id,'vote',{approve:false});
    verify('final',[3,5,6,8]);
    advanceClock(r,r.revealState.endsAt);
    verify('draft',[]);
  }
});

test('known allies stay visible through every active phase and end with the game',()=>{
  const room=create(7,{lady:true,extraDiscussion:true,voiceMode:'sequential',revealSeconds:2});
  assert.equal(privateClues(state(room,'p1')),'');
  start(room);
  const players=room.players.map(p=>p.id);
  const assassin=players.find(id=>state(room,id).v.private.role==='assassin');
  const opening=state(room,assassin).v;
  const knownSeats=opening.players.filter(p=>opening.private.known.includes(p.id)).map(p=>String(p.seat));
  assert.ok(knownSeats.length);
  const phases=new Set();
  let now=time;
  function check() {
    const s=state(room,assassin);
    phases.add(room.phase);
    assert.deepEqual(attr(privateClues(s),'data-clue-seat'),knownSeats,room.phase);
    assert.deepEqual(attr(numberedTable(s),'data-private-seat-mark'),knownSeats.map(()=>'evilAllies'),room.phase);
  }
  function action(id,type,fields={}) {
    applyAction(room,id,{...fields,type,phaseId:room.phaseId},now);
  }
  function reveal() {
    now=room.revealState.endsAt;
    advanceClock(room,now);
  }
  check();
  for(const id of players)action(id,'confirm');
  for(let quest=1;quest<=3;quest++) {
    const leader=room.leaderId;
    const team=players.slice(0,state(room,assassin).v.questSizes[quest-1]);
    check();
    action(leader,'initialTeam',{quest,team});
    while(room.phase==='discussion'){
      check();
      const v=viewRoom(room,assassin,now);
      action(v.discussion.speakerId,'endVoiceTurn',{epoch:v.voice.epoch});
    }
    check();
    action(leader,'finalTeam',{quest,team});
    check();
    for(const id of players)action(id,'vote',{approve:true});
    check(); reveal(); check();
    for(const id of team)action(id,'mission',{success:true});
    check(); reveal();
    if(room.phase==='lady'){
      check();
      action(room.ladyId,'inspect',{target:players.find(id=>id!==room.ladyId&&!room.ladyUsed.includes(id))});
    }
  }
  check();
  assert.deepEqual([...phases].sort(),['reveal','initialTeam','discussion','finalTeam','vote','voteReveal','mission','missionReveal','lady','assassinate'].sort());
  action(assassin,'assassinate',{target:state(room,assassin).v.private.assassinTargets[0]});
  assert.equal(room.phase,'ended');
  assert.equal(privateClues(state(room,assassin)),'');
});

test('saved games with the original private view retain the same role-specific clue banner',()=>{
  const room=create(10);
  start(room);
  // A saved V1 match already dealt identities before this client reconnected.
  delete room.flowVersion;
  for(const id of room.players.map(p=>p.id))act(room,id,'confirm');
  assert.equal(room.phase,'propose');
  for(const p of room.players){
    const s=state(room,p.id,'zh'), expected=privateClues(s);
    const expectedMarks=attr(numberedTable(s),'data-private-seat-mark');
    delete s.v.private.knownType;
    assert.equal(privateClues(s),expected);
    assert.deepEqual(attr(numberedTable(s),'data-private-seat-mark'),expectedMarks);
  }
});

test('host pennant and seat readback follow ownership independently of the Leader crown',()=>{
  const r=create(5);
  const before=numberedTable(state(r,'p3'));
  assert.equal((before.match(/\broom-host\b/g)||[]).length,2);
  assert.match(before,/data-lobby-seat="1"[^>]+aria-label="[^"]*Host/i);
  act(r,'p1','requestHostTransfer',{target:'p2'});
  act(r,'p2','respondHostTransfer',{id:r.hostTransfer.id,accept:true});
  start(r);
  r.leaderId='p1';
  const s=state(r,'p3','zh');
  const after=numberedTable(s);
  assert.match(after,/class="rt-seat occupied room-host" data-seat-id="p2"/);
  assert.match(after,/class="rt-seat occupied leader" data-seat-id="p1"/);
  assert.ok(seatReadback(s,'p2')[1].includes('房主'));
  assert.ok(!seatReadback(s,'p1')[1].includes('房主'));
});
