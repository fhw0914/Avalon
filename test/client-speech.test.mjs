import test from 'node:test';
import assert from 'node:assert/strict';
import {canDictate, createRoomSpeech} from '../public/room-speech.js';

function environment() {
  const win=new EventTarget(), doc=new EventTarget();
  doc.documentElement={dataset:{}}; doc.hidden=false;
  const spoken=[], outcomes=[], errors=[];
  let recognizer=null, cancelled=0;
  class Recognition {
    constructor(){recognizer=this;}
    start(){this.started=true;}
    abort(){this.aborted=true;}
    stop(){this.stopped=true;}
  }
  win.SpeechRecognition=Recognition;
  win.SpeechSynthesisUtterance=class {constructor(text){this.text=text}};
  win.speechSynthesis={
    getVoices:()=>[{lang:'zh-CN'}, {lang:'en-AU'}, {lang:'en-US'}],
    speak:u=>spoken.push(u), cancel:()=>cancelled++
  };
  let state={lang:'en',read:true,muted:[],view:{
    code:'012345',gameId:'round',phase:'propose',phaseId:'proposal',me:'person',
    players:[{id:'bot',seat:2,avatar:1},{id:'person',seat:1}],
    settings:{botSpeech:'interactive'},
    voice:{epoch:'proposal-public',channel:'public',canSend:true,endsAt:null,speakerId:null},chat:[]
  }};
  const speech=createRoomSpeech({win,doc,getState:()=>state,
    onResult:(...result)=>outcomes.push(result),onError:e=>errors.push(e)});
  const line=(id,extra={})=>({
    id,playerId:'bot',botSpeech:true,channel:'public',phaseId:state.view.phaseId,
    epoch:state.view.voice.epoch,bilingual:{en:'Check their votes.',zh:'看看他们的投票。'},at:Date.now(),...extra
  });
  return {win,doc,state,speech,spoken,outcomes,errors,line,get recognizer(){return recognizer},get cancelled(){return cancelled}};
}
test('new bilingual bot speech uses local voices; history and unpermitted messages stay silent',t=>{
  const e=environment();t.after(()=>e.speech.destroy());
  e.state.view.chat.push(e.line('archive'));
  e.speech.update(); assert.equal(e.spoken.length,0);
  e.state.view.chat.push(e.line('evil',{channel:'evil'}),e.line('stale',{phaseId:'old'}),e.line('live'));
  e.speech.update();
  assert.equal(e.spoken.length,1);assert.equal(e.spoken[0].text,'Check their votes.');assert.ok(e.spoken[0].voice.lang.startsWith('en'));
  e.spoken[0].onend();
  e.state.lang='zh';e.state.view.chat.push(e.line('another'));e.speech.update();
  assert.equal(e.spoken[1].text,'看看他们的投票。');assert.equal(e.spoken[1].lang,'zh-CN');
  e.speech.update();assert.equal(e.spoken.length,2);
  e.state.view.phaseId='ballot';e.state.view.voice={channel:'off',epoch:'ballot-off',canSend:false};
  e.speech.update();assert.equal(e.cancelled,1);
});
test('per-bot mute, speaker mute, closed turns and expired audio permission silence synthesis',t=>{
  const e=environment();t.after(()=>e.speech.destroy());
  e.speech.update();e.state.muted=['bot'];e.state.view.chat.push(e.line('a'));e.speech.update();
  e.state.muted=[];e.doc.documentElement.dataset.speakerMuted='true';e.state.view.chat.push(e.line('b'));e.speech.update();
  e.doc.documentElement.dataset.speakerMuted='false';e.state.view.voice.speakerId='person';e.state.view.voice.endsAt=Date.now()+5000;
  e.state.view.chat.push(e.line('c'));e.speech.update();
  e.state.view.voice.speakerId='bot';e.state.view.voice.endsAt=Date.now()-1;e.state.view.chat.push(e.line('d'));e.speech.update();
  e.state.view.voice.endsAt=Date.now()+5000;e.state.freshUntil=Date.now()-1;e.state.view.chat.push(e.line('e'));e.speech.update();
  assert.equal(e.spoken.length,0);
  e.state.freshUntil=Date.now()+5000;e.state.view.chat.push(e.line('f'));e.speech.update();assert.equal(e.spoken.length,1);
  e.win.dispatchEvent(new CustomEvent('avalon:speakerMute',{detail:{muted:true}}));assert.equal(e.cancelled,1);
});
test('recognition is dormant until explicit start; only reviewable text returns, never an automatic post',t=>{
  const e=environment();t.after(()=>e.speech.destroy());e.speech.update();
  assert.equal(e.recognizer,null);assert.equal(e.outcomes.length,0);
  assert.ok(e.speech.start());const r=e.recognizer;
  assert.equal(r.continuous,false);assert.equal(r.interimResults,false);assert.equal(r.lang,'en-AU');
  r.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'Check the last quest.'}}]});
  assert.equal(e.outcomes.length,0);e.speech.finish();assert.equal(r.stopped,true);
  r.onend();assert.equal(e.speech.listening,false);
  assert.deepEqual(e.outcomes,[['Check the last quest.','proposal','proposal-public']]);
});
test('dictation aborts on private phase, microphone denial, main tab hidden or lost connection',t=>{
  const e=environment();t.after(()=>e.speech.destroy());e.speech.update();e.speech.start();
  const first=e.recognizer;
  first.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'Do not publish.'}}]});
  e.state.view.phase='assassinate';e.state.view.voice={channel:'evil',epoch:'assassinate-evil',canSend:true};
  assert.equal(canDictate(e.state.view),false);e.speech.update();
  assert.equal(first.aborted,true);assert.equal(first.onend,null);assert.equal(e.speech.start(),false);
  e.state.view.phase='propose';e.state.view.voice={channel:'public',epoch:'public2',canSend:true};
  e.speech.update();e.speech.start();e.recognizer.onerror({error:'not-allowed'});assert.deepEqual(e.errors,['dictDenied']);
  e.speech.start();e.doc.hidden=true;e.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(e.speech.listening,false);
  e.doc.hidden=false;e.speech.start();e.win.dispatchEvent(new Event('offline'));assert.equal(e.speech.listening,false);
  assert.deepEqual(e.outcomes,[]);
});
test('unsupported recognition and disabled room modes leave keyboard chat available',t=>{
  const e=environment();t.after(()=>e.speech.destroy());delete e.win.SpeechRecognition;
  e.speech.update();assert.equal(e.speech.supportsDictation,false);assert.equal(e.speech.start(),false);
  assert.deepEqual(e.errors,['dictUnavailable']);
  e.state.view.settings.botSpeech='text';assert.equal(canDictate(e.state.view),false);
  e.state.view.chat.push(e.line('text'));e.speech.update();assert.equal(e.spoken.length,0);
  e.state.view.settings.botSpeech='interactive';e.state.view.voice.endsAt=Date.now()-5;
  assert.equal(canDictate(e.state.view),false);
});
