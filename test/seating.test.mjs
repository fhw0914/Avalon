import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceClock, applyAction, createRoom, joinRoom, touchPlayer, viewRoom} from '../server/game.mjs';
import {practiceTransition} from '../server/practice-runtime.mjs';

const T = 1_900_000_000_000;
function lobby(humans = 4, capacity = 7, botCount = 0) {
  const room = createRoom('123456','h1','Host',{capacity,botCount},T);
  for (let i = 2; i <= humans; i++) joinRoom(room,'h'+i,'Guest '+i,T);
  return room;
}
const seats = room => Object.fromEntries(room.players.map(p => [p.id,p.seat]));
const read = (room,id,now=T) => viewRoom(room,id,now);
const pending = (room,id,now=T) => read(room,id,now).private.seatRequest;
function act(room,id,type,body = {},now = T) {
  applyAction(room,id,{type,phaseId:room.phaseId,...body},now);
}
const rejects = (code, fn) => assert.throws(fn,error => error.code === code);
function propose(room,from,to,now=T) {
  act(room,from,'requestSeatSwap',{target:to,seat:seats(room)[to]},now);
  return pending(room,from,now);
}

test('each guest can claim an empty chair or trade directly with AI, but nobody can relocate another human', () => {
  const r = lobby(3,7,2);
  const [a,b] = r.players.filter(p => p.isBot);
  const bobSeat = seats(r).h2;
  act(r,'h2','takeSeat',{seat:7,occupant:null});
  assert.equal(seats(r).h2,7);
  rejects('SEAT_CHANGED',()=>act(r,'h3','takeSeat',{seat:7,occupant:null}));
  rejects('ILLEGAL_TARGET',()=>act(r,'h1','takeSeat',{seat:7,occupant:'h2'}));
  rejects('ILLEGAL_TARGET',()=>act(r,'h1','moveSeat',{target:'h2',seat:bobSeat,occupant:null}));
  rejects('HOST_ONLY',()=>act(r,'h3','moveSeat',{target:a.id,seat:bobSeat,occupant:null}));
  rejects('BAD_INPUT',()=>act(r,'h3','takeSeat',{seat:bobSeat}));
  rejects('BAD_INPUT',()=>act(r,'h3','takeSeat',{seat:8,occupant:null}));
  rejects('STALE_PHASE',()=>act(r,'h3','takeSeat',{phaseId:'old',seat:bobSeat,occupant:null}));
  const before = a.seat;
  act(r,'h2','takeSeat',{seat:a.seat,occupant:a.id});
  assert.equal(seats(r).h2,before);
  assert.equal(a.seat,7);
  act(r,'h1','moveSeat',{target:a.id,seat:bobSeat,occupant:null});
  act(r,'h1','moveSeat',{target:a.id,seat:b.seat,occupant:b.id});
  assert.equal(b.seat,bobSeat);
  rejects('ILLEGAL_TARGET',()=>act(r,'h1','moveSeat',{target:a.id,seat:before,occupant:'h2'}));
  assert.equal(new Set(Object.values(seats(r))).size,r.players.length);
});

