import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRoom, joinRoom, touchPlayer, applyAction, viewRoom, QUEST_SIZES, getDeck, faction, advanceClock} from '../server/game.mjs';

const now = 1_000_000;
const counts = {5:2, 6:2, 7:3, 8:3, 9:3, 10:4};
function act(r, id, type, data = {}) {
  applyAction(r,id,{type,phaseId:r.phaseId,...data},Math.max(r.phaseSince,now));
}
function rejected(code, action) { assert.throws(action, err => err.code === code, code); }
function lobby(n = 5, settings = {}) {
  const r = createRoom('ABCDXY', 'p1', 'Player 1', {capacity:n, ...settings}, now);
  for (let i = 2; i <= n; i++) joinRoom(r, 'p' + i, 'Player ' + i, now);
  return r;
}
function readyAndStart(r) {
  for (const p of r.players) act(r, p.id, 'ready', {ready:true});
  act(r, r.hostId, 'start');
}
function begin(n = 5, settings = {}) {
  const r = lobby(n, settings);
  readyAndStart(r);
  for (const p of r.players) act(r, p.id, 'confirm');
  return r;
}
const ids = r => r.players.map(p => p.id);
const evil = r => ids(r).filter(id => faction(r.roles[id]) === 'evil');
const good = r => ids(r).filter(id => faction(r.roles[id]) === 'good');
const byRole = (r, role) => ids(r).find(id => r.roles[id] === role);
const nextSeat = (r,id) => ids(r)[(ids(r).indexOf(id) + 1) % r.players.length];
const priorSeat = (r,id) => ids(r)[(ids(r).indexOf(id) + r.players.length - 1) % r.players.length];
function propose(r, quest = r.quest, preferredPlayers = []) {
  const team = [...new Set([...preferredPlayers, ...ids(r)])].slice(0, QUEST_SIZES[r.settings.capacity][quest - 1]);
  act(r,r.leaderId,'initialTeam',{quest,team});
  while (r.phase==='discussion') {
    const v=viewRoom(r,r.leaderId,r.phaseSince);
    if (v.discussion.speakerId) act(r,v.discussion.speakerId,'endVoiceTurn',{epoch:v.voice.epoch});
    else act(r,r.leaderId,'finishDiscussion');
  }
  act(r,r.leaderId,'finalTeam',{quest,team});
  return team;
}
function castVotes(r, approvalCount = r.players.length) {
  ids(r).forEach((id,i) => act(r,id,'vote',{approve:i<approvalCount}));
  assert.equal(r.phase,'voteReveal');
  advanceClock(r,r.revealState.endsAt);
}
function completeQuest(r, failCount = 0, quest = r.quest) {
  const fails = evil(r).slice(0, failCount);
  const team = propose(r, quest, fails);
  castVotes(r);
  for (const id of team) act(r,id,'mission',{success:!fails.includes(id)});
  assert.equal(r.phase,'missionReveal');
  advanceClock(r,r.revealState.endsAt);
}
for (const n of [5,6,7,8,9,10]) {
  test(n + ' players: correct deck, seats, roster, team sizes, first leader, and all eight visibility rules', () => {
    for (const settings of [{preset:'basic'}, {preset:'recommended'}, {preset:'custom',customRoles:n===5?['percival','mordred']:['oberon']}]) {
      const r = begin(n, settings);
      assert.equal(evil(r).length, counts[n]);
      assert.equal(good(r).length, n - counts[n]);
      assert.ok(ids(r).includes(r.leaderId));
      assert.equal(r.phase, 'initialTeam');
      assert.equal(r.ladyId, null);
      for (const id of ids(r)) {
        const view = viewRoom(r, id, now);
        const role = r.roles[id];
        const expected = role === 'merlin' ? evil(r).filter(t => r.roles[t] !== 'mordred')
          : role === 'percival' ? ids(r).filter(t => ['merlin','morgana'].includes(r.roles[t]))
          : faction(role) === 'evil' && role !== 'oberon' ? evil(r).filter(t => t !== id && r.roles[t] !== 'oberon') : [];
        assert.deepEqual(view.private.known, expected);
        assert.equal(view.private.role, role);
        assert.equal(view.private.faction, faction(role));
        assert.deepEqual(view.questSizes, QUEST_SIZES[n]);
        assert.deepEqual(view.players.map(p=>p.seat), Array.from({length:n}, (_,i)=>i+1));
        assert.ok(view.players.every(p => !('role' in p) && !('faction' in p)));
        assert.equal(view.revealed, null);
        for (const secret of ['roles', 'cards', 'votes','inspections']) assert.equal(secret in view, false);
      }
      completeQuest(r);
      assert.equal(r.results[0].team.length, QUEST_SIZES[n][0]);
    }
  });
}
test('validates setup, permissions, five-player Percival rule, ready flags, nicknames and lobby ownership', () => {
  const r = createRoom('XYABC','p1','King',{},now);
  rejected('NAME_TAKEN', () => joinRoom(r,'p2',' Ｋｉｎｇ ',now));
  rejected('BAD_INPUT', () => joinRoom(r,'p2','bad\nname',now));
  rejected('BAD_INPUT', () => joinRoom(r,'__proto__','Agent',now));
  rejected('BAD_INPUT', () => joinRoom(r,'p2','😀'.repeat(25),now));
  joinRoom(r,'p2','Advisor',now);
  rejected('HOST_ONLY', () => act(r,'p2','kick',{target:'p1'}));
  rejected('HOST_ONLY', () => act(r,'p2','start'));
  rejected('HOST_ONLY', () => act(r,'p2','settings',{settings:{lady:true}}));
  rejected('INVALID_CONFIG', () => act(r,'p1','settings',{settings:{capacity:3}}));
  rejected('INVALID_CONFIG', () => act(r,'p1','settings',{settings:{speechSeconds:'30'}}));
  rejected('INVALID_CONFIG', () => act(r,'p1','settings',{settings:{preset:'custom',customRoles:['percival']}}));
  rejected('INVALID_CONFIG', () => act(r,'p1','settings',{settings:{preset:'custom',customRoles:['morgana','oberon']}}));
  rejected('INVALID_CONFIG', () => act(r,'p1','settings',{settings:{customRoles:['morgana','morgana']}}));
  rejected('INVALID_CONFIG', () => act(r,'p1','settings',{settings:{preset:'custom',customRoles:['merlin']}}));
  act(r,'p1','ready',{ready:true});
  act(r,'p1','settings',{settings:{preset:'custom',customRoles:['percival','mordred'],speechSeconds:30,voteSeconds:15}});
  assert.ok(!r.players[0].ready);
  assert.ok(getDeck(r.settings).includes('mordred'));
  rejected('NOT_READY', () => act(r,'p1','start'));
  rejected('ILLEGAL_TARGET', () => act(r,'p1','kick',{target:'p1'}));
  act(r,'p1','kick',{target:'p2'});
  rejected('ACCESS', () => viewRoom(r,'p2',now));
  joinRoom(r,'p3','Queen',now);
  act(r,'p1','leave');
  assert.equal(r.hostId,'p3');
  act(r,'p3','leave');
  assert.equal(r.players.length,0);
});
test('drafts are public, leader validated, wrong size/duplicates rejected; reveal is required', () => {
  const r = lobby();
  rejected('ROOM_FULL', () => joinRoom(r,'new','Visitor',now));
  readyAndStart(r);
  rejected('ROOM_STARTED', () => joinRoom(r,'new','Visitor',now));
  rejected('WRONG_PHASE', () => act(r,r.hostId,'ready',{ready:false}));
  rejected('WRONG_PHASE', () => act(r,r.leaderId,'initialTeam',{quest:1,team:ids(r).slice(0,2)}));
  act(r,'p1','confirm');
  rejected('DUPLICATE', () => act(r,'p1','confirm'));
  for (const id of ids(r).slice(1)) act(r,id,'confirm');
  const nonLeader = nextSeat(r,r.leaderId);
  rejected('NOT_LEADER', () => act(r,nonLeader,'draft',{quest:1,team:['p1']}));
  rejected('ILLEGAL_TEAM', () => act(r,r.leaderId,'draft',{quest:1,team:['p1','p1']}));
  rejected('ILLEGAL_TEAM', () => act(r,r.leaderId,'draft',{quest:1,team:['absent']}));
  rejected('ILLEGAL_TEAM', () => act(r,r.leaderId,'initialTeam',{quest:1,team:['p1']}));
  rejected('ILLEGAL_QUEST', () => act(r,r.leaderId,'initialTeam',{quest:2,team:ids(r).slice(0,3)}));
  act(r,r.leaderId,'draft',{quest:1,team:[nonLeader]});
  assert.deepEqual(viewRoom(r,nonLeader,now).team,[nonLeader]);
  const oldPhaseId = r.phaseId;
  propose(r);
  castVotes(r,0);
  rejected('STALE_PHASE', () => act(r,r.leaderId,'initialTeam',{phaseId:oldPhaseId,quest:1,team:ids(r).slice(0,2)}));
});
test('private team votes stay sealed; tie rejected, leader rotates, next approved team resets track', () => {
  const r = begin(6);
  const initial = r.leaderId;
  propose(r);
  const order = ids(r);
  act(r,order[0],'vote',{approve:false});
  const v = viewRoom(r,order[1],now);
  assert.equal(v.players[0].voted,true);
  assert.equal(v.history.length,0);
  assert.equal('votes' in v,false);
  assert.equal(v.private.voted,false);
  rejected('DUPLICATE', () => act(r,order[0],'vote',{approve:true}));
  for (let i=1;i<order.length;i++) act(r,order[i],'vote',{approve:i<=3});
  assert.equal(r.phase,'voteReveal');
  advanceClock(r,r.revealState.endsAt);
  assert.equal(r.phase,'initialTeam');
  assert.equal(r.rejections,1);
  assert.equal(r.leaderId,nextSeat(r,initial));
  assert.equal(r.history[0].votes[order[0]],false);
  assert.equal(Object.values(r.history[0].votes).filter(Boolean).length,3);
  propose(r); castVotes(r,4);
  assert.equal(r.phase,'mission');
  assert.equal(r.rejections,0);
});
test('exactly five consecutive rejected teams end a game immediately', () => {
  const r = begin(5);
  for (let i=0;i<5;i++) { assert.equal(r.phase,'initialTeam'); propose(r); castVotes(r,2); }
  assert.equal(r.phase,'ended');
  assert.equal(r.ending,'fiveRejections');
  assert.equal(r.winner,'evil');
  assert.equal(r.history.length,5);
  assert.deepEqual(viewRoom(r,'p1',now).revealed,r.roles);
  assert.equal(r.results.length,0);
});
test('only team members can play, good cannot fail, individual mission ballots remain secret and are erased', () => {
  const r = begin(5);
  const e = evil(r)[0], g = good(r)[0];
  propose(r,1,[e,g]); castVotes(r);
  rejected('NOT_MEMBER_OF_TEAM', () => act(r,good(r)[1],'mission',{success:true}));
  rejected('GOOD_CANNOT_FAIL', () => act(r,g,'mission',{success:false}));
  act(r,e,'mission',{success:false});
  rejected('DUPLICATE', () => act(r,e,'mission',{success:true}));
  const v = viewRoom(r,g,now);
  assert.equal(v.submissions,1);
  assert.equal(v.private.submitted,false);
  assert.ok(v.players.every(p => !('submitted' in p) && !('card' in p)));
  assert.ok(!v.chat.some(msg => msg.event?.startsWith('quest')));
  act(r,g,'mission',{success:true});
  assert.deepEqual(r.cards,{});
  assert.equal(r.results[0].success,false);
  assert.equal(r.results[0].failCount,1);
  assert.equal(r.results[0].successCount,1);
  assert.deepEqual(Object.keys(r.results[0]).sort(),['quest','team','leaderId','success','failCount','successCount','threshold','id','attempt','goodScore','evilScore','nextPhase','nextLeaderId'].sort());
});
for (const n of [7,8,9,10]) {
  test(n + ' players: Quest 4 with zero, one, and two Fail cards, even out of sequence', () => {
    for (const failCount of [0,1,2]) {
      const r = begin(n,{targeting:true});
      completeQuest(r,failCount,4);
      assert.equal(r.results[0].quest,4);
      assert.equal(r.results[0].failCount,failCount);
      assert.equal(r.results[0].success,failCount < 2);
    }
  });
}
test('5 and 6 players: Quest 4 fails with a single Fail', () => {
  for (const n of [5,6]) {
    const r=begin(n,{targeting:true}); completeQuest(r,1,4); assert.equal(r.results[0].success,false);
  }
});
test('Targeting locks Quest 5 until two wins and completed Quests cannot be replayed; rejections may be retargeted', () => {
  const r = begin(8,{targeting:true});
  rejected('ILLEGAL_QUEST', () => propose(r,5));
  propose(r,3); castVotes(r,0);
  completeQuest(r,0,2);
  rejected('ILLEGAL_QUEST', () => propose(r,5));
  rejected('ILLEGAL_QUEST', () => propose(r,2));
  completeQuest(r,0,1);
  assert.deepEqual(viewRoom(r,'p1',now).eligibleQuests,[3,4,5]);
  completeQuest(r,1,5);
  assert.equal(r.results[2].quest,5);
  assert.ok(!viewRoom(r,'p1',now).eligibleQuests.includes(5));
});
test('Lady begins on first leader’s right, checks privately after completion counts 2–4 and cannot inspect past holders', () => {
  const r = begin(7,{lady:true,targeting:true});
  const initial=r.ladyId;
  assert.equal(initial,priorSeat(r,r.leaderId));
  completeQuest(r,1,3);
  assert.equal(r.phase,'initialTeam');
  completeQuest(r,0,1);
  assert.equal(r.phase,'lady');
  const second = nextSeat(r,initial);
  rejected('NOT_HOLDER', () => act(r,second,'inspect',{target:initial}));
  rejected('ILLEGAL_TARGET', () => act(r,initial,'inspect',{target:initial}));
  rejected('ILLEGAL_TARGET', () => act(r,initial,'inspect',{target:[second]}));
  act(r,initial,'inspect',{target:second});
  assert.deepEqual(viewRoom(r,initial,now).private.inspections,[{target:second,faction:faction(r.roles[second])}]);
  assert.deepEqual(viewRoom(r,second,now).private.inspections,[]);
  assert.deepEqual(r.chat.at(-1).data,{from:initial,target:second});
  completeQuest(r,1,2);
  rejected('ILLEGAL_TARGET', () => act(r,second,'inspect',{target:initial}));
  const third=nextSeat(r,second);
  act(r,second,'inspect',{target:third});
  completeQuest(r,0,4);
  const fourth=nextSeat(r,third);
  act(r,third,'inspect',{target:fourth});
  assert.deepEqual(r.ladyUsed,[initial,second,third]);
  completeQuest(r,0,5);
  assert.equal(r.phase,'assassinate');
});
for (const hit of [false,true]) {
  test('three wins trigger assassination; assassin ' + (hit ? 'hits' : 'misses') + ' Merlin', () => {
    const r=begin(10,{preset:'recommended',lady:true});
    completeQuest(r); completeQuest(r);
    act(r,r.ladyId,'inspect',{target:nextSeat(r,r.ladyId)});
    completeQuest(r);
    assert.equal(r.phase,'assassinate');
    const assassin=byRole(r,'assassin');
    for (const id of ids(r)) {
      const view=viewRoom(r,id,now);
      assert.deepEqual(view.private.assassinTargets,id === assassin ? good(r) : []);
      assert.equal(view.revealed,null);
    }
    rejected('NOT_ASSASSIN', () => act(r,byRole(r,'oberon'),'assassinate',{target:good(r)[0]}));
    rejected('ILLEGAL_TARGET', () => act(r,assassin,'assassinate',{target:byRole(r,'oberon')}));
    const target=hit?byRole(r,'merlin'):byRole(r,'loyal');
    act(r,assassin,'assassinate',{target});
    assert.equal(r.ending,hit?'merlinFound':'merlinSafe');
    assert.equal(r.winner,hit?'evil':'good');
    assert.equal(r.targetId,target);
    assert.equal(r.results.length,3);
    assert.equal(r.phase,'ended');
    rejected('WRONG_PHASE', () => act(r,assassin,'assassinate',{target}));
    const departed = ids(r).find(id => id !== r.hostId);
    act(r,departed,'leave');
    assert.ok(viewRoom(r,r.hostId,now).players.some(p=>p.id===departed && !p.online));
    rejected('ACCESS', () => viewRoom(r,departed,now));
    const previousGame=r.gameId;
    act(r,r.hostId,'rematch');
    assert.equal(r.phase,'lobby');
    assert.equal(r.results.length,0);
    assert.deepEqual(r.roles,{});
    assert.equal(r.players.length,9);
    assert.ok(r.players.every(p => !p.ready));
    joinRoom(r,'newseat','New knight',now);
    readyAndStart(r);
    assert.notEqual(r.gameId,previousGame);
    assert.equal(Object.keys(r.roles).length,10);
  });
}
test('three failed quests end without assassination even with Lady enabled', () => {
  const r=begin(5,{lady:true});
  completeQuest(r,1); completeQuest(r,1);
  act(r,r.ladyId,'inspect',{target:nextSeat(r,r.ladyId)});
  completeQuest(r,1);
  assert.equal(r.ending,'threeFails');
  assert.equal(r.winner,'evil');
  assert.equal(r.targetId,null);
});
test('refresh preserves identity and vote; offline host keeps seat and game survives', () => {
  const r=begin(5);
  propose(r);
  act(r,r.hostId,'vote',{approve:true});
  const saved=JSON.parse(JSON.stringify(r));
  const originalHost=saved.hostId;
  act(saved,originalHost,'leave');
  const viewer=nextSeat(saved,originalHost);
  assert.equal(saved.hostId,viewer);
  assert.equal(viewRoom(saved,viewer,now).players.find(p=>p.id===originalHost).online,false);
  assert.equal(viewRoom(saved,viewer,now+40_000).players.find(p=>p.id===viewer).online,false);
  for (const id of ids(saved).filter(id=>id!==originalHost)) act(saved,id,'vote',{approve:true});
  assert.equal(saved.phase,'voteReveal');
  advanceClock(saved,saved.revealState.endsAt);
  assert.equal(saved.phase,'mission');
  touchPlayer(saved,originalHost,now+200_000);
  assert.equal(viewRoom(saved,originalHost,now+200_000).private.role,r.roles[originalHost]);
  assert.equal(viewRoom(saved,viewer,now+200_000).players.find(p=>p.id===originalHost).online,true);
  assert.equal(saved.hostId,viewer);
  rejected('ACCESS', () => touchPlayer(saved,'intruder'));
});
test('independent rooms, own-only member view, chat rate and input limits and stable public events', () => {
  const r=begin(5), other=begin(6);
  rejected('ACCESS', () => viewRoom(r,'p6',now));
  rejected('ACCESS', () => act(r,'p6','chat',{text:'hello'}));
  act(r,r.leaderId,'chat',{text:'Hello, round table'});
  assert.equal(viewRoom(r,'p2',now).chat.at(-1).text,'Hello, round table');
  assert.notEqual(viewRoom(other,'p1',now).chat.at(-1).text,'Hello, round table');
  rejected('CHAT_TOO_FAST', () => act(r,r.leaderId,'chat',{text:'Again'}));
  rejected('BAD_INPUT', () => act(r,'p2','chat',{text:'  '}));
  rejected('BAD_INPUT', () => act(r,'p2','chat',{text:'x'.repeat(501)}));
  rejected('BAD_INPUT', () => act(r,'p2','invalid'));
  assert.equal(r.phase,'initialTeam');
  assert.equal(other.phase,'initialTeam');
  completeQuest(r);
  assert.equal(other.results.length,0);
  assert.equal(other.history.length,0);
  const events=other.chat.filter(e=>e.event).map(e=>e.event);
  assert.deepEqual(events,[...Array(6).fill('joined'),'started']);
});
