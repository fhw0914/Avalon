import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRoom, joinRoom, viewRoom, applyAction, touchPlayer, activateCaretakers, advanceClock} from '../server/game.mjs';
import {advanceBots} from '../server/bots.mjs';
import {handleApi} from '../server/api.mjs';
import {openLocalDatabase} from '../server/local.mjs';

const base = 10_000_000;
function act(r,id,type,fields={},now=base,as='human') {
  applyAction(r,id,{type,phaseId:r.phaseId,...fields},now,as);
}
const reject = (code,fn) => assert.throws(fn,e=>e.code===code);
function makeRoom(humans,n,options={}) {
  const r=createRoom('645219','host','Host',{capacity:n,botCount:n-humans,botSpeed:'fast',...options},base);
  for(let i=1;i<humans;i++) joinRoom(r,'p'+i,'Knight '+i,base);
  for(const p of r.players.filter(s=>!s.isBot)) act(r,p.id,'ready',{ready:true});
  return r;
}
function humanStep(r,id,now) {
  const v=viewRoom(r,id,now);
  const me=v.players.find(p=>p.id===id);
  if(v.phase==='reveal' && !me.confirmed) act(r,id,'confirm',{},now);
  if (['initialTeam','finalTeam'].includes(v.phase) && v.leaderId===id && !v.playback) {
    act(r,id,v.phase,{quest:v.quest,team:v.players.slice(0,v.questSizes[v.quest-1]).map(p=>p.id)},now);
  }
  if (v.phase==='discussion' && v.discussion.speakerId===id && !v.playback) {
    act(r,id,'endVoiceTurn',{epoch:v.voice.epoch},now);
  }
  if (['discussion','freeDiscussion'].includes(v.phase) && !v.discussion.speakerId && v.leaderId===id && !v.playback) {
    act(r,id,'finishDiscussion',{},now);
  }
  if(v.phase==='vote' && !v.private.voted) act(r,id,'vote',{approve:true},now);
  if(v.phase==='mission' && v.team.includes(id) && !v.private.submitted) act(r,id,'mission',{success:true},now);
  if(v.phase==='lady' && v.ladyId===id) act(r,id,'inspect',{target:v.players.find(p=>p.id!==id && !v.ladyUsed.includes(p.id)).id},now);
  if(v.phase==='assassinate' && v.private.role==='assassin') act(r,id,'assassinate',{target:v.private.assassinTargets[0]},now);
}

test('every legal mix of 1–10 humans and 0–9 bot seats is accepted for 5–10 player games', () => {
  for (let n=5;n<=10;n++) {
    for(let humans=1;humans<=n;humans++) {
      const r=makeRoom(humans,n);
      assert.equal(r.players.length,n);
      assert.equal(r.players.filter(p=>p.isBot).length,n-humans);
      assert.equal(new Set(r.players.map(p=>p.name)).size,n);
      assert.ok(r.players.filter(p=>p.isBot).every(p=>p.ready && p.difficulty==='normal' && p.avatar>=0 && p.avatar<=15));
      act(r,'host','start');
      assert.equal(r.phase,'reveal');
      assert.equal(Object.keys(r.roles).length,n);
      for(const p of r.players.filter(p=>p.isBot)) {
        const v=viewRoom(r,p.id,base);
        assert.equal(v.private.role,r.roles[p.id]);
        assert.equal(v.voice.canSend,false);
      }
    }
  }
});

test('host manages bot count and individual profiles; bots never become host or impersonate other seats', () => {
  const r=makeRoom(2,5);
  const [bot]=r.players.filter(p=>p.isBot);
  const setup={botCount:2,botDifficulty:'hard',botPersonality:'cautious',botSpeech:'tts',takeover:true,takeoverSeconds:20};
  reject('HOST_ONLY',()=>act(r,'p1','settings',{settings:setup}));
  reject('ACCESS',()=>act(r,bot.id,'settings',{settings:setup},base,'bot'));
  reject('ACCESS',()=>act(r,bot.id,'chat',{text:'human'}));
  reject('ACCESS',()=>act(r,'p1','botChat',{bilingual:{en:'yes',zh:'好'},channel:'public'}));
  reject('INVALID_CONFIG',()=>act(r,'host','settings',{settings:{botCount:4}}));
  act(r,'host','settings',{settings:setup});
  const changed=r.players.filter(p=>p.isBot);
  assert.equal(changed.length,2);
  assert.ok(changed.every(p=>p.difficulty==='hard' && p.personality==='cautious' && p.ready));
  assert.ok(r.players.filter(p=>!p.isBot).every(p=>!p.ready));
  act(r,'host','botProfile',{target:bot.id,difficulty:'expert',personality:'sociable'});
  assert.equal(bot.difficulty,'expert');
  assert.equal(bot.personality,'sociable');
  reject('INVALID_CONFIG',()=>act(r,'host','botProfile',{target:bot.id,difficulty:'unknown'}));
  act(r,'host','kick',{target:bot.id});
  assert.equal(r.settings.botCount,1);
  act(r,'host','leave');
  assert.equal(r.hostId,'p1');
  act(r,'p1','leave');
  assert.equal(r.players.length,0);
  assert.equal(r.hostId,null);
});

