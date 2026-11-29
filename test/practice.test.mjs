import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {practiceTransition} from '../public/practice-engine.js';

function practiceDesk() {
  let save, token, now=1_800_000_000_000;
  return {
    command(command,delta=0) {
      now+=delta;
      // The browser's IndexedDB adapter always supplies a detached authoritative snapshot.
      const result=practiceTransition(structuredClone(save),{...command,token:command.token??token},now);
      if(Object.hasOwn(result,'save'))save=result.save;
      token=result.value?.token ?? token;
      return result.value;
    },
    act(action,delta=0) {return this.command({type:'action',action,requestId:crypto.randomUUID()},delta);},
    tick(delta=500){return this.command({type:'state'},delta).state;}
  };
}
test('built offline practice completes a saved one-human, four-bot game through acknowledgments and every reveal',()=>{
  const table=practiceDesk();
  const created=table.command({type:'start',name:'旅行者',settings:{capacity:5,voiceMode:'sequential',
    botSpeech:'tts',botSpeed:'fast',revealSeconds:2}});
  assert.equal(created.code,'practice');assert.equal(created.local,true);
  assert.equal(created.state.players.filter(p=>p.isBot).length,4);
  table.act({type:'setPlayback',enabled:true});
  table.act({type:'ready',ready:true});
  let v=table.act({type:'start',phaseId:created.state.phaseId}).state;
  assert.equal(v.phase,'reveal');
  const secret=structuredClone(v.private);
  v=table.command({type:'restore'},1000).state;
  assert.deepEqual(v.private,secret);assert.equal(v.me,created.playerId);
  let acks=0;
  const phases=new Set();
  for(let i=0;i<8000&&v.phase!=='ended';i++){
    phases.add(v.phase);
    assert.equal(v.revealed,null);
    assert.ok(v.players.every(p=>!Object.hasOwn(p,'role')));
    let a;
    if(v.playback?.needsAck) {
      // Polling while playback continues must not skip the speaking turn.
      const prior=v;
      v=table.tick(600);
      assert.equal(v.phaseId,prior.phaseId);assert.equal(v.playback.messageId,prior.playback.messageId);
      a={type:'playbackAck',messageId:v.playback.messageId};acks++;
    } else if(v.phase==='reveal'&&!v.players.find(p=>p.id===v.me).confirmed)a={type:'confirm'};
    else if(['initialTeam','finalTeam'].includes(v.phase)&&v.leaderId===v.me) {
      const n=v.questSizes[v.quest-1];
      a={type:v.phase,quest:v.quest,team:v.team.length===n?v.team:v.players.slice(0,n).map(p=>p.id)};
    }else if(v.phase==='discussion'&&v.discussion.speakerId===v.me){
      a={type:'endVoiceTurn',epoch:v.voice.epoch};
    }else if(v.phase==='freeDiscussion'&&v.leaderId===v.me)a={type:'finishDiscussion'};
    else if(v.phase==='vote'&&!v.private.voted)a={type:'vote',approve:true};
    else if(v.phase==='mission'&&v.team.includes(v.me)&&!v.private.submitted)a={type:'mission',success:true};
    else if(v.phase==='assassinate'&&v.private.role==='assassin')a={type:'assassinate',target:v.private.assassinTargets[0]};
    v=a?table.act({...a,phaseId:v.phaseId}).state:table.tick(500);
  }
  assert.equal(v.phase,'ended');assert.ok(acks>0);
  for(const phase of ['discussion','initialTeam','finalTeam','vote','voteReveal'])assert.ok(phases.has(phase));
  if(v.results.length)assert.ok(phases.has('missionReveal'));
  assert.equal(Object.keys(v.revealed).length,5);
});
test('solo transactions preserve request identity and isolate replaced games, and the worker needs no online API',async()=>{
  const t=practiceDesk();
  assert.equal(t.command({type:'restore'}),null);
  const first=t.command({type:'start',name:'A'});
  const act={type:'action',action:{type:'ready',ready:true},requestId:crypto.randomUUID()};
  const accepted=t.command(act);assert.deepEqual(t.command(act),accepted);
  assert.equal(t.command({type:'restore'}).state.players.find(p=>p.id===first.playerId).ready,true);
  const second=t.command({type:'start',name:'B',settings:{capacity:10}});
  assert.notEqual(first.token,second.token);assert.equal(second.state.players.length,10);
  assert.throws(()=>t.command({type:'state',token:first.token}),{code:'ACCESS'});
  assert.equal(t.act({type:'settings',settings:{capacity:6}}).state.players.length,6);
  assert.equal(t.act({type:'leave'}).state,null);assert.equal(t.command({type:'restore'}),null);
  const files=['../public/practice-engine.js','../public/practice-worker.js','../public/local-practice.js'];
  for(const file of files){
    const src=await readFile(new URL(file,import.meta.url),'utf8');
    assert.doesNotMatch(src,/\b(?:fetch|WebSocket|XMLHttpRequest)\s*\(|\bhandleApi\s*\(|\bsqlite\b/i);
  }
});
