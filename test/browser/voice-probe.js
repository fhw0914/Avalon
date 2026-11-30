// Synthetic input and observer for test/browser/voice_ai.py only. This script
// lives outside public/ and is injected by Playwright in each isolated profile.
(() => {
  const peers = new Set();
  const NativePeer = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends NativePeer {
    constructor(...args){super(...args);peers.add(this);}
  };
  const meters=new Map();
  let decoded={};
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
    if(!el.muted && !el.paused)return el.volume;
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
  const mode=__QA_MODE__,frequency=__QA_FREQUENCY__;
  let captureMode='none';
  async function generatedMono(){
    const ctx=audio();await ctx.resume();
    const oscillator=ctx.createOscillator(),level=ctx.createGain(),out=ctx.createMediaStreamDestination();
    out.channelCount=1;out.channelCountMode='explicit';
    oscillator.frequency.value=frequency;level.gain.value=mode==='output-synthetic'?.13:.35;oscillator.connect(level).connect(out);
    oscillator.start();
    const track=out.stream.getAudioTracks()[0],stop=track.stop.bind(track);
    track.stop=()=>{stop();try{oscillator.stop();}catch{}oscillator.disconnect();level.disconnect();};
    trace.push(['generated-mono',track.readyState,out.channelCount]);
    captureMode=mode==='cross-engine'?'generated-mono-input':'generated-mono-fallback';
    return out.stream;
  }
  navigator.mediaDevices.getUserMedia=async constraints=>{
    if(mode==='cross-engine'||mode==='output-synthetic')return generatedMono();
    try{
      const stream=await gum(constraints);
      const track=stream.getAudioTracks()[0], cfg=track?.getSettings();
      trace.push(['native-capture', track?.readyState, cfg?.channelCount, cfg?.sampleRate]);
      captureMode='native-wav';return stream;
    }catch(e){
      trace.push(['capture-error',e.name,e.message]);
      if(mode!=='transport' || !['NotSupportedError','NotFoundError','NotReadableError','OverconstrainedError'].includes(e.name))throw e;
      // The transport suite always exercises actual RTCPeerConnection traffic.
      // A missing OS capture service can be replaced only at the input boundary.
      try{
        const plain=await gum({audio:true,video:false});
        captureMode='native-simple-wav';trace.push(['native-simple-capture']);return plain;
      }catch(simpleError){trace.push(['simple-capture-error',simpleError.name,simpleError.message]);}
      return generatedMono();
    }
  };
  const replace=RTCRtpSender.prototype.replaceTrack;
  RTCRtpSender.prototype.replaceTrack=async function(track){
    try{return await replace.call(this,track);}
    catch(e){trace.push(['replace-error',track?.kind,e.name,e.message]);throw e;}
  };
  async function probe(){
    const ctx=audio();await ctx.resume();
    const inputs=[...document.querySelectorAll('audio[data-voice-audio]')];
    const tones={};decoded={};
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
      const wave=new Float32Array(meter.fft.fftSize);meter.fft.getFloatTimeDomainData(wave);
      decoded[id]=Math.sqrt(wave.reduce((sum,v)=>sum+v*v,0)/wave.length);
      const spectrum=new Float32Array(meter.fft.frequencyBinCount);meter.fft.getFloatFrequencyData(spectrum);
      let peak=0,db=-Infinity;
      for(let i=2;i<spectrum.length;i++)if(spectrum[i]>db){peak=i;db=spectrum[i];}
      tones[id]=Number.isFinite(db)&&db>-62&&decoded[id]>.0003?Math.round(peak*ctx.sampleRate/meter.fft.fftSize):0;
    }
    return tones;
  }
  const headerStats=async()=>{
    let receivers=0,packets=0,energy=null,sendEnabled=0,senders=0,connected=0;
    for(const pc of peers){
      if(pc.connectionState==='closed')continue;
      if(pc.connectionState==='connected')connected++;
      for(const sender of pc.getSenders())if(sender.track?.kind==='audio'){senders++;if(sender.track.enabled)sendEnabled++;}
      const rows=await pc.getStats();
      for(const r of rows.values())if(r.type==='inbound-rtp'&&(r.kind==='audio'||r.mediaType==='audio')&&r.packetsReceived>0){
        receivers++;packets+=r.packetsReceived;if(Number.isFinite(r.totalAudioEnergy))energy=(energy??0)+r.totalAudioEnergy;
      }
    }
    const panel=document.querySelector('.voice-panel'),mic=panel?.querySelector('[data-voice-action="mic"]');
    const active=[...peers].filter(p=>p.connectionState!=='closed');
    const rms=Object.values(decoded);
    return {connected,receivers,packets,rtpReportedEnergy:energy,
      decodedAudible:rms.filter(level=>level>.0003).length,minDecodedRms:rms.length?Math.min(...rms):0,
      sendEnabled,senders,captureMode,
      permission:await navigator.permissions?.query({name:'microphone'}).then(p=>p.state).catch(()=>null),
      mic:mic?.getAttribute('aria-pressed'),canSend:panel?.dataset.canSend,
      directions:active.slice(0,2).flatMap(pc=>pc.getTransceivers().map(t=>[t.direction,t.currentDirection,t.sender.track?.readyState])),
      panelText: panel?.innerText?.slice(0,220), capture:trace.slice(-5)};

  };
  const signalErrors=[];
  const originalFetch=window.fetch;
  window.fetch=async function(...args){
    const response=await originalFetch.apply(this,args);
    if(!response.ok){
      const path=new URL(response.url).pathname.split('/').pop();
      if(['state','voice','action'].includes(path)){
        const err=await response.clone().json().catch(()=>({}));
        signalErrors.push([path,response.status,err?.error||'other']);
      }
    }
    return response;
  };
  if(typeof WebSocket==='function'){
    const Raw=WebSocket;
    window.WebSocket=class extends Raw {
      constructor(...args){super(...args);this.addEventListener('message',e=>{
        try { const x=JSON.parse(e.data);if(x?.error)signalErrors.push(['socket',x.error]); }catch{}
      });}
    };
  }
  async function lifecycle() {
    const st=await headerStats(),panel=document.querySelector('.voice-panel');
    return {roomPhase:document.querySelector('.rt-shell')?.dataset.roomPhase,
      panel:panel?{...panel.dataset}:null,permission:st.permission,mic:st.mic,capture:st.capture,
      activePeers:[...peers].filter(pc=>pc.signalingState!=='closed').map(pc=>{
        const dirs=desc=>desc?.sdp.match(/^a=(?:recvonly|sendonly|sendrecv|inactive)$/gm);
        return {signaling:pc.signalingState,ice:pc.iceConnectionState,connection:pc.connectionState,
          local:dirs(pc.localDescription),remote:dirs(pc.remoteDescription),
          transceivers:pc.getTransceivers().map(t=>[t.direction,t.currentDirection,t.sender.track?.readyState])};
      }),recentErrors:signalErrors.slice(-10)};
  }
  async function mediaPaths() {
    // Inspect native reports after a rendered-output failure, without storing
    // addresses, SDP, room credentials or any audio content.
    const items={};
    for(const el of document.querySelectorAll('audio[data-voice-audio]')) {
      const id=el.srcObject?.getAudioTracks()[0]?.id;
      const pc=[...peers].find(p=>p.signalingState!=='closed'&&p.getReceivers().some(r=>r.track?.id===id));
      if(!pc){items[el.dataset.voiceAudio]={state:'no matching connection'};continue;}
      const stats=await pc.getStats();const rows=[...stats.values()];
      const find=t=>rows.find(r=>r.type===t);
      const pair=stats.get(find('transport')?.selectedCandidatePairId)||
        rows.find(r=>r.type==='candidate-pair' && r.state==='succeeded' && (r.nominated||r.selected));
      const into=find('inbound-rtp'),out=find('outbound-rtp');
      const candidates=side=>[...new Set(rows.filter(r=>r.type===side+'-candidate').map(r=>r.candidateType))];
      items[el.dataset.voiceAudio]={ice:pc.iceConnectionState,signaling:pc.signalingState,
        connection:pc.connectionState,dirs:pc.getTransceivers().map(t=>t.currentDirection),
        sent:out?.packetsSent??0,received:into?.packetsReceived??0,samples:into?.totalSamplesReceived??null,
        codec:stats.get(into?.codecId)?.mimeType??null,
        selected:pair?[stats.get(pair.localCandidateId)?.candidateType,stats.get(pair.remoteCandidateId)?.candidateType]:[],
        localTypes:candidates('local'),remoteTypes:candidates('remote'),route:el.dataset.outputRoute,
        muted:el.muted,paused:el.paused,ready:el.readyState};
    }
    return items;
  }
  async function suspendReceiverContexts() {
    const contexts=new Set();
    for(const el of document.querySelectorAll('audio[data-voice-audio]')) {
      for(const source of sources.get(el.srcObject)||[]) {
        if(source.context.state==='running')contexts.add(source.context);
      }
    }
    await Promise.all([...contexts].map(ctx=>ctx.suspend()));
    return [...contexts].map(ctx=>ctx.state);
  }
  function playbackRoute(id){
    const el=document.querySelector('audio[data-voice-audio="'+id+'"]');
    const states=(sources.get(el?.srcObject)||[]).filter(node=>node.context!==context).map(node=>node.context.state);
    return {route:el?.dataset.outputRoute??null,states};
  }
  window.__qaAudio={probe,stats:headerStats,gainFor,suspendReceiverContexts,playbackRoute,mediaPaths,lifecycle};
})();
