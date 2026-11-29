// Synthesis runs on the listening device. Remote platform voices are excluded
// because a private assassination line must stay with its authorized listeners.
function safeVoices(synth,language){
  let voices;
  try{voices=synth?.getVoices?.()||[];}catch{return [];}
  return voices.filter(v=>{
    if(v.localService!==true)return false;
    if(language==='en')return /^en(?:[-_]|$)/i.test(v.lang);
    return /^(?:cmn|zh(?:[-_](?:cmn|hans|cn|sg|tw|hant)|$))/i.test(v.lang)&&
      !/(?:[-_](?:hk|mo)|yue|cantonese|粤|粵)/i.test(v.lang+' '+v.name);
  });
}

export function createSpeechOutput(win, renderOffline=async(...args)=>(await import('./local-tts.js')).synthesizeSpeech(...args)) {
  let ctx=null,closed=false;
  const synth=win.speechSynthesis;
  function resumeContext(){
    if(!ctx||ctx.state==='running')return Promise.resolve();
    let timeout;
    return Promise.race([Promise.resolve(ctx.resume()).catch(()=>{}),
      new Promise(resolve=>{timeout=setTimeout(resolve,2300);})]).finally(()=>clearTimeout(timeout));
  }
  function unlock(){
    const Audio=win.AudioContext||win.webkitAudioContext;
    if(Audio&&!ctx){try{ctx=new Audio();}catch{/* platform speech may still be available */}}
    try{synth?.getVoices?.();}catch{}
    return resumeContext();
  }
  function play(spec, events){
    let backend='',stopped=false,paused=false,utterance=null,source=null,gain=null,buffer=null;
    let offset=0,started=0,onset=null,volume=spec.volume,spoken=false,boundary=0;
    const rate=spec.rate??1, pitch=spec.pitch??1;
    function cleanupNative(){
      clearTimeout(onset);
      if(!utterance)return;
      utterance.onstart=utterance.onend=utterance.onerror=utterance.onboundary=null;
      utterance=null;
      try{synth.cancel();}catch{}
    }
    function cleanupAudio(){
      if(source){source.onended=null;try{source.stop();}catch{}source.disconnect();source=null;}
      if(gain){gain.disconnect();gain=null;}
    }
    function complete(){
      if(stopped)return;
      stopped=true;clearTimeout(onset);cleanupAudio();events.end();
    }
    function failure(){
      if(stopped)return;
      stopped=true;cleanupNative();cleanupAudio();events.fail();
    }
    function startBuffer(){
      if(stopped||paused||!buffer)return;
      if(offset>=buffer.duration){complete();return;}
      source=ctx.createBufferSource();gain=ctx.createGain();gain.gain.value=volume;
      source.buffer=buffer;source.connect(gain);gain.connect(ctx.destination);
      source.onended=complete;started=ctx.currentTime;source.start(0,offset);
      spoken=true;events.start('local');
    }
    async function offline(){
      if(stopped||backend==='local')return;
      cleanupNative();backend='local';
      if(!ctx||ctx.state==='closed'){failure();return;}
      try{
        const bytes=await renderOffline(spec.text,spec.lang,{voiceIndex:spec.voiceIndex,rate,pitch});
        if(stopped||closed)return;
        buffer=await ctx.decodeAudioData(bytes);
        if(stopped||closed)return;
        if(ctx.state!=='running')await resumeContext();
        if(stopped||closed||ctx.state!=='running')return failure();
        startBuffer();
      }catch{failure();}
    }
    function startNative(chosen){
      backend='native';
      const startAt=boundary;
      const u=utterance=new win.SpeechSynthesisUtterance(spec.text.slice(startAt));
      u.voice=chosen;u.lang=chosen.lang;u.rate=rate;u.pitch=pitch;u.volume=volume;
      u.onboundary=e=>{if(e.name==='word'&&Number.isInteger(e.charIndex))boundary=startAt+e.charIndex;};
      u.onstart=()=>{if(!stopped&&u===utterance){clearTimeout(onset);spoken=true;if(paused)synth.pause();events.start('native');}};
      u.onend=()=>{if(stopped||u!==utterance)return;utterance=null;if(spoken)complete();else offline();};
      u.onerror=()=>{if(!stopped&&u===utterance)offline();};
      // A voice can remain enumerated after its OS package is uninstalled.
      onset=setTimeout(()=>{if(!stopped&&!spoken&&!paused)offline();},3500);
      try{synth.speak(u);}catch{offline();}
    }
    function begin(){
      if(paused||stopped||closed)return;
      const voices=safeVoices(synth,spec.lang);
      if(voices.length&&win.SpeechSynthesisUtterance)startNative(voices[spec.voiceIndex%voices.length]);
      else offline();
    }
    const job={
      stop(){if(stopped)return;stopped=true;cleanupNative();cleanupAudio();},
      pause(){if(stopped||paused)return;paused=true;
        if(source){offset+=ctx.currentTime-started;cleanupAudio();}
        if(utterance)synth.pause?.();},
      resume(){if(stopped||!paused)return;paused=false;
        if(!backend)begin();
        else if(backend==='local'){if(buffer)startBuffer();}
        else if(utterance){synth.resume?.();}},
      volume(value){volume=value;if(gain)gain.gain.value=volume;
        if(utterance&&utterance.volume!==value){
          // Browser engines consume volume at utterance start. Resume at the
          // latest word boundary with the new gain instead of ignoring it.
          const voice=utterance.voice;cleanupNative();spoken=false;startNative(voice);
        }},
    };
    queueMicrotask(()=>{if(!closed&&!stopped)begin();});
    return job;
  }
  function availableFor(lang){
    if(win.SpeechSynthesisUtterance&&safeVoices(synth,lang==='en'?'en':'zh').length)return true;
    return !!((win.AudioContext||win.webkitAudioContext)&&win.Worker&&win.WebAssembly);
  }
  return {unlock,play,availableFor,get available(){return !!(win.AudioContext||win.webkitAudioContext||(synth&&win.SpeechSynthesisUtterance));},
    close(){closed=true;ctx?.close?.().catch(()=>{});}};
}
