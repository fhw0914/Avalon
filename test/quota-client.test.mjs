import test from 'node:test';
import assert from 'node:assert/strict';
import {quotaCache,freeWindowEnd} from '../public/quota-client.js';
import {openRoomChannel} from '../public/room-channel.js';

function storage() {
  const values=new Map();
  return {get:key=>values.get(key)??null,set:(key,value)=>values.set(key,value)};
}
test('independent operation scopes, repeat errors, client storage failure and individual manual recovery',()=>{
  const store={get:()=>null,set:()=>{}};
  let now=10_000;
  const cache=quotaCache(store,'local.test',()=>now);
  assert.ok(cache.record({error:'QUOTA_OPTIONAL',resetAt:null}));
  assert.ok(cache.record({error:'QUOTA_CREATE',resetAt:15_000}));
  assert.equal(cache.forPath('/api/rooms/123456/voice'),'QUOTA_OPTIONAL');
  assert.equal(cache.forPath('/api/rooms/123456/state'),undefined);
  assert.equal(cache.forPath('/api/rooms'),'QUOTA_CREATE');
  assert.equal(cache.record({error:'QUOTA_CREATE',resetAt:15_000}),false);
  assert.equal(cache.clearManual('QUOTA_CREATE'),false);
  assert.ok(cache.clearManual('QUOTA_OPTIONAL'));
  assert.ok(cache.record({error:'QUOTA_ADMISSION',resetAt:null}));
  assert.equal(cache.forPath('/api/rooms/123456/action',{action:{type:'start'}}),'QUOTA_ADMISSION');
  assert.equal(cache.forPath('/api/rooms/123456/action',{action:{type:'vote'}}),undefined);
  assert.ok(cache.record({error:'QUOTA_STOPPED',resetAt:11_000}));
  assert.equal(cache.forPath('/api/rooms/123456/state'),'QUOTA_STOPPED');
  now=11_000;
  assert.equal(cache.forPath('/api/rooms/123456/state'),undefined);
  assert.equal(cache.nextChange(),15_000);
  assert.equal(cache.forPath('/api/rooms/123456/join'),'QUOTA_ADMISSION');
  assert.equal(cache.record({error:'ACCESS'}),false);
});
test('a static hosting cutoff has a wake-up deadline without prior errors, survives manual reset or an empty cache and leaves other endpoints available',()=>{
  const s=storage(),host='avalon-round-table-online.surprisingharp8.chatgpt.site';
  let clock=freeWindowEnd-3000;
  const a=quotaCache(s,host,()=>clock),b=quotaCache(s,host,()=>clock);
  assert.deepEqual(a.read(),{}); assert.equal(a.nextChange(),freeWindowEnd);
  a.record({error:'QUOTA_ROOMS',resetAt:null});
  assert.equal(b.forPath('/api/rooms'),'QUOTA_ROOMS');
  assert.equal(b.forPath('/api/rooms/123456/join'),undefined);
  assert.ok(b.clearManual('QUOTA_ROOMS'));assert.deepEqual(a.read(),{});
  clock=freeWindowEnd;
  assert.equal(a.forPath('/api/rooms/123456/voice'),'QUOTA_STOPPED');
  assert.equal(a.clearManual('QUOTA_STOPPED'),false);
  assert.equal(a.nextChange(),null);
  assert.equal(quotaCache(s,'127.0.0.1',()=>clock).forPath('/api/rooms'),undefined);
});
function mockSocket(t) {
  const original=globalThis.WebSocket,loc=globalThis.location,list=[];
  class Mock {
    static OPEN=1;
    constructor(){list.push(this);this.readyState=0;}
    open(){this.readyState=1;this.onopen();}
    send(raw){this.sent=JSON.parse(raw);}
    reply(msg){this.onmessage({data:JSON.stringify({id:this.sent.id,...msg})});}
    close(){if(this.readyState===3)return;this.readyState=3;this.onclose?.({code:1006});}
  }
  globalThis.WebSocket=Mock;globalThis.location={origin:'https://local.test'};
  t.after(()=>{globalThis.WebSocket=original;if(loc)globalThis.location=loc;else delete globalThis.location;});
  t.mock.timers.enable({apis:['setTimeout']});
  return list;
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('an unauthenticated socket never repeats opaque or explicit policy refusals; an established socket forwards scoped reset metadata',async t=>{
  const instances=mockSocket(t),denials=[];
  const seat={code:'123456',token:'t'};
  let channel=openRoomChannel('',seat,()=>{},()=>{},(...args)=>denials.push(args));
  instances[0].close();t.mock.timers.tick(130_000);assert.equal(instances.length,1);
  channel.close();
  channel=openRoomChannel('',seat,()=>{},()=>{},(...args)=>denials.push(args));
  instances[1].open();instances[1].reply({error:'ACCESS'});await settle();
  t.mock.timers.tick(130_000);assert.equal(instances.length,2);assert.equal(denials.at(-1)[1],'open');
  channel=openRoomChannel('',seat,()=>{},()=>{},(...args)=>denials.push(args));
  const ws=instances[2];ws.open();ws.reply({result:{code:seat.code}});await settle();
  assert.equal(channel.ready,true);
  const voice=channel.read('voice',{});ws.reply({error:'QUOTA_OPTIONAL',resetAt:999999,reason:'policy'});
  await assert.rejects(voice,e=>e.message==='QUOTA_OPTIONAL' && e.resetAt===999999);
  assert.equal(channel.ready,true);assert.equal(denials.at(-1)[1],'voice');
  const state=channel.read('state');ws.reply({error:'QUOTA_STOPPED',resetAt:null});
  await assert.rejects(state,/QUOTA_STOPPED/);
  t.mock.timers.tick(130_000);assert.equal(instances.length,3);assert.equal(channel.ready,false);
});
test('scheduled reconnect checks the latest quota before opening a new connection',async t=>{
  const sockets=mockSocket(t);let permit=true;
  const channel=openRoomChannel('',{code:'123456',token:'t'},()=>{},()=>{},()=>{},()=>permit);
  sockets[0].open();sockets[0].reply({result:{}});await settle();
  sockets[0].close();permit=false;
  t.mock.timers.tick(130_000);
  assert.equal(sockets.length,1);channel.close();
});

test('a dormant room waits its two minutes without blocking another room, leaving, or local practice',()=>{
  let now=12_000;
  const db=storage(),one=quotaCache(db,'local.test',()=>now),two=quotaCache(db,'local.test',()=>now);
  const end=now+120_000,notice={error:'QUOTA_ROOM_DORMANT',reason:'room-capacity',resetAt:end};
  assert.equal(one.record(notice),false);
  assert.equal(one.record(notice,'123456'),true);
  assert.equal(one.record(notice,'123456'),false);
  for(const op of ['state','voice','join','events','action']) {
    assert.equal(two.forPath('/api/rooms/123456/'+op),'QUOTA_ROOM_DORMANT');
    assert.equal(two.forPath('/api/rooms/678901/'+op),undefined);
  }
  assert.equal(one.forPath('/api/rooms/123456/action',{action:{type:'leave'}}),undefined);
  assert.equal(one.forPath('/api/rooms/practice/state'),undefined);
  assert.equal(one.forPath('/api/rooms'),undefined);
  assert.deepEqual(one.read(),{});
  assert.equal(one.nextChange(one.read('123456')),end);
  one.record({...notice,resetAt:end+1},'111111');
  two.record({error:'QUOTA_OPTIONAL',resetAt:null});
  assert.equal(one.forPath('/api/rooms/123456/voice'),'QUOTA_ROOM_DORMANT');
  assert.equal(one.forPath('/api/rooms/678901/voice'),'QUOTA_OPTIONAL');
  two.clearManual('QUOTA_OPTIONAL');
  now=end;
  assert.equal(one.forPath('/api/rooms/123456/state'),undefined);
  assert.equal(one.forPath('/api/rooms/111111/state'),'QUOTA_ROOM_DORMANT');
});
