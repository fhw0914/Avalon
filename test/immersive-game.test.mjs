import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRoom,joinRoom,applyAction,viewRoom,touchPlayer,advanceClock,activateCaretakers} from '../server/game.mjs';

const T = 1730000000000;
const ids = r => r.players.map(p=>p.id);
function cmd(r,id,type,fields={},now=T) {
  const p=r.players.find(p=>p.id===id);
  applyAction(r,id,{type,phaseId:r.phaseId,...fields},now,p?.isBot || p?.botControlled?'bot':'human');
}
function setup(n=5, options={}) {
  const room=createRoom('471682','h1','First',{capacity:n,...options},T);
  while(room.players.length<n) {
    const k=room.players.length+1;
    joinRoom(room,'h'+k,'Human '+k,T);
  }
  return room;
}
function start(r,leaderSeat=1) {
  for(const p of r.players) if(!p.isBot) cmd(r,p.id,'ready',{ready:true});
  cmd(r,r.hostId,'start');
  // Fix the random first-leader outcome for exhaustive seat-order coverage.
  r.leaderId=r.players.find(p=>p.seat===leaderSeat).id;
  for(const p of r.players) cmd(r,p.id,'confirm');
}
function team(r,count=2) { return ids(r).slice(0,count); }
function initial(r,now=T) {
  const v=viewRoom(r,r.hostId,now);
  cmd(r,r.leaderId,'initialTeam',{quest:r.quest,team:team(r,v.questSizes[r.quest-1])},now);
}
function pass(r,now=T) {
  const v=viewRoom(r,r.hostId,now);
  cmd(r,v.discussion.speakerId,'endVoiceTurn',{epoch:v.voice.epoch},now);
}
function rejects(code,fn) { assert.throws(fn,e=>e.code===code); }

test('all 45 captain positions yield clockwise nonleader turns and the captain last, even with audio disabled',()=>{
  let scenarios=0;
  for(let n=5;n<=10;n++) for(let captain=1;captain<=n;captain++) {
    const r=setup(n,{voiceEnabled:captain%2===0});
    start(r,captain);
    const sequence=Array.from({length:n},(_,i)=>r.players[(captain+i)%n].id);
    assert.equal(r.phase,'initialTeam');
    assert.equal(viewRoom(r,r.hostId,T).settings.voiceMode,'sequential');
    rejects('WRONG_PHASE',()=>cmd(r,r.leaderId,'propose',{quest:1,team:team(r)}));
    rejects('WRONG_PHASE',()=>cmd(r,r.leaderId,'finalTeam',{quest:1,team:team(r)}));
    initial(r);
    for(let i=0;i<n-1;i++) {
      assert.equal(r.phase,'discussion');
      for(const p of r.players) {
        const v=viewRoom(r,p.id,T);
        assert.deepEqual(v.discussion.order,sequence);
        assert.deepEqual(v.discussion.completed,sequence.slice(0,i));
        assert.equal(v.discussion.speakerId,sequence[i]);
        assert.equal(v.discussion.nextSpeakerId,sequence[i+1]);
        assert.equal(v.voice.speakerId,sequence[i]);
      }
      const stale=viewRoom(r,r.hostId,T).voice.epoch;
      rejects('ACCESS',()=>cmd(r,r.leaderId,'endVoiceTurn',{epoch:stale}));
      rejects('WRONG_PHASE',()=>cmd(r,r.leaderId,'finishDiscussion'));
      pass(r);
    }
    const summary=viewRoom(r,r.hostId,T);
    assert.equal(summary.phase,'finalTeam');
    assert.equal(summary.discussion.speakerId,r.leaderId);
    assert.deepEqual(summary.discussion.completed,sequence.slice(0,-1));
    const final=ids(r).slice(-summary.questSizes[0]);
    cmd(r,r.leaderId,'finalTeam',{quest:1,team:final});
    assert.equal(r.phase,'vote');
    assert.deepEqual(r.team,final);
    rejects('WRONG_PHASE',()=>cmd(r,r.leaderId,'draft',{quest:1,team:final}));
    scenarios++;
  }
  assert.equal(scenarios,45);
});

