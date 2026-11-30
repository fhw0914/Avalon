// Local-only capacity benchmark. Drive the production HTTP/WS handlers against
// disposable SQLite with eight independent seat tokens and a simulated clock.
// SDP/ICE are fixture messages. No microphone, browser, socket or provider is used.
import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {handleApi, admitSocket, connectRoomChannel} from '../../server/api.mjs';
import {openLocalDatabase} from '../../server/local.mjs';

const modes=['free','sequential'];
const [flag,selected,...rest]=process.argv.slice(2);
if(flag!=='--local-only'||(selected&&!modes.includes(selected))||rest.length){
  console.error('Usage: node scripts/simulation/quota-load.mjs --local-only [free|sequential]');
  process.exit(2);
}

class InMemorySocket extends EventEmitter {
  sequence=0;
  addEventListener(type,listener){this.on(type,listener);}
  send(raw){
    const packet=JSON.parse(raw);
    if(packet.id)this.emit('reply',packet);
  }
  close(){this.emit('close');}
  async read(op,fields={}){
    const reply=once(this,'reply');
    this.emit('message',{data:JSON.stringify({id:++this.sequence,op,...fields})});
    const [packet]=await reply;
    if(packet.error)throw Error(packet.error+' during '+op);
    return packet.result;
  }
}

function signalBatch(sender,participants){
  const floor=sender.view.voice.speakerId;
  const others=participants.filter(p=>p!==sender&&(!floor||floor===sender.playerId||floor===p.playerId));
  return others.flatMap(peer=>{
    const target={to:peer.playerId,toClient:peer.client};
    const direction=floor?(sender.view.voice.canSend?'sendonly':'recvonly'):'sendrecv';
    return [
      {...target,kind:sender.playerId<peer.playerId?'offer':'answer',key:crypto.randomUUID(),
        data:'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na='+direction+'\r\n'},
      {...target,kind:'ice',key:crypto.randomUUID(),
        data:{candidate:'candidate:1 1 UDP 1 192.0.2.15 8080 typ host',sdpMLineIndex:0}},
      {...target,kind:'ice',key:crypto.randomUUID(),data:{candidate:'',sdpMLineIndex:0}},
    ];
  });
}