test('pre-upgrade persisted rooms expose new defaults and accept extended settings on first save', () => {
  const r=makeRoom(5,5);
  r.settings={capacity:5,preset:'basic',customRoles:[],lady:false,targeting:false,speechSeconds:0,voteSeconds:0};
  delete r.botTiming;
  for(const p of r.players) delete p.botControlled;
  const v=viewRoom(r,'host',base);
  assert.equal(v.settings.takeover,false);
  assert.equal(v.settings.botCount,0);
  assert.equal(v.settings.voiceMode,'sequential');
  act(r,'host','settings',{settings:{voiceMode:'sequential',botCount:0}});
  assert.equal(r.settings.voiceTurnSeconds,0);
  assert.equal(r.settings.voiceMode,'sequential');
  assert.equal(advanceBots(r,base+100_000),false);
});

test('bots respect pacing and complete practice and mixed tables across all DI sizes', () => {
  for(const [humans,n,mode] of [[1,5,'free'],[2,6,'free'],[3,7,'sequential'],[5,8,'free'],[4,9,'free'],[6,10,'free']]) {
    const r=makeRoom(humans,n,{preset:'recommended',lady:true,targeting:true,voiceMode:mode,botSpeech:'tts'});
    act(r,'host','start');
    advanceBots(r,base);
    assert.equal(Object.keys(r.confirmed).length,0);
    for(let step=1;step<=1200 && r.phase!=='ended';step++) {
      const now=base+step*1400;
      for (const p of r.players.filter(s=>!s.isBot)) {
        touchPlayer(r,p.id,now);
        humanStep(r,p.id,now);
      }
      advanceBots(r,now);
    }
    assert.equal(r.phase,'ended',JSON.stringify({n,mode,phase:r.phase,quest:r.quest}));
    assert.ok(['good','evil'].includes(r.winner));
    assert.equal(r.roles[r.hostId],viewRoom(r,'host').private.role);
    for (const m of [...r.chat,...r.evilChat].filter(m=>m.botSpeech)) {
      assert.ok(m.bilingual.zh && m.bilingual.en);
      assert.ok(m.phaseId && m.epoch);
    }
  }
});

test('explicit leave gets the whole grace period; reconnect preserves completed bot choices and exclusive control', () => {
  const r=makeRoom(5,5,{takeover:true,takeoverSeconds:20});
  act(r,'host','start');
  for(const p of r.players) act(r,p.id,'confirm');
  const id='p1';
  const team=r.players.slice(0,2).map(p=>p.id);
  act(r,r.leaderId,'initialTeam',{quest:1,team});
  while(r.phase==='discussion') {
    const v=viewRoom(r,'host',base);act(r,v.discussion.speakerId,'endVoiceTurn',{epoch:v.voice.epoch});
  }
  act(r,r.leaderId,'finalTeam',{quest:1,team});
  act(r,id,'leave',{},base+3900);
  for(const p of r.players.filter(p=>p.id!==id)) touchPlayer(r,p.id,base+20_000);
  assert.equal(activateCaretakers(r,base+23_899),false);
  assert.equal(activateCaretakers(r,base+23_900),true);
  let v=viewRoom(r,id,base+23_900);
  assert.equal(v.players.find(p=>p.id===id).botControlled,true);
  assert.equal(v.players.find(p=>p.id===id).online,false);
  assert.equal(v.voice.canSend,false);
  const role=v.private.role;
  const oldHeartbeat=r.players.find(p=>p.id===id).lastSeenAt;
  reject('ACCESS',()=>act(r,id,'vote',{approve:true},base+23_900));
  act(r,id,'vote',{approve:false},base+23_900,'bot');
  assert.equal(r.players.find(p=>p.id===id).lastSeenAt,oldHeartbeat);
  touchPlayer(r,id,base+24_000);
  v=viewRoom(r,id,base+24_000);
  assert.equal(v.private.role,role);
  assert.equal(v.private.voted,true);
  assert.equal(v.players.find(p=>p.id===id).botControlled,false);
  reject('ACCESS',()=>act(r,id,'vote',{approve:true},base+24_000,'bot'));
  reject('DUPLICATE',()=>act(r,id,'vote',{approve:true},base+24_000));
  assert.equal(r.votes[id],false);
  assert.ok(r.chat.some(m=>m.event==='humanReturned'&&m.data.playerId===id));
});

