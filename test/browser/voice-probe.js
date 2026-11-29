// Synthetic input and observer for test/browser/voice_ai.py only. This script
// lives outside public/ and is injected by Playwright in each isolated profile.
(() => {
  const peers = new Set();
  const NativePeer = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends NativePeer {
    constructor(...args){super(...args);peers.add(this);}
  };
  const meters=new Map();
  // Inspect the actual WebAudio graph that a listener uses for playback.
  const edges=new WeakMap(),sources=new WeakMap();
  const makeSource=AudioContext.prototype.createMediaStreamSource;
  AudioContext.prototype.createMediaStreamSource=function(stream){
    const node=makeSource.call(this,stream), current=sources.get(stream)||[];
    current.push(node);sources.set(stream,current);return node;
  };
  const connect=AudioNode.prototype.connect;
  AudioNode.prototype.connect=function(next,...args){
    const targets=edges.get(this)||[];targets.push(next);edges.set(this,targets);
    return connect.call(this,next,...args);
  };
  function gainFor(id) {
    const el=document.querySelector('audio[data-voice-audio="'+id+'"]');
    if(!el?.srcObject)return null;
    for(const source of sources.get(el.srcObject)||[])for(const meter of edges.get(source)||[]){
      for(const gain of edges.get(meter)||[]){
        if(gain instanceof GainNode && edges.get(gain)?.some(target=>target instanceof AudioDestinationNode))return gain.gain.value;
      }
    }
    return el.muted?0:el.volume;
  }
  let context;
  const audio=()=>context??=new AudioContext();
  const trace=[];
  const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia=async constraints=>{
    try{
      const stream=await gum(constraints);
      const track=stream.getAudioTracks()[0], cfg=track?.getSettings();
      trace.push(['capture', track?.readyState, cfg?.channelCount, cfg?.sampleRate]);
      return stream;
    }catch(e){trace.push(['capture-error',e.name,e.message]);throw e;}
  };
  const replace=RTCRtpSender.prototype.replaceTrack;
  RTCRtpSender.prototype.replaceTrack=async function(track){
    try{return await replace.call(this,track);}
    catch(e){trace.push(['replace-error',track?.kind,e.name,e.message]);throw e;}
  };
  async function probe(){
    const ctx=audio();await ctx.resume();
    const inputs=[...document.querySelectorAll('audio[data-voice-audio]')];
    const tones={};
    for(const el of inputs){
      const id=el.dataset.voiceAudio;
      if(!el.srcObject?.getAudioTracks().length)continue;
      let meter=meters.get(id);
      if(meter?.stream!==el.srcObject){
        if(meter)meter.source.disconnect();
        const source=ctx.createMediaStreamSource(el.srcObject),fft=ctx.createAnalyser();
        fft.fftSize=2048;fft.smoothingTimeConstant=0;
        source.connect(fft);meter={stream:el.srcObject,source,fft};meters.set(id,meter);
      }
      const spectrum=new Float32Array(meter.fft.frequencyBinCount);meter.fft.getFloatFrequencyData(spectrum);
      let peak=0,db=-Infinity;
      for(let i=2;i<spectrum.length;i++)if(spectrum[i]>db){peak=i;db=spectrum[i];}
      tones[id]=Number.isFinite(db)&&db>-62?Math.round(peak*ctx.sampleRate/meter.fft.fftSize):0;
    }
    return tones;
  }
  const headerStats=async()=>{
    let receivers=0,packets=0,energy=0,sendEnabled=0,senders=0,connected=0;
    for(const pc of peers){
      if(pc.connectionState==='closed')continue;
      if(pc.connectionState==='connected')connected++;
      for(const sender of pc.getSenders())if(sender.track?.kind==='audio'){senders++;if(sender.track.enabled)sendEnabled++;}
      const rows=await pc.getStats();
      for(const r of rows.values())if(r.type==='inbound-rtp'&&(r.kind==='audio'||r.mediaType==='audio')&&r.packetsReceived>0){
        receivers++;packets+=r.packetsReceived;energy+=r.totalAudioEnergy||0;
      }
    }
    const panel=document.querySelector('.voice-panel'),mic=panel?.querySelector('[data-voice-action="mic"]');
    const active=[...peers].filter(p=>p.connectionState!=='closed');
    return {connected,receivers,packets,energy,sendEnabled,senders,
      permission:(await navigator.permissions.query({name:'microphone'})).state,
      mic:mic?.getAttribute('aria-pressed'),canSend:panel?.dataset.canSend,
      directions:active.slice(0,2).flatMap(pc=>pc.getTransceivers().map(t=>[t.direction,t.currentDirection,t.sender.track?.readyState])),
      panelText: panel?.innerText?.slice(0,220), capture:trace.slice(-5)};

  };
  window.__qaAudio={probe,stats:headerStats,gainFor};
})();
