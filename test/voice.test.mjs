import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { handleApi } from '../server/api.mjs';
import { openLocalDatabase } from '../server/local.mjs';
import { voiceIceServers } from '../server/voice.mjs';
import { endVoiceTurn, eligibleVoicePeer, validateVoiceSettings, VOICE_DEFAULTS, voiceView } from '../server/voice-rules.mjs';

function lab(t) {
  const db = openLocalDatabase(':memory:');
  t.after(()=>db.close());
  const env = {DB:db};
  async function send(url,body,token) {
    const headers={'Content-Type':'application/json'};
    if(token) headers.Authorization='Bearer '+token;
    const resp=await handleApi(new Request('https://example.test/api/rooms'+url,{
      method:body ? 'POST' : 'GET',headers,body:body ? JSON.stringify(body) : undefined
    }),env);
    return {status:resp.status,...await resp.json()};
  }
  async function room(n) {
    const host = await send('',{name:'Host',settings:{capacity:n}});
    assert.equal(host.status,201);
    const other=await Promise.all(Array.from({length:n-1},(_,i)=>send('/'+host.code+'/join',{name:'P'+i})));
    return [host,...other].map(seat => ({...seat,client:crypto.randomUUID()}));
  }
  async function stage(seats,phase,transform = ()=>{}) {
    const code=seats[0].code;
    const snapshot=await db.prepare('SELECT payload FROM avalon_rooms WHERE code=?').bind(code).first();
    const state=JSON.parse(snapshot.payload);
    Object.assign(state.room,{phase,phaseSince:Date.now(),phaseId:crypto.randomUUID()});
    transform(state.room);
    await db.prepare('UPDATE avalon_rooms SET payload=?,revision=revision+1 WHERE code=?')
      .bind(JSON.stringify(state),code).run();
    for (const s of seats) s.epoch=voiceView(state.room,s.playerId).epoch;
    return state.room;
  }
  async function voice(seat,body={},enroll=false) {
    return send('/'+seat.code+'/voice',{clientId:seat.client,epoch:seat.epoch ?? seat.state.voice.epoch,
      ...(enroll ? {join:true} : {}),...body},seat.token);
  }
  return {db, env, send, room, stage, voice};
}
const sdp='v=0\r\no=- 126 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=recvonly\r\n';
const signal = (p,patch={}) => ({to:p.playerId,toClient:p.client,key:crypto.randomUUID(),kind:'offer',data:sdp,...patch});
test('ten enrolled human seats negotiate 90 directed peer paths, batching and replaying targeted SDP/ICE', async t => {
  const l=lab(t), seats=await l.room(10);
  const enrolled=await Promise.all(seats.map(p=>l.voice(p,{config:true},true)));
  for (const response of enrolled) {
    assert.equal(response.status,200);
    assert.deepEqual(response.iceServers,[{urls:['stun:stun.cloudflare.com:3478']}]);
  }
  const bundles=seats.map(sender=>seats.filter(p=>p!==sender).map(p=>signal(p)));
  await Promise.all(seats.map(async(p,i)=>assert.equal((await l.voice(p,{signals:bundles[i]})).status,200)));
  await l.voice(seats[0],{signals:bundles[0]});
  const states=await Promise.all(seats.map(p=>l.voice(p)));
  for(const state of states){
    assert.equal(state.peers.length,9);
    assert.equal(state.signals.length,9);
    assert.equal(new Set(state.signals.map(s=>s.from)).size,9);
    assert.ok(state.signals.every(s=>s.data===sdp && s.kind==='offer' && !s.to));
  }
  const ice=signal(seats[1],{kind:'ice',data:{candidate:'candidate:1 1 UDP 1 192.0.2.1 10000 typ host',sdpMid:'0',sdpMLineIndex:0}});
  await l.voice(seats[0],{signals:[ice]});
  const since=states[1].signals.at(-1).id;
  assert.deepEqual((await l.voice(seats[1],{after:since})).signals.map(s=>s.data),[ice.data]);
  assert.ok((await l.voice(seats[2])).signals.every(s=>s.kind!=='ice'));
});
test('cross-room credentials, malformed messages, evicted and exited tabs cannot receive or inject signaling', async t => {
  const l=lab(t);
  const [seats,other]=await Promise.all([l.room(5),l.room(5)]);
  const [a,b]=seats;
  await l.voice(a,{},true);await l.voice(b,{},true);
  assert.equal((await l.voice({...a,token:other[0].token})).error,'ACCESS');
  assert.equal((await l.voice(a,{signals:[signal(other[0])]})).error,'ACCESS');
  assert.equal((await l.voice(a,{signals:[signal(b,{data:sdp+'m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'})]})).error,'BAD_INPUT');
  assert.equal((await l.voice(a,{signals:[signal(b,{data:'not SDP'})]})).error,'BAD_INPUT');
  assert.equal((await l.voice(a,{after:-1})).error,'BAD_INPUT');
  assert.equal((await l.voice(a,{signals:Array.from({length:37},()=>signal(b))})).error,'BAD_INPUT');
  await l.voice(a,{signals:[signal(b)]});
  const refresh={...b,client:crypto.randomUUID()};
  await l.voice(refresh,{},true);
  assert.equal((await l.voice(b)).error,'ACCESS');
  assert.equal((await l.voice(refresh)).signals.length,0);
  assert.equal((await l.voice(a,{signals:[signal(b)]})).status,200);
  assert.equal((await l.voice(refresh)).signals.length,0);
  await l.voice(b,{leave:true});
  assert.equal((await l.voice(a)).peers[0].clientId,refresh.client);
  await l.voice(refresh,{leave:true});
  assert.equal((await l.voice(a)).peers.length,0);
});
test('private assassination returns no peer identities or packets to good, other rooms, bots or old epochs', async t=>{
  const l=lab(t), seats=await l.room(5);
  const [evil,ally,good,bot,helper]=seats;
  await l.voice(evil,{},true);await l.voice(good,{},true);
  const old=evil.state.voice.epoch;
  await l.voice(evil,{signals:[signal(good)]});
  await l.stage(seats,'assassinate',room=>{
    room.roles={[evil.playerId]:'assassin',[ally.playerId]:'oberon',[good.playerId]:'merlin',
      [bot.playerId]:'morgana',[helper.playerId]:'minion'};
    room.players.find(p=>p.id===bot.playerId).isBot=true;
    room.players.find(p=>p.id===helper.playerId).botControlled=true;
  });
  assert.equal((await l.voice(evil,{epoch:old})).error,'STALE_PHASE');
  assert.equal((await l.voice(good,{epoch:evil.epoch},true)).error,'STALE_PHASE');
  const silent=await l.voice(good,{config:true},true);
  assert.equal(silent.voice.channel,'off');assert.deepEqual(silent.peers,[]);assert.deepEqual(silent.signals,[]);
  assert.equal((await l.voice(bot,{},true)).error,'ACCESS');
  assert.equal((await l.voice(helper,{},true)).error,'ACCESS');
  await l.voice(evil,{},true);await l.voice(ally,{},true);
  assert.equal((await l.voice(evil)).peers[0].id,ally.playerId);
  assert.equal((await l.voice(evil,{signals:[signal(good)]})).error,'ACCESS');
  assert.equal((await l.voice(good,{signals:[signal(evil)]})).error,'ACCESS');
  await l.voice(ally,{signals:[signal(evil)]});
  assert.equal((await l.voice(evil)).signals[0].from,ally.playerId);
  assert.deepEqual((await l.voice(good)).signals,[]);
  const evilEpoch=evil.epoch;
  await l.stage(seats,'ended');
  assert.equal((await l.voice(evil,{epoch:evilEpoch})).error,'STALE_PHASE');
  assert.deepEqual((await l.voice(evil,{},true)).signals,[]);
});
test('phase policies, server speaker clock, early end and timeouts rotate authorized audiences',()=>{
  const a='p1', b='p2', c='p3';
  const room={players:[{id:a},{id:b},{id:c,isBot:true}],roles:{[a]:'assassin',[b]:'merlin',[c]:'minion'},
    settings:{...VOICE_DEFAULTS,voiceMode:'sequential',voiceTurnSeconds:5},phaseSince:1000,phaseId:'phase',phase:'propose'};
  const start=voiceView(room,a,1000);
  assert.equal(start.speakerId,a);assert.equal(start.endsAt,6000);assert.ok(start.canSend);
  assert.equal(voiceView(room,b,1000).canSend,false);
  assert.equal(eligibleVoicePeer(room,b,c,voiceView(room,b,1000),1000),false);
  assert.throws(()=>endVoiceTurn(room,b,start.epoch,1100),{code:'ACCESS'});
  endVoiceTurn(room,a,start.epoch,2000);
  assert.equal(voiceView(room,b,2000).speakerId,b);
  assert.throws(()=>endVoiceTurn(room,a,start.epoch,2000),{code:'STALE_PHASE'});
  assert.equal(voiceView(room,b,6999).endsAt,7000);
  const bot=voiceView(room,c,7000);
  assert.equal(bot.speakerId,c);assert.equal(bot.canSend,false);
  assert.equal(voiceView(room,a,12000).mode,'free');assert.ok(voiceView(room,b,12000).canSend);
  for(const phase of ['reveal','vote','mission','lady']){
    room.phase=phase;assert.equal(voiceView(room,a,20000).channel,'off');
  }
  room.phase='vote';room.settings.voiceDuringVote=true;assert.ok(voiceView(room,b,20000).canSend);
  room.phase='ended';assert.ok(voiceView(room,b,20000).canSend);
  room.settings.voiceEnabled=false;assert.equal(voiceView(room,b,20000).channel,'off');
  assert.throws(()=>validateVoiceSettings({...VOICE_DEFAULTS,voiceTurnSeconds:0}),{code:'INVALID_CONFIG'});
});
test('TURN credentials expire, are HMAC-signed per room and seat, and do not expose the server secret',async()=>{
  const env={TURN_URLS:'turn:example.org:3478?transport=udp,turns:example.org:5349',TURN_SHARED_SECRET:'test-only'};
  const [stun,turn]=await voiceIceServers(env,'123456','p1',10_000);
  assert.ok(stun.urls[0].startsWith('stun:'));
  assert.equal(turn.username,'3610:123456:p1');
  assert.equal(turn.credential,createHmac('sha1','test-only').update(turn.username).digest('base64'));
  assert.ok(!JSON.stringify(turn).includes(env.TURN_SHARED_SECRET));
  assert.equal((await voiceIceServers({...env,TURN_SHARED_SECRET:''},'c','p',0)).length,1);
});
test('server rejects send-capable listener SDP and listener-to-listener links during a speaking turn',async t=>{
  const l=lab(t),seats=await l.room(5);
  const [speaker,listener,other]=seats;
  await l.stage(seats,'propose',room=>{room.settings.voiceMode='sequential'; room.settings.voiceTurnSeconds=120;});
  await Promise.all(seats.map(p=>l.voice(p,{},true)));
  const members=await l.voice(listener);
  assert.equal(members.voice.canSend,false);
  assert.deepEqual(members.peers.map(p=>p.id),[speaker.playerId]);
  assert.equal((await l.voice(listener,{signals:[signal(other)]})).error,'ACCESS');
  for (const direction of ['sendrecv','sendonly','unknown']) {
    assert.equal((await l.voice(listener,{signals:[signal(speaker,{data:sdp.replace('recvonly',direction)})]})).error,'ACCESS');
  }
  assert.equal((await l.voice(listener,{signals:[signal(speaker)]})).status,200);
  assert.equal((await l.voice(speaker)).signals[0].from,listener.playerId);
});
test('an in-flight private poll revalidates its channel if the game changes during the inbox read',async t=>{
  const l=lab(t), seats=await l.room(5), [one,two]=seats;
  await l.stage(seats,'assassinate',room=>{
    room.roles=Object.fromEntries(seats.map((p,i)=>[p.playerId,['assassin','minion','merlin','loyal','loyal'][i]]));
  });
  await l.voice(one,{},true);await l.voice(two,{},true);
  await l.voice(two,{signals:[signal(one)]});
  let switched=false;
  l.env.DB={prepare(sql){
    const prepared=l.db.prepare(sql);
    return {bind(...args){
      const st=prepared.bind(...args);
      return {...st,async all(){
        const data=await st.all();
        if (!switched && sql.startsWith('SELECT s.id,s.source')) {
          switched=true;
          await l.stage(seats,'ended');
        }
        return data;
      }};
    }};
  }};
  const result=await l.voice(one);
  assert.ok(switched);
  assert.deepEqual(result,{status:409,error:'STALE_PHASE'});
});
