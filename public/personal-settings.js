import {appearanceGroup,mountAppearance} from './appearance-settings.js';
import {btn,esc,option} from './room-format.js';
import {personalVoiceFor} from './voice.js';

const copy={
  display:['语言与显示','Language & display'],language:['界面语言','Interface language'],
  voice:['真人语音','Player voice'],ai:['AI 朗读','AI narration'],volume:['语音音量','Voice volume'],
  local:['本地练习不连接真人语音。','Player voice is available in online rooms.'],
  unavailable:['本房间的真人语音当前不可用。','Player voice is currently unavailable in this room.'],
  rejoin:['刷新后恢复本房间收听','Rejoin listening after a reload'],
  mic:['麦克风设备','Microphone'],defaultMic:['系统默认麦克风','System default microphone'],
  output:['语音播放设备','Voice output'],defaultOutput:['系统默认扬声器','System default speaker'],
  systemOutput:['由系统选择扬声器或耳机','Speakers or headphones selected by your system'],
  chooseOutput:['选择其他播放设备…','Choose another output…'],outputFailed:['未能切换播放设备，请检查浏览器权限。','Could not switch output. Check browser permissions.'],
  advanced:['设备测试与连接诊断','Device tests & diagnostics'],aiOptions:['播放与各座音量','Playback & seat volumes'],
  enable:['开启朗读','Enable narration'],disable:['关闭朗读','Disable narration'],test:['试听','Test voice'],
  aiOn:['自动朗读已开启','Automatic narration is on'],aiOff:['自动朗读已关闭','Automatic narration is off'],
  textOnly:['房主已设置 AI 仅发文字。','The host set AI turns to text only.'],
  noTts:['当前浏览器无法播放 AI 语音。','AI audio is unavailable in this browser.'],
  muted:['扬声器已静音。','Room sound is muted.'],chooseMic:['麦克风','Microphone'],chooseSpeaker:['扬声器','Speaker'],
};
const word=(s,key)=>copy[key][s.ctx.lang==='en'?1:0];
const group=(key,title,body)=>'<section class="rt-setting-group personal-group" data-personal-group="'+key+'"><h3>'+esc(title)+'</h3>'+body+'</section>';
const field=(label,control)=>'<label class="rt-field"><span>'+esc(label)+'</span>'+control+'</label>';
const toggle=(label,attr,on)=>'<label class="rt-switch"><span>'+esc(label)+'</span><input type="checkbox" '+attr+(on?' checked':'')+'><i aria-hidden="true"></i></label>';
const action=(kind,key,label)=>'<button type="button" class="rt-btn rt-secondary" data-personal-'+kind+'="'+key+'">'+esc(label)+'</button>';
const actions=content=>'<div class="rt-actions">'+content+'</div>';
const note=(text,attr='')=>'<p class="rt-help" '+attr+'>'+esc(text)+'</p>';

export function personalSettings(s){
  const w=key=>word(s,key),v=s.v,local=!!(s.ctx.local||s.ctx.session?.local);
  const display=field(w('language'),'<select data-personal-language>'+option('zh','简体中文',s.ctx.lang==='zh')+option('en','English',s.ctx.lang==='en')+'</select>')+
    toggle(s.t('motion'),'data-room-input="motion"',s.prefs.motion)+toggle(s.t('sound'),'data-room-input="sound"',s.prefs.sound)+
    (typeof document!=='undefined'&&(document.fullscreenElement||document.fullscreenEnabled)?actions(btn('fullscreen',s.t(document.fullscreenElement?'exitFull':'fullscreen'),'full')):'');
  let html=group('display',w('display'),display)+appearanceGroup(s.ctx.lang,s.appearanceOpen);
  if(!local){
    const live=!!s.ctx.mountVoice&&v.settings.voiceEnabled!==false;
    const controls=note('','data-personal-voice-status role="status"')+
      actions(['join','joinMic','mic','speaker','leave'].map(key=>action('voice',key,'')).join(''))+
      field(w('mic'),'<select data-personal-mic-device></select>')+
      field(w('output'),'<select data-personal-speaker-device hidden></select><small data-personal-system-output>'+esc(w('systemOutput'))+'</small>')+
      field(w('volume'),'<span class="personal-volume"><input type="range" min="0" max="100" step="1" data-personal-volume><output></output></span>')+
      toggle(w('rejoin'),'data-personal-auto-listen',false)+actions(action('voice','settings',w('advanced')))+note('','data-personal-output-error role="status" hidden');
    html+=group('voice',w('voice'),live?controls:note(w('unavailable')));
  }
  if(v.players.some(p=>p.isBot||p.botControlled)){
    html+=group('ai',w('ai'),note('','data-personal-ai-status role="status"')+
      actions(['enable','disable','test'].map(key=>action('ai',key,w(key))).join('')+action('ai','options',w('aiOptions'))));
  }
  return '<div class="personal-settings" data-personal-settings>'+html+'</div>';
}

