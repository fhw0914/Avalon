// Synthetic input and observer for test/browser/voice_ai.py only. This script
// lives outside public/ and is injected by Playwright in each isolated profile.
(() => {
  const peers = new Set();
  const NativePeer = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends NativePeer {
    constructor(...args){super(...args);peers.add(this);}
  };
  const frequency=__QA_FREQUENCY__;
  const deny=__QA_DENIED__;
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
  const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia=async constraints=>{
    if(deny)throw new DOMException('Microphone permission denied by test profile.','NotAllowedError');
    // Exercise the browser capture API and permission system first, then use a
    // known audio signal so the receiving client can identify the remote seat.
    const captured=await gum(constraints);
    const ctx=audio();
    await ctx.resume();
    const source=ctx.createOscillator(),level=ctx.createGain(),out=ctx.createMediaStreamDestination();
    source.frequency.value=frequency;level.gain.value=0.28;
    source.connect(level).connect(out);source.start();
    const track=out.stream.getAudioTracks()[0];
    const stop=track.stop.bind(track);
    track.stop=()=>{stop();source.stop();captured.getTracks().forEach(t=>t.stop());};
    return out.stream;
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
    return {connected,receivers,packets,energy,sendEnabled,senders};
  };
  window.__qaAudio={probe,stats:headerStats,gainFor};
})();