test('every rejected attempt and resolved Quest rotates leadership and regenerates the turn order and attempt id',()=>{
  const r=setup(6,{extraDiscussion:true});
  start(r,5);
  let clock=T;
  for(let attempt=1;attempt<=3;attempt++) {
    const v=viewRoom(r,'h1',clock),oldLeader=r.leaderId,order=v.discussion.order;
    initial(r,clock);
    for(let i=0;i<5;i++) pass(r,clock);
    assert.equal(r.phase,'finalTeam');
    rejects('WRONG_PHASE',()=>cmd(r,oldLeader,'finishDiscussion',{},clock));
    const swapped=ids(r).slice(-2);
    cmd(r,oldLeader,'finalTeam',{quest:1,team:swapped},clock);
    for(const p of r.players.slice(0,-1)) cmd(r,p.id,'vote',{approve:attempt===3},clock);
    assert.equal(viewRoom(r,'h1',clock).history.length,attempt-1);
    cmd(r,r.players.at(-1).id,'vote',{approve:true},clock);
    const ref=viewRoom(r,'h1',clock).reveal;
    assert.equal(ref.kind,'vote');
    assert.equal(ref.attempt,attempt);
    assert.equal(ref.id,v.attemptId);
    assert.deepEqual(ref.initialTeam,ids(r).slice(0,2));
    assert.deepEqual(ref.team,swapped);
    assert.equal(ref.yes,attempt===3?6:1);
    assert.equal(ref.no,attempt===3?0:5);
    assert.equal(ref.endsAt-clock,8000);
    assert.equal(advanceClock(r,ref.endsAt-1),false);
    clock=ref.endsAt; advanceClock(r,clock);
    if(attempt<3) {
      assert.equal(r.phase,'initialTeam');
      assert.equal(r.quest,1);
      assert.equal(r.leaderId,order[0]);
      assert.notEqual(viewRoom(r,'h1',clock).attemptId,v.attemptId);
      assert.deepEqual(viewRoom(r,'h1',clock).discussion.order,[...order.slice(1),order[0]]);
    }
  }
  const mission=viewRoom(r,'h1',clock);
  assert.equal(mission.phase,'mission');
  for(const id of mission.team) cmd(r,id,'mission',{success:true},clock);
  const reveal=viewRoom(r,'h1',clock).reveal;
  assert.equal(reveal.kind,'mission');
  assert.equal(reveal.successCount,2);
  assert.equal(reveal.failCount,0);
  assert.equal(reveal.threshold,1);
  assert.equal(reveal.goodScore,1);
  assert.equal(reveal.evilScore,0);
  assert.equal(reveal.endsAt-clock,8000);
  assert.equal(Object.hasOwn(reveal,'cards'),false);
  assert.equal(advanceClock(r,reveal.endsAt-1),false);
  advanceClock(r,reveal.endsAt);
  assert.equal(r.phase,'initialTeam');
  assert.equal(r.quest,2);
  assert.equal(r.leaderId,reveal.nextLeaderId);
});

test('open mode exposes public discussion and lets only the leader revise and lock the chosen quest',()=>{
  const r=setup(5,{voiceMode:'free',revealSeconds:3,targeting:true});
  start(r);
  const leader=r.leaderId;
  cmd(r,leader,'initialTeam',{quest:3,team:team(r)});
  assert.equal(r.phase,'discussion');
  assert.deepEqual(viewRoom(r,'h2',T).discussion,{order:[],speakerId:null,nextSpeakerId:null,completed:[],endsAt:null,canSkip:false});
  rejects('NOT_LEADER',()=>cmd(r,'h2','finalTeam',{quest:3,team:team(r)}));
  rejects('NOT_LEADER',()=>cmd(r,'h2','finishDiscussion'));
  rejects('NOT_LEADER',()=>cmd(r,'h2','draft',{quest:3,team:team(r)}));
  cmd(r,leader,'draft',{quest:3,team:[]});
  for (const id of ids(r)) assert.deepEqual(viewRoom(r,id,T).team,[]);
  rejects('ILLEGAL_QUEST',()=>cmd(r,leader,'finalTeam',{quest:1,team:team(r)}));
  cmd(r,leader,'finalTeam',{quest:3,team:team(r)});
  for(const id of ids(r)) cmd(r,id,'vote',{approve:true});
  assert.equal(r.revealState.endsAt-T,3000);
});

