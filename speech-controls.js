const rows={
  title:['AI 发言','AI voices'], enable:['开启 AI 声音','Enable AI voices'],disable:['关闭 AI 声音','Disable AI voices'],
  test:['试听','Test audio'],pause:['暂停','Pause'],resume:['继续','Resume'],skip:['跳过','Skip'],replay:['重听上一条','Replay last'],
  ready:['已开启自动朗读','Automatic speech is on'],locked:['开启后会自动朗读接下来的 AI 发言。','Enable once to hear upcoming AI turns automatically.'],
  silentOutput:['房间扬声器已静音。可在室内语音面板中恢复播放。','Room sound is muted. Unmute it in the Room voice panel.'],
  mutedRoom:['房主已选择仅文字发言。','The host selected text-only AI turns.'],
  loading:['正在准备声音','Preparing speech'],speaking:['正在发言','Speaking'],paused:['已暂停','Paused'],
  replaying:['本机重听','Local replay'],testing:['试听语音','Audio test'],mix:['各座位音量','Seat volumes'],
  muted:['恢复','Unmute'],mute:['静音','Mute'],unavailable:['此浏览器无法播放 AI 语音。字幕仍可阅读。','This browser cannot play AI speech. Subtitles remain available.'],
  failed:['语音未能播放。可试听后重试，文字仍保留在聊天中。','Audio could not play. Try the test again. The text is available in chat.'],
  local:['本机合成','On-device voice'],seat:['号','Seat'],volume:['音量','Volume'],
  options:['AI 声音设置','AI voice settings'],close:['关闭','Close'],active:['AI 语音已开','AI voices on'],
  privacy:['AI 发言在本机合成。开启朗读不会打开麦克风。','AI speech is synthesized on this device. Enabling it keeps your microphone off.'],
};
const panels=new WeakMap();
function node(tag,cls){const n=document.createElement(tag);n.className=cls;return n;}
function build(speech){
  const p={};p.root=node('section','av-speech-panel');
  p.toggle=node('button','av-speech-button av-speech-toggle');p.toggle.type='button';p.toggle.dataset.aiAudio='options';
  p.toggle.setAttribute('aria-haspopup','dialog');p.root.append(p.toggle);
  p.dialog=node('dialog','av-voice-dialog av-speech-dialog');p.dialog.setAttribute('aria-labelledby','ai-sound-title');p.root.append(p.dialog);
  p.dialog.addEventListener('click',e=>{
    if(e.target!==p.dialog)return;
    const r=p.dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)p.dialog.close();
  });
  p.toggle.addEventListener('click',()=>{if(!p.dialog.open)p.dialog.showModal();});
  p.head=node('header','av-voice-dialog-head');p.dialog.append(p.head);
  p.title=node('h2','');p.title.id='ai-sound-title';p.close=node('button','av-speech-button');p.close.type='button';
  p.close.addEventListener('click',()=>p.dialog.close());p.head.append(p.title,p.close);
  const body=node('div','av-voice-details');p.dialog.append(body);p.status=node('span','av-speech-status');body.append(p.status);
  p.sub=node('p','av-speech-subtitle');p.sub.dataset.aiSubtitle='';body.append(p.sub);
  p.line=node('div','av-speech-buttons');body.append(p.line);
  const acts={enable:()=>speech.enable(true),disable:()=>speech.enable(false),test:()=>speech.testAudio(),
    pause:()=>speech.pause(),resume:()=>speech.resume(),skip:()=>speech.skip(),replay:()=>speech.replay()};
  for(const key of Object.keys(acts)){
    const b=p[key]=node('button','av-speech-button');b.type='button';b.dataset.aiAudio=key;
    b.addEventListener('click',()=>Promise.resolve(acts[key]()).catch(()=>{}));if(key==='enable')p.root.prepend(b);else p.line.append(b);
  }
  p.details=node('details','av-speech-mix');body.append(p.details);
  p.mix=node('summary','');p.details.append(p.mix);
  p.seats=node('div','av-speech-mix-seats');p.details.append(p.seats);
  p.help=node('small','av-speech-help');p.details.append(p.help);
  p.error=node('p','av-speech-error');p.error.setAttribute('role','status');body.append(p.error);
  p.seatNodes=new Map();return p;
}
function mixer(p,speech,players,lang,t){
  p.details.hidden=!players.length;
  for(const [id,m] of p.seatNodes)if(!players.some(x=>x.id===id)){m.row.remove();p.seatNodes.delete(id);}
  for(const player of players){
    let m=p.seatNodes.get(player.id);
    if(!m){
      m={row:node('div','av-speech-mix-row'),name:node('span',''),range:node('input',''),mute:node('button','av-speech-button')};
      m.range.type='range';m.range.min=0;m.range.max=100;m.range.step=1;m.range.dataset.aiVolume=player.id;
      m.mute.type='button';m.mute.dataset.aiMute=player.id;
      m.row.append(m.name,m.range,m.mute);p.seats.append(m.row);p.seatNodes.set(player.id,m);
      m.range.addEventListener('input',()=>speech.setVolume(player.id,m.range.valueAsNumber/100));
      m.mute.addEventListener('click',()=>{
        const wasMuted=speech.isMuted(player.id);
        if(wasMuted&&speech.volume(player.id)===0)speech.setVolume(player.id,.8);
        speech.setMuted(player.id,!wasMuted);
      });
    }
    const name=(lang==='en'?t('seat')+' '+player.seat:player.seat+t('seat'))+' · '+player.name;
    m.name.textContent=name;m.range.value=String(Math.round(speech.volume(player.id)*100));
    m.range.setAttribute('aria-label',name+' · '+t('volume'));
    const isMuted=speech.isMuted(player.id);m.mute.textContent=t(isMuted?'muted':'mute');
    m.mute.setAttribute('aria-pressed',String(!!isMuted));m.mute.setAttribute('aria-label',name+' · '+m.mute.textContent);
  }
}
export function mountSpeechControls(host,speech,view,lang){
  if(!host||!speech||!view)return;
  const t=k=>rows[k][lang==='en'?1:0];
  let p=panels.get(speech);if(!p){p=build(speech);panels.set(speech,p);}
  if(p.root.parentNode!==host)host.replaceChildren(p.root);
  const st=speech.status,allowed=view.settings.botSpeech!=='text',supported=speech.supportsRead,busy=st.phase!=='idle';
  const bots=view.players.filter(x=>x.isBot||x.botControlled);
  p.root.hidden=!bots.length;
  if(!bots.length&&p.dialog.open)p.dialog.close();
  p.title.textContent=t('options');p.close.textContent=t('close');p.toggle.title=t('options');p.toggle.setAttribute('aria-label',t('options'));
  p.toggle.textContent=busy&&st.id&&view.players.some(x=>x.id===st.id)?'AI · '+view.players.find(x=>x.id===st.id).seat:t(st.enabled?'active':'title');
  p.toggle.dataset.playing=String(st.phase==='speaking');
  p.toggle.classList.toggle('av-speech-failed',st.notice==='failed');
  p.mix.textContent=t('mix');p.help.textContent=t('privacy');
  const speaker=view.players.find(x=>x.id===st.id);
  const identity=speaker?(lang==='en'?t('seat')+' '+speaker.seat:speaker.seat+t('seat'))+' · '+speaker.name:'';
  const status=!supported?'unavailable':st.globalMuted?'silentOutput':busy?st.phase:!allowed?'mutedRoom':st.enabled?'ready':'locked';
  p.status.textContent=(identity&&busy?identity+' · ':'')+(st.kind==='test'?t('testing')+' · ':st.kind==='replay'?t('replaying')+' · ':'')+t(status);
  p.sub.textContent=st.subtitle;p.sub.hidden=!st.subtitle;p.sub.lang=lang==='en'?'en':'zh-CN';
  p.error.hidden=st.notice!=='failed';p.error.textContent=p.error.hidden?'':t('failed');
  p.root.dataset.aiEnabled=String(st.enabled);p.root.dataset.aiPhase=st.phase;
  p.root.dataset.aiMessage=st.messageId||'';p.root.dataset.aiPlaying=st.phase==='speaking'?(st.id||''):'';
  p.root.dataset.aiBackend=st.backend||'';
  for(const key of ['enable','disable','test','pause','resume','skip','replay'])p[key].textContent=t(key);
  p.enable.hidden=!allowed||st.enabled;p.enable.disabled=!supported||st.busy;
  p.disable.hidden=!st.enabled;p.disable.disabled=st.busy;
  p.test.disabled=busy||!supported||speech.listening||st.globalMuted;
  p.pause.hidden=st.phase==='paused'||!busy;p.resume.hidden=st.phase!=='paused';p.skip.hidden=!busy;
  p.replay.hidden=!st.canReplay||!st.enabled;p.replay.disabled=busy||speech.listening;
  mixer(p,speech,bots,lang,t);
  for(const avatar of host.closest('.rt-shell')?.querySelectorAll('[data-seat-id]')||[]){
    avatar.classList.toggle('ai-speech-active',st.phase==='speaking'&&avatar.dataset.seatId===st.id);
  }
}
