import {canListen as fresh, speakerAllowed, transceiverDirection, channelLabel} from './voice-policy.js';
import {pendingOfferForRetry,splitRejectedSignals,routeRemoteAudio,candidateMessage,matchesIceDescription,audioStats,hasRelay,directIceServers,speakerCheckSound} from './voice-media.js';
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
  testBlocked:['扬声器测试未能播放。请查看本机的音频输出和浏览器播放权限，再点一次测试。','Speaker test could not play. Check your audio output and browser playback permission, then try again.'],
  diagnostics:['连接诊断','Connection diagnostics'], refreshDiagnostics:['更新诊断','Refresh diagnostics'],
  diagHelp:['仅在此设备显示。RTP 包反映网络收发，采样反映接收端处理。播放器状态不能测量实际扬声器音量。','Shown only on this device. Packets describe network traffic, samples describe received audio, and player status cannot measure physical speaker volume.'],
  mixPaused:['混合播放已暂停。若听不全其他玩家，请点击恢复播放。','Mixed playback is paused. If some voices are missing, tap Enable playback.'],
  outputChoice:['播放方式','Playback method'],outputAuto:['自动','Automatic'],outputMixed:['混合播放','Mixed audio'],outputNative:['原生播放器','Inline player'],
  mixHelp:['自动模式通过一个混音输出播放所有发言，音频中断时切换到原生播放器。若仍听不到声音，可尝试其他播放方式。','Automatic mode plays every voice through one mixer and switches to the inline player if audio is interrupted. If voices are missing, try another playback method.'],
  diagNoPeers:['暂无已获准的语音连接。','No authorized peer connection yet.'], transport:['连接','Connection'], path:['路径','Path'], packets:['RTP 包（发 / 收）','RTP packets (sent / received)'], samples:['接收采样','Received samples'], codec:['编码（发 / 收）','Codec (out / in)'], renderer:['本机输出','Local output'],
  routeNative:['原生播放器','Inline player'],routeGraph:['Web Audio 输出','Web Audio output'],routeMuted:['已静音','Muted'],routeBlocked:['需要恢复播放','Playback needs attention'],routeNone:['等待音轨','Waiting for track'],playing:['播放中','Playing'],paused:['暂停','Paused'],
  outputHelp:['请检查系统音量、静音和蓝牙耳机/扬声器输出。锁屏后返回若无声，可点击恢复播放。','Check system volume and the selected speaker or Bluetooth headset. If returning from a locked screen is silent, tap Enable playback.'],
  noRelay:['直连未建立，当前没有中继。请尝试其他网络后重新连接；也可以使用文字。','Direct connection failed and no relay is available. Try another network, then reconnect, or use chat.'],
  signalError:['部分语音连接协商失败，可在连接诊断中重新连接。','A peer could not negotiate audio. Reconnect from voice settings.'],
  quotaStop:['免费额度保护已暂停语音。','Voice is paused by the free-service limit.'],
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
  resumed: ['恢复播放', 'Enable playback'], playBlocked: ['浏览器已暂停音频，点击恢复播放。', 'The browser paused audio. Tap to resume playback.'],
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
const speechActivityInterval=60_000;
const humanSeat=p=>!p.isBot&&!p.botControlled&&!p.accessRevoked;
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
export function personalVoiceFor(code,me){
  return current?.code===code&&current.me===me?current:null;
}
if(typeof window!=='undefined'){
  window.addEventListener('pagehide',disconnectVoice);
  window.addEventListener('offline',()=>current?.loseLease());
  window.addEventListener('avalon:quota-stop',e=>current?.pauseQuota(e.detail?.resetAt));
  window.addEventListener('online',()=>current?.context?.refresh?.());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)current?.foreground();});
  window.addEventListener('pageshow',e=>{if(e.persisted)current?.foreground();});
  window.addEventListener('avalon:voice-handoff',()=>current?.suspendHandoff());
  window.addEventListener('avalon:voice-handoff-rejected',()=>{if(current){current.handoffEpoch='';current.schedule(0);current.paint();}});
}