test('lobby gaps, swaps, shuffle and shrinking capacity respect stable seat numbers and prevent midgame moves',()=>{
  const r=createRoom('645109','host','Host',{capacity:8},T);
  joinRoom(r,'bob','Bob',T);
  cmd(r,'bob','takeSeat',{seat:8,occupant:null});
  joinRoom(r,'ann','Ann',T);
  assert.deepEqual(viewRoom(r,'host',T).players.map(p=>[p.id,p.seat]),[['host',1],['ann',2],['bob',8]]);
  cmd(r,'ann','requestSeatSwap',{target:'host',seat:1});
  cmd(r,'host','respondSeatRequest',{id:viewRoom(r,'host',T).private.seatRequest.id,accept:true});
  assert.deepEqual(viewRoom(r,'bob',T).players.map(p=>[p.id,p.seat]),[['ann',1],['host',2],['bob',8]]);
  rejects('HOST_ONLY',()=>cmd(r,'bob','moveSeat',{target:'host',seat:4}));
  rejects('SEAT_CHANGED',()=>cmd(r,'host','settings',{settings:{capacity:5}}));
  cmd(r,'bob','takeSeat',{seat:4,occupant:null});
  cmd(r,'host','settings',{settings:{capacity:5,botCount:2,takeover:true,takeoverSeconds:15}});
  cmd(r,'host','shuffleSeats');
  const shuffle=viewRoom(r,'bob',T).private.seatRequest.id;
  for(const id of ['ann','bob']) cmd(r,id,'respondSeatRequest',{id:shuffle,accept:true});
  const seats=Object.fromEntries(viewRoom(r,'bob',T).players.map(p=>[p.id,p.seat]));
  assert.deepEqual(Object.values(seats).sort((a,b)=>a-b),[1,2,3,4,5]);
  start(r);
  rejects('WRONG_PHASE',()=>cmd(r,'host','moveSeat',{target:'bob',seat:1}));
  cmd(r,'bob','leave');
  for(const id of ['host','ann']) touchPlayer(r,id,T+16_000);
  activateCaretakers(r,T+16_000);
  let other=viewRoom(r,'host',T+16_000);
  assert.ok(other.players.find(p=>p.id==='bob').botControlled);
  const restored=JSON.parse(JSON.stringify(r));
  touchPlayer(restored,'bob',T+17_000);
  assert.deepEqual(Object.fromEntries(viewRoom(restored,'bob',T+17_000).players.map(p=>[p.id,p.seat])),seats);
});