async function run(mode){
  const db=openLocalDatabase(':memory:'),env={DB:db};
  const origin='https://local-quota-fixture.invalid/api/rooms';
  const begin=Date.UTC(2026,10,30,0,30),end=begin+3600_000;
  const systemClock=Date.now;
  const seats=[];
  let now=begin,states=0,voiceCalls=0,signals=0,quests=0;
  let previousPhase='',phaseStart=begin,previousSpeaker='',speakerStart=begin;
  Date.now=()=>now;

  async function post(path,body,token){
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const response=await handleApi(new Request(origin+path,{method:'POST',headers,body:JSON.stringify(body)}),env);
    const data=await response.json();
    assert.ok(response.ok,JSON.stringify({mode,minute:(now-begin)/60000,error:data.error,reason:data.reason}));
    return data;
  }
  async function refreshSeats(){
    for(const p of seats){states++;p.view=(await p.socket.read('state')).state;}
  }
  async function action(p,type,fields={}){
    p.view=(await post('/'+p.code+'/action',{requestId:crypto.randomUUID(),
      action:{type,phaseId:p.view.phaseId,...fields}},p.token)).state;
  }
  async function signal(p,body){
    voiceCalls++;
    const packet=await p.socket.read('voice',{body:{clientId:p.client,epoch:p.view.voice.epoch,
      after:p.cursor,...body}});
    p.cursor=packet.cursor??p.cursor;
    p.nextAudioAt=now+8000;
  }
  async function syncAudio(){
    const active=seats.filter(p=>p.view.voice.canReceive);
    const changed=active.filter(p=>p.epoch!==p.view.voice.epoch);
    // Both clients must register the new tab/epoch before a targeted offer.
    for(const p of changed){
      p.epoch=p.view.voice.epoch;p.cursor=0;p.client=crypto.randomUUID();
      await signal(p,{join:true,config:true});
    }
    for(const p of changed){
      const batch=signalBatch(p,active);
      if(batch.length){signals+=batch.length;await signal(p,{signals:batch});}
    }
    for(const p of active)if(now>=p.nextAudioAt)await signal(p,{});
  }
  async function driveTurn(){
    const view=seats[0].view,player=id=>seats.find(p=>p.playerId===id);
    if(view.phase!==previousPhase){previousPhase=view.phase;phaseStart=now;}
    const seconds=(now-phaseStart)/1000;
    if(view.phase==='lobby'&&seconds>=90){
      for(const p of seats)await action(p,'ready',{ready:true});
      await action(seats[0],'start');
    }else if(view.phase==='reveal'&&seconds>=15){
      for(const p of seats)await action(p,'confirm');
    }else if(view.phase==='initialTeam'&&seconds>=35){
      const team=seats.slice(0,view.questSizes[view.quest-1]).map(p=>p.playerId);
      const leader=player(view.leaderId);
      for(let n=1;n<=team.length;n++){
        await action(leader,'draft',{team:team.slice(0,n),quest:view.quest});
        await refreshSeats();
      }
      await action(leader,'initialTeam',{team,quest:view.quest});
    }else if(view.phase==='discussion'&&mode==='sequential'){
      const floor=view.discussion.speakerId;
      if(previousSpeaker!==floor){previousSpeaker=floor;speakerStart=now;}
      if(!floor||now-speakerStart<=134000)return;
      await action(player(floor),'endVoiceTurn',{epoch:view.voice.epoch});
    }else if((view.phase==='discussion'&&mode==='free'&&seconds>=1020)||(view.phase==='finalTeam'&&seconds>20)){
      await action(player(view.leaderId),'finalTeam',{team:view.team,quest:view.quest});
    }else if(view.phase==='vote'&&seconds>=24){
      for(const p of seats)await action(p,'vote',{approve:true});
    }else if(view.phase==='mission'&&seconds>=50){
      for(const id of view.team)await action(player(id),'mission',{success:true});
      quests++;
    }else if(view.phase==='assassinate'&&seconds>=20){
      const assassin=seats.find(p=>p.view.private.role==='assassin');
      await action(assassin,'assassinate',{target:assassin.view.private.assassinTargets[0]});
    }else return;
    await refreshSeats();
  }
  try{
    const host=await post('',{name:'Host',settings:{capacity:8,voiceMode:mode,voiceTurnSeconds:0,revealSeconds:2}});
    seats.push(host);
    for(let i=1;i<8;i++)seats.push(await post('/'+host.code+'/join',{name:'Human '+i}));
    for(const p of seats){
      p.socket=new InMemorySocket();
      const request=new Request(origin+'/'+p.code+'/events');
      await admitSocket(request,env);
      connectRoomChannel(p.socket,request,env,p.code);
      p.view=(await p.socket.read('open',{token:p.token})).state;
    }
    let nextState=begin;
    for(;;){
      if(now===nextState){await refreshSeats();await driveTurn();nextState+=2600;}
      await syncAudio();
      if(now===end)break;
      const deadlines=seats.filter(p=>p.view.voice.canReceive).map(p=>p.nextAudioAt);
      now=Math.min(nextState,end,...deadlines);
    }
    const totals=await db.prepare('SELECT worker_requests requests,read_rows reads,write_rows writes FROM avalon_quota').bind().first();
    assert.equal(quests,3);assert.equal(host.view.phase,'ended');
    return {mode,minutes:60,humans:seats.length,quests,states,voiceCalls,signals,...totals};
  }finally{
    Date.now=systemClock;
    for(const p of seats)p.socket?.close();
    db.close();
  }
}

for(const mode of selected?[selected]:modes)console.log(JSON.stringify(await run(mode)));
