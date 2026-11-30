import test from 'node:test';
import assert from 'node:assert/strict';
import {audioStats,candidateMessage,directIceServers,hasRelay,matchesIceDescription,pendingOfferForRetry,splitRejectedSignals,routeRemoteAudio,speakerCheckSound} from '../public/voice-media.js';

function output() {
  const audio={dataset:{},muted:true,volume:1};
  const graph={analyser:{connect(){}},gain:null};
  const ctx={state:'running',destination:{},createGain:()=>({gain:{value:0},connect(){}})};
  return {peer:{audio,graph,nativeBlocked:false},ctx};
}

test('native playback remains audible even if a remote analyser exists and the audio context has been interrupted',()=>{
  const {peer,ctx}=output();
  for(const state of ['suspended','interrupted']){
    ctx.state=state;
    assert.equal(routeRemoteAudio(peer,1,ctx),'native');assert.equal(peer.audio.muted,false);assert.equal(peer.graph.gain,null);
    assert.equal(routeRemoteAudio(peer,.4,ctx),'native');assert.equal(peer.audio.volume,.4);
  }
});
test('blocked native play uses one running fallback, and revocation mutes every output',()=>{
  const {peer,ctx}=output();peer.nativeBlocked=true;
  assert.equal(routeRemoteAudio(peer,.4,ctx),'webaudio');assert.equal(peer.audio.muted,true);assert.equal(peer.graph.gain.gain.value,.4);
  ctx.state='suspended';assert.equal(routeRemoteAudio(peer,1,ctx),'blocked');assert.equal(peer.audio.muted,true);assert.equal(peer.graph.gain.gain.value,0);
  peer.nativeBlocked=false;assert.equal(routeRemoteAudio(peer,1,ctx),'native');assert.equal(peer.graph.gain.gain.value,0);
  assert.equal(routeRemoteAudio(peer,0,ctx),'muted');assert.equal(peer.audio.muted,true);assert.equal(peer.graph.gain.gain.value,0);
});
test('when native platform volume is read-only, fractional gain uses a running graph or reports blocked',()=>{
  const {peer,ctx}=output();Object.defineProperty(peer.audio,'volume',{get:()=>.8,set(){}});
  assert.equal(routeRemoteAudio(peer,.35,ctx),'webaudio');assert.equal(peer.graph.gain.gain.value,.35);
  ctx.state='interrupted';assert.equal(routeRemoteAudio(peer,.35,ctx),'blocked');assert.equal(peer.graph.gain.gain.value,0);
  assert.equal(routeRemoteAudio(peer,1,ctx),'native');
});
test('ICE candidates interoperate without toJSON and stay in the correct restart generation',()=>{
  const old={sdp:'v=0\r\na=ice-ufrag:first\r\n'},next={sdp:'v=0\r\na=ice-ufrag:second\r\n'};
  const emitted=candidateMessage({candidate:'candidate:1 1 UDP 1 192.0.2.5 6500 typ host ufrag second',sdpMid:'audio',networkCost:10},'audio');
  assert.deepEqual(Object.keys(emitted).sort(),['candidate','sdpMLineIndex','sdpMid','usernameFragment'].sort());
  assert.equal(matchesIceDescription(emitted,old),false);assert.equal(matchesIceDescription(emitted,next),true);
  assert.equal(matchesIceDescription(emitted,null),false);
  assert.deepEqual(candidateMessage(null,'audio',next.sdp),{candidate:'',sdpMid:'audio',sdpMLineIndex:0,usernameFragment:'second'});
});
test('on-device aggregate diagnostics contain codec, candidate types, decoding samples and packet counts only',()=>{
  const data=[{id:'t',type:'transport',selectedCandidatePairId:'p'},{id:'p',type:'candidate-pair',localCandidateId:'l',remoteCandidateId:'r',currentRoundTripTime:.018},
    {id:'l',candidateType:'relay',protocol:'udp',address:'192.0.2.15'},{id:'r',candidateType:'srflx',address:'198.51.100.42'},
    {id:'c',type:'codec',mimeType:'audio/opus'},{id:'i',type:'inbound-rtp',kind:'audio',codecId:'c',packetsReceived:90,totalSamplesReceived:41120,totalAudioEnergy:9},
    {id:'o',type:'outbound-rtp',mediaType:'audio',codecId:'c',packetsSent:86},{id:'video',type:'inbound-rtp',kind:'video',packetsReceived:1100}];
  const s=audioStats(data);assert.equal(s.received,90);assert.equal(s.sent,86);assert.equal(s.samples,41120);assert.equal(s.localType,'relay');assert.equal(s.codecIn,'audio/opus');assert.equal(s.rttMs,18);
  assert.doesNotMatch(JSON.stringify(s),/192\.0|198\.51/);assert.equal(audioStats([]).samples,null);
});
test('revoking relay strips all TURN URLs and credentials but retains the direct STUN routes',()=>{
  const servers=[{urls:['stun:example.test','turn:example.test'],username:'secret'},{urls:'turns:other.test',credential:'secret'}];
  assert.equal(hasRelay(servers),true);assert.deepEqual(directIceServers(servers),[{urls:['stun:example.test']}]);assert.equal(hasRelay(directIceServers(servers)),false);
});

