import test from 'node:test';
import assert from 'node:assert/strict';
import {botSpeech,decideBot,pendingBotQuestion,assessBot} from '../server/strategy.mjs';
import {parseTableQuestion,proposalSuggestions} from '../server/dialogue.mjs';

const opts={difficulty:'normal',personality:'analytical',rng:()=>.31};
const ids=['s1','s2','s3','s4','s5'];
const message=(id,text,playerId='s1',extra={})=>({id,text,playerId,at:100,channel:'public',attemptId:'now',...extra});
function seatView(){
  return {me:'s3',phase:'discussion',phaseSince:90,phaseId:'talk',startedAt:5,attemptId:'now',quest:2,
    questSizes:[2,3,2,3,3],eligibleQuests:[2],deck:['merlin','loyal','loyal','assassin','minion'],
    players:ids.map((id,i)=>({id,seat:i+1,name:['Avan','Wren','Kestrel','Iris','Dara'][i]})),
    team:['s1','s2','s3'],initialTeam:['s1','s2','s3'],leaderId:'s2',rejections:0,
    discussion:{speakerId:'s3'},history:[{id:'old',quest:1,team:['s1','s5'],initialTeam:['s1','s5'],
      leaderId:'s1',votes:{s1:true,s2:true,s3:false,s4:true,s5:true},approved:true}],
    results:[{id:'old',quest:1,team:['s1','s5'],leaderId:'s1',success:false,failCount:1,successCount:1}],
    chat:[],private:{role:'loyal',faction:'good',known:[],inspections:[],assassinTargets:[]}};
}
test('recognizes spoken Chinese and English seat words, nickname addresses and an explicit @seat',()=>{
  const v=seatView();
  for(const q of ['三号，你为什么上次反对？','Seat three, why did you reject the last team?', 'Kestrel, why did you vote against me?', 'Number three, explain your vote.','@Kestrel, how did you vote?']){
    const parsed=parseTableQuestion(v,message('ask',q));
    assert.equal(parsed?.topic,'vote',q);
  }
  assert.equal(parseTableQuestion(v,message('ask','5号，你为什么怀疑3号？')),null);
  assert.equal(parseTableQuestion(v,message('ask','What do you think of seat 3?')),null);
  assert.equal(parseTableQuestion(v,message('ask','I trust seat 3.')),null);
});
test('answers a targeted previous vote vs current inclusion from actual ballots and both teams',()=>{
  for(const q of ['3号，你为什么上一轮反对我的车，这一轮却又选择带我？','Seat 3, why did you reject my team last round and now include me?']){
    const v=seatView();
    v.chat=[message('ask',q)];
    const pending=pendingBotQuestion(v);
    assert.equal(pending.id,'ask');assert.equal(pending.askerId,'s1');
    const reply=botSpeech(v,opts);
    assert.match(reply.zh,/投了反对/);assert.match(reply.zh,/5号换下/);
    assert.match(reply.en,/I voted Reject/);assert.match(reply.en,/come in for seat 5/);
    assert.doesNotMatch(reply.en,/is Evil|played (?:the|a) Fail/i);
    assert.ok(reply.en.length<500 && reply.zh.length<500);
  }
});
test('corrects a false vote premise, handles missing results, and declines an unrelated addressed question',()=>{
  const v=seatView();v.history[0].votes.s3=true;
  v.chat=[message('q','三号，你为什么投反对？')];assert.match(botSpeech(v,opts).zh,/记反了.*投了赞成/);
  v.chat=[message('q','Seat 3, who sabotaged Quest IV?')];
  assert.match(botSpeech(v,opts).en,/no published result/);
  v.chat=[message('q','Seat 3, why is the sky blue?')];
  assert.match(botSpeech(v,opts).en,/Which proposal/);
  v.history=[];v.chat=[message('q','三号，为什么刚才投反对？')];
  assert.match(botSpeech(v,opts).zh,/没有.*公开投票/);
});
test('resolves a deferred question against its original proposal, including an addressed contextual follow-up',()=>{
  const v=seatView();
  v.chat=[message('q','3号，为什么上一轮反对？','s1',{attemptId:'waiting'})];
  v.attemptId='later';
  v.history.push({id:'waiting',quest:2,team:['s1','s2','s3'],initialTeam:['s1','s2','s3'],votes:{s3:true}});
  v.team=['s4','s5'];
  const pending=pendingBotQuestion(v);assert.equal(pending.id,'q');
  const reply=botSpeech(v,opts);assert.match(reply.en,/On Quest 1.*I voted Reject/);
  v.chat.push({...message('a',reply.en,'s3'),botSpeech:true,bilingual:reply,replyTo:'q'});
  assert.equal(pendingBotQuestion(v),null);
  v.chat.push(message('q2','那你具体指哪一队？','s1'));
  assert.equal(pendingBotQuestion(v)?.followup,true);
  v.chat.push({...message('a2','answer','s3'),botSpeech:true,replyTo:'q2'});
  assert.equal(pendingBotQuestion(v),null);
});
test('public claims can be quoted without inventing testimony; reported Fail counts stay anonymous',()=>{
  const v=seatView();
  v.chat=[message('c','I support this team.','s4'),message('q','Seat 3, what did seat 4 say earlier?')];
  const response=botSpeech(v,opts);
  assert.match(response.en,/seat 4 said “I support this team\.”/i);assert.match(response.zh,/4号之前说/);
  v.chat=[message('q','3号，任务一是谁出的失败牌？')];
  const result=botSpeech(v,opts);assert.match(result.zh,/1张失败牌/);assert.match(result.zh,/匿名/);
  assert.match(result.en,/individual cards remain anonymous/);
});
test('diagrammed private names are never answered using extra information and discussions honor seat order',()=>{
  const v=seatView();
  v.chat=[message('q','3号，你为什么投反对？','s1',{channel:'evil'})];
  assert.equal(pendingBotQuestion(v),null);
  v.chat=[message('q','Seat three, why do you trust seat 1?')];
  const read=botSpeech(v,opts);assert.match(read.en,/before drawing a conclusion/);
  v.discussion.speakerId='s2';assert.equal(botSpeech(v,opts),null);
  v.phase='finalTeam';assert.equal(botSpeech(v,opts),null);
  v.phase='vote';assert.equal(botSpeech(v,opts),null);
});
test('bot explanations ground the Leader’s opening selection and final revision in the actual names',()=>{
  const v=seatView();v.leaderId=v.me;v.phase='initialTeam';v.team=['s1','s2','s3'];
  assert.match(botSpeech(v,opts).en,/opening proposal is seats 1, 2, and 3/);
  v.phase='finalTeam';v.team=['s1','s3','s4'];v.chat=[message('idea','Replace seat 2 with seat 4.','s5')];
  assert.deepEqual(proposalSuggestions(v),[{drop:'s2',add:'s4',by:'s5'}]);
  const final=botSpeech(v,opts);
  assert.match(final.en,/seat 4 comes in for seat 2/);assert.match(final.en,/suggestion from seat 5/);
  assert.equal(decideBot(v,opts).quest,2);
  v.chat=[message('idea','把2号换成4号试一轮。','s5')];
  assert.deepEqual(proposalSuggestions(v),[{drop:'s2',add:'s4',by:'s5'}]);
  v.chat=[message('idea','用4号换下2号。','s5')];
  assert.deepEqual(proposalSuggestions(v),[{drop:'s2',add:'s4',by:'s5'}]);
});
test('new evidence can change the final choice; the sociable Leader incorporates a specific swap',()=>{
  const v=seatView();v.phase='finalTeam';v.leaderId=v.me;v.results=[];v.history=[];
  v.initialTeam=v.team=['s1','s2','s3'];
  const sociable={...opts,personality:'sociable',rng:()=>.4};
  assert.deepEqual(decideBot(v,sociable).team,v.team);
  v.chat=[message('c','Replace seat 2 with seat 4.','s5')];
  const selected=decideBot(v,sociable).team;
  assert.ok(selected.includes('s4') && !selected.includes('s2'));
  assert.deepEqual(v.team,['s1','s2','s3']);
});
test('six personalities affect discussion agendas, a quiet seat can pass, repeated remarks are suppressed',()=>{
  const v=seatView();v.history=[];v.results=[];
  const styles=['analytical','sociable','cautious','aggressive','quiet','unpredictable'];
  const lines=styles.map(personality=>botSpeech(v,{...opts,personality})?.en??null);
  assert.equal(lines[styles.indexOf('quiet')],null);
  assert.ok(new Set(lines).size>=4);
  const first=botSpeech(v,{...opts,personality:'aggressive'});
  v.chat=[{...message('b',first.en,'s3'),botSpeech:true,bilingual:first}];
  assert.notEqual(botSpeech(v,{...opts,personality:'aggressive'})?.en,first.en);
  v.chat.push(message('q','3号，这轮组队怎么选？'));
  assert.ok(botSpeech(v,{...opts,personality:'quiet'}));
});
test('a changed final team is not evidence that a conditional approval contradicted the public ballot',()=>{
  const v=seatView();
  v.history[0].initialTeam=['s1','s2'];v.history[0].team=['s1','s5'];
  v.chat=[message('c','I support this team.','s3'),{event:'teamApproved',at:101}];
  assert.equal(assessBot(v,opts).players.s3.contradictions,0);
});
