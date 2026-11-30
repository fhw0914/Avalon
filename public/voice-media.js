// The analyser taps the remote MediaStream independently. Exactly one path is
// audible: the native inline media element, or a running Web Audio output gain.
export function preferMixedOutput(mode, remoteSources, stalled) {
  return mode === 'mixed' || mode !== 'native' && (remoteSources > 1 || stalled);
}

export function routeRemoteAudio(peer, volume, context, preferMix = false) {
  const audio = peer.audio;
  if (!audio) return;
  const gain = peer.graph?.gain;
  if (gain) gain.gain.value = 0;
  let route = 'muted';
  if (volume > 0) {
    let adjustable = volume === 1;
    try { audio.volume = volume; adjustable = volume === 1 || Math.abs(audio.volume - volume) < .01; } catch { /* OS controls volume */ }
    const native = !peer.nativeBlocked && adjustable;
    const canMix = context?.state === 'running' && !!peer.graph;
    if (native && !(preferMix && canMix)) {
      audio.muted = false;
      route = 'native';
    } else if (canMix) {
      audio.muted = true;
      try {
        if (!peer.graph.gain) {
          const output = context.createGain();
          output.gain.value = 0;
          peer.graph.analyser.connect(output);
          output.connect(context.destination);
          peer.graph.gain = output;
        }
        peer.graph.gain.gain.value = volume;
        route = 'webaudio';
      } catch { route = native ? 'native' : 'blocked'; }
    } else { route = 'blocked'; }
  }
  audio.muted = route !== 'native';
  audio.dataset.outputVolume = String(volume);
  audio.dataset.outputRoute = route;
  peer.route = route;
  return route;
}

// Emit the portable candidate fields that the room accepts, including end of
// gathering. Additional browser fields, candidate addresses and SDP are never
// copied into the diagnostic panel.
export function candidateMessage(candidate, mid, sdp = '') {
  let value = candidate;
  try { value = candidate?.toJSON?.() || candidate; } catch { /* older WebKit */ }
  const data = {candidate:value?.candidate || '', sdpMid:value?.sdpMid ?? mid ?? '0', sdpMLineIndex:value?.sdpMLineIndex ?? 0};
  const fragment = value?.usernameFragment || /(?:^|\s)ufrag\s+(\S+)/i.exec(data.candidate)?.[1] || /^a=ice-ufrag:([^\s]+)/m.exec(sdp)?.[1];
  if (fragment) data.usernameFragment = fragment;
  return data;
}
export function matchesIceDescription(candidate, description) {
  if (!description) return false;
  const fragment = candidate.usernameFragment || /(?:^|\s)ufrag\s+(\S+)/i.exec(candidate.candidate)?.[1];
  if (!fragment) return true;
  return [...description.sdp.matchAll(/^a=ice-ufrag:([^\s]+)/gm)].some(match => match[1] === fragment);
}

export function audioStats(report) {
  const byId = new Map();
  report.forEach(item => byId.set(item.id, item));
  const values = [...byId.values()];
  const rtp = type => values.filter(s => s.type === type && (s.kind || s.mediaType || 'audio') === 'audio' && !s.isRemote);
  const incoming = rtp('inbound-rtp'), outgoing = rtp('outbound-rtp');
  const total = (rows,key) => rows.some(r => Number.isFinite(r[key])) ? rows.reduce((s,r) => s + (r[key] || 0),0) : null;
  const codecs = rows => [...new Set(rows.map(r => byId.get(r.codecId)?.mimeType).filter(Boolean))].join(', ');
  const transport = values.find(s => s.type === 'transport' && s.selectedCandidatePairId);
  const pair = byId.get(transport?.selectedCandidatePairId) || values.find(s => s.type === 'candidate-pair' && s.state === 'succeeded' && (s.nominated || s.selected));
  const local = byId.get(pair?.localCandidateId), remote = byId.get(pair?.remoteCandidateId);
  return {sent:total(outgoing,'packetsSent'),received:total(incoming,'packetsReceived'),samples:total(incoming,'totalSamplesReceived') ?? total(incoming,'jitterBufferEmittedCount'),
    energy:total(incoming,'totalAudioEnergy'),lost:total(incoming,'packetsLost'),codecIn:codecs(incoming),codecOut:codecs(outgoing),
    localType:local?.candidateType,remoteType:remote?.candidateType,protocol:local?.protocol, rttMs:Number.isFinite(pair?.currentRoundTripTime)?Math.round(pair.currentRoundTripTime*1000):null};
}

export function hasRelay(servers) {
  return servers.some(server => [server.urls].flat().some(url => /^turns?:/i.test(url)));
}
export function directIceServers(servers) {
  return servers.map(server => ({urls:[server.urls].flat().filter(url => /^stuns?:/i.test(url))})).filter(server => server.urls.length);
}

// A short local WAV lets the speaker check exercise the same native player as
// calls, including when the device has suspended Web Audio.
export function speakerCheckSound() {
  const rate=12000, noteSamples=2160, notes=[392,493.88,587.33];
  const wav=new ArrayBuffer(44+notes.length*noteSamples*2), data=new DataView(wav);
  const text=(offset,s)=>{for(let i=0;i<s.length;i++)data.setUint8(offset+i,s.charCodeAt(i));};
  text(0,'RIFF');data.setUint32(4,wav.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');
  data.setUint32(16,16,true);data.setUint16(20,1,true);data.setUint16(22,1,true);
  data.setUint32(24,rate,true);data.setUint32(28,rate*2,true);data.setUint16(32,2,true);
  data.setUint16(34,16,true);text(36,'data');data.setUint32(40,wav.byteLength-44,true);
  for(const [index,hz] of notes.entries()){
    for(let n=0;n<noteSamples;n++){
      const time=n/rate, envelope=Math.min(1,time/.008)*Math.exp(-23*time)*Math.min(1,(noteSamples-1-n)/80);
      const sample=Math.round(3400*envelope*Math.sin(2*Math.PI*hz*time));
      data.setInt16(44+2*(index*noteSamples+n),sample,true);
    }
  }
  return wav;
}

export function pendingOfferForRetry(pc) {
  const offer=pc.localDescription;
  return pc.signalingState==='have-local-offer' && offer?.type==='offer' ? offer.sdp : null;
}

// A signal POST is atomic. Retry separately by recipient first, then by
// description vs candidate group. Never loop on a group already isolated.
export function splitRejectedSignals(batch) {
  const partition=key=>{
    const groups=new Map();
    for(const signal of batch){const k=key(signal);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(signal);}
    return [...groups.values()];
  };
  const peers=partition(s=>s.to);
  if(peers.length>1)return peers;
  const types=partition(s=>s.kind==='ice'?'ice':'sdp');
  return types.length>1?types:[];
}