test('human swap is scoped to the pair, rejects duplicates, survives reconnect and requires the intended recipient', () => {
  const r = lobby();
  for(const p of r.players) act(r,p.id,'ready',{ready:true});
  const original = seats(r), chat = structuredClone(r.chat);
  const a = propose(r,'h2','h3');
  assert.deepEqual(a,{id:a.id,kind:'swap',from:'h2',to:'h3',fromSeat:2,toSeat:3,expiresAt:T+45000,
    required:['h2','h3'],accepted:['h2']});
  assert.deepEqual(seats(r),original);
  assert.deepEqual(pending(r,'h3'),a);
  assert.equal(pending(r,'h1'),null);
  assert.equal(JSON.stringify(read(r,'h4')).includes(a.id),false);
  assert.deepEqual(r.chat,chat);
  rejects('SEAT_PENDING',()=>propose(r,'h2','h3'));
  rejects('SEAT_PENDING',()=>propose(r,'h3','h4'));
  rejects('SEAT_PENDING',()=>act(r,'h1','shuffleSeats'));
  rejects('SEAT_EXPIRED',()=>act(r,'h1','respondSeatRequest',{id:a.id,accept:true}));
  rejects('ACCESS',()=>act(r,'h3','cancelSeatRequest',{id:a.id}));
  rejects('ACCESS',()=>act(r,'h2','respondSeatRequest',{id:a.id,accept:true}));
  const saved = JSON.parse(JSON.stringify(r));
  touchPlayer(saved,'h3',T+2000);
  assert.deepEqual(pending(saved,'h3',T+2000),a);
  act(saved,'h3','respondSeatRequest',{id:a.id,accept:true},T+2001);
  assert.deepEqual(seats(saved),{h1:1,h2:3,h3:2,h4:4});
  assert.equal(pending(saved,'h3',T+2002),null);
  assert.ok(saved.players.every(p=>!p.ready));
  rejects('SEAT_EXPIRED',()=>act(saved,'h3','respondSeatRequest',{id:a.id,accept:true},T+2002));
});

test('separate pairs can negotiate independently; cancel, decline, expiry, moves, kicks and game start terminate requests', () => {
  const r = lobby(4,5);
  let a = propose(r,'h1','h2');
  let b = propose(r,'h3','h4');
  assert.equal(pending(r,'h4').id,b.id);
  act(r,'h2','respondSeatRequest',{id:a.id,accept:false});
  assert.equal(pending(r,'h1'),null);
  assert.equal(pending(r,'h3').id,b.id);
  act(r,'h3','cancelSeatRequest',{id:b.id});
  b = propose(r,'h3','h4');
  assert.equal(pending(r,'h3',b.expiresAt),null);
  assert.equal(advanceClock(r,b.expiresAt-1),false);
  assert.equal(advanceClock(r,b.expiresAt),true);
  assert.equal(advanceClock(r,b.expiresAt+1),false);
  rejects('SEAT_EXPIRED',()=>act(r,'h4','respondSeatRequest',{id:b.id,accept:true},b.expiresAt+1));
  a = propose(r,'h1','h2');
  act(r,'h2','takeSeat',{seat:5,occupant:null});
  assert.equal(pending(r,'h1'),null);
  b = propose(r,'h3','h4');
  act(r,'h1','kick',{target:'h3'});
  assert.equal(pending(r,'h4'),null);
  joinRoom(r,'h5','Five',T);
  joinRoom(r,'h6','Six',T);
  a = propose(r,'h1','h2');
  for (const p of r.players) act(r,p.id,'ready',{ready:true});
  act(r,'h1','start');
  assert.equal(pending(r,'h2'),null);
  rejects('WRONG_PHASE',()=>act(r,'h2','respondSeatRequest',{id:a.id,accept:true}));
  for (const command of ['takeSeat','moveSeat','shuffleSeats','requestSeatSwap','cancelSeatRequest'])
    rejects('WRONG_PHASE',()=>act(r,'h1',command));
});

