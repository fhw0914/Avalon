import {createSpeechOutput} from './speech-output.js';
// Captures only the consenting player's microphone. No remote streams enter this module.
export function canDictate(view, now = Date.now()) {
  const voice = view?.voice;
  return Boolean(
    view?.settings.botSpeech === 'interactive' && voice?.channel === 'public' &&
    voice.canSend && view.phase !== 'assassinate' &&
    (!voice.endsAt || now < voice.endsAt)
  );
}
function audible(view, message, now) {
  const voice = view?.voice;
  if (!voice || voice.canReceive===false || !message?.botSpeech || view.settings.botSpeech === 'text') return false;
  if (!['public', 'evil'].includes(voice.channel) || voice.channel !== (message.channel || 'public')) return false;
  if (message.phaseId && message.phaseId !== view.phaseId) return false;
  if (message.epoch && message.epoch !== voice.epoch) return false;
  if (voice.speakerId && (voice.speakerId !== message.playerId || (voice.endsAt!=null && now >= voice.endsAt))) return false;
  return true;
}
export function createRoomSpeech({getState,onAction,onChange,onResult,onError,win=window,doc=document,output=createSpeechOutput(win)}) {
  const recognitionType=()=>win.SpeechRecognition||win.webkitSpeechRecognition;
  const fresh=state=>Boolean(state&&!state.offline&&(state.freshUntil??Infinity)>Date.now());
  const speechKey=v=>[v.code,v.gameId,v.phaseId,v.voice?.epoch,v.me].join('/');
  const changed=()=>onChange?.();
  const clock=()=>Date.now();
  let enabled=false,disposed=false,sessionKey='',contextKey='',language='',deadline=null;
  let humanSpeaking=false;
  const openConversation=v=>v.settings.voiceMode==='free' && ['initialTeam','discussion','finalTeam'].includes(v.phase);
  let recognition=null,buffer='',recognitionKey='',finishing=false;
  let seen=new Set(),completed=new Set(),queue=[],current=null,last=null,notice=null;
  let ackBusy='',ackRetry=0,preferenceBusy=false,restoreDisabled=false,hiddenPaused=false;
  const levels=new Map(),muted=new Set();
  const preference=id=>levels.get(id)??1;
  const isMuted=id=>muted.has(id)||preference(id)===0||getState()?.muted?.includes(id);
  const globalMute=()=>doc.documentElement?.dataset.speakerMuted==='true';
  function stopInput(notify=true){
    const r=recognition;recognition=null;recognitionKey='';buffer='';finishing=false;
    if(!r)return;
    r.onresult=r.onerror=r.onend=null;try{r.abort();}catch{}
    if(notify)changed();
  }
  function clearCurrent(){
    const old=current;
    current=null;
    if(old)old.job?.stop();
    return old;
  }
  function mutePlayback(){
    const skipIds=queue.map(m=>m.id);
    queue=[];const old=clearCurrent();
    if(old?.msg)skipIds.push(old.msg.id);
    for(const id of skipIds)completed.add(id);
    acknowledge();changed();
  }
  function acknowledge(){
    const state=getState(),p=state?.view?.playback;
    if(disposed||!fresh(state)||!p?.needsAck||!completed.has(p.messageId)||
        ackBusy===p.messageId||clock()<ackRetry)return;
    ackBusy=p.messageId;
    Promise.resolve(onAction?.('playbackAck',{messageId:p.messageId,phaseId:state.view.phaseId}))
      .catch(()=>{ackRetry=clock()+1200;})
      .finally(()=>{if(ackBusy===p.messageId)ackBusy='';});
  }
  function refreshDeadline(v){
    clearTimeout(deadline);
    const limit=Math.min(v.voice?.endsAt||Infinity,getState()?.freshUntil||Infinity);
    if(!Number.isFinite(limit)||limit<=clock())return;
    deadline=setTimeout(()=>{
      if(fresh(getState())&&(!getState()?.view.voice?.endsAt||clock()<getState().view.voice.endsAt))return;
      stopInput(false);clearCurrent();queue=[];changed();
    },Math.min(limit-clock()+8,24*3600*1000));
  }
  function playLine(msg,kind='live'){
    const state=getState(),v=state.view,lang=state.lang==='en'?'en':'zh';
    const seat=v.players.find(p=>p.id===msg.playerId);
    const seed=Math.abs(Number(seat?.seat)||1);
    const text=msg.bilingual?.[lang]||msg.text;
    const entry={msg,text,kind,phase:'loading',backend:'',lang,job:null};
    current=entry;notice=null;
    function finish(failed){
      if(current!==entry||disposed)return;
      current=null;
      if(kind!=='test'){
        completed.add(msg.id);last={msg,key:speechKey(v)};
      }
      if(failed){
        notice='failed';onError?.('ttsFailed');
        if(enabled){enabled=false;queue=[];Promise.resolve(onAction?.('setPlayback',{enabled:false})).catch(()=>{});}
      }
      acknowledge();changed();pump();
    }
    entry.job=output.play({text,lang,voiceIndex:seed,rate:[.94,1,1.07,1.02][seed%4],
      pitch:[.88,1.02,1.13,.97][seed%4],volume:preference(msg.playerId)}, {
      start:backend=>{if(current!==entry||disposed)return;
        entry.backend=backend;if(entry.phase!=='paused')entry.phase='speaking';changed();},
      end:()=>finish(false),fail:()=>finish(true)
    });
    changed();
  }
  function pump(){
    const state=getState();
    if(disposed||current||recognition||!enabled||!fresh(state)||doc.hidden||globalMute())return;
    while(queue.length){
      const m=queue.shift();
      if(!audible(state.view,m,clock())||isMuted(m.playerId)){completed.add(m.id);continue;}
      playLine(m);break;
    }
    acknowledge();
  }
  function update(){
    const state=getState();
    if(disposed||!state?.view)return;
    const v=state.view,id=[v.code,v.me,v.gameId].join('/'),key=speechKey(v),chat=v.chat||[];
    const ids=new Set(chat.map(m=>m.id)),gate=v.playback;
    if(id!==sessionKey){clearCurrent();queue=[];stopInput(false);seen=ids;sessionKey=id;last=null;completed.clear();}
    if(contextKey!==key){
      clearCurrent();queue=[];completed.clear();ackRetry=0;
      last=null;
    }
    let resumePausedId='';
    if(language&&language!==state.lang&&current?.kind!=='test'){
      const old=clearCurrent();
      if(old?.msg){queue.unshift(old.msg);if(old.phase==='paused')resumePausedId=old.msg.id;}
    }
    language=state.lang;contextKey=key;
    if(current && current.kind!=='test' && !audible(v,current.msg,clock())) {
      clearCurrent();queue=[];
    }
    const textOnly=v.settings.botSpeech==='text';
    const silence=!fresh(state)||state.read===false||doc.hidden||globalMute()||(textOnly&&current?.kind!=='test');
    if(silence&&current){
      if(!fresh(state)){clearCurrent();queue=[];}
      else if(globalMute()||state.read===false||v.settings.botSpeech==='text')mutePlayback();
      else if(doc.hidden&&current.phase!=='paused'){pause();hiddenPaused=true;}
    }
    if(recognition&&(!fresh(state)||recognitionKey!==key||!canDictate(v)||doc.hidden))stopInput(false);
    if(!enabled&&v.private?.playbackEnabled&&!preferenceBusy&&!restoreDisabled){
      restoreDisabled=true;
      Promise.resolve(onAction?.('setPlayback',{enabled:false})).catch(()=>{restoreDisabled=false;});
    }
    if(!v.private?.playbackEnabled)restoreDisabled=false;
    for(const m of chat){
      const required=gate?.needsAck&&m.id===gate.messageId;
      if((seen.has(m.id)&&!required)||!m.botSpeech||completed.has(m.id)||current?.msg.id===m.id||queue.some(x=>x.id===m.id))continue;
      // Speech stays in the written record. Yield the local speaker to live people
      // without transmitting a waveform, activity log or transcript to the game.
      if(humanSpeaking && openConversation(v)){completed.add(m.id);continue;}
      if(required&&(isMuted(m.playerId)||globalMute()||!enabled)){completed.add(m.id);continue;}
      if(enabled&&!silence&&audible(v,m,clock())&&!isMuted(m.playerId))queue.push(m);
    }
    seen=ids;refreshDeadline(v);acknowledge();pump();
    if(resumePausedId&&current?.msg.id===resumePausedId)pause();
  }
  async function enable(value=true){
    if(disposed||preferenceBusy)return false;
    const state=getState();
    if(!state?.view||(!fresh(state)&&value)||(!(output.availableFor?.(state.lang)??output.available)&&value))return false;
    preferenceBusy=true;notice=null;
    try{
      if(value){await output.unlock();if(disposed)return false;}
      enabled=value;
      if(!value)mutePlayback();
      await onAction?.('setPlayback',{enabled:value});
      update();return true;
    }catch{enabled=false;mutePlayback();notice='failed';return false;}
    finally{preferenceBusy=false;changed();}
  }
  async function testAudio(){
    if(disposed||current||recognition||globalMute()||!output.available||!fresh(getState()))return;
    await output.unlock();
    if(disposed||current||doc.hidden||globalMute()||!fresh(getState()))return;
    playLine({id:'test',playerId:'test',bilingual:{en:'The round table is ready. You can hear the knights speak.',zh:'圆桌已经准备好了。你可以听见骑士们发言。'}},'test');
  }
  function pause(){
    if(!current||current.phase==='paused')return;
    current.phase='paused';current.job.pause();changed();
  }
  function resume(){
    if(!current||current.phase!=='paused')return;
    current.phase=current.backend?'speaking':'loading';current.job.resume();changed();
  }
  function skip(){
    if(!current)return;
    const old=clearCurrent();
    if(old.kind!=='test'){last={msg:old.msg,key:contextKey};completed.add(old.msg.id);}
    acknowledge();changed();pump();
  }
  function canReplayLast(state){
    if(!last||!state?.view||!fresh(state))return false;
    const v=state.view,m=last.msg;
    return audible(v,m,clock()) && last.key===speechKey(v) && v.chat.some(x=>x.id===m.id);
  }
  function replay(){
    const state=getState();
    if(!enabled||!fresh(state)||current||recognition||doc.hidden||globalMute()||!canReplayLast(state)||isMuted(last.msg.playerId))return;
    playLine(last.msg,'replay');
  }
  function setVolume(id,value){
    levels.set(id,Math.max(0,Math.min(1,Number(value)||0)));
    if(current?.msg.playerId===id){
      if(isMuted(id))skip();else current.job.volume(preference(id));
    }
    update();changed();
  }
  function setMuted(id,value){
    if(value)muted.add(id);else muted.delete(id);
    if(value&&current?.msg.playerId===id)skip();
    update();changed();
  }
  function start() {
    const state = getState();
    if (current) { onError?.('ttsFinishFirst'); return false; }
    if (!fresh(state) || recognition || !canDictate(state.view) || doc.hidden) return false;
    const Recognizer = recognitionType();
    if (!Recognizer) { onError('dictUnavailable'); return false; }
    let r;
    try { r = new Recognizer(); } catch { onError('dictUnavailable'); return false; }
    skip();
    recognition = r;
    recognitionKey = speechKey(state.view);
    buffer = '';
    finishing = false;
    r.continuous = false;
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.lang = state.lang === 'zh' ? 'zh-CN' : 'en-AU';
    r.onresult = event => {
      if (r !== recognition) return;
      const latest = getState();
      if (!fresh(latest) || doc.hidden || !canDictate(latest.view) || speechKey(latest.view) !== recognitionKey) {
        stopInput();
        return;
      }
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) buffer += (buffer ? ' ' : '') + event.results[i][0].transcript;
      }
    };
    r.onend = () => {
      if (r !== recognition) return;
      const text = buffer.trim(), key = recognitionKey;
      const v = getState()?.view;
      stopInput(false);
      if (text && v && fresh(getState()) && canDictate(v) && speechKey(v) === key && !doc.hidden) {
        onResult(Array.from(text).slice(0, 500).join(''), v.phaseId, v.voice.epoch);
      } else if (!text) {
        onError('dictNoSpeech');
      }
      changed();
    };
    r.onerror = event => {
      if (r !== recognition) return;
      stopInput(false);
      if (event.error !== 'aborted') onError(event.error === 'not-allowed' || event.error === 'service-not-allowed' ? 'dictDenied' : 'dictError');
      changed();
    };
    try { r.start(); changed(); return true; }
    catch { stopInput(false); onError('dictError'); changed(); return false; }
  }
  function finish() {
    if (!recognition || finishing) return;
    finishing = true;
    try { recognition.stop(); } catch { stopInput(); }
    changed();
  }
  const hidden=()=>{
    if(doc.hidden){
      stopInput(false);
      if(current&&current.phase!=='paused'){pause();hiddenPaused=true;}
    }else{
      update();
      if(hiddenPaused&&current&&fresh(getState())&&!globalMute())resume();
      hiddenPaused=false;
    }
  };
  const offline=()=>{stopInput(false);clearCurrent();queue=[];changed();};
  const speakers=e=>{if(e.detail?.muted)mutePlayback();else update();};
  const activity=e=>{
    humanSpeaking=e.detail?.active===true;
    const v=getState()?.view;
    if(humanSpeaking && v && openConversation(v) && (current?.kind==='live' || queue.length)) mutePlayback();
  };
  win.addEventListener('avalon:humanSpeaking',activity);
  win.addEventListener('offline',offline);
  win.addEventListener('avalon:speakerMute',speakers);
  doc.addEventListener('visibilitychange',hidden);
  return {
    update,start,finish,stopInput,mutePlayback,enable,testAudio,pause,resume,skip,replay,setVolume,setMuted,
    volume:preference,isMuted,
    get status(){return {enabled,globalMuted:globalMute(),busy:preferenceBusy,phase:current?.phase||'idle',id:current?.msg.playerId,
      messageId:current?.msg.id,subtitle:current?.text||'',backend:current?.backend||'',
      canReplay:canReplayLast(getState()),kind:current?.kind,notice};},
    get listening(){return !!recognition;},get stopping(){return finishing;},
    get supportsRead(){return output.availableFor?.(getState()?.lang)??output.available;},
    get supportsDictation(){return !!recognitionType()&&win.isSecureContext!==false;},
    destroy(){
      disposed=true;stopInput(false);clearCurrent();queue=[];clearTimeout(deadline);output.close();
      win.removeEventListener('avalon:humanSpeaking',activity);
      win.removeEventListener('offline',offline);win.removeEventListener('avalon:speakerMute',speakers);
      doc.removeEventListener('visibilitychange',hidden);
    }
  };
}