test('a bot speaker waits for all enrolled listeners, handles skip or disconnect, and does not lose its seat after the mic timer',()=>{
  const r=setup(5,{botCount:1,voiceTurnSeconds:5,botSpeed:'fast'});
  start(r,1);
  const bot=r.players.find(p=>p.isBot);
  assert.equal(bot.seat,2);
  const humans=r.players.filter(p=>!p.isBot);
  for(const p of humans.slice(0,2)) cmd(r,p.id,'setPlayback',{enabled:true});
  initial(r);
  const line={en:'I would keep the first team.',zh:'我会保留初始队伍。'};
  cmd(r,bot.id,'botChat',{bilingual:line,channel:'public'},T+1000);
  const message=viewRoom(r,humans[0].id,T+2000).playback;
  assert.ok(message.needsAck);
  assert.equal(viewRoom(r,humans[2].id,T+2000).playback.needsAck,false);
  rejects('ACCESS',()=>cmd(r,humans[2].id,'playbackAck',{messageId:message.messageId},T+2000));
  rejects('STALE_PHASE',()=>cmd(r,humans[1].id,'playbackAck',{messageId:message.messageId,phaseId:'old'},T+2000));
  cmd(r,humans[0].id,'playbackAck',{messageId:message.messageId},T+2500);
  rejects('ACCESS',()=>cmd(r,humans[0].id,'playbackAck',{messageId:message.messageId},T+2500));
  assert.equal(advanceClock(r,T+7000),false);
  assert.equal(viewRoom(r,humans[1].id,T+7000).discussion.speakerId,bot.id);
  cmd(r,humans[1].id,'setPlayback',{enabled:false},T+7000);
  assert.equal(r.playbackGate,null);
  assert.equal(advanceClock(r,T+7000),true);
  const after=viewRoom(r,'h1',T+7000);
  assert.equal(after.discussion.speakerId,r.players[2].id);
});

test('silent or disconnected audio receivers cannot block forever; a live client can acknowledge only its own ticket',()=>{
  for(const disconnect of [true,false]) {
    const r=setup(5,{botCount:1,voiceTurnSeconds:5});
    start(r,1);
    initial(r);
    const listener='h1',bot=r.players[1].id;
    cmd(r,listener,'setPlayback',{enabled:true});
    cmd(r,bot,'botChat',{bilingual:{en:'Seat four?',zh:'四号？'},channel:'public'});
    const gate=r.playbackGate;
    if(disconnect) {
      cmd(r,listener,'leave',{},T+1000);
      advanceClock(r,T+8000);
    } else {
      touchPlayer(r,listener,gate.endsAt-1);
      assert.equal(advanceClock(r,gate.endsAt-1),false);
      advanceClock(r,gate.endsAt);
    }
    assert.equal(r.playbackGate,null);
    assert.notEqual(viewRoom(r,'h3',gate.endsAt).discussion.speakerId,bot);
  }
});

test('Percival with no Morgana knows Merlin, mixed evil allies see only seat membership, Oberon stays isolated',()=>{
  const roles=['merlin','percival','loyal','loyal','assassin','mordred','oberon'];
  const r=setup(7,{botCount:3,preset:'custom',customRoles:['percival','mordred','oberon']});
  start(r,1);
  for(let rotation=0;rotation<7;rotation++) {
    r.roles=Object.fromEntries(r.players.map((p,i)=>[p.id,roles[(rotation+i)%7]]));
    const player=role=>ids(r).find(id=>r.roles[id]===role);
    for(const p of r.players) {
      const v=viewRoom(r,p.id,T);
      assert.equal(v.revealed,null);
      assert.ok(v.players.every(seat=>!('role' in seat) && !('faction' in seat)));
      if(v.private.role==='percival') {
        assert.equal(v.private.knownType,'merlin');
        assert.deepEqual(v.private.known,[player('merlin')]);
      }
      else if(v.private.role==='merlin') assert.deepEqual(new Set(v.private.known),new Set([player('oberon'),player('assassin')]));
      else if(['assassin','mordred'].includes(v.private.role)) {
        assert.equal(v.private.knownType,'evilAllies');
        assert.equal(v.private.known.length,1);
        assert.equal(r.roles[v.private.known[0]],v.private.role==='assassin'?'mordred':'assassin');
      } else assert.deepEqual(v.private.known,[]);
    }
  }
});

