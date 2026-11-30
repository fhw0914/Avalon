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
  assert.equal(voiceView(room,a,12000).mode,'free');assert.equal(voiceView(room,b,12000).channel,'off');
  for(const phase of ['reveal','vote','mission','lady']){
    room.phase=phase;assert.equal(voiceView(room,a,20000).channel,'off');
  }
  room.phase='vote';room.settings.voiceDuringVote=true;assert.equal(voiceView(room,b,20000).canSend,false);
  room.phase='ended';assert.ok(voiceView(room,b,20000).canSend);
  room.settings.voiceEnabled=false;assert.equal(voiceView(room,b,20000).channel,'off');
  assert.throws(()=>validateVoiceSettings({...VOICE_DEFAULTS,voiceTurnSeconds:4}),{code:'INVALID_CONFIG'});
});
test('TURN credentials expire, are HMAC-signed per room and seat, and do not expose the server secret',async()=>{
  const env={TURN_URLS:'turn:example.org:3478?transport=udp,turns:example.org:5349',TURN_SHARED_SECRET:'test-only'};
  assert.equal((await voiceIceServers(env,'123456','p1',10_000)).length,1);
  const [stun,turn]=await voiceIceServers({...env,TURN_COST_MODE:'unmetered'},'123456','p1',10_000);
  assert.ok(stun.urls[0].startsWith('stun:'));
  assert.equal(turn.username,'3610:123456:p1');
  assert.equal(turn.credential,createHmac('sha1','test-only').update(turn.username).digest('base64'));
  assert.ok(!JSON.stringify(turn).includes(env.TURN_SHARED_SECRET));
  assert.equal((await voiceIceServers({...env,TURN_SHARED_SECRET:''},'c','p',0)).length,1);
});
test('server rejects send-capable listener SDP and listener-to-listener links during a speaking turn',async t=>{
  const l=lab(t),seats=await l.room(5);
  const [speaker,listener,other]=seats;
  await l.stage(seats,'discussion',room=>{
    room.settings.voiceMode='sequential'; room.settings.voiceTurnSeconds=120;
    room.leaderId=seats.at(-1).playerId;room.speakingOrder=seats.map(p=>p.playerId);
    room.speechIndex=0;room.speechEndsAt=Date.now()+120000;
  });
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
  l.env.DB={...l.db,prepare(sql){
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
test('maximum 36-signal batch and concurrent game writes stay inside D1 free invocation limits; expired rows use indexed sweeps',async t=>{
  const l=lab(t), seats=await l.room(10), [host,...others]=seats;
  await Promise.all(others.map(s=>l.voice(s,{},true)));
  let calls=0,bindings=0,changed=false;
  l.env.DB={...l.db,prepare(sql){
    return {bind(...args){
      const st=l.db.prepare(sql).bind(...args);
      bindings=Math.max(bindings,args.length);
      const counted={};
      for(const method of ['first','all','run']) counted[method]=async()=>{
        calls++;
        const out=await st[method]();
        if(!changed && sql.startsWith('SELECT s.id,s.source')) {
          changed=true;
          await l.db.prepare('UPDATE avalon_rooms SET revision=revision+1 WHERE code=?').bind(host.code).run();
        }
        return out;
      };
      return counted;
    }};
  }};
  const items=Array.from({length:36},(_,i)=>signal(others[i%others.length],{
    kind:'ice',data:{candidate:'candidate:1 1 UDP 2113937151 192.0.2.1 12218 typ host',sdpMid:'0',sdpMLineIndex:0}
  }));
  const response=await l.voice(host,{config:true,signals:items},true);
  assert.equal(response.status,200);assert.equal(response.peers.length,9);
  assert.ok(calls<=16);assert.ok(bindings<=32);
  // An enrolled no-signal poll in a stable epoch avoids all writes.
  calls=0;await l.voice(host);assert.ok(calls<=9);
  l.env.DB=l.db;
  for(const [table,column,index] of [['avalon_voice_members','seen','avalon_voice_members_seen'],['avalon_voice_signals','expires','avalon_voice_expiry']]){
    const plan=await l.db.prepare('EXPLAIN QUERY PLAN SELECT rowid FROM '+table+' WHERE '+column+'<=? LIMIT 16').bind(0).all();
    assert.ok(plan.results.some(q=>q.detail.includes(index)),JSON.stringify(plan.results));
  }
  await l.db.prepare('UPDATE avalon_voice_signals SET expires=? WHERE room=?').bind(Date.now()-1,host.code).run();
  assert.deepEqual((await l.voice(others[0])).signals,[]);
  t.mock.timers.enable({apis:['Date'],now:Date.now()});t.mock.timers.tick(46_000);
  await l.db.prepare('UPDATE avalon_voice_members SET seen=0 WHERE room=?').bind(host.code).run();
  assert.deepEqual((await l.voice(host)).peers,[]);
  const remaining=await l.db.prepare('SELECT count(*) AS count FROM avalon_voice_signals WHERE room=?').bind(host.code).first();
  assert.equal(remaining.count,0);
});

test('quiet voice rooms reserve no sweep writes; expired rows reserve their own indexes and renewed members survive races',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,10,30,12)});
  const l=lab(t),[host,peer]=await l.room(5);
  const maintenance=[];
  let revive=false;
  l.env.DB={...l.db,prepare(sql){return {bind(...args){
    const st=l.db.prepare(sql).bind(...args);
    return {...st,async all(){
      if(args[12]==='maintenance')maintenance.push(args[3]); // projected writes, including the ledger row
      return st.all();
    },async run(){
      if(revive&&sql.includes('DELETE FROM avalon_voice_members WHERE rowid IN (SELECT value FROM json_each')){
        revive=false;
        await l.db.prepare('UPDATE avalon_voice_members SET seen=? WHERE room=? AND player=?').bind(Date.now(),host.code,peer.playerId).run();
      }
      return st.run();
    }};
  }};}};
  assert.equal((await l.voice(host,{},true)).status,200);
  assert.equal((await l.voice(peer,{},true)).status,200);
  assert.deepEqual(maintenance,[]);
  await l.voice(peer,{signals:[signal(host)]});
  await l.db.prepare('UPDATE avalon_voice_signals SET expires=0 WHERE room=?').bind(host.code).run();
  await l.db.prepare('UPDATE avalon_voice_members SET seen=0 WHERE room=? AND player=?').bind(host.code,peer.playerId).run();
  t.mock.timers.tick(46_000);
  revive=true;
  assert.equal((await l.voice(host)).status,200);
  assert.deepEqual(maintenance,[1,9]); // one scan; one row + two member indexes, one row + four signal indexes
  assert.equal(revive,false);
  assert.equal((await l.db.prepare('SELECT COUNT(*) AS n FROM avalon_voice_signals WHERE room=?').bind(host.code).first()).n,0);
  assert.equal((await l.db.prepare('SELECT seen FROM avalon_voice_members WHERE room=? AND player=?').bind(host.code,peer.playerId).first()).seen,Date.now());
  maintenance.length=0;t.mock.timers.tick(46_000);
  assert.equal((await l.voice(host)).status,200);
  assert.deepEqual(maintenance,[]);
});