test('evil AI speeches remain in their authorized channel; good views and persisted public history never contain them', () => {
  const r=makeRoom(1,7,{preset:'recommended',botSpeech:'interactive',voiceMode:'free'});
  act(r,'host','start');
  for(const p of r.players) act(r,p.id,'confirm',{},base,p.isBot?'bot':'human');
  const eligibleBots=r.players.filter(p=>p.isBot && viewRoom(r,p.id,base).private.faction==='evil');
  const evil=eligibleBots[0].id;
  const good=r.players.find(p=>viewRoom(r,p.id,base).private.faction==='good').id;
  const speech={channel:'evil',bilingual:{zh:'隐秘讨论',en:'Private discussion'}};
  reject('ACCESS',()=>act(r,evil,'botChat',speech,base,'bot'));
  for(let q=1;q<=3;q++) {
    const leader=r.players.find(p=>p.id===r.leaderId);
    const team=r.players.slice(0,viewRoom(r,'host',base).questSizes[q-1]);
    const proposal={quest:q,team:team.map(p=>p.id)};
    act(r,leader.id,'initialTeam',proposal,base,leader.isBot?'bot':'human');
    act(r,leader.id,'finalTeam',proposal,base,leader.isBot?'bot':'human');
    for(const p of r.players) act(r,p.id,'vote',{approve:true},base,p.isBot?'bot':'human');
    advanceClock(r,r.revealState.endsAt);
    for(const p of team) act(r,p.id,'mission',{success:true},base,p.isBot?'bot':'human');
    advanceClock(r,r.revealState.endsAt);
  }
  assert.equal(r.phase,'assassinate');
  act(r,evil,'botChat',speech,base,'bot');
  assert.equal(viewRoom(r,good,base).chat.some(m=>m.text===speech.bilingual.en),false);
  assert.equal(r.chat.some(m=>m.channel==='evil'),false);
  assert.equal(viewRoom(r,evil,base).chat.at(-1).text,speech.bilingual.en);
  reject('ACCESS',()=>act(r,evil,'botChat',{...speech,channel:'public'},base,'bot'));
});

test('dictated text is only accepted as reviewed public chat under current interactive voice permissions', () => {
  const r=makeRoom(2,5,{botSpeech:'interactive'});
  let v=viewRoom(r,'host',base);
  act(r,'host','chat',{text:'I agree',dictated:true,epoch:v.voice.epoch,channel:'public'});
  reject('ACCESS',()=>act(r,'p1','chat',{text:'I agree',dictated:true,epoch:'old'}));
  act(r,'host','settings',{settings:{voiceEnabled:false}});
  reject('ACCESS',()=>act(r,'p1','chat',{text:'I agree',dictated:true,epoch:viewRoom(r,'p1',base).voice.epoch}));
  act(r,'host','settings',{settings:{voiceEnabled:true}});
  v=viewRoom(r,'p1',base);
  act(r,'host','settings',{settings:{botSpeech:'text'}});
  reject('ACCESS',()=>act(r,'p1','chat',{text:'I agree',dictated:true,epoch:v.voice.epoch}));
});

test('concurrent polling commits bot and human confirmations once each; bot credentials are never issued',async t=>{
  const db=openLocalDatabase(':memory:');
  t.after(()=>db.close());
  const req=async(path,token,body)=>{
    const headers={'Content-Type':'application/json'};
    if(token) headers.Authorization='Bearer '+token;
    const response=await handleApi(new Request('https://unit.invalid/api/rooms'+path,{
      headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined}),{DB:db});
    assert.ok(response.ok,'unexpected HTTP '+response.status);
    return response.json();
  };
  const host=await req('',null,{name:'Human',settings:{capacity:5,botCount:4,botSpeed:'fast'}});
  const action=(obj)=>req('/'+host.code+'/action',host.token,{requestId:crypto.randomUUID(),action:obj});
  const state=()=>req('/'+host.code+'/state',host.token);
  await action({type:'ready',ready:true});
  await action({type:'start',phaseId:host.state.phaseId});
  // Move only time-based test fixture fields so concurrency is tested without real-time sleeps.
  async function agePhase(){
    const row=await db.prepare('SELECT payload FROM avalon_rooms WHERE code=?').bind(host.code).first();
    const doc=JSON.parse(row.payload);
    assert.equal(Object.keys(doc.sessions).length,1);
    doc.room.phaseSince=Date.now()-30_000;
    if(doc.room.botTiming) doc.room.botTiming.lastActionAt=0;
    await db.prepare('UPDATE avalon_rooms SET payload=?, revision=revision+1 WHERE code=?')
      .bind(JSON.stringify(doc),host.code).run();
  }
  await agePhase();
  const revealed=await state();
  await Promise.all([action({type:'confirm',phaseId:revealed.state.phaseId}),state(),state(),state()]);
  await agePhase();
  const responses=await Promise.all(Array.from({length:8},state));
  let latest=responses.sort((a,b)=>b.revision-a.revision)[0];
  for(let i=0;i<5 && latest.state.phase==='reveal';i++) { await agePhase(); latest=await state(); }
  assert.equal(latest.state.phase,'initialTeam');
  assert.ok(latest.state.players.every(p=>p.confirmed));
  assert.equal(latest.state.me,host.playerId);
  assert.equal(latest.state.revealed,null);
});

