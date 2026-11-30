import test from 'node:test';
import assert from 'node:assert/strict';
import {canDictate, createRoomSpeech} from '../public/room-speech.js';

function environment() {
  const win=new EventTarget(), doc=new EventTarget();
  doc.documentElement={dataset:{}}; doc.hidden=false;
  const spoken=[], outcomes=[], errors=[], actions=[];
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
    getVoices:()=>[{lang:'zh-CN',localService:true}, {lang:'en-AU',localService:true}, {lang:'en-US',localService:true}],
    speak:u=>{spoken.push(u);u.onstart?.();}, cancel:()=>cancelled++,pause(){},resume(){}
  };
  let state={lang:'en',read:true,muted:[],view:{
    code:'012345',gameId:'round',phase:'propose',phaseId:'proposal',me:'person',
    players:[{id:'bot',seat:2,avatar:1},{id:'person',seat:1}],
    settings:{botSpeech:'interactive'},
    voice:{epoch:'proposal-public',channel:'public',canSend:true,endsAt:null,speakerId:null},chat:[]
  }};
  const speech=createRoomSpeech({win,doc,getState:()=>state,
    onResult:(...result)=>outcomes.push(result),onError:e=>errors.push(e),onAction:(key,params)=>actions.push({key,...params})});
  const line=(id,extra={})=>({
    id,playerId:'bot',botSpeech:true,channel:'public',phaseId:state.view.phaseId,
    epoch:state.view.voice.epoch,bilingual:{en:'Check their votes.',zh:'看看他们的投票。'},at:Date.now(),...extra
  });
  return {win,doc,state,speech,spoken,outcomes,errors,actions,line,get recognizer(){return recognizer},get cancelled(){return cancelled}};
}
test('new bilingual bot speech uses local voices; history and unpermitted messages stay silent',async t=>{
  const e=environment();t.after(()=>e.speech.destroy());
  e.state.view.chat.push(e.line('archive'));
  e.speech.update(); await e.speech.enable();assert.equal(e.spoken.length,0);
  e.state.view.chat.push(e.line('evil',{channel:'evil'}),e.line('stale',{phaseId:'old'}),e.line('live'));
  e.speech.update();await Promise.resolve();
  assert.equal(e.spoken.length,1);assert.equal(e.spoken[0].text,'Check their votes.');assert.ok(e.spoken[0].voice.lang.startsWith('en'));
  e.spoken[0].onend();
  e.state.lang='zh';e.state.view.chat.push(e.line('another'));e.speech.update();await Promise.resolve();
  assert.equal(e.spoken[1].text,'看看他们的投票。');assert.equal(e.spoken[1].lang,'zh-CN');
  e.speech.update();assert.equal(e.spoken.length,2);
  e.state.view.phaseId='ballot';e.state.view.voice={channel:'off',epoch:'ballot-off',canSend:false};
  e.speech.update();assert.equal(e.cancelled,1);
});
test('per-bot mute, speaker mute, closed turns and expired audio permission silence synthesis',async t=>{
  const e=environment();t.after(()=>e.speech.destroy());
  e.speech.update();await e.speech.enable();e.state.muted=['bot'];e.state.view.chat.push(e.line('a'));e.speech.update();
  e.state.muted=[];e.doc.documentElement.dataset.speakerMuted='true';e.state.view.chat.push(e.line('b'));e.speech.update();
  e.doc.documentElement.dataset.speakerMuted='false';e.state.view.voice.speakerId='person';e.state.view.voice.endsAt=Date.now()+5000;
  e.state.view.chat.push(e.line('c'));e.speech.update();
  e.state.view.voice.speakerId='bot';e.state.view.voice.endsAt=Date.now()-1;e.state.view.chat.push(e.line('d'));e.speech.update();
  e.state.view.voice.endsAt=Date.now()+5000;e.state.freshUntil=Date.now()-1;e.state.view.chat.push(e.line('e'));e.speech.update();
  assert.equal(e.spoken.length,0);
  e.state.freshUntil=Date.now()+5000;e.state.view.chat.push(e.line('f'));e.speech.update();await Promise.resolve();assert.equal(e.spoken.length,1);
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
test('room audio opt-in, real completion acknowledgement, pause, replay, skip and per-seat gain',async t=>{
  const e=environment();t.after(()=>e.speech.destroy());
  e.speech.update();e.state.view.chat.push(e.line('before'));e.speech.update();
  assert.equal(e.spoken.length,0);
  await e.speech.enable();assert.deepEqual(e.actions[0],{key:'setPlayback',enabled:true});
  e.speech.setVolume('bot',.45);
  e.state.view.chat.push(e.line('playing'));e.state.view.playback={messageId:'playing',needsAck:true};
  e.speech.update();await Promise.resolve();assert.equal(e.spoken[0].volume,.45);
  assert.equal(e.speech.status.phase,'speaking');assert.equal(e.speech.status.subtitle,e.spoken[0].text);
  e.speech.pause();e.speech.update();assert.equal(e.speech.status.phase,'paused');
  assert.equal(e.actions.filter(x=>x.key==='playbackAck').length,0);
  e.speech.resume();e.spoken[0].onend();await Promise.resolve();
  assert.deepEqual(e.actions.at(-1),{key:'playbackAck',messageId:'playing',phaseId:'proposal'});
  e.state.view.playback=null;e.speech.update();
  e.speech.replay();await Promise.resolve();assert.equal(e.speech.status.kind,'replay');assert.equal(e.spoken.length,2);
  e.speech.skip();e.state.view.voice.epoch='another-public-turn';e.speech.update();
  assert.equal(e.speech.status.canReplay,false);e.speech.setMuted('bot',true);
  e.state.view.chat.push(e.line('muted'));e.state.view.playback={messageId:'muted',needsAck:true};
  e.speech.update();await Promise.resolve();
  assert.equal(e.spoken.length,2);assert.equal(e.actions.at(-1).messageId,'muted');
  e.state.view.playback=null;e.state.view.voice.channel='off';e.speech.update();assert.equal(e.speech.status.canReplay,false);
});
test('a backgrounded or paused listener does not acknowledge a scheduled line before hearing it',async t=>{
  const e=environment();t.after(()=>e.speech.destroy());e.speech.update();await e.speech.enable();
  e.state.view.chat.push(e.line('word'));e.state.view.playback={messageId:'word',needsAck:true};e.speech.update();await Promise.resolve();
  e.doc.hidden=true;e.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(e.speech.status.phase,'paused');
  assert.ok(!e.actions.some(x=>x.key==='playbackAck'));
  e.doc.hidden=false;e.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(e.speech.status.phase,'speaking');
  e.speech.skip();assert.equal(e.actions.at(-1).messageId,'word');
});
test('opening and final leader speeches with no countdown still play and wait for completion',async t=>{
  const e=environment();t.after(()=>e.speech.destroy());e.speech.update();await e.speech.enable();
  for(const stage of ['initialTeam','finalTeam']){
    e.state.view.phase=e.state.view.phaseId=stage;
    e.state.view.voice={channel:'public',canSend:false,speakerId:'bot',epoch:stage,endsAt:null};
    e.state.view.chat.push(e.line(stage));e.state.view.playback={messageId:stage,needsAck:true};
    e.speech.update();await Promise.resolve();assert.equal(e.speech.status.messageId,stage);
    e.spoken.at(-1).onend();assert.equal(e.actions.at(-1).messageId,stage);
  }
});
test('remote OS voices and incompatible languages never receive the sentence; a failed renderer offers a retry',async t=>{
  const e=environment();t.after(()=>e.speech.destroy());
  e.win.speechSynthesis.getVoices=()=>[{lang:'en-AU',localService:false}, {lang:'zh-HK',name:'Cantonese',localService:true}];
  e.speech.update();assert.equal(e.speech.supportsRead,false);assert.equal(await e.speech.enable(),false);
  assert.equal(e.spoken.length,0);
  e.state.lang='zh';assert.equal(e.speech.supportsRead,false);
  e.win.speechSynthesis.getVoices=()=>[{lang:'zh-CN',localService:true}];
  e.win.speechSynthesis.speak=utterance=>{utterance.onerror({error:'synthesis-failed'});};
  assert.equal(await e.speech.enable(),true);e.state.view.chat.push(e.line('fail'));e.speech.update();
  await Promise.resolve();await Promise.resolve();assert.equal(e.speech.status.enabled,false);
  assert.deepEqual(e.errors,['ttsFailed']);assert.equal(e.actions.at(-1).enabled,false);
});

test('open discussion narration yields locally to an active human, retaining written responses without capturing or uploading audio',async t=>{
  const e=environment();t.after(()=>e.speech.destroy());
  e.state.view.settings.voiceMode='free';
  e.state.view.phase=e.state.view.phaseId='discussion';
  const talking=active=>e.win.dispatchEvent(new CustomEvent('avalon:humanSpeaking',{detail:{active}}));
  e.speech.update();await e.speech.enable();
  talking(true);
  e.state.view.chat.push(e.line('quiet'));
  e.state.view.playback={messageId:'quiet',needsAck:true};e.speech.update();
  assert.equal(e.spoken.length,0);assert.equal(e.actions.at(-1).messageId,'quiet');
  talking(false);
  e.state.view.chat.push(e.line('speaking'));e.state.view.playback={messageId:'speaking',needsAck:true};
  e.speech.update();await Promise.resolve();assert.equal(e.spoken.length,1);
  talking(true);assert.equal(e.cancelled,1);assert.equal(e.actions.at(-1).messageId,'speaking');
  e.state.view.playback=null;talking(false);e.speech.update();assert.equal(e.spoken.length,1);
  assert.equal(e.recognizer,null);
});