test('every room stage enforces V4.1 sender and receiver admission, including old settings and revocation on handoff',async t=>{
  const l=lab(t),seats=await l.room(5);
  const [leader,speaker,listener,oberon,assassin]=seats;
  let oldEpoch='';
  for(const phase of ['lobby','reveal','initialTeam','discussion','finalTeam','vote','voteReveal','mission','missionReveal','lady','assassinate','ended']) {
    await l.stage(seats,phase,room=>{
      Object.assign(room.settings,{voiceDuringVote:true,voiceTurnSeconds:0});
      room.leaderId=leader.playerId;
      room.roles=Object.fromEntries(seats.map((p,i)=>[p.playerId,['merlin','loyal','percival','oberon','assassin'][i]]));
      room.speakingOrder=[speaker,listener,oberon,assassin,leader].map(s=>s.playerId);
      room.speechIndex=0;room.speechEndsAt=null;
    });
    const publicFloor=['initialTeam','discussion','finalTeam'].includes(phase);
    const floor=phase==='discussion'?speaker:leader;
    const audience=['lobby','ended'].includes(phase)||publicFloor?seats:phase==='assassinate'?[oberon,assassin]:[];
    const senders=publicFloor?[floor]:audience;
    if(oldEpoch) assert.equal((await l.voice(leader,{epoch:oldEpoch})).error,'STALE_PHASE',phase);
    oldEpoch=leader.epoch;
    await Promise.all(seats.map(p=>l.voice(p,{},true)));
    for(const seat of seats){
      const v=await l.voice(seat);
      assert.equal(v.status,200);
      assert.equal(v.voice.canSend,senders.includes(seat),phase);
      assert.equal(v.voice.canReceive,audience.includes(seat),phase);
      const peers=audience.filter(other=>other!==seat && audience.includes(seat) &&
        (!publicFloor || seat===floor || other===floor));
      assert.deepEqual(v.peers.map(p=>p.id).sort(),peers.map(p=>p.playerId).sort(),phase);
      if(!audience.includes(seat)) assert.deepEqual(v.signals,[]);
    }
    if(publicFloor) {
      const recipient=seats.find(p=>p!==floor);
      for(const direction of ['recvonly','sendrecv']) {
        assert.equal((await l.voice(floor,{signals:[signal(recipient,{data:sdp.replace('recvonly',direction)})]})).error,'ACCESS');
      }
      assert.equal((await l.voice(floor,{signals:[signal(recipient,{data:sdp.replace('recvonly','sendonly')})]})).status,200);
      assert.equal((await l.voice(recipient)).signals[0].from,floor.playerId);
    }
  }
});

