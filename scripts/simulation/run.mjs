// Offline calibration only. The live server always uses the platform CSPRNG.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {createRoom,joinRoom,applyAction,viewRoom,faction,advanceClock,activateCaretakers} from '../../server/game.mjs';
import {assessBot,decideBot,botSpeech} from '../../server/strategy.mjs';

const levels=['easy','normal','hard','expert'];
const styles=['analytical','aggressive','cautious','sociable','quiet','unpredictable'];
const repetitions=Number(process.argv[2]??24);
const output=process.argv[3]??'docs/simulation';
if(!Number.isInteger(repetitions)||repetitions<1||repetitions>1000)throw Error('Repetitions must be 1–1000');
function random(seed) {
  let state=seed>>>0;
  return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
}
function sum(rows,col){return rows.reduce((s,r)=>s+r[col],0);}
function fixed(v){return Number(v.toFixed(4));}
function ratio(a,b){return b?fixed(a/b):'';}
function save(name,rows) {
  const cols=Object.keys(rows[0]);
  writeFileSync(join(output,name),[cols.join(','),...rows.map(row=>cols.map(c=>row[c]).join(','))].join('\n')+'\n');
}
const originalGet=crypto.getRandomValues.bind(crypto);
function run(difficulty,n,preset,rep) {
  const seed=20261129+rep*4099+n*37+(preset==='recommended'?101:0);
  const deal=random(seed);
  // Seed only this simulation process's allocation draw. Operational token
  // handling is never loaded. Opaque game/phase UUIDs have no strategic meaning.
  Object.defineProperty(crypto,'getRandomValues',{configurable:true,value:arr=>{
    for(let i=0;i<arr.length;i++)arr[i]=Math.floor(deal()*4294967296);return arr;
  }});
  const ids=Array.from({length:n},(_,i)=>'seat'+(i+1));
  const opts=ids.map((_,i)=>({difficulty,personality:styles[(rep+i)%styles.length],rng:random(seed*(i+1)+971*(i+2))}));
  const room=createRoom('900000',ids[0],'Seat 1',{capacity:n,preset,lady:n>=7,targeting:rep%2===1,voiceMode:rep%2===1?'sequential':'free',extraDiscussion:rep%4===3,botSpeech:'text',takeover:true,takeoverSeconds:15},1);
  ids.slice(1).forEach((id,i)=>joinRoom(room,id,'Seat '+(i+2),2));
  ids.forEach(id=>applyAction(room,id,{type:'ready',ready:true},3));
  applyAction(room,ids[0],{type:'start',phaseId:room.phaseId},4);
  // Hand every occupied seat to an authorized caretaker using the production
  // timeout transition. Speech now follows the normal botChat path on each turn.
  let discussions=0,now=20_000;
  activateCaretakers(room,now);
  function submit(id,move){applyAction(room,id,move,now,'bot');}
  function recordLine(view,line){
    if(!line)return;
    submit(view.me,{type:'botChat',phaseId:view.phaseId,channel:'public',bilingual:line});
    discussions++;
  }
  let count=0,decisionMs=0,clean=0,goodProposals=0,correct=0,brier=0,estimates=0,illegal=0,checks=0;
  const start=performance.now();
  while(room.phase!=='ended') {
    const initial=room.phaseId;
    if(++checks>700)throw Error('Unfinished game '+JSON.stringify({seed,difficulty,phase:room.phase}));
    now+=600;
    if(room.phase==='voteReveal' || room.phase==='missionReveal'){
      const screen=viewRoom(room,ids[0],now).reveal;
      now=Math.max(now,screen.endsAt);
      if(!advanceClock(room,now))throw Error('Reveal deadline failed to settle');
      continue;
    }
    if(room.phase==='discussion' || room.phase==='freeDiscussion'){
      const shared=viewRoom(room,ids[0],now);
      const leader=ids.indexOf(room.leaderId);
      const speaker=shared.discussion.speakerId;
      const contributors=speaker ? [ids.indexOf(speaker)] : [leader,(leader+1+rep%(n-1))%n];
      for(const i of contributors){
        const view=viewRoom(room,ids[i],now);
        const line=botSpeech(view,opts[i]);
        recordLine(view,line);
      }
      if(speaker){
        const view=viewRoom(room,speaker,now);
        submit(speaker,{type:'endVoiceTurn',phaseId:initial,epoch:view.voice.epoch});
      }else submit(room.leaderId,{type:'finishDiscussion',phaseId:initial});
      continue;
    }
    let progressed=false;
    for(const [i,id] of ids.entries()) {
      const view=viewRoom(room,id,now);
      const before=performance.now();
      const move=decideBot(view,opts[i]);
      const elapsed=performance.now()-before;
      if(!move)continue;
      count++;decisionMs+=elapsed;
      if(move.type==='initialTeam' || move.type==='finalTeam'){
        submit(id,{...move,type:'draft'});
        const draftView=viewRoom(room,id,now);
        const reason=botSpeech(draftView,opts[i]);
        recordLine(draftView,reason);
      }
      if(move.type==='finalTeam' && view.private.faction==='good'){
        goodProposals++;
        if(move.team.every(member=>faction(room.roles[member])==='good'))clean++;
      }
      // Score ordinary loyalists before their ballot. These seats have no
      // opening role knowledge. Exclude any private Lady inspections as well.
      if(move.type==='vote'&&view.private.role==='loyal') {
        const forecast=assessBot(view,{...opts[i],rng:random(seed+i+checks)});
        const inspected=new Set(view.private.inspections.map(entry=>entry.target));
        for(const other of ids)if(other!==id&&!inspected.has(other)){
          const truth=Number(faction(room.roles[other])==='evil');
          const p=forecast.players[other].evil;
          if(!Number.isFinite(p)||p<0||p>1)throw Error('Invalid probability');
          correct+=Number((p>=0.5)===Boolean(truth));brier+=(p-truth)**2;estimates++;
        }
      }
      try{submit(id,move);}
      catch(err){illegal++;throw Error('Invalid strategy action at seed '+seed+' '+move.type+': '+(err.code??err.message));}
      progressed=true;
      if(room.phaseId!==initial)break;
    }
    if(!progressed)throw Error('No decision available: '+room.phase+' '+difficulty);
  }
  const matchMs=performance.now()-start;
  return {seed,difficulty,players:n,preset,targeting:Number(rep%2===1),lady:Number(n>=7),
    good_win:Number(room.winner==='good'),evil_win:Number(room.winner==='evil'),quests:room.results.length,
    good_quests:room.results.filter(r=>r.success).length,assassinations:Number(room.targetId!=null),
    merlin_hits:Number(room.ending==='merlinFound'),good_proposals:goodProposals,clean_good_proposals:clean,
    belief_samples:estimates,correct_beliefs:correct,brier_sum:fixed(brier),decisions:count,public_remarks:discussions,
    decision_time_ms:fixed(decisionMs),accelerated_match_ms:fixed(matchMs),illegal_actions:illegal,ending:room.ending};
}
function summarize(group,rows) {
  const s=k=>sum(rows,k);
  return {group,matches:rows.length,good_win_rate:ratio(s('good_win'),rows.length),evil_win_rate:ratio(s('evil_win'),rows.length),
    quest_success_rate:ratio(s('good_quests'),s('quests')),merlin_hit_rate:ratio(s('merlin_hits'),s('assassinations')),
    assassination_attempts:s('assassinations'),clean_good_proposal_rate:ratio(s('clean_good_proposals'),s('good_proposals')),
    loyalist_accuracy:ratio(s('correct_beliefs'),s('belief_samples')),loyalist_brier:ratio(s('brier_sum'),s('belief_samples')),
    belief_samples:s('belief_samples'),mean_decision_ms:ratio(s('decision_time_ms'),s('decisions')),
    mean_accelerated_match_ms:ratio(s('accelerated_match_ms'),rows.length),illegal_actions:s('illegal_actions')};
}
mkdirSync(output,{recursive:true});
const runs=[];
try{
  for(const level of levels)for(const n of [5,6,7,8,9,10])for(const preset of ['basic','recommended'])
    for(let r=0;r<repetitions;r++)runs.push(run(level,n,preset,r));
}finally{Object.defineProperty(crypto,'getRandomValues',{configurable:true,value:originalGet});}
const summaries=levels.map(d=>summarize(d,runs.filter(g=>g.difficulty===d)));
save('games.csv',runs);save('by-difficulty.csv',summaries);
save('by-configuration.csv',levels.flatMap(d=>[5,6,7,8,9,10].flatMap(n=>['basic','recommended'].map(p=>
  summarize([d,n,p].join('-'),runs.filter(g=>g.difficulty===d&&g.players===n&&g.preset===p))))));
console.table(summaries);
