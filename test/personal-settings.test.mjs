import test from 'node:test';
import assert from 'node:assert/strict';
import {personalSettings} from '../public/personal-settings.js';
import {VoiceRoom} from '../public/voice.js';

function atTable({local=false,voice=true,bot=true,lang='en'}={}){
  return {ctx:{local,lang,mountVoice:local?null:()=>{}},prefs:{sound:false,motion:true},t:x=>x,
    v:{players:[{id:'me'},...(bot?[{id:'knight',isBot:true}]:[])],settings:{voiceEnabled:voice}}};
}
test('preferences expose language and display in both modes and only controls relevant to the participants',()=>{
  const online=personalSettings(atTable()),solo=personalSettings(atTable({local:true,lang:'zh'}));
  for(const html of [online,solo]){
    assert.match(html,/data-personal-language/);
    assert.match(html,/data-room-input="sound"/);
    assert.match(html,/data-room-input="motion" checked/);
    assert.match(html,/data-personal-group="ai"/);
  }
  assert.match(online,/data-personal-voice="join"/);
  assert.match(online,/data-personal-mic-device/);
  assert.match(online,/data-personal-speaker-device/);
  assert.match(online,/data-personal-volume/);
  assert.match(online,/data-personal-auto-listen/);
  assert.doesNotMatch(solo,/data-personal-voice=|data-personal-mic-device/);
  assert.doesNotMatch(personalSettings(atTable({voice:false,bot:false})),/data-personal-voice=|data-personal-group="ai"/);
});

test('disabling rejoin restores preferences on reload without entering voice or unlocking capture',()=>{
  const props={joined:true,rejoin:false,volume:.35,auto:true,mic:true,granted:true};
  const original=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:()=>JSON.stringify(props)}});
  try {
    const voice=Object.assign(Object.create(VoiceRoom.prototype),{
      advertiseMute(){},unlock(){throw Error('unexpected unlock');},enter(){throw Error('unexpected enrollment');},
    });
    voice.restorePreferences();
    assert.equal(voice.rejoinOnReload,false);assert.equal(voice.voiceVolume,.35);
    delete props.rejoin;delete props.volume;voice.voiceVolume=1;let entries=0;
    voice.unlock=async()=>{};voice.enter=()=>entries++;
    voice.restorePreferences();
    assert.equal(voice.rejoinOnReload,true);assert.equal(voice.voiceVolume,1);assert.equal(entries,1);
  }finally{
    if(original)Object.defineProperty(globalThis,'sessionStorage',original);
    else delete globalThis.sessionStorage;
  }
});

test('the main voice volume multiplies individual preferences and never unmutes a closed output',()=>{
  const p={audio:{dataset:{},muted:true,volume:1}};
  const v=Object.assign(Object.create(VoiceRoom.prototype),{
    peers:new Map([['other',p]]),volumes:new Map([['other',{volume:.5}]]),voiceVolume:.6,
    policy:{epoch:'room',channel:'public',canSend:true,canReceive:true},context:{},lastSync:Date.now(),
  });
  v.applyVolume('other');assert.equal(p.audio.volume,.3);assert.equal(p.audio.muted,false);
  v.speakerMuted=true;v.applyVolume('other');assert.equal(p.audio.muted,true);
  v.speakerMuted=false;v.voiceVolume=0;v.applyVolume('other');assert.equal(p.audio.muted,true);
  v.voiceVolume=1;v.policy.canReceive=false;v.applyVolume('other');assert.equal(p.audio.muted,true);
});