test('open rooms admit all simultaneous speakers in proposal, discussion and summary but keep every secret stage sealed',async t=>{
  const l=lab(t),seats=await l.room(5),[leader,second,third,oberon,assassin]=seats;
  async function stage(phase) {
    await l.stage(seats,phase,room=>{
      Object.assign(room.settings,{voiceMode:'free',voiceTurnSeconds:30});
      room.roles=Object.fromEntries(seats.map((p,i)=>[p.playerId,['merlin','loyal','percival','oberon','assassin'][i]]));
      room.leaderId=leader.playerId;room.speakingOrder=[second,third,oberon,assassin,leader].map(s=>s.playerId);
      room.speechIndex=0;room.speechEndsAt=Date.now()-1000;
    });
    await Promise.all(seats.map(seat=>l.voice(seat,{},true)));
  }
  for(const phase of ['lobby','reveal','initialTeam','discussion','finalTeam','vote','voteReveal','mission','missionReveal','lady','assassinate','ended']){
    await stage(phase);
    const publicPhases=['lobby','initialTeam','discussion','finalTeam','ended'];
    const audience=publicPhases.includes(phase)?seats:phase==='assassinate'?[oberon,assassin]:[];
    const snapshots=await Promise.all(seats.map(seat=>l.voice(seat)));
    for(const [i,seat] of seats.entries()){
      const v=snapshots[i],allowed=audience.includes(seat);
      assert.deepEqual([v.voice.canSend,v.voice.canReceive,v.voice.speakerId,v.voice.endsAt],[allowed,allowed,null,null],phase);
      assert.deepEqual(v.peers.map(p=>p.id).sort(),audience.filter(p=>allowed&&p!==seat).map(p=>p.playerId).sort());
    }
    if(['initialTeam','discussion','finalTeam'].includes(phase)){
      assert.ok((await Promise.all(seats.map(p=>l.voice(p,{signals:seats.filter(other=>p!==other).map(other=>
        signal(other,{data:sdp.replace('recvonly','sendrecv')}))})))).every(res=>res.status===200));
      for(const v of await Promise.all(seats.map(p=>l.voice(p)))){
        assert.equal(v.signals.length,4);assert.ok(v.signals.every(s=>s.data.includes('a=sendrecv')));
      }
    }
  }
});

