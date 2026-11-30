"""Send distinct audio both ways with relay-only ICE over an ephemeral coturn instance."""
import asyncio
import json
import sys
import tempfile
from playwright.async_api import async_playwright
from speaker_output import SpeakerMonitor,expect_playback
from voice_ai import NativeDevices, room, join_voice, tones_match, release_test_room

# Force the transport in the test clients. The application still obtains its signed
# relay credentials through the authenticated room signaling protocol.
FORCE_RELAY = """() => {
  const Original=window.RTCPeerConnection;
  const all=[];
  window.RTCPeerConnection=class extends Original{
    constructor(config){super({...config,iceTransportPolicy:'relay'});all.push(this);}
  };
  window.selectedRelay=async()=>{
    const paths=[];
    for(const peer of all){
      if(peer.connectionState!=='connected')continue;
      const stats=await peer.getStats();
      for(const record of stats.values()){
        if(record.type!=='transport'||!record.selectedCandidatePairId)continue;
        const pair=stats.get(record.selectedCandidatePairId);
        paths.push([stats.get(pair.localCandidateId).candidateType,
          stats.get(pair.remoteCandidateId).candidateType,pair.bytesSent,pair.bytesReceived]);
      }
    }
    return paths;
  };
}"""

async def run(url):
    async with async_playwright() as pw:
        with tempfile.TemporaryDirectory() as fixtures:
            monitors=[SpeakerMonitor(0),SpeakerMonitor(1)]
            await asyncio.gather(*(m.start() for m in monitors))
            devices=NativeDevices(pw.chromium,fixtures,native_only=True,output_sinks=[m.sink for m in monitors])
            try:
                clients=await room(devices,url,5,2,voiceEnabled=True)
                await asyncio.gather(*(p.page.evaluate(FORCE_RELAY) for p in clients))
                await asyncio.gather(*(join_voice(p) for p in clients))
                await tones_match(clients,[p.pid for p in clients],timeout=85)
                await expect_playback(monitors,{0,1},'forced TURN: both final device outputs',seconds=60)
                evidence=await asyncio.gather(*(p.page.evaluate('selectedRelay()') for p in clients))
                assert all(paths and all(path[0:2]==['relay','relay'] and min(path[2:])>0 for path in paths)
                           for paths in evidence),evidence
                print('PASS two independent audio clients, both peer tones decoded via TURN; selected ICE paths:',json.dumps(evidence),flush=True)
                await release_test_room(clients)
            finally:
                await devices.close()
                await asyncio.gather(*(m.close() for m in monitors))

if __name__=='__main__':
    asyncio.run(run(sys.argv[1]))