test('speaker check provides a local mono PCM WAV for native output without an AudioContext',()=>{
  const wave=speakerCheckSound(),view=new DataView(wave),bytes=Buffer.from(wave);
  assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WAVE');
  assert.equal(view.getUint16(22,true),1);assert.equal(view.getUint32(24,true),12000);
  const frames=(wave.byteLength-44)/2;assert.equal(frames/12000,.54);
  for(let note=0;note<3;note++){
    let energy=0;
    for(let n=0;n<frames/3;n++)energy+=view.getInt16(44+2*(note*frames/3+n),true)**2;
    assert.ok(energy>10000000);
  }
});

test('explicit compatibility mix uses one shared destination and returns to native output when interrupted',()=>{
  const {peer,ctx}=output();
  assert.equal(routeRemoteAudio(peer,.8,ctx,'mixed'),'webaudio');
  assert.equal(peer.audio.muted,true);assert.equal(peer.graph.gain.gain.value,.8);
  ctx.state='interrupted';
  assert.equal(routeRemoteAudio(peer,.8,ctx,'mixed'),'native');
  assert.equal(peer.audio.muted,false);assert.equal(peer.graph.gain.gain.value,0);
  ctx.state='running';
  assert.equal(routeRemoteAudio(peer,0,ctx,'mixed'),'muted');assert.equal(peer.graph.gain.gain.value,0);
});

test('one apparently healthy native remote player still uses an unlocked mixer until the user selects native output',()=>{
  const {peer,ctx}=output();
  Object.assign(peer.audio,{paused:false,readyState:3});
  assert.equal(routeRemoteAudio(peer,.7,ctx),'webaudio');
  assert.equal(peer.audio.muted,true);assert.equal(peer.graph.gain.gain.value,.7);
  assert.equal(routeRemoteAudio(peer,.7,ctx,'native'),'native');
  assert.equal(peer.audio.muted,false);assert.equal(peer.graph.gain.gain.value,0);
  peer.graph=null;
  assert.equal(routeRemoteAudio(peer,.7,ctx),'native');
});

test('an unanswered offer may be retransmitted with its gathered ICE, only while it is locally outstanding',()=>{
  const pc={signalingState:'have-local-offer',localDescription:{type:'offer',sdp:'m=audio 9 RTP/AVP 0\r\na=candidate:recent'}};
  assert.equal(pendingOfferForRetry(pc),pc.localDescription.sdp);
  pc.signalingState='stable';assert.equal(pendingOfferForRetry(pc),null);
  pc.signalingState='have-local-offer';pc.localDescription={type:'answer',sdp:'other'};assert.equal(pendingOfferForRetry(pc),null);
});
test('isolating a rejected batch keeps unrelated offers, and a single rejected group has no automatic replay',()=>{
  const a={to:'a',kind:'offer'},b={to:'b',kind:'answer'},i={to:'a',kind:'ice'},j={to:'a',kind:'ice'};
  assert.deepEqual(splitRejectedSignals([a,i,b,j]),[[a,i,j],[b]]);
  assert.deepEqual(splitRejectedSignals([a,i,j]),[[a],[i,j]]);
  assert.deepEqual(splitRejectedSignals([i,j]),[]);assert.deepEqual(splitRejectedSignals([b]),[]);
});