test('a newly enrolled speaker and an offer committed after the listener roster read are delivered together',async t=>{
  const l=lab(t),[listener,...others]=await l.room(5);
  const roomUrl='/'+listener.code;
  const kick=await l.send(roomUrl+'/action',{action:{type:'kick',target:others.at(-1).playerId},requestId:crypto.randomUUID()},listener.token);
  assert.equal(kick.status,200);
  await l.voice(listener,{},true);
  const offer=signal(listener);
  let injected=false,speaker;
  l.env.DB={...l.db,prepare(sql){
    const query=l.db.prepare(sql);
    return {bind(...args){
      const statement=query.bind(...args);
      return {...statement,async all(){
        const snapshot=await statement.all();
        if(!injected && sql.startsWith('SELECT player,client,epoch,seen')){
          injected=true;
          speaker={...await l.send(roomUrl+'/join',{name:'Just arrived'}),client:crypto.randomUUID()};
          assert.equal(speaker.status,200);
          assert.equal((await l.voice(speaker,{},true)).status,200);
          assert.equal((await l.voice(speaker,{signals:[offer]})).status,200);
        }
        return snapshot;
      }};
    }};
  }};
  const response=await l.voice(listener);
  assert.equal(response.status,200);assert.equal(injected,true);
  assert.deepEqual(response.peers,[{id:speaker.playerId,clientId:speaker.client}]);
  assert.equal(response.signals.length,1);
  const [message]=response.signals;
  assert.equal(message.key,offer.key);assert.equal(message.from,speaker.playerId);
  assert.equal(message.fromClient,speaker.client);assert.equal(response.cursor,message.id);
  assert.deepEqual((await l.voice(listener,{after:response.cursor})).signals,[]);
});

test('a replaced recipient registration cannot receive an offer that was already read in flight',async t=>{
  const l=lab(t),[destination,source]=await l.room(5);
  const nextTab={...destination,client:crypto.randomUUID()};
  for(const member of [destination,source])await l.voice(member,{},true);
  await l.voice(source,{signals:[signal(destination)]});
  let replaced=false;
  l.env.DB={...l.db,prepare(sql){
    const statement=l.db.prepare(sql);
    return {bind(...args){
      const bound=statement.bind(...args);
      return {...bound,async all(){
        const page=await bound.all();
        if(!replaced && sql.startsWith('SELECT s.id,s.source')){
          replaced=true;assert.equal((await l.voice(nextTab,{},true)).status,200);
        }
        return page;
      }};
    }};
  }};
  const response=await l.voice(destination);
  assert.equal(replaced,true);assert.equal(response.error,'ACCESS');
  assert.deepEqual((await l.voice(nextTab)).signals,[]);
});

test('strict Firefox and WebKit descriptions authorize only the effective direction of their single audio section',async t=>{
  const l=lab(t),seats=await l.room(5),[speaker,listener]=seats;
  await l.stage(seats,'initialTeam',room=>{room.leaderId=speaker.playerId;room.settings.voiceMode='sequential';});
  await Promise.all([l.voice(speaker,{},true),l.voice(listener,{},true)]);
  const description=(session=[],media=[])=>['v=0','o=- 126 2 IN IP4 127.0.0.1','s=-','t=0 0',
    ...session.map(v=>'a='+v),'m=audio 9 UDP/TLS/RTP/SAVPF 111','a=mid:0',...media.map(v=>'a='+v),''].join('\r\n');
  const send=(from,to,kind,data)=>l.voice(from,{signals:[signal(to,{kind,data})]});
  for(const [from,to,allowed,wrong] of [[listener,speaker,'recvonly','sendonly'],[speaker,listener,'sendonly','recvonly']]){
    for(const kind of ['offer','answer']){
      // Firefox includes a session default, WebKit can use a media directive alone.
      for(const data of [description(['sendrecv'],[allowed]),description([],[allowed]),description([allowed]),description(['sendrecv'],['inactive'])])
        assert.equal((await send(from,to,kind,data)).status,200);
      for(const data of [description([allowed],[wrong]),description([allowed],['sendrecv']),description(),
        description(['inactive',allowed],[allowed]),description(['sendrecv'],[allowed,wrong]),description([],[allowed,allowed])])
        assert.equal((await send(from,to,kind,data)).error,'ACCESS');
      const extra=description(['sendrecv'],[allowed])+'m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n';
      assert.equal((await send(from,to,kind,extra)).error,'BAD_INPUT');
    }
  }
});