test('resumed V1 sequential discussion retains its original speech clock until the next match',()=>{
  const r=makeRoom(2,5,{voiceMode:'sequential',voiceTurnSeconds:45,botSpeech:'tts'});
  act(r,'host','start');
  delete r.flowVersion; // Resume a V1 match already in identity confirmation.
  for(const p of r.players) act(r,p.id,'confirm',{},base,p.isBot?'bot':'human');
  let now=base+1000;
  const view=()=>viewRoom(r,'host',now);
  advanceBots(r,now);
  assert.equal(view().voice.speakerId,'host');
  const initial=r.phaseId;
  const proposal={quest:1,team:r.players.slice(0,2).map(p=>p.id)};
  const leader=r.players.find(p=>p.id===r.leaderId);
  reject('WRONG_PHASE',()=>act(r,leader.id,'propose',proposal,now,leader.isBot?'bot':'human'));
  act(r,'host','endVoiceTurn',{epoch:view().voice.epoch},now);
  for(const speaker of r.players.filter(p=>p.isBot)) {
    assert.equal(view().voice.speakerId,speaker.id);
    let message=null;
    for(let i=0;i<30 && !message && view().voice.speakerId===speaker.id;i++) {
      now+=500; advanceBots(r,now);
      message=r.chat.find(m=>m.phaseId===initial && m.playerId===speaker.id && m.botSpeech);
    }
    // Quiet players and duplicate-free dialogue may intentionally pass.
    if (!message) { assert.notEqual(view().voice.speakerId,speaker.id); continue; }
    assert.equal(view().voice.epoch,message.epoch);
    // At the next poll the line can still be playing, and the same seat owns the floor.
    now+=1000; advanceBots(r,now);
    assert.equal(view().voice.speakerId,speaker.id);
    for(let i=0;i<30 && view().voice.speakerId===speaker.id;i++) {
      now+=500; advanceBots(r,now);
    }
  }
  assert.equal(view().voice.speakerId,'p1');
  const timeForLastHuman=now;
  now+=10_000; advanceBots(r,now);
  assert.equal(view().voice.speakerId,'p1');
  // A browser that sleeps across the rest of the clock receives the current stage.
  now=timeForLastHuman+70_000;
  const expired=view();
  assert.equal(expired.voice.speakerId,null);
  assert.equal(expired.voice.channel,'off');
  assert.equal(expired.voice.canSend,false);
  for(let i=0;i<30 && r.phase==='propose';i++) {
    now+=500;
    if(leader.isBot) advanceBots(r,now);
    else act(r,leader.id,'propose',proposal,now);
  }
  assert.equal(r.phase,'vote');
  assert.equal(view().voice.channel,'off');
});

test('open-table bots yield after human chat, answer an addressed question and bound unsolicited comments',()=>{
  const r=makeRoom(1,5,{voiceMode:'free',botSpeech:'text',botPersonality:'analytical'});
  act(r,'host','start');
  r.leaderId='host';
  for(const p of r.players) act(r,p.id,'confirm',{},base,p.isBot?'bot':'human');
  const team=['host',r.players.find(p=>p.isBot).id];
  act(r,'host','initialTeam',{quest:1,team});
  const target=r.players.find(p=>p.isBot);
  const question='Seat '+target.seat+', how did you vote last time?';
  act(r,'host','chat',{text:question},base+3900);
  for(const offset of [4000,5000,6000]) advanceBots(r,base+offset);
  assert.equal(r.chat.filter(m=>m.botSpeech).length,0);
  const message=r.chat.find(m=>m.text===question);
  advanceBots(r,base+6450);
  const first=r.chat.find(m=>m.botSpeech);
  assert.equal(first.replyTo,message.id);
  assert.equal(first.playerId,target.id);
  assert.ok(first.bilingual.en && first.bilingual.zh);
  for(let i=0;i<75;i++) advanceBots(r,base+6500+i*1000);
  const lines=r.chat.filter(m=>m.botSpeech);
  assert.ok(lines.length<=2);
  for(let i=1;i<lines.length;i++) assert.ok(lines[i].at-lines[i-1].at>=4000);
  assert.equal(r.phase,'discussion');
  assert.deepEqual(viewRoom(r,'host',base+82000).discussion.order,[]);
  act(r,'host','finalTeam',{quest:1,team},base+82000);
  assert.equal(r.phase,'vote');
});
