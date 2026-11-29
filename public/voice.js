import {canListen as fresh, speakerAllowed, transceiverDirection, channelLabel} from './voice-policy.js';
// The authenticated signaling service decides who may share a connection. Audio
// travels directly through WebRTC (or a configured relay), never via room chat.
const strings = {
  title: ['室内语音', 'Room voice'], settings: ['语音设置', 'Voice settings'],
  join: ['仅收听', 'Listen only'], leave: ['退出语音', 'Leave voice'],
  micOn: ['打开麦克风', 'Enable mic'], micOff: ['关闭麦克风', 'Mute mic'],
  soundOn: ['打开扬声器', 'Unmute sound'], soundOff: ['静音扬声器', 'Mute sound'],
  speaker: ['扬声器', 'Sound'], listening: ['收听中', 'Listening'], live: ['麦克风已开', 'Mic live'],
  joinMic: ['加入语音', 'Join with mic'], close: ['关闭', 'Close'],
  tapForMic:['浏览器需要你手动开麦。','Tap the mic to allow this input.'],
  seatSpeaking:['{seat} 号发言','Seat {seat} speaking'],
  lobbyTalk: ['大厅公聊 · 所有人均可发言','Lobby · everyone can speak'], reviewTalk: ['复盘公聊已恢复','Open debrief'],
  yourFloor: ['轮到你发言','Your turn to speak'], seatFloor: ['正在收听 {seat} 号发言','Listening to seat {seat}'],
  identitySilent: ['身份确认 · 静默','Identity check · voice paused'], ballotSilent: ['投票中 · 暂停发言','Voting · voice paused'],
  questSilent: ['任务中 · 暂停发言','Quest · voice paused'], ladySilent: ['湖中仙女查验 · 静默','Lady inspection · voice paused'],
  assassinTalk: ['坏人专属讨论','Evil discussion'], assassinSilent: ['刺杀阶段 · 等待结果','Assassination · awaiting result'],
  autoResume: ['轮到我时自动恢复开麦','Automatically resume my mic'],
  resumeHelp: ['仅在我开过麦且房间允许时恢复，包括重新连接、私聊或公开复盘。手动关麦始终优先。','After I enable my mic, reopen it in permitted turns, after reconnecting, or in private and public debrief channels. Muting it keeps it off.'],
  cancelMic: ['取消待开麦','Keep mic off'], cancelRequest:['取消开麦请求','Cancel mic request'], speakerTest: ['测试扬声器','Test speakers'], testPlaying: ['正在播放测试音','Playing test sound'],
  privacyStatus: ['设备与连接','Devices and connection'], localMixer: ['玩家音量','Player volume'],
  stopped: ['麦克风关闭','Mic off'], pendingMic: ['发言权恢复后可开麦','Mic paused by the game'],
  skipAbsent:['跳过无响应的发言者','Skip unresponsive speaker'],
  inputUnknown:['麦克风状态未知','Mic state unknown'],inputSilent:['麦克风关闭','Mic off'],inputLive:['麦克风开启','Mic on'],inputDetected:['检测到发言','Speech detected'],
  optional: ['尚未加入', 'Not joined'], ready: ['已连接', 'Connected'], peers: ['连接人数', 'Connected players'],
  network: ['正在重新连接语音，麦克风已关闭。', 'Reconnecting to voice. Your microphone is off.'],
  waiting: ['等待其他玩家加入语音', 'Waiting for another voice participant'],
  linking: ['正在连接', 'Connecting'], blocked: ['此阶段暂停语音', 'Voice paused for this phase'],
  disabled: ['房主已关闭房间语音', 'Room voice is off'], free: ['自由发言', 'Free discussion'],
  sequential: ['顺序发言', 'Speaking turns'], evil: ['坏人频道', 'Evil channel'], turn: ['当前发言', 'Current speaker'],
  finished: ['结束我的发言', 'End my turn'], device: ['麦克风设备', 'Microphone input'],
  defaultMic: ['系统默认麦克风', 'System default microphone'], deviceName: ['麦克风', 'Microphone'],
  test: ['测试麦克风', 'Test microphone'], stopTest: ['结束测试', 'Stop test'], level: ['输入音量', 'Input level'],
  privateTest: ['本机测试持续 8 秒，仅显示输入音量。', 'The eight-second local test shows your input level.'],
  privacy: ['语音点对点传输，必要时经中继。其他语音参与者可能获知你的网络地址。游戏不会录音、存储或转录房间语音。', 'Voice travels between participants, with a relay when needed. Peers may learn your network address. The game does not record, store or transcribe room audio.'],
  consent: ['加入后可先收听；打开麦克风时才会请求授权。', 'Join to listen. Enabling the mic asks for microphone access.'],
  unsupported: ['当前浏览器不支持 WebRTC 语音，仍可正常游戏和聊天。', 'This browser does not support WebRTC voice. Game controls and text chat are available.'],
  insecure: ['请使用 HTTPS 或本机 localhost 开启麦克风。', 'Open the game over HTTPS or localhost to use the microphone.'],
  denied: ['麦克风权限被拒绝。可继续收听，也可在浏览器的网站设置中允许麦克风。', 'Microphone access was denied. You can keep listening or allow the microphone in site settings.'],
  missing: ['未找到可用麦克风，请检查设备后重试。', 'No microphone found. Check your device and try again.'],
  unsupportedInput: ['浏览器无法使用此麦克风的音频格式。可更换输入设备或继续收听。', 'The browser could not capture audio from this input. Choose another microphone or continue listening.'],
  captureError: ['麦克风无法使用，请检查其他应用或选择其他设备。', 'The microphone is unavailable. Check other apps or select another input.'],
  noCapture: ['此浏览器无法使用麦克风。你仍可收听。', 'Microphone input is unavailable in this browser. Listening is available.'],
  sendError: ['麦克风已连接，但音轨无法发送。请重新连接语音或选择其他输入。', 'Your microphone is available, but its audio track could not be sent. Reconnect voice or choose another input.'],
  interruptedMic: ['语音重连后麦克风保持关闭，可手动重新打开。', 'Your microphone was switched off when the connection dropped. Enable it to speak again.'],
  lostMic: ['麦克风已断开，请重新打开或选择其他设备。', 'Microphone disconnected. Enable it again or choose another input.'],
  resumed: ['播放声音', 'Enable playback'], playBlocked: ['浏览器已暂停音频，点击恢复播放。', 'The browser paused audio. Tap to resume playback.'],
  noPeers: ['其他真人玩家加入语音后，可分别调节音量。', 'Individual volume controls appear when other players join voice.'],
  mute: ['静音', 'Mute'], unmute: ['恢复', 'Unmute'], volume: ['音量', 'Volume'],
  failed: ['有语音连接未建立；更换网络或由部署者配置 TURN 中继。', 'A peer could not connect. Try another network or ask the operator to configure TURN.'],
  retry: ['重新连接', 'Reconnect'], moved: ['此座位已在另一个页面加入语音。', 'This seat joined voice in another tab.'],
  permission: ['设备授权', 'Permission'], granted: ['已授权', 'Allowed'], prompt: ['待授权', 'Ask first'], deniedStatus: ['已拒绝', 'Denied'],
  unknown: ['由浏览器管理', 'Managed by browser'], currentDevice: ['当前使用', 'Current input'],
  listenOnly: ['当前仅可收听', 'Listen only for this turn'], testing: ['正在本机测试', 'Local test running'],
};
const pathIcons = {
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-3 0h6"/>',
  speaker: '<path d="M11 4 6 8H3v8h3l5 4zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  controls: '<path d="M3 6h7m4 0h7M3 12h2m4 0h12M3 18h12m4 0h2"/><circle cx="12" cy="6" r="2"/><circle cx="7" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
};
function glyph(key) {
  return '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'+pathIcons[key]+(key==='mic'||key==='speaker'?'<path class="av-voice-slash" d="M3 3l18 18"/>':'')+'</svg>';
}
function el(tag, cls, text) {
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!==undefined)node.textContent=text;
  return node;
}
function button(parent, key, icon) {
  const b=el('button','av-voice-btn');
  b.type='button';b.dataset.voiceAction=key;
  if(icon)b.innerHTML=glyph(icon);
  b.append(el('span'));parent.append(b);
  return b;
}
function label(button,text){button.lastElementChild.textContent=text;button.title=text;button.setAttribute('aria-label',text);}
function closeNode(n){try{n?.disconnect();}catch{/* already disconnected */}}
// The server grants a 20-second lease; silence media before that grant can expire.
const leaseMs=16000;
const settledSignalMs=8000;
let current=null;