test('unlimited floor persists while present, allows reconnection, and skips an absent seat after its grace period',()=>{
  const r=setup(5);start(r);initial(r);
  const current=r.speakingOrder[0],next=r.speakingOrder[1];
  const v=()=>viewRoom(r,current,T);
  assert.equal(r.settings.voiceTurnSeconds,0);
  assert.equal(v().discussion.endsAt,null);
  assert.equal(v().voice.endsAt,null);
  const epoch=v().voice.epoch;
  for(const elapsed of [55_000,110_000,165_000]) {
    touchPlayer(r,r.hostId,T+elapsed);
    touchPlayer(r,current,T+elapsed);
    assert.equal(advanceClock(r,T+elapsed),false);
  }
  cmd(r,current,'leave',{},T+166_000);
  assert.equal(advanceClock(r,T+225_999),false);
  touchPlayer(r,current,T+225_999);
  assert.equal(v().voice.epoch,epoch);
  assert.equal(advanceClock(r,T+226_000),false);
  cmd(r,current,'leave',{},T+226_001);
  assert.equal(advanceClock(r,T+286_001),true);
  assert.equal(v().discussion.speakerId,next);
  assert.notEqual(v().voice.epoch,epoch);
  touchPlayer(r,current,T+286_005);
  assert.equal(v().voice.canReceive,true);
  assert.equal(v().voice.canSend,false);
  rejects('STALE_PHASE',()=>cmd(r,current,'endVoiceTurn',{epoch},T+286_005));
});

test('host can recover a long unresponsive floor only at the current epoch without forcing an online speaker timeout',()=>{
  const r=setup(5);start(r);initial(r);
  const speaker=r.speakingOrder[0],next=r.speakingOrder[1];
  const epoch=viewRoom(r,speaker,T).voice.epoch;
  assert.equal(viewRoom(r,r.hostId,T+299_999).discussion.canSkip,false);
  rejects('ACCESS',()=>cmd(r,r.hostId,'skipAbsentSpeaker',{epoch},T+299_999));
  touchPlayer(r,r.hostId,T+300_000);
  touchPlayer(r,speaker,T+300_000);
  assert.equal(advanceClock(r,T+300_001),false);
  assert.equal(viewRoom(r,speaker,T+300_001).discussion.canSkip,false);
  assert.equal(viewRoom(r,r.hostId,T+300_001).discussion.canSkip,true);
  rejects('ACCESS',()=>cmd(r,next,'skipAbsentSpeaker',{epoch},T+300_001));
  cmd(r,r.hostId,'skipAbsentSpeaker',{epoch},T+300_001);
  assert.equal(viewRoom(r,r.hostId,T+300_001).discussion.speakerId,next);
  rejects('STALE_PHASE',()=>cmd(r,r.hostId,'skipAbsentSpeaker',{epoch},T+300_002));
});

test('duration presets and a custom clock expire in turn-based mode; saved open games retain their choice and turn limit',()=>{
  for(const seconds of [5,30,60,76,90,120,300]) {
    const r=setup(5,{voiceTurnSeconds:seconds,voiceMode:'sequential',voiceDuringVote:true,extraDiscussion:true});
    start(r);initial(r);
    assert.equal(r.settings.voiceDuringVote,false);
    assert.equal(r.settings.extraDiscussion,false);
    const speaker=r.speakingOrder[0],deadline=T+seconds*1000;
    touchPlayer(r,r.hostId,deadline-1);
    touchPlayer(r,speaker,deadline-1);
    assert.equal(advanceClock(r,deadline-1),false);
    assert.equal(viewRoom(r,speaker,deadline).voice.canSend,false);
    assert.equal(viewRoom(r,speaker,deadline).conversation.canPost,false);
    assert.equal(advanceClock(r,deadline),true);
    assert.equal(viewRoom(r,speaker,deadline).voice.speakerId,r.speakingOrder[1]);
  }
  const r=setup(5,{voiceTurnSeconds:90});start(r);initial(r);
  const teamBefore=[...r.team],id=r.attemptId;
  Object.assign(r.settings,{voiceMode:'free',voiceDuringVote:true,extraDiscussion:true});
  r.speechEndsAt=null;
  assert.equal(advanceClock(r,T+1),true);
  assert.equal(r.speechEndsAt,null);
  assert.equal(r.settings.voiceTurnSeconds,90);
  assert.equal(r.attemptId,id);
  assert.equal(viewRoom(r,r.hostId,T+1).discussion.speakerId,null);
  r.phase='freeDiscussion';
  assert.equal(viewRoom(r,r.hostId,T+2).voice.channel,'off');
  assert.equal(advanceClock(r,T+2),true);
  assert.equal(r.phase,'finalTeam');
  assert.deepEqual(r.team,teamBefore);
});