test('shuffle requires all actual humans and never uses an obsolete table or outstanding ballot', () => {
  const r = lobby(3,8,2);
  const initial = seats(r);
  rejects('HOST_ONLY',()=>act(r,'h2','shuffleSeats'));
  act(r,'h1','shuffleSeats');
  let request = pending(r,'h2');
  assert.equal(request.kind,'shuffle');
  assert.deepEqual(request.required,['h1','h2','h3']);
  assert.deepEqual(request.accepted,['h1']);
  assert.equal(pending(r,r.players.find(p => p.isBot).id),null);
  act(r,'h2','respondSeatRequest',{id:request.id,accept:true});
  assert.deepEqual(seats(r),initial);
  rejects('DUPLICATE',()=>act(r,'h2','respondSeatRequest',{id:request.id,accept:true}));
  act(r,'h3','respondSeatRequest',{id:request.id,accept:false});
  assert.deepEqual(seats(r),initial);
  assert.equal(pending(r,'h2'),null);
  for (const change of [
    ()=>joinRoom(r,'later','Late',T),
    ()=>act(r,'later','leave'),
    ()=>act(r,'h1','settings',{settings:{capacity:9}}),
    ()=>act(r,'h1','settings',{settings:{botCount:1}}),
  ]) {
    act(r,'h1','shuffleSeats');
    request = pending(r,'h2');
    act(r,'h2','respondSeatRequest',{id:request.id,accept:true});
    change();
    assert.equal(pending(r,'h3'),null);
    rejects('SEAT_EXPIRED',()=>act(r,'h3','respondSeatRequest',{id:request.id,accept:true}));
  }
  act(r,'h1','shuffleSeats');
  request = pending(r,'h2');
  act(r,'h2','respondSeatRequest',{id:request.id,accept:true});
  act(r,'h3','respondSeatRequest',{id:request.id,accept:true});
  assert.equal(pending(r,'h2'),null);
  assert.equal(new Set(r.players.map(p=>p.seat)).size,r.players.length);
  assert.ok(r.players.every((p,i)=>p.seat>=1 && p.seat<=9 && (!i || p.seat>r.players[i-1].seat)));
});

test('resize preserves other human chairs, trims excess bots and repacks only consenting host and bots', () => {
  const r = lobby(2,10,4);
  act(r,'h2','takeSeat',{seat:10,occupant:null});
  rejects('SEAT_CHANGED',()=>act(r,'h1','settings',{settings:{capacity:5}}));
  assert.equal(r.settings.capacity,10);
  assert.equal(seats(r).h2,10);
  const ai = r.players.find(p=>p.isBot);
  act(r,'h2','takeSeat',{seat:ai.seat,occupant:ai.id});
  const bobSeat = seats(r).h2;
  act(r,'h1','takeSeat',{seat:9,occupant:null});
  act(r,'h1','settings',{settings:{capacity:5}});
  assert.equal(seats(r).h2,bobSeat);
  assert.equal(r.settings.botCount,3);
  assert.deepEqual(r.players.map(p=>p.seat),[1,2,3,4,5]);
});

test('private requests and legacy seat order survive saving without upgrading in-progress rules', () => {
  const r = lobby(3,6);
  delete r.flowVersion;
  delete r.seatRequests;
  for (const player of r.players) delete player.seat;
  act(r,'h1','requestSeatSwap',{target:'h2',seat:2});
  const a = pending(r,'h1');
  // A V0 read projects seat numbers by roster order until its first seat action.
  assert.equal(a.fromSeat,1);
  assert.equal(a.toSeat,2);
  act(r,'h2','respondSeatRequest',{id:a.id,accept:true});
  assert.deepEqual(seats(r),{h1:2,h2:1,h3:3});
});

test('solo practice can take a bot chair, shuffle immediately and shrink without losing its session', () => {
  const created=practiceTransition(null,{type:'start',name:'Practice',settings:{capacity:10}},T);
  const save=created.save;
  const original=created.value.state;
  const bot=original.players.find(p=>p.seat===10);
  function action(type,body={}) {
    return practiceTransition(save,{type:'action',token:save.token,requestId:crypto.randomUUID(),
      action:{type,phaseId:original.phaseId,...body}},T+1000).value.state;
  }
  const moved=action('takeSeat',{seat:10,occupant:bot.id});
  assert.equal(moved.players.find(p=>p.id===original.me).seat,10);
  const resized=action('settings',{settings:{capacity:5}});
  assert.equal(resized.players.length,5);
  assert.deepEqual(resized.players.map(p=>p.seat),[1,2,3,4,5]);
  const remixed=action('shuffleSeats');
  assert.equal(remixed.private.seatRequest,null);
  const restored=practiceTransition(structuredClone(save),{type:'restore'},T+3000).value.state;
  assert.deepEqual(restored.players,remixed.players);
});