export function disconnectVoice() {
  if(current){current.destroy();current=null;}
}
export function mountVoice(host,view,context) {
  if(!host||!view||!context?.session)return;
  if(!current||current.code!==view.code||current.me!==view.me){
    disconnectVoice();
    current=new VoiceRoom(view.code,view.me);
  }
  current.update(host,view,context);
}
if(typeof window!=='undefined'){
  window.addEventListener('pagehide',disconnectVoice);
  window.addEventListener('offline',()=>current?.loseLease());
  window.addEventListener('online',()=>current?.context?.refresh?.());
  window.addEventListener('avalon:voice-handoff',()=>current?.suspendHandoff());
  window.addEventListener('avalon:voice-handoff-rejected',()=>{if(current){current.handoffEpoch='';current.schedule(0);current.paint();}});
}

class VoiceRoom {
  constructor(code,me){
    this.code=code;this.me=me;this.peers=new Map();this.volumes=new Map();
    this.devices=[];this.device='';this.speakerMuted=false;this.expanded=false;
    this.clientId='';this.epoch='';this.cursor=0;this.outbox=[];this.generation=0;
    this.iceServers=[];this.lastSync=0;this.needJoin=true;this.permission='unknown';
    this.joined=false;this.testing=false;this.busyMic=false;this.micSeq=0;
    this.autoResume=false;this.micIntent=false;this.micGranted=false;this.pendingEpoch='';
    this.autoAttempt='';this.autoChecking='';this.handoffEpoch='';this.toneNodes=[];
    this.preferenceKey='avalon.voice.'+code+'.'+me;
    this.tick=setInterval(()=>this.heartbeat(),180);
    this.offDevices=()=>this.scanDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange',this.offDevices);
    this.buildPanel();
  }
  t(key){return strings[key]?.[this.context?.lang==='en'?1:0]??key;}
  update(host,view,context){
    const first=!this.view;
    this.view=view;this.context=context;
    if(this.panel.parentNode!==host)host.replaceChildren(this.panel);
    const next=view.voice;
    if(this.epoch!==(next?.epoch||'') || this.policy &&
      (this.policy.canSend!==next?.canSend || fresh(this.policy)!==fresh(next) || this.policy.speakerId!==next?.speakerId)){
      this.switchEpoch(next);
    }else this.policy=next;
    this.watchClock();
    if(first)this.restorePreferences();
    if(context.offline&&this.joined)this.loseLease();
    if(this.joined&&!this.pollTimer&&!this.inFlight&&fresh(this.policy))this.schedule(0);
    this.paint();
  }
  switchEpoch(next){
    this.generation++;this.policy=next;this.epoch=next?.epoch||'';
    this.lastSync=0;this.cursor=0;this.needJoin=true;this.inFlight=null;
    this.autoAttempt='';this.autoChecking='';this.pendingEpoch='';this.handoffEpoch='';
    this.error='';this.networkLost=false;
    this.clearMedia();
    if(this.joined&&fresh(next))this.schedule(0);
  }
  buildPanel(){
    const p=this.panel=el('section','voice-panel');
    this.mode=el('span','av-voice-mode');this.mode.dataset.voicePermission='';p.append(this.mode);
    this.linkState=el('span','av-voice-link');this.linkState.dataset.voiceLink='';p.append(this.linkState);
    const controls=el('div','av-voice-controls');p.append(controls);
    this.joinMicBtn=button(controls,'joinMic','mic');this.joinBtn=button(controls,'join','speaker');
    this.micBtn=button(controls,'mic','mic');this.speakerBtn=button(controls,'speaker','speaker');
    this.openBtn=button(controls,'settings','controls');this.openBtn.setAttribute('aria-haspopup','dialog');
    this.playBtn=button(controls,'playback');this.retryBtn=button(controls,'retry');
    this.notice=el('p','av-voice-notice');this.notice.setAttribute('role','status');p.append(this.notice);

    const dialog=this.detail=el('dialog','av-voice-dialog');dialog.dataset.voiceDialog='';
    const head=el('header','av-voice-dialog-head');dialog.append(head);
    this.title=el('h2');this.title.id='av-voice-dialog-title';head.append(this.title);
    dialog.setAttribute('aria-labelledby',this.title.id);
    this.closeBtn=button(head,'close');
    const content=el('div','av-voice-details');dialog.append(content);
    this.status=el('p','av-voice-status');this.status.setAttribute('role','status');content.append(this.status);
    this.consent=el('p','av-voice-small');content.append(this.consent);
    const auto=el('label','av-voice-option');this.auto=el('input');this.auto.type='checkbox';this.auto.dataset.voiceAutoResume='';
    this.autoLabel=el('span');auto.append(this.auto,this.autoLabel);content.append(auto);
    this.autoHelp=el('p','av-voice-small');this.autoHelp.id='av-auto-mic-note';this.auto.setAttribute('aria-describedby',this.autoHelp.id);content.append(this.autoHelp);
    const devices=el('label','av-voice-field');this.inputLabel=el('span');this.select=el('select');
    this.select.dataset.voiceDevice='true';devices.append(this.inputLabel,this.select);content.append(devices);
    this.permissions=el('p','av-voice-small');content.append(this.permissions);
    const testing=el('div','av-test-row');content.append(testing);
    this.testBtn=button(testing,'test','mic');this.meter=el('meter');this.meter.min=0;this.meter.max=1;testing.append(this.meter);
    this.speakerTestBtn=button(testing,'speakerTest','speaker');
    this.testingHint=el('p','av-voice-small');content.append(this.testingHint);
    const peers=el('div','av-voice-mix-head');content.append(peers);
    this.mixHeading=el('h3');peers.append(this.mixHeading);
    this.tally=el('span','av-voice-peer-count');this.tally.dataset.voiceOnline='';peers.append(this.tally);
    this.mixer=el('div','av-peer-list');content.append(this.mixer);
    this.privacy=el('p','av-voice-small');content.append(this.privacy);
    this.skipBtn=button(content,'skipAbsent');this.exitBtn=button(content,'leave');
    this.detailNotice=el('p','av-voice-notice');this.detailNotice.setAttribute('role','status');content.append(this.detailNotice);
    this.audioBin=el('div','av-voice-media');this.audioBin.hidden=true;document.body.append(dialog,this.audioBin);
    dialog.addEventListener('close',()=>{this.expanded=false;if(this.testing)this.stopInput();this.stopTestTone();this.paint();});
    dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
    const click=e=>{
      const key=e.target.closest('[data-voice-action]')?.dataset.voiceAction;
      if(key)this.action(key).catch(()=>{this.error='captureError';this.paint();});
      const id=e.target.closest('[data-voice-mute]')?.dataset.voiceMute;
      if(id){const pref=this.pref(id);pref.muted=!pref.muted;this.applyVolume(id);this.renderMixer(true);}
    };
    p.addEventListener('click',click);dialog.addEventListener('click',click);
    this.auto.addEventListener('change',()=>{
      this.autoResume=this.auto.checked;this.savePreferences();this.paint();
    });
    this.select.addEventListener('change',()=>{
      this.device=this.select.value;this.savePreferences();
      if(this.input||this.busyMic)this.capture(this.testing);
    });
    this.mixer.addEventListener('input',e=>{
      const id=e.target.dataset.voiceVolume;
      if(id){this.pref(id).volume=Number(e.target.value)/100;this.applyVolume(id);}
    });
  }
  // Preferences are scoped to this tab, room and seat. A reload never opens a
  // browser permission prompt. It can restore a mic only after a local grant.
  savePreferences(){
    try{sessionStorage.setItem(this.preferenceKey,JSON.stringify({joined:this.joined,auto:this.autoResume,
      mic:this.micIntent,granted:this.micGranted,device:this.device,muted:this.speakerMuted}));}catch{}
  }
  restorePreferences(){
    let saved;
    try{saved=JSON.parse(sessionStorage.getItem(this.preferenceKey));}catch{}
    if(!saved)return;
    this.device=typeof saved.device==='string'?saved.device:'';
    this.speakerMuted=saved.muted===true;this.advertiseMute();
    this.autoResume=saved.auto===true;this.micGranted=saved.granted===true;
    if(!saved.joined||!this.autoResume||!this.micGranted)return;
    // Listening can be restored after this explicit previous opt-in. Browser
    // autoplay protection may separately require a tap to hear the first sound.
    this.micIntent=saved.mic===true;
    this.unlock().catch(()=>{});this.enter();
  }
  maybeCapture(){
    if(!this.allowed()||this.input||this.busyMic||this.testing)return;
    const explicit=this.pendingEpoch===this.epoch;
    const key=this.generation+'/'+this.epoch;
    if(!explicit&&(!this.autoResume||!this.micIntent||!this.micGranted||this.autoAttempt===key))return;
    this.pendingEpoch='';this.autoAttempt=key;
    if(explicit){this.capture(false);return;}
    // OS permission can have changed while the room paused capture. Only an
    // explicit microphone button may cause the browser to ask for permission.
    const seq=this.micSeq;this.autoChecking=key;this.paint();
    this.readPermission().then(()=>{
      if(this.autoChecking!==key)return;
      this.autoChecking='';
      if(current!==this||key!==this.generation+'/'+this.epoch||this.micSeq!==seq||
        !this.autoResume||!this.micIntent||!this.allowed())return;
      if(this.permission==='granted')this.capture(false,true);
      else{this.needsMicTap=true;this.paint();}
    });
  }
  suspendHandoff(){
    if(!this.joined||!this.policy?.canSend)return;
    this.handoffEpoch=this.epoch;this.pendingEpoch='';
    this.generation++;this.inFlight=null;this.lastSync=0;this.cursor=0;this.needJoin=true;
    this.autoAttempt=this.generation+'/'+this.epoch;this.clearMedia();this.paint();
  }
  async action(key){
    if(key==='settings'){
      if(!this.detail.open){this.detail.showModal();this.expanded=true;this.scanDevices();this.readPermission();}
    }else if(key==='close'){
      this.detail.close();
    }else if(key==='join'||key==='joinMic'||key==='retry'){
      const epoch=this.epoch;
      await this.unlock();
      if(current!==this||epoch!==this.epoch||!fresh(this.policy))return;
      this.enter();
      if(key==='joinMic'&&this.policy?.canSend){this.micIntent=true;this.pendingEpoch=this.epoch;}
      this.savePreferences();
    }else if(key==='leave'){
      this.exit();this.detail.close();
    }else if(key==='speaker'){
      this.speakerMuted=!this.speakerMuted;
      this.advertiseMute();this.savePreferences();
      for(const id of this.peers.keys())this.applyVolume(id);
      if(this.speakerMuted)this.stopTestTone();else await this.unlock();
    }else if(key==='mic'){
      if((this.input&&!this.testing)||this.busyMic||this.autoChecking||this.pendingEpoch===this.epoch||(!this.allowed()&&this.micIntent)){
        this.micIntent=false;this.pendingEpoch='';this.stopInput();this.savePreferences();
      }else if(this.allowed()){
        const epoch=this.epoch;await this.unlock();
        if(current!==this||epoch!==this.epoch||!this.allowed())return;
        this.micIntent=true;this.pendingEpoch=this.epoch;this.maybeCapture();
      }
    }else if(key==='test'){
      if(this.testing)this.stopInput();
      else if(fresh(this.policy)&&!this.context.offline){await this.unlock();await this.capture(true);}
    }else if(key==='speakerTest'){
      await this.speakerTest();
    }else if(key==='playback'){
      await this.unlock();this.replay();
    }else if(key==='skipAbsent'&&this.view.discussion?.canSkip){
      await this.context.act('skipAbsentSpeaker',{epoch:this.epoch,phaseId:this.view.phaseId});
    }
    this.paint();
  }
  stopTestTone(){
    for(const node of this.toneNodes){try{node.stop?.();}catch{}closeNode(node);}
    this.toneNodes=[];clearTimeout(this.toneTimer);
  }
  async speakerTest(){
    await this.unlock();
    if(current!==this||!this.detail.open||this.speakerMuted||!this.audioContext||this.audioContext.state!=='running')return;
    this.stopTestTone();const ctx=this.audioContext;
    [392,493.88,587.33].forEach((hz,i)=>{
      const source=ctx.createOscillator(),gain=ctx.createGain(),start=ctx.currentTime+i*.19;
      source.frequency.value=hz;gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(.075,start+.018);
      gain.gain.exponentialRampToValueAtTime(.001,start+.20);source.connect(gain);gain.connect(ctx.destination);
      source.start(start);source.stop(start+.21);this.toneNodes.push(source,gain);
    });
    this.toneTimer=setTimeout(()=>{this.stopTestTone();this.paint();},720);
  }
  advertiseMute(){
    document.documentElement.dataset.speakerMuted=String(this.speakerMuted);
    window.dispatchEvent(new CustomEvent('avalon:speakerMute',{detail:{muted:this.speakerMuted}}));
  }
  async unlock(){
    const AC=window.AudioContext||window.webkitAudioContext;
    if(AC&&!this.audioContext){
      try{this.audioContext=new AC();}catch{/* element playback remains available */}
    }
    if(this.audioContext&&this.audioContext.state!=='running'){
      let timer;
      try{await Promise.race([this.audioContext.resume(),new Promise(resolve=>{timer=setTimeout(resolve,1400);})]);}
      catch{/* Mobile browsers may require another explicit playback gesture. */}
      finally{clearTimeout(timer);}
    }
    this.replay();
  }
  replay(){
    this.needsGesture=false;
    for(const peer of this.peers.values())if(peer.audio)peer.audio.play().catch(()=>{if(current===this){this.needsGesture=true;this.paint();}});
  }
  async scanDevices(){
    try{this.devices=(await navigator.mediaDevices?.enumerateDevices()||[]).filter(d=>d.kind==='audioinput');}catch{this.devices=[];}
    this.paint();
  }
  async readPermission(){
    try{
      const value=await navigator.permissions.query({name:'microphone'});
      this.permission=value.state==='denied'?'deniedStatus':value.state;
    }catch{this.permission='unknown';}
    this.paint();
  }
  allowed(){return this.joined&&this.lastSync>0&&Date.now()-this.lastSync<leaseMs&&!this.context.offline&&this.handoffEpoch!==this.epoch&&this.policy?.canSend&&speakerAllowed(this.policy,this.me);}
  async capture(testing,automatic=false){
    if(testing?(!fresh(this.policy)||this.context.offline):(!this.allowed()||!this.micIntent))return;
    this.stopInput();
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){this.error=window.isSecureContext?'noCapture':'insecure';this.paint();return;}
    this.testing=testing;this.busyMic=true;this.needsMicTap=false;this.error='';this.micError='';this.paint();
    const epoch=this.epoch,request=this.micSeq;
    try{
      const audio={echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1};
      if(this.device)audio.deviceId={exact:this.device};
      const stillAuthorized=()=>current===this&&request===this.micSeq&&epoch===this.epoch&&(!automatic||this.autoResume)&&(testing?(fresh(this.policy)&&!this.context.offline):(this.allowed()&&this.micIntent));
      let stream;
      try{
        stream=await navigator.mediaDevices.getUserMedia({video:false,audio});
      }catch(error){
        // Some browser/device combinations reject voice-processing options even
        // when ordinary capture is available. Keep the chosen physical input.
        if(!['NotSupportedError','OverconstrainedError'].includes(error.name)||
            error.constraint==='deviceId'||!stillAuthorized())throw error;
        stream=await navigator.mediaDevices.getUserMedia({video:false,
          audio:this.device?{deviceId:{exact:this.device}}:true});
      }
      if(!stillAuthorized()){
        stream.getTracks().forEach(t=>t.stop());return;
      }
      this.input=stream;this.permission='granted';
      if(!testing){this.micGranted=true;this.savePreferences();}
      const track=stream.getAudioTracks()[0];
      if(!track)throw new Error('missing input');
      track.onended=()=>{this.stopInput();this.micIntent=false;this.savePreferences();this.error='lostMic';this.paint();};
      this.localGraph=this.makeGraph(stream,false);
      this.sendTrack=testing?null:this.prepareSendTrack(track);
      this.wasInterrupted=false;
      if(testing){this.testEnd=setTimeout(()=>{this.stopInput();this.paint();},8000);}
      else {for(const p of this.peers.values())this.setSender(p,this.sendTrack);}
      this.scanDevices();
    }catch(e){
      if(current!==this||request!==this.micSeq)return;
      this.stopInput();
      if(!testing){this.micIntent=false;this.pendingEpoch='';if(e.name==='NotAllowedError')this.micGranted=false;this.savePreferences();}
      this.micError=e.name;
      this.error=['NotAllowedError','SecurityError'].includes(e.name)?'denied':['NotFoundError','OverconstrainedError'].includes(e.name)?'missing':e.name==='NotSupportedError'?'unsupportedInput':'captureError';
      this.readPermission();
    }finally{if(request===this.micSeq)this.busyMic=false;this.paint();}
  }
  prepareSendTrack(track){
    // Some USB and software inputs ignore the preferred mono constraint. Match
    // the pre-negotiated voice transceiver even when a stereo device is chosen.
    if(track.getSettings?.().channelCount>1&&this.localGraph?.source){
      try{
        const mono=this.audioContext.createMediaStreamDestination();
        mono.channelCount=1;mono.channelCountMode='explicit';
        this.localGraph.source.connect(mono);
        this.monoInput=mono;
        return mono.stream.getAudioTracks()[0];
      }catch{/* Send the original capture if the browser cannot mix the input. */}
    }
    return track;
  }
  stopInput(){
    this.micSeq++;this.busyMic=false;this.autoChecking='';clearTimeout(this.testEnd);
    this.input?.getTracks().forEach(t=>{t.enabled=false;t.onended=null;t.stop();});
    if(this.monoInput){
      this.monoInput.stream.getTracks().forEach(t=>t.stop());
      closeNode(this.monoInput);this.monoInput=null;
    }
    this.sendTrack=null;this.input=null;this.testing=false;this.releaseGraph(this.localGraph);this.localGraph=null;
    for(const peer of this.peers.values())this.setSender(peer,null);
  }
  setSender(peer,track){
    const sender=peer.tx?.sender;
    if(!sender)return;
    if(track&&(!this.allowed()||!this.micIntent))track=null;
    sender.replaceTrack(track).catch(error=>{
      if(this.peers.get(peer.id)===peer&&track===this.sendTrack&&track){
        this.micError=error.name;this.error='sendError';this.paint();
      }
    });
  }
  makeGraph(stream,output){
    if(!this.audioContext)return null;
    try{
      const source=this.audioContext.createMediaStreamSource(stream);
      const analyser=this.audioContext.createAnalyser();analyser.fftSize=512;
      source.connect(analyser);
      let gain=null;
      if(output){gain=this.audioContext.createGain();gain.gain.value=0;analyser.connect(gain);gain.connect(this.audioContext.destination);}
      return {source,analyser,gain,samples:new Uint8Array(analyser.fftSize)};
    }catch{return null;}
  }
  releaseGraph(g){if(g){closeNode(g.source);closeNode(g.analyser);closeNode(g.gain);}}
  level(g){
    if(!g)return 0;
    g.analyser.getByteTimeDomainData(g.samples);
    let power=0;for(const n of g.samples)power+=((n-128)/128)**2;
    return Math.min(1,Math.sqrt(power/g.samples.length)*4);
  }
  enter(){
    if(typeof RTCPeerConnection==='undefined'||!window.isSecureContext){this.error=window.isSecureContext?'unsupported':'insecure';this.paint();return;}
    this.exit(false);
    this.joined=true;this.clientId=crypto.randomUUID();this.needJoin=true;this.error='';
    this.schedule(0);this.paint();
  }
  exit(forget=true){
    if(this.joined&&this.clientId&&fresh(this.policy)){
      this.post({leave:true,after:this.cursor,signals:[]}).catch(()=>{});
    }
    this.generation++;this.inFlight=null;this.joined=false;this.needJoin=true;this.cursor=0;this.lastSync=0;
    this.clearMedia();this.networkLost=false;this.needsGesture=false;this.error='';this.pendingEpoch='';
    if(forget){this.micIntent=false;this.savePreferences();}
  }
  clearMedia(){
    clearTimeout(this.pollTimer);this.pollTimer=null;
    this.stopInput();
    for(const id of [...this.peers.keys()])this.drop(id);
    this.outbox=[];
  }
  loseLease(){
    if(!this.joined||this.networkLost)return;
    this.wasInterrupted=Boolean(this.input||this.busyMic)||this.wasInterrupted;
    this.pendingEpoch='';this.autoAttempt='';
    this.networkLost=true;this.lastSync=0;this.generation++;this.inFlight=null;
    this.clearMedia();
    // Restart with a fresh instance so both sides discard earlier SDP and ICE.
    this.clientId=crypto.randomUUID();this.needJoin=true;this.cursor=0;
    this.schedule(1200);this.paint();
  }
  schedule(delay){
    if(!this.joined||!fresh(this.policy)||this.inFlight||this.context.offline||this.expiredEpoch===this.epoch||this.handoffEpoch===this.epoch)return;
    clearTimeout(this.pollTimer);
    this.pollTimer=setTimeout(()=>{this.pollTimer=null;this.sync();},delay);
  }
  post(fields){
    const body={clientId:this.clientId,epoch:this.epoch,...fields};
    return this.context.voiceRequest('/api/rooms/'+this.code+'/voice',{method:'POST',body});
  }
  async sync(){
    if(!this.joined||!fresh(this.policy)||this.inFlight||this.context.offline||this.expiredEpoch===this.epoch||this.handoffEpoch===this.epoch)return;
    const generation=this.generation;
    this.inFlight={generation};
    const batch=this.outbox.slice(0,30);
    let pause=1000;
    try{
      const response=await this.post({join:this.needJoin,config:this.needJoin,after:this.cursor,signals:batch});
      if(current!==this||generation!==this.generation||response.voice?.epoch!==this.epoch)return;
      if (this.needJoin) this.negotiateUntil=Date.now()+6500;
      this.lastSync=Date.now();this.needJoin=false;this.networkLost=false;this.retryDelay=0;this.policy=response.voice;
      if(!fresh(this.policy)){this.clearMedia();return;}
      if(!this.policy.canSend&&this.input&&!this.testing)this.stopInput();
      this.maybeCapture();
      if(response.iceServers)this.iceServers=response.iceServers;
      const keys=new Set(batch.map(m=>m.key));this.outbox=this.outbox.filter(m=>!keys.has(m.key));
      const peers=response.peers.filter(p=>p.id!==this.me&&(!this.policy.speakerId||this.policy.speakerId===this.me||this.policy.speakerId===p.id));
      const known=new Map(peers.map(p=>[p.id,p.clientId]));
      for(const [id,p] of this.peers)if(known.get(id)!==p.clientId)this.drop(id);
      for(const member of peers)if(!this.peers.has(member.id))this.addPeer(member);
      for(const message of response.signals){
        if(generation!==this.generation)break;
        const peer=this.peers.get(message.from);
        if(peer?.clientId===message.fromClient)await this.receive(peer,message);
        this.cursor=Math.max(this.cursor,message.id);
      }
      // Audio itself is peer-to-peer. Only bounded setup bursts need quick signaling;
      // a settled table renews its lease, independent of AI speech and microphone activity.
      const negotiating=Date.now()<this.negotiateUntil &&
        (!this.peers.size || [...this.peers.values()].some(p=>p.pc.connectionState!=='connected'));
      pause=this.outbox.length ? 50 : negotiating ? 900 : settledSignalMs;
    }catch(e){
      if(generation!==this.generation)return;
      if(e.message==='ACCESS'){
        if(batch.length){this.outbox=[];pause=100;}
        else {this.exit();this.error='moved';}
      }else if(e.message==='STALE_PHASE'){
        this.expiredEpoch=this.epoch;this.clearMedia();this.lastSync=0;this.networkLost=true;this.context.refresh();
      }else{
        this.loseLease();this.retryDelay=Math.min(12000,(this.retryDelay||1000)*1.8);pause=this.retryDelay;
      }
    }finally{
      if(generation===this.generation){this.inFlight=null;this.schedule(pause);this.paint();}
    }
  }
  enqueue(peer,kind,data){
    if(this.peers.get(peer.id)!==peer||!fresh(this.policy))return;
    this.outbox.push({to:peer.id,toClient:peer.clientId,key:crypto.randomUUID(),kind,data});
    this.schedule(30);
  }
  addPeer(member){
    this.negotiateUntil=Date.now()+10000;
    const pc=new RTCPeerConnection({iceServers:this.iceServers,bundlePolicy:'max-bundle'});
    const peer={...member,pc,queue:[],restartCount:0,offerer:this.me<member.id};
    this.peers.set(member.id,peer);
    pc.onicecandidate=e=>{if(e.candidate)this.enqueue(peer,'ice',e.candidate.toJSON());};
    pc.ontrack=e=>this.attach(peer,e.track);
    pc.onconnectionstatechange=()=>{
      if(this.peers.get(peer.id)!==peer)return;
      if(pc.connectionState==='connected')peer.restartCount=0;
      if(pc.connectionState==='failed'&&peer.offerer&&peer.restartCount<2){peer.restartCount++;this.offer(peer,true);}
      this.paint();
    };
    if(peer.offerer){
      peer.tx=pc.addTransceiver('audio',{direction:transceiverDirection(this.policy,this.me)});
      this.offer(peer,false);
    }
    return peer;
  }
  async offer(peer,restart){
    try{
      if(this.allowed()&&this.input&&!this.testing)await peer.tx.sender.replaceTrack(this.sendTrack);
      const offer=await peer.pc.createOffer({iceRestart:restart});
      await peer.pc.setLocalDescription(offer);
      this.enqueue(peer,'offer',peer.pc.localDescription.sdp);
    }catch{if(this.peers.get(peer.id)===peer){this.error='failed';this.paint();}}
  }
  async receive(peer,msg){
    const pc=peer.pc;
    try{
      if(msg.kind==='ice'){
        if(pc.remoteDescription)await pc.addIceCandidate(msg.data);
        else if(peer.queue.length<80)peer.queue.push(msg.data);
        return;
      }
      if(msg.kind==='offer'&&peer.offerer||msg.kind==='answer'&&!peer.offerer)return;
      await pc.setRemoteDescription({type:msg.kind,sdp:msg.data});
      if(this.peers.get(peer.id)!==peer)return;
      for(const c of peer.queue.splice(0))await pc.addIceCandidate(c).catch(()=>{});
      if(msg.kind==='offer'){
        peer.tx=pc.getTransceivers().find(t=>t.receiver.track.kind==='audio');
        if(!peer.tx)return;
        peer.tx.direction=transceiverDirection(this.policy,this.me);
        if(this.allowed()&&this.input&&!this.testing)await peer.tx.sender.replaceTrack(this.sendTrack);
        await pc.setLocalDescription(await pc.createAnswer());
        this.enqueue(peer,'answer',pc.localDescription.sdp);
      }
    }catch{
      if(this.peers.get(peer.id)===peer&&msg.kind!=='ice'){this.error='failed';this.paint();}
    }
  }
  attach(peer,track){
    if(this.peers.get(peer.id)!==peer||track.kind!=='audio'||this.context.offline||!this.lastSync||Date.now()-this.lastSync>=leaseMs||!speakerAllowed(this.policy,peer.id)){
      track.enabled=false;return;
    }
    this.resetOutput(peer);
    const stream=new MediaStream([track]);peer.remote=track;
    peer.audio=el('audio');peer.audio.setAttribute('playsinline','');peer.audio.autoplay=true;peer.audio.muted=true;
    peer.audio.dataset.voiceAudio=peer.id;peer.audio.srcObject=stream;this.audioBin.append(peer.audio);
    peer.graph=this.makeGraph(stream,true);
    this.applyVolume(peer.id);
    peer.audio.play().catch(()=>{if(this.peers.get(peer.id)===peer){this.needsGesture=true;this.paint();}});
  }
  pref(id){
    if(!this.volumes.has(id))this.volumes.set(id,{volume:1,muted:false});
    return this.volumes.get(id);
  }
  applyVolume(id){
    const p=this.peers.get(id);if(!p?.audio)return;
    const pref=this.pref(id), permitted=speakerAllowed(this.policy,id)&&!this.context.offline&&this.lastSync>0&&Date.now()-this.lastSync<leaseMs;
    const volume=permitted&&!pref.muted&&!this.speakerMuted?pref.volume:0;
    p.audio.dataset.outputVolume=String(volume);
    if(p.graph?.gain){p.audio.muted=true;p.graph.gain.gain.value=volume;}
    else {p.audio.volume=volume;p.audio.muted=volume===0;}
  }
  resetOutput(p){
    this.releaseGraph(p.graph);p.graph=null;
    if(p.audio){p.audio.pause();p.audio.srcObject=null;p.audio.remove();p.audio=null;}
    if(p.remote)p.remote.enabled=false;
  }
  drop(id){
    const p=this.peers.get(id);if(!p)return;
    this.peers.delete(id);this.resetOutput(p);
    p.pc.ontrack=p.pc.onicecandidate=p.pc.onconnectionstatechange=null;p.pc.close();
    this.outbox=this.outbox.filter(s=>s.to!==id);
  }
  watchClock(){
    const endsAt=this.policy?.endsAt;
    if(this.clockEpoch===this.epoch&&this.clockEnd===endsAt)return;
    this.clockEpoch=this.epoch;this.clockEnd=endsAt;clearTimeout(this.clockTimer);
    if(endsAt&&this.expiredEpoch!==this.epoch){
      this.clockTimer=setTimeout(()=>this.expireGrant(),Math.max(0,endsAt-Date.now()));
    }
  }
  expireGrant(){
    if(!this.policy?.endsAt||Date.now()<this.policy.endsAt||this.expiredEpoch===this.epoch)return;
    this.expiredEpoch=this.epoch;this.generation++;this.inFlight=null;this.clearMedia();this.lastSync=0;
    this.context.refresh();this.paint();
  }
  heartbeat(){
    if(this.joined&&this.lastSync&&Date.now()-this.lastSync>=leaseMs)this.loseLease();
    this.expireGrant();
    const levels=new Map();
    const ownLevel=this.level(this.localGraph);
    this.meter.value=ownLevel;
    if(this.input&&!this.testing&&this.allowed())levels.set(this.me,ownLevel);
    for(const [id,p] of this.peers){
      if(p.graph&&speakerAllowed(this.policy,id))levels.set(id,this.level(p.graph));
    }
    const table=this.panel.closest('.rt-shell');
    if(table){
      const numbers=new Map(this.view.players.map(p=>[String(p.seat),p.id]));
      for(const element of table.querySelectorAll('.rt-seat[data-seat-id], [data-plaque-seat]')){
        const id=element.dataset.seatId||numbers.get(element.dataset.plaqueSeat);
        const level=levels.get(id)||0,active=level>.075;
        element.classList.toggle('voice-speaking',active);
        element.classList.toggle('voice-current-turn',!!id&&this.policy?.speakerId===id);
        if(active){element.dataset.voiceActive='true';element.style.setProperty('--voice-strength',Math.round(level*6)+'px');}
        else if(element.hasAttribute('data-voice-active')){delete element.dataset.voiceActive;element.style.removeProperty('--voice-strength');}
      }
    }
    this.paintTime();
  }
  paintTime(){
    const speaker=this.policy?.speakerId;
    const key=channelLabel(this.view,this.policy),seat=this.view.players.find(p=>p.id===speaker)?.seat;
    const phrase=key==='seatFloor'&&(!this.joined||!this.lastSync||this.speakerMuted)?'seatSpeaking':key;
    const value=this.t(phrase).replace('{seat}',String(seat??'–'));
    if(this.mode.textContent!==value)this.mode.textContent=value;
  }
  paint(){
    if(!this.view||!this.context)return;
    const t=k=>this.t(k), active=fresh(this.policy), supported=typeof RTCPeerConnection!=='undefined'&&window.isSecureContext;
    const peers=[...this.peers.values()];
    const online=peers.filter(p=>p.pc.connectionState==='connected').length;
    const failed=peers.some(p=>p.pc.connectionState==='failed');
    const enabled=this.view.settings.voiceEnabled!==false;
    const listening=this.joined&&active;
    this.panel.dataset.joined=String(this.joined);this.panel.dataset.canSend=String(!!this.allowed());
    this.title.textContent=t('settings');this.panel.setAttribute('aria-label',t('title'));
    this.panel.dataset.voiceChannel=this.policy?.channel||'off';
    this.panel.dataset.micIntent=String(this.micIntent);this.panel.dataset.autoResume=String(this.autoResume);
    this.openBtn.setAttribute('aria-expanded',String(this.detail.open));
    label(this.openBtn,t('settings'));label(this.closeBtn,t('close'));label(this.joinBtn,t('join'));label(this.joinMicBtn,t('joinMic'));
    this.joinBtn.hidden=this.joined||!active;this.joinBtn.disabled=!supported||this.context.offline;
    this.joinMicBtn.hidden=this.joined||!active||!this.policy?.canSend;this.joinMicBtn.disabled=!supported||this.context.offline;
    const live=!!(this.input&&!this.testing),can=this.allowed();
    const opening=!this.testing&&Boolean(this.busyMic||this.autoChecking||this.pendingEpoch===this.epoch);
    const armed=!can&&this.micIntent;
    this.panel.dataset.micSwitch=live?'live':opening?'opening':armed?'armed':can?'off':'blocked';
    label(this.micBtn,t(live?'micOff':opening?'cancelRequest':armed?'cancelMic':'micOn'));
    this.micBtn.setAttribute('aria-busy',String(opening));
    this.micBtn.hidden=!this.joined;this.micBtn.disabled=!can&&!this.micIntent;
    this.micBtn.setAttribute('aria-pressed',String(live));
    label(this.speakerBtn,t(this.speakerMuted?'soundOn':'soundOff'));this.speakerBtn.hidden=!this.joined&&!this.speakerMuted;
    this.speakerBtn.setAttribute('aria-pressed',String(this.speakerMuted));
    this.auto.checked=this.autoResume;this.autoLabel.textContent=t('autoResume');this.autoHelp.textContent=t('resumeHelp');
    this.skipBtn.hidden=!this.view.discussion?.canSkip;label(this.skipBtn,t('skipAbsent'));
    label(this.exitBtn,t('leave'));this.exitBtn.hidden=!this.joined;
    label(this.playBtn,t('resumed'));this.playBtn.hidden=!this.needsGesture&&!(this.joined&&this.audioContext&&this.audioContext.state!=='running');
    label(this.retryBtn,t('retry'));this.retryBtn.hidden=!failed&&this.error!=='failed';
    this.status.textContent=!active?t(enabled?'blocked':'disabled'):!this.joined?t('consent'):
      this.networkLost?t('network'):!this.lastSync?t('linking'):(!online&&!peers.length?t('waiting'):t(live?'live':this.policy.canSend?'listening':'listenOnly')+' · '+online+'/'+peers.length+' '+t('ready'));
    this.paintTime();
    this.panel.dataset.micState=this.busyMic?'requesting':this.testing?'testing':live?'live':'off';
    this.panel.dataset.micError=this.micError||'';
    this.panel.dataset.connection=!this.joined?'out':!active?'paused':this.networkLost?'reconnecting':!this.lastSync?'joining':online?'connected':'waiting';
    this.linkState.hidden=!this.joined||!active;
    const connected=online>0;this.linkState.textContent=connected?'✓':'…';
    this.linkState.title=t(connected?'ready':this.lastSync?'waiting':'linking');this.linkState.setAttribute('aria-label',this.linkState.title);
    let issue=this.error||(this.networkLost?'network':this.needsMicTap&&can?'tapForMic':this.wasInterrupted&&!this.autoResume?'interruptedMic':'');
    if(!supported)issue=window.isSecureContext?'unsupported':'insecure';
    else if(failed&&!issue)issue='failed';
    else if(this.needsGesture&&!issue)issue='playBlocked';
    this.notice.hidden=!issue;this.notice.textContent=issue?t(issue):'';
    this.detailNotice.hidden=!issue;this.detailNotice.textContent=this.notice.textContent;
    this.consent.textContent=t('consent');this.consent.hidden=this.joined;this.mixHeading.textContent=t('localMixer');
    label(this.speakerTestBtn,t(this.toneNodes.length?'testPlaying':'speakerTest'));
    this.speakerTestBtn.disabled=this.speakerMuted||!!this.toneNodes.length||!(window.AudioContext||window.webkitAudioContext);
    this.inputLabel.textContent=t('device');
    this.permissions.textContent=t('permission')+' · '+t(this.permission);
    const choices=[{id:'',name:t('defaultMic')},...this.devices.filter(d=>d.deviceId&&d.deviceId!=='default')
      .map((d,i)=>({id:d.deviceId,name:d.label||t('deviceName')+' '+(i+1)}))];
    const choicesKey=JSON.stringify(choices);
    if(choicesKey!==this.choicesKey){
      this.choicesKey=choicesKey;this.select.replaceChildren();
      for(const choice of choices){const option=el('option','',choice.name);option.value=choice.id;this.select.append(option);}
      this.select.value=this.device;
    }
    this.testBtn.disabled=live||!!this.context.offline||!active||this.busyMic;
    label(this.testBtn,t(this.testing?'stopTest':'test'));
    this.meter.setAttribute('aria-label',t('level'));
    this.testingHint.textContent=t(this.testing?'testing':'privateTest');this.privacy.textContent=t('privacy');
    this.tally.textContent=t('peers')+' · '+online;this.tally.dataset.count=String(online);
    this.tally.hidden=!listening;this.renderMixer();
  }
  renderMixer(force=false){
    const participants=[...this.peers].map(([id])=>[id,this.view.players.find(p=>p.id===id)?.name||id]);
    const listKey=this.context.lang+JSON.stringify(participants);
    if(listKey===this.listKey&&!force)return;
    this.listKey=listKey;this.mixer.replaceChildren();
    if(!participants.length){this.mixer.append(el('p','av-voice-small',this.t('noPeers')));return;}
    for(const [id,name] of participants){
      const row=el('div','av-peer-row');
      const title=el('span','av-peer-name',name);const range=el('input');
      const pref=this.pref(id);
      range.type='range';range.min=0;range.max=100;range.value=pref.volume*100;
      range.dataset.voiceVolume=id;range.setAttribute('aria-label',name+' · '+this.t('volume'));
      const mute=el('button','av-peer-mute',this.t(pref.muted?'unmute':'mute'));
      mute.type='button';mute.dataset.voiceMute=id;mute.setAttribute('aria-label',name+' · '+mute.textContent);
      mute.setAttribute('aria-pressed',String(pref.muted));row.append(title,range,mute);this.mixer.append(row);
    }
  }
  destroy(){
    this.savePreferences();this.exit(false);this.stopTestTone();clearTimeout(this.clockTimer);clearInterval(this.tick);
    navigator.mediaDevices?.removeEventListener?.('devicechange',this.offDevices);
    this.audioContext?.close().catch(()=>{});
    this.panel.remove();this.audioBin.remove();if(this.detail.open)this.detail.close();this.detail.remove();
    if(this.speakerMuted){this.speakerMuted=false;this.advertiseMute();}
  }
}
