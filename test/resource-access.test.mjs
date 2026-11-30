import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {handleApi, connectRoomChannel, admitSocket, accountWorkerAsset} from '../server/api.mjs';
import {openLocalDatabase} from '../server/local.mjs';
import {SITES_WINDOW_END} from '../server/resource-access.mjs';

const owner='owner-only-test-value-with-32-or-more-characters';
const admin='/api/admin/resources';
const req=(path,method='GET',body,token)=>new Request('https://game.test'+path,{
  method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},
  ...(body?{body:JSON.stringify(body)}:{})});
async function response(env,path,method='GET',body,token){
  const result=await handleApi(req(path,method,body,token),env);
  return {status:result.status,...await result.json()};
}
function fixture(t,extra={}){
  const db=openLocalDatabase(':memory:');t.after(()=>db.close());
  return {DB:db,OWNER_ADMIN_TOKEN:owner,...extra};
}
class ClientSocket extends EventEmitter{
  addEventListener(type,cb){this.on(type,cb);}
  send(data){this.emit('reply',JSON.parse(data));}
  close(){this.emit('close');}
  async request(id,op,data={}){
    const next=once(this,'reply');
    this.emit('message',{data:JSON.stringify({id,op,...data})});
    return (await next)[0];
  }
}
test('unverified hosting and end of the documented Sites window close before any storage access',async t=>{
  const db=openLocalDatabase(':memory:');t.after(()=>db.close());
  const count={calls:0,prepare(sql){this.calls++;return db.prepare(sql);}};
  const env={DB:count,OWNER_ADMIN_TOKEN:owner};
  const create=()=>response(env,'/api/rooms','POST',{name:'Private Nick'});
  assert.equal((await create()).reason,'unverified');
  const unavailable=await response(env,admin,'GET',null,owner);
  assert.equal(unavailable.providerVerified,false);
  assert.equal(unavailable.stage,'stopped');
  assert.ok(unavailable.resources.find(r=>r.key==='workerRequests').used===null);
  assert.equal((await response(env,admin,'PATCH',{pauseOnline:false},owner)).error,'QUOTA_STOPPED');
  assert.equal((await handleApi(req('/api/rooms','OPTIONS'),env)).status,204);
  await accountWorkerAsset(env);
  assert.equal(count.calls,0);
  env.FREE_QUOTA_MODE='sites-free-window';
  t.mock.timers.enable({apis:['Date'],now:SITES_WINDOW_END-50_000});
  assert.equal((await create()).status,201);
  t.mock.timers.tick(50_001);
  const calls=count.calls;
  assert.equal((await create()).error,'QUOTA_STOPPED');
  assert.equal((await response(env,admin,'GET',null,owner)).mode,'sites-window-ended');
  assert.equal(count.calls,calls);
});
test('owner controls are aggregated, protected, recoverable and enforce an atomic room limit',async t=>{
  const env=fixture(t);
  assert.equal((await response(env,admin)).error,'ACCESS');
  assert.equal((await response({...env,OWNER_ADMIN_TOKEN:'short'},admin,'GET',null,owner)).error,'ACCESS');
  const host=await response(env,'/api/rooms','POST',{name:'Never disclose this',settings:{botCount:4}});
  const path='/api/rooms/'+host.code;
  assert.ok(!JSON.stringify(host.quota).includes('readRows'));
  assert.equal((await response(env,admin,'PATCH',{pauseOnline:true},host.token)).error,'ACCESS');
  const policy=await response(env,admin,'PATCH',{maxRooms:2},owner);
  assert.deepEqual(policy.activity,{onlinePlayers:1,activeRooms:1,gamesToday:0});
  assert.equal(policy.mode,'local');
  assert.ok(!JSON.stringify(policy).includes('Never disclose this'));
  await response(env,path+'/action','POST',{requestId:'host_ready',action:{type:'ready',ready:true}},host.token);
  await response(env,path+'/action','POST',{requestId:'host_start',action:{type:'start',phaseId:host.state.phaseId}},host.token);
  assert.equal((await response(env,admin,'GET',null,owner)).activity.gamesToday,1);
  const concurrent=await Promise.all(Array.from({length:6},(_,i)=>response(env,'/api/rooms','POST',{name:'New'+i})));
  assert.equal(concurrent.filter(r=>r.status===201).length,1);
  assert.ok(concurrent.filter(r=>r.status!==201).every(r=>r.error==='QUOTA_ROOMS'));
  assert.equal((await response(env,admin,'PATCH',{limits:{writeRows:Infinity}},owner)).error,'BAD_INPUT');
  await response(env,admin,'PATCH',{pauseCreate:true,pauseOnline:true},owner);
  assert.equal((await response(env,path+'/state','GET',null,host.token)).error,'QUOTA_STOPPED');
  assert.equal((await response(env,admin,'GET',null,owner)).stage,'stopped');
  await response(env,admin,'PATCH',{pauseOnline:false},owner);
  assert.equal((await response(env,path+'/state','GET',null,host.token)).state.phase,'reveal');
  assert.equal((await response(env,'/api/rooms','POST',{name:'no'})).error,'QUOTA_CREATE');
});
test('an existing socket honors cross-room policy, protects relay and rechecks the free window',async t=>{
  const local=fixture(t),env={...local,DB:{prepare:sql=>local.DB.prepare(sql)},FREE_QUOTA_MODE:'sites-free-window',
    TURN_URLS:'turn:local.invalid:3478',TURN_SHARED_SECRET:'disposable-example',TURN_COST_MODE:'unmetered'};
  t.mock.timers.enable({apis:['Date'],now:SITES_WINDOW_END-200_000});
  const host=await response(env,'/api/rooms','POST',{name:'Host'});
  const path='/api/rooms/'+host.code, socket=new ClientSocket(), request=req(path+'/events');
  await admitSocket(request,env);
  connectRoomChannel(socket,request,env,host.code);
  assert.equal((await socket.request(1,'open',{token:host.token})).result.playerId,host.playerId);
  const body={clientId:crypto.randomUUID(),epoch:host.state.voice.epoch,join:true,config:true};
  const call=await socket.request(2,'voice',{body});
  assert.ok(call.result.iceServers.some(x=>x.credential));
  await response(env,admin,'PATCH',{pauseRelay:true},owner);
  const direct=await socket.request(3,'voice',{body});
  assert.equal(direct.result.relayAllowed,false);
  assert.ok(!direct.result.iceServers.some(x=>x.credential));
  await response(env,admin,'PATCH',{disableOptional:true},owner);
  assert.equal((await socket.request(4,'voice',{body})).error,'QUOTA_OPTIONAL');
  assert.equal((await socket.request(5,'state')).result.code,host.code);
  t.mock.timers.tick(200_001);
  const paused=await socket.request(6,'state');
  assert.equal(paused.error,'QUOTA_STOPPED');assert.equal(paused.resetAt,null);
});
test('concurrent static/preflight/malformed requests consume distinct ingress estimates from shared batches',async t=>{
  const env=fixture(t);
  const count=async()=>(await env.DB.prepare('SELECT worker_requests AS n FROM avalon_quota WHERE id=1').bind().first()).n;
  const n=await count();
  await Promise.all(Array.from({length:37},()=>accountWorkerAsset(env)));
  assert.equal(await count()-n,48);
  for(let i=0;i<13;i++)await handleApi(req('/api/invalid'),env);
  assert.equal(await count()-n,64);
});