export class VoiceRoom {
  constructor(code,me){
    this.code=code;this.me=me;this.peers=new Map();this.volumes=new Map();this.audioPool=[];this.humanSpeaking=false;
    this.outputMode='auto';this.devices=[];this.device='';this.speakerMuted=false;this.expanded=false;
    this.outputs=[];this.outputDevice='';this.voiceVolume=1;this.rejoinOnReload=true;
    this.clientId='';this.epoch='';this.cursor=0;this.outbox=[];this.signalRetries=[];this.generation=0;
    this.iceServers=[];this.lastSync=0;this.needJoin=true;this.permission='unknown';
    this.joined=false;this.testing=false;this.busyMic=false;this.micSeq=0;
    this.localSpeechAt=0;this.lastSpeechReport=0;
    this.autoResume=false;this.micIntent=false;this.micGranted=false;this.pendingEpoch='';
    this.autoAttempt='';this.autoChecking='';this.handoffEpoch='';this.checkTone=null;
    this.preferenceKey='avalon.voice.'+code+'.'+me;
    this.tick=setInterval(()=>this.heartbeat(),180);
    this.offDevices=()=>this.scanDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange',this.offDevices);
    this.buildPanel();
  }
  t(key){return strings[key]?.[this.context?.lang==='en'?1:0]??key;}
  update(host,view,context){
    const first=!this.view;
    if(this.peers.size||this.inFlight){
      const humans=new Set(view.players.filter(humanSeat).map(p=>p.id));
      for(const id of this.peers.keys())if(!humans.has(id)){
        this.drop(id);this.inFlight?.removedPeers.add(id);
      }
      // A signal poll already in flight must not recreate a removed seat's connection.
      if(this.inFlight)for(const player of this.view?.players??[]){
        if(!humans.has(player.id))this.inFlight.removedPeers.add(player.id);
      }
    }
    this.view=view;this.context=context;
    if(this.panel.parentNode!==host)host.replaceChildren(this.panel);
    const next=view.voice;
    if(this.epoch!==(next?.epoch||'') || this.policy &&
      (this.policy.canSend!==next?.canSend || fresh(this.policy)!==fresh(next) || this.policy.speakerId!==next?.speakerId)){
      this.switchEpoch(next);
    }else this.policy=next;
    this.watchClock();
    if(this.quotaBlocked&&Number.isFinite(this.quotaBlocked)&&Date.now()>=this.quotaBlocked&&!context.offline){this.quotaBlocked=0;this.error='';}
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
    this.diag=el('details','av-voice-diag');this.diag.dataset.voiceDiagnostics='';content.append(this.diag);
    this.diagSummary=el('summary');this.diagHelp=el('p','av-voice-small');this.diagRows=el('div','av-voice-diag-rows');
    const mix=el('label','av-voice-field');this.mixOutput=el('select');this.mixOutput.dataset.voiceOutputMode='';
    for(const value of ['auto','mixed','native']){const option=el('option');option.value=value;this.mixOutput.append(option);}
    this.mixLabel=el('span');mix.append(this.mixLabel,this.mixOutput);this.mixHint=el('p','av-voice-small');
    this.mixHint.id='av-voice-mix-help';this.mixOutput.setAttribute('aria-describedby',this.mixHint.id);
    this.diag.append(this.diagSummary,this.diagHelp,mix,this.mixHint,this.diagRows);this.diagBtn=button(this.diag,'diagnose');
    this.diag.addEventListener('toggle',()=>{if(this.diag.open)this.diagnose();});
    this.outputHelp=el('p','av-voice-small');content.append(this.outputHelp);this.reconnectBtn=button(content,'reconnect');
    this.privacy=el('p','av-voice-small');content.append(this.privacy);
    this.skipBtn=button(content,'skipAbsent');this.exitBtn=button(content,'leave');
    this.detailNotice=el('p','av-voice-notice');this.detailNotice.setAttribute('role','status');content.append(this.detailNotice);
    this.audioBin=el('div','av-voice-media');this.audioBin.setAttribute('aria-hidden','true');document.body.append(dialog,this.audioBin);
    dialog.addEventListener('close',()=>{this.expanded=false;if(this.testing)this.stopInput();this.stopTestTone();this.paint();});
    dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
    const click=e=>{
      const key=e.target.closest('[data-voice-action]')?.dataset.voiceAction;
      if(key)this.action(key).catch(()=>{this.error='captureError';this.paint();});
      const id=e.target.closest('[data-voice-mute]')?.dataset.voiceMute;
      if(id){const pref=this.pref(id);pref.muted=!pref.muted;this.applyVolume(id);if(!pref.muted&&this.peers.get(id)?.audio)this.playRemote(this.peers.get(id),true);this.renderMixer(true);}
    };
    p.addEventListener('click',click);dialog.addEventListener('click',click);
    this.mixOutput.addEventListener('change',()=>{
      this.outputMode=this.mixOutput.value;this.savePreferences();this.unlock().then(()=>this.diagnose()).catch(()=>{});
    });
    this.auto.addEventListener('change',()=>{
      this.autoResume=this.auto.checked;this.savePreferences();this.paint();
    });
    this.select.addEventListener('change',()=>{
      this.device=this.select.value;this.savePreferences();
      if(this.input||this.busyMic)this.capture(this.testing);
    });
    this.mixer.addEventListener('input',e=>{
      const id=e.target.dataset.voiceVolume;
      if(id){const p=this.peers.get(id),before=p?.route;this.pref(id).volume=Number(e.target.value)/100;this.applyVolume(id);if(p?.audio&&before==='muted'&&this.pref(id).volume>0)this.playRemote(p,true);}
    });
  }
  // Preferences are scoped to this tab, room and seat. A reload never opens a
  // browser permission prompt. It can restore a mic only after a local grant.
  savePreferences(){
    try{sessionStorage.setItem(this.preferenceKey,JSON.stringify({joined:this.joined,rejoin:this.rejoinOnReload,volume:this.voiceVolume,auto:this.autoResume,
      mic:this.micIntent,granted:this.micGranted,device:this.device,muted:this.speakerMuted,outputMode:this.outputMode}));}catch{}
  }
  restorePreferences(){
    let saved;
    try{saved=JSON.parse(sessionStorage.getItem(this.preferenceKey));}catch{}
    if(!saved)return;
    this.outputMode=['mixed','native'].includes(saved.outputMode)?saved.outputMode:'auto';
    this.rejoinOnReload=saved.rejoin!==false;
    if(Number.isFinite(saved.volume))this.voiceVolume=Math.max(0,Math.min(1,saved.volume));
    this.device=typeof saved.device==='string'?saved.device:'';
    this.speakerMuted=saved.muted===true;this.advertiseMute();
    this.autoResume=saved.auto===true;this.micGranted=saved.granted===true;
    if(!saved.joined||!this.rejoinOnReload)return;
    // Listening can be restored after this explicit previous opt-in. Browser
    // autoplay protection may separately require a tap to hear the first sound.
    this.micIntent=this.autoResume&&this.micGranted&&saved.mic===true;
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
    }else if(key==='diagnose'){
      await this.diagnose();
    }else if(key==='join'||key==='joinMic'||key==='retry'||key==='reconnect'){
      const epoch=this.epoch,restoreLive=key==='reconnect'&&this.micIntent&&!!this.input&&!this.testing;
      await this.unlock();
      if(current!==this||epoch!==this.epoch||!fresh(this.policy))return;
      this.enter();
      if((key==='joinMic'||restoreLive)&&this.policy?.canSend){this.micIntent=true;this.pendingEpoch=this.epoch;}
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
      await this.unlock();
    }else if(key==='skipAbsent'&&this.view.discussion?.canSkip){
      await this.context.act('skipAbsentSpeaker',{epoch:this.epoch,phaseId:this.view.phaseId});
    }
    this.paint();
  }
  stopTestTone(){
    const test=this.checkTone;this.checkTone=null;if(!test)return;
    clearTimeout(test.timer);test.audio.onended=null;test.audio.pause();test.audio.removeAttribute('src');test.audio.load();test.audio.remove();
    URL.revokeObjectURL(test.url);
    if(test.source){test.source.onended=null;try{test.source.stop();}catch{}closeNode(test.source);}
  }
  async speakerTest(){
    if(this.checkTone||!this.detail.open||this.speakerMuted)return;
    const wav=speakerCheckSound(),audio=el('audio'),url=URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
    const test=this.checkTone={audio,url};audio.setAttribute('playsinline','');audio.src=url;this.audioBin.append(audio);
    const finish=(error=false)=>{
      if(this.checkTone!==test)return;
      this.stopTestTone();if(error)this.error='testBlocked';this.paint();
    };
    if(this.error==='testBlocked')this.error='';
    audio.onended=()=>finish();test.timer=setTimeout(()=>finish(true),5000);
    // Begin the native output and AudioContext activation within the same tap.
    // The fallback starts only after the native output explicitly rejects.
    const activation=this.unlock();this.paint();
    try{if(this.outputDevice)await audio.setSinkId(this.outputDevice);await audio.play();}
    catch{
      await activation;
      if(this.checkTone!==test)return;
      if(this.audioContext?.state!=='running'){finish(true);return;}
      try{
        const buffer=await this.audioContext.decodeAudioData(wav);
        if(this.checkTone!==test)return;
        const source=test.source=this.audioContext.createBufferSource();
        source.buffer=buffer;source.connect(this.audioContext.destination);source.onended=()=>finish();source.start();
      }catch{finish(true);}
    }
  }
  advertiseMute(){
    document.documentElement.dataset.speakerMuted=String(this.speakerMuted);
    window.dispatchEvent(new CustomEvent('avalon:speakerMute',{detail:{muted:this.speakerMuted}}));
  }
  async unlock(){
    const AC=window.AudioContext||window.webkitAudioContext;
    if(AC&&!this.audioContext){
      try{
        this.audioContext=new AC();
        this.audioContext.onstatechange=()=>{
          if(current!==this)return;
          for(const [id,peer] of this.peers){
            if(peer.mixedInput&&this.audioContext.state!=='running'&&this.sendTrack)this.setSender(peer,this.sendTrack);
            this.applyVolume(id);
          }
          this.paint();
        };
      }catch{/* The native inline media route remains available. */}
    }
    // Invoke both activation-gated APIs inside the original gesture, before any
    // promise or timeout. Some mobile browsers grant activation per element.
    this.replay();
    if(this.audioContext&&this.audioContext.state!=='running'){
      let timer;
      try{await Promise.race([this.audioContext.resume(),new Promise(resolve=>{timer=setTimeout(resolve,1400);})]);}
      catch{/* The explicit resume control remains available if both routes fail. */}
      finally{clearTimeout(timer);}
    }
  }
  replay(){
    for(const peer of this.peers.values())if(peer.audio)this.playRemote(peer,true);
  }
  foreground(){
    if(!this.joined||this.quotaBlocked)return;
    if(this.lastSync&&Date.now()-this.lastSync>=leaseMs){this.loseLease();return;}
    this.unlock().catch(()=>{});
    for(const p of this.peers.values())this.checkConnection(p);
  }
  playRemote(peer,retry=false){
    const audio=peer.audio;
    if(!audio)return;
    if(retry)peer.nativeBlocked=false;
    this.applyVolume(peer.id);
    const attempt=(peer.playAttempt||0)+1;peer.playAttempt=attempt;
    const valid=()=>this.peers.get(peer.id)===peer&&peer.audio===audio&&peer.playAttempt===attempt;
    const failed=()=>{
      if(!valid())return;peer.nativeBlocked=true;this.applyVolume(peer.id);
      if(peer.route==='webaudio'){try{audio.play()?.catch(()=>{});}catch{}}
      this.paint();
    };
    try{
      Promise.resolve(audio.play()).then(()=>{if(valid())this.paint();},failed);
    }catch{failed();}
  }
  async scanDevices(){
    try{
      const all=await navigator.mediaDevices?.enumerateDevices()||[];
      this.devices=all.filter(d=>d.kind==='audioinput');
      this.outputs=all.filter(d=>d.kind==='audiooutput');
    }catch{this.devices=[];this.outputs=[];}
    this.paint();
  }
  supportsOutputSelection(){
    const AC=window.AudioContext||window.webkitAudioContext;
    return typeof window.HTMLMediaElement?.prototype.setSinkId==='function'&&
      (!AC||typeof AC.prototype.setSinkId==='function');
  }
  async selectOutput(id){
    if(!this.supportsOutputSelection())return false;
    const previous=this.outputDevice;
    if(id==='choose'){
      const picked=await navigator.mediaDevices.selectAudioOutput();
      id=picked.deviceId;
      if(!this.outputs.some(d=>d.deviceId===id))this.outputs.push(picked);
    }
    await this.unlock();
    if(current!==this)return false;
    const targets=[this.audioContext,this.checkTone?.audio,...[...this.peers.values()].map(p=>p.audio)].filter(Boolean);
    const probes=targets.length?targets:[el('audio')];
    const withDevice=output=>Promise.allSettled(probes.map(target=>target.setSinkId(output)));
    this.outputDevice=id;
    if((await withDevice(id)).some(r=>r.status==='rejected')){
      this.outputDevice=previous;
      await Promise.allSettled([this.audioContext,this.checkTone?.audio,...[...this.peers.values()].map(p=>p.audio)].filter(Boolean).map(target=>target.setSinkId(previous)));
      return false;
    }
    return true;
  }
  async readPermission(){
    try{
      const value=await navigator.permissions.query({name:'microphone'});
      this.permission=value.state==='denied'?'deniedStatus':value.state;
    }catch{this.permission='unknown';}
    this.paint();
  }
  allowed(){return !this.quotaBlocked&&this.joined&&this.lastSync>0&&Date.now()-this.lastSync<leaseMs&&!this.context.offline&&this.handoffEpoch!==this.epoch&&this.policy?.canSend&&speakerAllowed(this.policy,this.me);}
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
      this.localGraph=this.makeGraph(stream);
      this.sendTrack=testing?null:track;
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
  monoFallback(){
    if(this.audioContext?.state!=='running'||!this.localGraph?.source)return null;
    if(!this.monoInput){
      const mono=this.audioContext.createMediaStreamDestination();
      mono.channelCount=1;mono.channelCountMode='explicit';this.localGraph.source.connect(mono);this.monoInput=mono;
    }
    return this.monoInput.stream.getAudioTracks()[0];
  }
  stopInput(){
    this.micSeq++;this.busyMic=false;this.localSpeechAt=0;this.autoChecking='';clearTimeout(this.testEnd);
    this.input?.getTracks().forEach(t=>{t.enabled=false;t.onended=null;t.stop();});
    if(this.monoInput){
      this.monoInput.stream.getTracks().forEach(t=>t.stop());
      closeNode(this.monoInput);this.monoInput=null;
    }
    this.sendTrack=null;this.input=null;this.testing=false;this.releaseGraph(this.localGraph);this.localGraph=null;
    for(const peer of this.peers.values())this.setSender(peer,null);
  }
  async setSender(peer,track){
    const sender=peer.tx?.sender;
    if(!sender)return;
    if(track&&(!this.allowed()||!this.micIntent))track=null;
    const valid=()=>this.peers.get(peer.id)===peer&&track&&track===this.sendTrack&&this.allowed()&&this.micIntent;
    try{
      await sender.replaceTrack(track);
      peer.mixedInput=false;
    }catch(error){
      if(!valid())return;
      // Prefer the device track even for stereo inputs. A suspended AudioContext
      // would otherwise feed silence to remote peers despite successful RTP.
      if(error.name==='InvalidModificationError'&&track.getSettings?.().channelCount>1){
        try{const mono=this.monoFallback();if(mono&&valid()){await sender.replaceTrack(mono);peer.mixedInput=true;return;}}catch{/* report the original negotiation error */}
      }
      this.micError=error.name;this.error='sendError';this.paint();
    }
  }
  makeGraph(stream){
    if(!this.audioContext)return null;
    try{
      const source=this.audioContext.createMediaStreamSource(stream);
      const analyser=this.audioContext.createAnalyser();analyser.fftSize=512;source.connect(analyser);
      return {source,analyser,gain:null,samples:new Uint8Array(analyser.fftSize)};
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
    if(this.quotaBlocked)return;
    if(typeof RTCPeerConnection==='undefined'||!window.isSecureContext){this.error=window.isSecureContext?'unsupported':'insecure';this.paint();return;}
    this.exit(false);
    this.joined=true;this.clientId=crypto.randomUUID();this.needJoin=true;this.error='';
    this.schedule(0);this.paint();
  }
  exit(forget=true){
    if(!this.quotaBlocked&&this.joined&&this.clientId&&fresh(this.policy)){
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
    this.outbox=[];this.signalRetries=[];this.verifySignalSeat=false;this.lastSpeechAt=0;this.publishSpeaking(false);this.diagRows?.replaceChildren();
  }
  pauseQuota(resetAt){
    this.quotaBlocked=Number(resetAt)>Date.now()?Number(resetAt):Infinity;
    this.generation++;this.inFlight=null;this.lastSync=0;this.needJoin=true;this.cursor=0;this.pendingEpoch='';
    this.clearMedia();this.error='quotaStop';this.paint();
  }
  loseLease(){
    if(this.quotaBlocked||!this.joined||this.networkLost)return;
    this.wasInterrupted=Boolean(this.input||this.busyMic)||this.wasInterrupted;
    this.pendingEpoch='';this.autoAttempt='';
    this.networkLost=true;this.lastSync=0;this.generation++;this.inFlight=null;
    this.clearMedia();
    // Restart with a fresh instance so both sides discard earlier SDP and ICE.
    this.clientId=crypto.randomUUID();this.needJoin=true;this.cursor=0;
    this.schedule(1200);this.paint();
  }
  schedule(delay){
    if(this.quotaBlocked||!this.joined||!fresh(this.policy)||this.inFlight||this.context.offline||this.expiredEpoch===this.epoch||this.handoffEpoch===this.epoch)return;
    clearTimeout(this.pollTimer);
    this.pollTimer=setTimeout(()=>{this.pollTimer=null;this.sync();},delay);
  }
  post(fields){
    const body={clientId:this.clientId,epoch:this.epoch,...fields};
    return this.context.voiceRequest('/api/rooms/'+this.code+'/voice',{method:'POST',body});
  }
  async sync(){
    if(this.quotaBlocked||!this.joined||!fresh(this.policy)||this.inFlight||this.context.offline||this.expiredEpoch===this.epoch||this.handoffEpoch===this.epoch)return;
    const generation=this.generation;
    this.inFlight={generation,removedPeers:new Set()};
    let batch=[];
    if(!this.verifySignalSeat){
      while(this.signalRetries.length&&!batch.length){
        batch=this.signalRetries.shift().filter(s=>this.outbox.includes(s));
      }
      if(!batch.length)batch=this.outbox.slice(0,30);
    }
    this.verifySignalSeat=false;
    let pause=1000;
    try{
      const fields={join:this.needJoin,config:this.needJoin,after:this.cursor,signals:batch};
      const now=Date.now();
      if(this.localSpeechAt&&now-this.localSpeechAt<leaseMs&&now-this.lastSpeechReport>=speechActivityInterval&&
          this.micIntent&&this.sendTrack?.enabled&&!this.testing&&this.allowed()){
        // Activity rides the normal signaling request. Keep only a local timestamp.
        fields.speaking=true;this.lastSpeechReport=now;this.localSpeechAt=0;
      }
      const response=await this.post(fields);
      if(current!==this||generation!==this.generation||response.voice?.epoch!==this.epoch)return;
      if (this.needJoin) this.negotiateUntil=Date.now()+6500;
      this.lastSync=Date.now();this.needJoin=false;this.networkLost=false;this.retryDelay=0;this.policy=response.voice;
      if(!fresh(this.policy)){this.clearMedia();return;}
      const revokeRelay=response.relayAllowed===false&&hasRelay(this.iceServers);
      if(response.iceServers)this.iceServers=response.iceServers;
      if(response.relayAllowed===false)this.iceServers=directIceServers(this.iceServers);
      if(revokeRelay){this.loseLease();return;}
      if(!this.policy.canSend&&this.input&&!this.testing)this.stopInput();
      this.maybeCapture();
      const keys=new Set(batch.map(m=>m.key));this.outbox=this.outbox.filter(m=>!keys.has(m.key));
      const blockedPeers=this.inFlight.removedPeers;
      for(const player of this.view.players)if(!humanSeat(player))blockedPeers.add(player.id);
      const peers=response.peers.filter(p=>p.id!==this.me&&!blockedPeers.has(p.id)&&(!this.policy.speakerId||this.policy.speakerId===this.me||this.policy.speakerId===p.id));
      const known=new Map(peers.map(p=>[p.id,p.clientId]));
      for(const [id,p] of this.peers)if(known.get(id)!==p.clientId)this.drop(id);
      for(const member of peers)if(!this.peers.has(member.id))this.addPeer(member);
      for(const message of response.signals){
        if(generation!==this.generation)break;
        const peer=this.peers.get(message.from);
        if(peer?.clientId===message.fromClient)await this.receive(peer,message);
        if(generation!==this.generation)break;
        this.cursor=Math.max(this.cursor,message.id);
      }
      if(generation===this.generation&&Number.isSafeInteger(response.cursor))this.cursor=Math.max(this.cursor,response.cursor);
      // Audio itself is peer-to-peer. Only bounded setup bursts need quick signaling;
      // a settled table renews its lease, independent of AI speech and microphone activity.
      const negotiating=Date.now()<this.negotiateUntil &&
        (!this.peers.size || [...this.peers.values()].some(p=>this.linkStatus(p)!=='connected'));
      pause=this.outbox.length ? 50 : negotiating ? 900 : settledSignalMs;
    }catch(e){
      if(generation!==this.generation)return;
      if(['QUOTA_STOPPED','QUOTA_OPTIONAL'].includes(e.message)){
        this.pauseQuota(e.resetAt);
      }else if(batch.length&&['ACCESS','BAD_INPUT'].includes(e.message)){
        const groups=splitRejectedSignals(batch);
        if(groups.length)this.signalRetries.unshift(...groups);
        else{
          const rejected=new Set(batch);
          this.outbox=this.outbox.filter(s=>!rejected.has(s));
          for(const signal of batch)if(signal.kind!=='ice'){
            const peer=this.peers.get(signal.to);
            if(peer?.clientId===signal.toClient){peer.exhausted=true;this.error='signalError';}
          }
        }
        // Refresh membership before trying isolated groups. A displaced seat
        // then receives one empty-poll rejection and stops immediately.
        this.verifySignalSeat=e.message==='ACCESS';pause=150;
      }else if(e.message==='ACCESS'){
        this.exit();this.error='moved';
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
    const peer={...member,pc,queue:[],restartCount:0,offerer:this.me<member.id,checkAfter:Date.now()+15000};
    this.peers.set(member.id,peer);
    pc.onicecandidate=e=>{
      this.enqueue(peer,'ice',candidateMessage(e.candidate,peer.tx?.mid,pc.localDescription?.sdp));
    };
    pc.ontrack=e=>this.attach(peer,e.track);
    pc.onconnectionstatechange=pc.oniceconnectionstatechange=()=>{this.checkConnection(peer);this.paint();};
    if(peer.offerer){
      const media=this.allowed()&&this.sendTrack?this.sendTrack:'audio';
      peer.tx=pc.addTransceiver(media,{direction:transceiverDirection(this.policy,this.me)});
      this.offer(peer,false);
    }
    return peer;
  }
  linkStatus(p){
    const states=[p.pc.iceConnectionState,p.pc.connectionState];
    if(states.includes('failed')||p.exhausted)return 'failed';
    if(states.includes('disconnected'))return 'disconnected';
    if(states.includes('connected')||states.includes('completed'))return 'connected';
    return 'connecting';
  }
  checkConnection(peer){
    if(this.peers.get(peer.id)!==peer)return;
    const now=Date.now(),pc=peer.pc;
    const failed=pc.iceConnectionState==='failed'||pc.connectionState==='failed';
    const disconnected=pc.iceConnectionState==='disconnected'||pc.connectionState==='disconnected';
    if(!failed&&!disconnected&&[pc.iceConnectionState,pc.connectionState].some(s=>s==='connected'||s==='completed')){
      peer.checkAfter=0;peer.restartCount=0;peer.exhausted=false;return;
    }
    if(!peer.checkAfter)peer.checkAfter=now+(failed?0:4000);
    if(now<peer.checkAfter || peer.exhausted)return;
    if(!peer.offerer){peer.checkAfter=now+15000;return;}
    if(peer.offering)return;
    const pending=pendingOfferForRetry(pc);
    if(peer.restartCount>=2||(!pending&&pc.signalingState!=='stable')){
      peer.exhausted=true;this.paint();return;
    }
    peer.restartCount++;peer.checkAfter=now+13000;this.negotiateUntil=now+7000;
    // An unanswered offer cannot be replaced by createOffer(iceRestart).
    // The current local SDP also contains candidates gathered after first send.
    if(pending)this.enqueue(peer,'offer',pending);
    else this.offer(peer,true);
  }
  async offer(peer,restart){
    if(peer.offering||peer.pc.signalingState!=='stable')return;
    peer.offering=true;
    try{
      if(this.allowed()&&this.input&&!this.testing)await this.setSender(peer,this.sendTrack);
      const offer=await peer.pc.createOffer({iceRestart:restart});
      if(this.peers.get(peer.id)!==peer)return;
      await peer.pc.setLocalDescription(offer);
      this.enqueue(peer,'offer',peer.pc.localDescription.sdp);
    }catch{if(this.peers.get(peer.id)===peer){this.error='failed';this.paint();}}
    finally{peer.offering=false;}
  }
  async receive(peer,msg){
    const pc=peer.pc;
    try{
      if(msg.kind==='ice'){
        if(matchesIceDescription(msg.data,pc.remoteDescription))await pc.addIceCandidate(msg.data);
        else if(peer.queue.length<80)peer.queue.push(msg.data);
        return;
      }
      if(msg.kind==='offer'&&peer.offerer||msg.kind==='answer'&&(!peer.offerer||pc.signalingState!=='have-local-offer'))return;
      await pc.setRemoteDescription({type:msg.kind,sdp:msg.data});
      if(this.peers.get(peer.id)!==peer)return;
      for(const c of peer.queue.splice(0)){
        if(matchesIceDescription(c,pc.remoteDescription))await pc.addIceCandidate(c).catch(()=>{});
        else if(peer.queue.length<80)peer.queue.push(c);
      }
      if(msg.kind==='offer'){
        peer.tx=pc.getTransceivers().find(t=>t.receiver.track.kind==='audio');
        if(!peer.tx)return;
        peer.tx.direction=transceiverDirection(this.policy,this.me);
        if(this.allowed()&&this.input&&!this.testing)await this.setSender(peer,this.sendTrack);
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
    if(peer.remote===track&&peer.audio)return;
    this.resetOutput(peer);
    const stream=new MediaStream([track]);peer.remote=track;peer.nativeBlocked=false;
    const audio=peer.audio=this.audioPool.pop()||el('audio');
    audio.setAttribute('playsinline','');audio.setAttribute('webkit-playsinline','');audio.autoplay=true;audio.preload='auto';
    audio.muted=true;audio.dataset.voiceAudio=peer.id;audio.srcObject=stream;this.audioBin.append(audio);
    peer.graph=this.makeGraph(stream);
    const valid=()=>this.peers.get(peer.id)===peer&&peer.audio===audio&&peer.remote===track;
    audio.onpause=()=>{
      if(valid()&&audio.paused&&peer.route==='native'&&!this.speakerMuted){peer.nativeBlocked=true;this.applyVolume(peer.id);this.paint();}
    };
    audio.onerror=()=>{if(valid()){peer.nativeBlocked=true;this.applyVolume(peer.id);this.paint();}};
    track.onunmute=()=>{if(valid()&&audio.paused)this.playRemote(peer,true);};
    if(this.outputDevice||audio.sinkId){
      const output=this.outputDevice;
      audio.setSinkId(output).then(()=>{if(valid())this.playRemote(peer);},()=>{
        if(!valid())return;
        peer.nativeBlocked=true;this.applyVolume(peer.id);this.paint();
      });
    }else this.playRemote(peer);
  }
  pref(id){
    if(!this.volumes.has(id))this.volumes.set(id,{volume:1,muted:false});
    return this.volumes.get(id);
  }
  applyVolume(id){
    const p=this.peers.get(id);if(!p?.audio)return;
    const pref=this.pref(id), permitted=speakerAllowed(this.policy,id)&&!this.context.offline&&!this.quotaBlocked&&this.lastSync>0&&Date.now()-this.lastSync<leaseMs;
    const volume=permitted&&!pref.muted&&!this.speakerMuted?pref.volume*this.voiceVolume:0;
    routeRemoteAudio(p,volume,this.audioContext,this.outputMode);
  }
  resetOutput(p){
    this.releaseGraph(p.graph);p.graph=null;
    if(p.remote){p.remote.onunmute=null;p.remote.enabled=false;}
    if(p.audio){
      const a=p.audio;p.audio=null;a.onpause=a.onerror=null;a.muted=true;a.pause();a.srcObject=null;
      delete a.dataset.voiceAudio;delete a.dataset.outputRoute;delete a.dataset.outputVolume;
      a.remove();if(this.audioPool.length<9)this.audioPool.push(a);
    }
    p.remote=null;p.route=null;
  }
  drop(id){
    const p=this.peers.get(id);if(!p)return;
    this.peers.delete(id);this.resetOutput(p);
    p.pc.ontrack=p.pc.onicecandidate=p.pc.onconnectionstatechange=p.pc.oniceconnectionstatechange=null;p.pc.close();
    this.outbox=this.outbox.filter(s=>s.to!==id);
  }
  publishSpeaking(active){
    if(this.humanSpeaking===active)return;
    this.humanSpeaking=active;window.dispatchEvent(new CustomEvent('avalon:humanSpeaking',{detail:{active}}));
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
    if(this.input&&!this.testing&&this.allowed()){
      levels.set(this.me,ownLevel);
      if(ownLevel>.075&&this.micIntent&&this.sendTrack?.enabled&&this.audioContext?.state==='running')this.localSpeechAt=Date.now();
    }
    for(const [id,p] of this.peers){
      if(p.checkAfter&&Date.now()>=p.checkAfter)this.checkConnection(p);
      if(p.graph&&this.audioContext?.state==='running'&&speakerAllowed(this.policy,id)){
        levels.set(id,this.level(p.graph));
      }
    }
    if([...levels.values()].some(n=>n>.075))this.lastSpeechAt=Date.now();
    this.publishSpeaking(this.joined&&!this.quotaBlocked&&!!this.lastSpeechAt&&Date.now()-this.lastSpeechAt<800);
    if(this.detail.open&&this.diag.open&&Date.now()>=(this.nextStatsAt||0))this.diagnose();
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
    const online=peers.filter(p=>this.linkStatus(p)==='connected').length;
    const failed=peers.some(p=>this.linkStatus(p)==='failed');
    const mixPaused=!!this.audioContext && this.audioContext.state!=='running' && !this.speakerMuted &&
      active && this.outputMode!=='native' && peers.some(p=>p.route==='native');
    const playbackBlocked=peers.some(p=>p.route==='blocked');
    this.needsGesture=playbackBlocked||mixPaused;
    const enabled=this.view.settings.voiceEnabled!==false;
    const listening=this.joined&&active;
    this.panel.dataset.joined=String(this.joined);this.panel.dataset.canSend=String(!!this.allowed());
    this.title.textContent=t('settings');this.panel.setAttribute('aria-label',t('title'));
    this.panel.dataset.voiceChannel=this.policy?.channel||'off';
    this.panel.dataset.micIntent=String(this.micIntent);this.panel.dataset.autoResume=String(this.autoResume);
    this.openBtn.setAttribute('aria-expanded',String(this.detail.open));
    label(this.openBtn,t('settings'));label(this.closeBtn,t('close'));label(this.joinBtn,t('join'));label(this.joinMicBtn,t('joinMic'));
    this.joinBtn.hidden=this.joined||!active;this.joinBtn.disabled=!supported||this.context.offline||!!this.quotaBlocked;
    this.joinMicBtn.hidden=this.joined||!active||!this.policy?.canSend;this.joinMicBtn.disabled=!supported||this.context.offline||!!this.quotaBlocked;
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
    label(this.playBtn,t('resumed'));this.playBtn.hidden=!this.needsGesture;
    label(this.retryBtn,t('retry'));this.retryBtn.hidden=!failed&&this.error!=='failed';
    this.status.textContent=this.quotaBlocked?t('quotaStop'):!active?t(enabled?'blocked':'disabled'):!this.joined?t('consent'):
      this.networkLost?t('network'):!this.lastSync?t('linking'):(!online&&!peers.length?t('waiting'):t(live?'live':this.policy.canSend?'listening':'listenOnly')+' · '+online+'/'+peers.length+' '+t('ready'));
    this.paintTime();
    this.panel.dataset.micState=this.busyMic?'requesting':this.testing?'testing':live?'live':'off';
    this.panel.dataset.micError=this.micError||'';
    this.panel.dataset.connection=this.quotaBlocked?'quota-paused':!this.joined?'out':!active?'paused':this.networkLost?'reconnecting':!this.lastSync?'joining':online?'connected':'waiting';
    this.linkState.hidden=!this.joined||!active||!!this.quotaBlocked;
    const connected=online>0;this.linkState.textContent=connected?'✓':'…';
    this.linkState.title=t(connected?'ready':this.lastSync?'waiting':'linking');this.linkState.setAttribute('aria-label',this.linkState.title);
    let issue=(this.quotaBlocked?'quotaStop':this.error)||(this.networkLost?'network':this.needsMicTap&&can?'tapForMic':this.wasInterrupted&&!this.autoResume?'interruptedMic':'');
    if(!supported)issue=window.isSecureContext?'unsupported':'insecure';
    else if(failed&&!issue)issue=hasRelay(this.iceServers)?'failed':'noRelay';
    else if(this.needsGesture&&!issue)issue=playbackBlocked?'playBlocked':'mixPaused';
    this.notice.hidden=!issue;this.notice.textContent=issue?t(issue):'';
    this.mixOutput.value=this.outputMode;this.mixOutput.disabled=!(window.AudioContext||window.webkitAudioContext);
    ['outputAuto','outputMixed','outputNative'].forEach((key,i)=>{this.mixOutput.options[i].textContent=t(key);});
    this.mixLabel.textContent=t('outputChoice');this.mixHint.textContent=t('mixHelp');
    this.diagSummary.textContent=t('diagnostics');this.diagHelp.textContent=t('diagHelp');this.outputHelp.textContent=t('outputHelp');
    label(this.diagBtn,t('refreshDiagnostics'));label(this.reconnectBtn,t('retry'));
    this.reconnectBtn.disabled=!this.joined||!active||this.context.offline||!!this.quotaBlocked;
    this.retryBtn.disabled=this.context.offline||!!this.quotaBlocked;
    this.detailNotice.hidden=!issue;this.detailNotice.textContent=this.notice.textContent;
    this.consent.textContent=t('consent');this.consent.hidden=this.joined;this.mixHeading.textContent=t('localMixer');
    label(this.speakerTestBtn,t(this.checkTone?'testPlaying':'speakerTest'));
    this.speakerTestBtn.disabled=this.speakerMuted||!!this.checkTone;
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
    this.onPersonalUpdate?.();
  }
  async diagnose(){
    if(this.collectingStats||!this.detail.open||!this.diag.open)return;
    this.collectingStats=true;this.nextStatsAt=Date.now()+3200;
    const generation=this.generation,rows=[];
    try{
      await Promise.all([...this.peers.values()].map(async peer=>{
        let stats={};try{stats=audioStats(await peer.pc.getStats());}catch{/* Show available native playback state. */}
        if(this.peers.get(peer.id)!==peer)return;
        const info=this.view.players.find(p=>p.id===peer.id);
        const row=el('div','av-voice-peer-diag');row.dataset.voicePeer=peer.id;
        row.dataset.sent=String(stats.sent??'');row.dataset.received=String(stats.received??'');row.dataset.samples=String(stats.samples??'');
        row.dataset.route=peer.route||'none';row.dataset.ice=peer.pc.iceConnectionState||'unknown';
        const name=el('strong','',info?.name||'–'),data=el('dl');row.append(name,data);
        const field=(key,value)=>{data.append(el('dt','',this.t(key)),el('dd','',value));};
        field('transport','ICE '+(peer.pc.iceConnectionState||'—')+' · '+(peer.tx?.currentDirection||peer.tx?.direction||'—'));
        field('path',[stats.localType,stats.remoteType].filter(Boolean).join(' ↔ ')+(stats.protocol?' · '+stats.protocol.toUpperCase():'') || '—');
        field('packets',(stats.sent??'—')+' / '+(stats.received??'—'));field('samples',String(stats.samples??'—'));
        field('codec',(stats.codecOut||'—')+' / '+(stats.codecIn||'—'));
        const route={native:'routeNative',webaudio:'routeGraph',muted:'routeMuted',blocked:'routeBlocked'}[peer.route]||'routeNone';
        const playback=peer.route==='native'?this.t(peer.audio?.paused?'paused':'playing'):peer.route==='webaudio'?this.audioContext?.state:'';
        field('renderer',this.t(route)+(playback?' · '+playback:''));rows.push([info?.seat||0,row]);
      }));
      if(current===this&&this.detail.open&&this.diag.open&&generation===this.generation){
        this.diagRows.replaceChildren(...(rows.length?rows.sort((a,b)=>a[0]-b[0]).map(v=>v[1]):[el('p','av-voice-small',this.t('diagNoPeers'))]));
      }
    }finally{this.collectingStats=false;}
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
    if(this.audioContext){this.audioContext.onstatechange=null;this.audioContext.close().catch(()=>{});}
    this.audioPool=[];
    this.panel.remove();this.audioBin.remove();if(this.detail.open)this.detail.close();this.detail.remove();
    if(this.speakerMuted){this.speakerMuted=false;this.advertiseMute();}
  }
}
