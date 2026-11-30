import test from 'node:test';
import assert from 'node:assert/strict';
import {VoiceRoom} from '../public/voice.js';

function room() {
  const view={players:[],voice:{epoch:'public',channel:'public',canSend:true,canReceive:true}};
  const requests=[];
  const session=Object.assign(Object.create(VoiceRoom.prototype),{
    view,me:'local',policy:view.voice,epoch:'public',joined:true,lastSync:Date.now(),
    context:{},generation:0,cursor:0,needJoin:false,outbox:[],signalRetries:[],peers:new Map(),
    micIntent:true,input:{},sendTrack:{enabled:true},audioContext:{state:'running'},
    localGraph:{level:0},localSpeechAt:0,lastSpeechReport:0,level:graph=>graph.level,
    panel:{closest:()=>null},meter:{},detail:{open:false},
    publishSpeaking(){},paintTime(){},paint(){},schedule(){},watchClock(){},
    post:async body=>{requests.push(body);return {};},
  });
  return {session,requests};
}

test('only live local mic activity may ride an existing poll and at most once per minute',async()=>{
  const {session:s,requests}=room();
  s.peers.set('remote',{graph:{level:.5}});
  s.heartbeat();await s.sync();
  assert.equal(requests[0].speaking,undefined,'hearing other people cannot extend our activity');
  s.localGraph.level=.3;
  for(const [key,value] of [['testing',true],['micIntent',false],['policy',{...s.policy,canSend:false}],
    ['audioContext',{state:'interrupted'}],['sendTrack',{enabled:false}]]){
    const before=s[key];s[key]=value;
    s.heartbeat();await s.sync();
    assert.equal(requests.at(-1).speaking,undefined,key);
    s[key]=before;
  }
  const polls=requests.length;
  s.heartbeat();
  assert.equal(requests.length,polls,'speech itself sends no request');
  await s.sync();
  assert.equal(requests.at(-1).speaking,true);
  s.heartbeat();await s.sync();
  assert.equal(requests.at(-1).speaking,undefined,'a second poll is throttled');
  s.lastSpeechReport-=60_000;s.localSpeechAt-=20_000;
  await s.sync();
  assert.equal(requests.at(-1).speaking,undefined,'old samples expire');
  s.heartbeat();
  s.input=null;s.stopInput();
  assert.equal(s.localSpeechAt,0,'muting or changing phase discards the previous sample');
});

test('a roster update closes removed or automated peers immediately and fences an older signaling response',()=>{
  const {session:s}=room();
  const closed=[];
  for(const id of ['left','revoked','bot','taken','ok']){
    s.view.players.push({id});
    s.peers.set(id,{pc:{close:()=>closed.push(id)}});
  }
  s.inFlight={generation:0,removedPeers:new Set()};
  const host={};s.panel.parentNode=host;
  s.update(host,{...s.view,players:[{id:'revoked',accessRevoked:true},{id:'bot',isBot:true},
    {id:'taken',botControlled:true},{id:'ok'}]},s.context);
  assert.deepEqual(closed,['left','revoked','bot','taken']);
  assert.deepEqual([...s.peers.keys()],['ok']);
  assert.deepEqual([...s.inFlight.removedPeers],closed);
});