test('text uses the same private and turn permissions independently of microphone settings, with stale replay denied',()=>{
  const r=setup(5,{voiceEnabled:false});start(r);initial(r);
  const speaker=r.speakingOrder[0],listener=r.speakingOrder[1],v=viewRoom(r,speaker,T);
  assert.equal(v.voice.canSend,false);
  assert.deepEqual(v.conversation,{channel:'public',canPost:true});
  assert.equal(viewRoom(r,listener,T).conversation.canPost,false);
  rejects('ACCESS',()=>cmd(r,listener,'chat',{text:'out of turn'}));
  cmd(r,speaker,'chat',{text:'My turn without a microphone',epoch:v.voice.epoch});
  pass(r,T+1);
  rejects('STALE_PHASE',()=>cmd(r,listener,'chat',{text:'late',epoch:v.voice.epoch},T+2));
  for(const phase of ['reveal','vote','voteReveal','mission','missionReveal','lady']) {
    r.phase=phase;
    assert.deepEqual(viewRoom(r,speaker,T).conversation,{channel:'off',canPost:false},phase);
    rejects('ACCESS',()=>cmd(r,listener,'chat',{text:'sealed'}));
  }
  r.phase='assassinate';
  const evil=Object.keys(r.roles).find(id=>r.roles[id]==='assassin');
  const good=Object.keys(r.roles).find(id=>r.roles[id]==='merlin');
  rejects('ACCESS',()=>cmd(r,good,'chat',{text:'sealed',channel:'evil'},T+1000));
  rejects('ACCESS',()=>cmd(r,evil,'chat',{text:'sealed',channel:'public'},T+1000));
  cmd(r,evil,'chat',{text:'private table',channel:'evil'},T+1000);
  assert.ok(viewRoom(r,evil,T).chat.some(m=>m.text==='private table'));
  assert.ok(!viewRoom(r,good,T).chat.some(m=>m.text==='private table'));
});

test('only the lobby host selects the mode, and a rematch permits a new choice',()=>{
  const r=setup(5);
  assert.equal(viewRoom(r,'h1',T).settings.voiceMode,'sequential');
  rejects('HOST_ONLY',()=>cmd(r,'h2','settings',{settings:{voiceMode:'free'}}));
  rejects('INVALID_CONFIG',()=>cmd(r,'h1','settings',{settings:{voiceMode:'invalid'}}));
  cmd(r,'h1','settings',{settings:{voiceMode:'free'}});
  assert.ok(ids(r).every(id=>viewRoom(r,id,T).settings.voiceMode==='free'));
  start(r);initial(r);
  rejects('WRONG_PHASE',()=>cmd(r,'h1','settings',{settings:{voiceMode:'sequential'}}));
  for (let rejection=0;rejection<5;rejection++) {
    if (rejection) initial(r,T);
    cmd(r,r.leaderId,'finalTeam',{quest:1,team:team(r)});
    for(const id of ids(r)) cmd(r,id,'vote',{approve:false});
    advanceClock(r,r.revealState.endsAt);
    if(rejection<4) {
      const v=viewRoom(r,r.hostId,T);
      assert.deepEqual(v.team,[]);assert.deepEqual(v.initialTeam,[]);assert.deepEqual(v.finalTeam,[]);
      assert.ok(v.history[rejection].finalTeam.length===2);
    }
  }
  assert.equal(r.phase,'ended');
  cmd(r,'h1','rematch');cmd(r,'h1','settings',{settings:{voiceMode:'sequential'}});
  start(r);initial(r);
  assert.equal(viewRoom(r,'h2',T).discussion.speakerId,'h2');
  rejects('WRONG_PHASE',()=>cmd(r,r.leaderId,'finalTeam',{quest:1,team:team(r)}));
});