function options(select,markup,value){
  if(select.dataset.choices!==markup){select.innerHTML=markup;select.dataset.choices=markup;}
  select.value=value;
}
function paintVoice(s,root,voice){
  const target=root.querySelector('[data-personal-voice-status]');
  if(!target)return;
  const w=key=>word(s,key);
  target.textContent=voice.notice.hidden?voice.status.textContent:voice.notice.textContent;
  const sources={join:voice.joinBtn,joinMic:voice.joinMicBtn,mic:voice.micBtn,speaker:voice.speakerBtn,leave:voice.exitBtn};
  for(const [key,source] of Object.entries(sources)){
    const button=root.querySelector('[data-personal-voice="'+key+'"]');
    button.textContent=source.textContent;button.disabled=source.disabled;button.hidden=source.hidden||key==='leave'&&!voice.joined;
    const pressed=source.getAttribute('aria-pressed');
    if(pressed!==null)button.setAttribute('aria-pressed',pressed);
  }
  const mic=root.querySelector('[data-personal-mic-device]');
  const devices=(list,key)=>list.filter(d=>d.deviceId&&d.deviceId!=='default').map((d,i)=>option(d.deviceId,d.label||w(key)+' '+(i+1),false)).join('');
  options(mic,option('',w('defaultMic'),false)+devices(voice.devices,'chooseMic'),voice.device);
  const output=root.querySelector('[data-personal-speaker-device]');
  output.hidden=!voice.supportsOutputSelection();
  root.querySelector('[data-personal-system-output]').hidden=!output.hidden;
  if(!output.hidden){
    const choose=typeof navigator.mediaDevices?.selectAudioOutput==='function'?option('choose',w('chooseOutput'),false):'';
    options(output,option('',w('defaultOutput'),false)+devices(voice.outputs,'chooseSpeaker')+choose,voice.outputDevice);
    output.disabled=voice.changingOutput||output.options.length===1;
    root.querySelector('[data-personal-system-output]').hidden=!output.disabled||!!voice.changingOutput;
  }
  const volume=root.querySelector('[data-personal-volume]');
  volume.value=String(Math.round(voice.voiceVolume*100));
  volume.nextElementSibling.textContent=volume.value+'%';
  root.querySelector('[data-personal-auto-listen]').checked=voice.rejoinOnReload;
}

export function updatePersonalAudio(s){
  if(s.modal!=='prefs')return;
  const root=s.root.querySelector('[data-personal-settings]'),target=root?.querySelector('[data-personal-ai-status]');
  if(!target)return;
  const speech=s.speech,st=speech.status,allowed=s.v.settings.botSpeech!=='text';
  target.textContent=word(s,!speech.supportsRead?'noTts':!allowed?'textOnly':st.globalMuted?'muted':st.enabled?'aiOn':'aiOff');
  const ai=key=>root.querySelector('[data-personal-ai="'+key+'"]');
  ai('enable').hidden=!allowed||st.enabled;ai('enable').disabled=!speech.supportsRead||st.busy||s.ctx.offline;
  ai('disable').hidden=!st.enabled;ai('disable').disabled=st.busy;
  ai('test').disabled=st.phase!=='idle'||!speech.supportsRead||speech.listening||st.globalMuted||s.ctx.offline;
}

export function mountPersonalSettings(s){
  if(s.modal!=='prefs')return;
  const root=s.root.querySelector('[data-personal-settings]');
  if(!root)return;
  mountAppearance(root.querySelector('[data-personal-group="appearance"]'),s.ctx.lang,open=>{s.appearanceOpen=open;});
  const voice=s.ctx.mountVoice?personalVoiceFor(s.v.code,s.v.me):null;
  if(!root.dataset.personalBound){
    root.dataset.personalBound='true';
    root.addEventListener('change',async event=>{
      const el=event.target;
      if(el.hasAttribute('data-personal-language')){
        window.dispatchEvent(new CustomEvent('avalon:language',{detail:el.value}));return;
      }
      if(!voice)return;
      if(el.hasAttribute('data-personal-auto-listen')){voice.rejoinOnReload=el.checked;voice.savePreferences();}
      if(el.hasAttribute('data-personal-mic-device')){
        voice.select.value=el.value;voice.select.dispatchEvent(new Event('change'));
      }
      if(el.hasAttribute('data-personal-speaker-device')){
        const error=root.querySelector('[data-personal-output-error]'),device=el.value;
        error.hidden=true;voice.changingOutput=true;el.disabled=true;
        try{if(!await voice.selectOutput(device))throw Error();}
        catch(e){if(e.name!=='AbortError'){error.textContent=word(s,'outputFailed');error.hidden=false;}}
        finally{voice.changingOutput=false;voice.paint();}
      }
    });
    root.addEventListener('input',event=>{
      if(!voice||!event.target.hasAttribute('data-personal-volume'))return;
      voice.voiceVolume=event.target.valueAsNumber/100;
      for(const id of voice.peers.keys())voice.applyVolume(id);
      voice.savePreferences();paintVoice(s,root,voice);
    });
    root.addEventListener('click',event=>{
      const button=event.target.closest('button');
      if(!button||button.disabled)return;
      const key=button.dataset.personalVoice,ai=button.dataset.personalAi;
      if(key&&voice)voice.action(key).catch(()=>{voice.error='captureError';voice.paint();});
      if(ai==='options')s.root.querySelector('[data-room-speech] [data-ai-audio="options"]')?.click();
      else if(ai==='test')s.speech.testAudio();
      else if(ai==='enable'||ai==='disable')s.speech.enable(ai==='enable');
    });
    if(voice&&root.querySelector('[data-personal-voice-status]')){
      voice.onPersonalUpdate=()=>{if(root.isConnected)paintVoice(s,root,voice);else voice.onPersonalUpdate=null;};
      voice.scanDevices();
    }
  }
  if(voice)paintVoice(s,root,voice);
  updatePersonalAudio(s);
}
