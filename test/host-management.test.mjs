import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoom,joinRoom,applyAction,viewRoom,touchPlayer,reconcileHost,advanceClock} from '../server/game.mjs';
import {advanceBots} from '../server/bots.mjs';

const T = 1_800_000_000_000;
const room = (settings={}) => createRoom('151617','a','Host',settings,T,'hashA');
const add = (r,id,time=T) => joinRoom(r,id,id,time,'hash'+id);
const act = (r,id,type,fields={},now=T) => applyAction(r,id,{type,phaseId:r.phaseId,...fields},now);
const denied = (code,fn) => assert.throws(fn,e=>e.code===code);

test('only host may remove or ban; lobby seats released, anonymous room-scoped bans survive renaming and rematches',()=>{
  const r=room();
  add(r,'b'); add(r,'c');
  const seat = r.players.find(p=>p.id==='b').seat;
  denied('HOST_ONLY',()=>act(r,'c','kick',{target:'b',ban:true}));
  act(r,'a','kick',{target:'b'});
  const rejoin='new_b';
  joinRoom(r,rejoin,'New name',T,'hashb');
  assert.equal(r.players.find(p=>p.id===rejoin).seat,seat);
  act(r,'a','kick',{target:rejoin,ban:true});
  denied('ROOM_BANNED',()=>joinRoom(r,'changed','Different',T,'hashb'));
  const otherRoom=room();
  assert.doesNotThrow(()=>joinRoom(otherRoom,'changed','Different',T,'hashb'));
  const ban=viewRoom(r,'a',T).private.bans[0];
  assert.equal(ban.name,'New name');
  assert.ok(!JSON.stringify(viewRoom(r,'a',T)).includes('hashb'));
  assert.equal(viewRoom(r,'c',T).private.bans,undefined);
  denied('HOST_ONLY',()=>act(r,'c','unban',{target:ban.id}));
  act(r,'a','unban',{target:ban.id});
  joinRoom(r,'changed','Different',T,'hashb');
  assert.equal(viewRoom(r,'a',T).private.bans.length,0);
});

test('host transfer requires the named human to accept a current invitation and leaves the chairs and rules unchanged',()=>{
  const r=room({botCount:1});
  add(r,'b');add(r,'c');
  const seats=r.players.map(p=>[p.id,p.seat]);
  const settings=structuredClone(r.settings);
  const bot=r.players.find(p=>p.isBot).id;
  denied('ILLEGAL_TARGET',()=>act(r,'a','requestHostTransfer',{target:bot}));
  denied('HOST_ONLY',()=>act(r,'c','requestHostTransfer',{target:'b'}));
  act(r,'a','requestHostTransfer',{target:'b'});
  const offer=viewRoom(r,'b',T).private.hostTransfer;
  assert.equal(viewRoom(r,'c',T).private.hostTransfer,null);
  denied('HOST_TRANSFER_PENDING',()=>act(r,'a','requestHostTransfer',{target:'c'}));
  denied('ACCESS',()=>act(r,'c','respondHostTransfer',{id:offer.id,accept:true}));
  denied('HOST_TRANSFER_EXPIRED',()=>act(r,'b','respondHostTransfer',{id:offer.id,accept:true},offer.expiresAt));
  act(r,'b','respondHostTransfer',{id:offer.id,accept:false});
  assert.equal(r.hostId,'a');
  act(r,'a','requestHostTransfer',{target:'b'});
  act(r,'b','respondHostTransfer',{id:r.hostTransfer.id,accept:true});
  assert.equal(r.hostId,'b');
  assert.equal(r.hostTransfer,null);
  denied('HOST_ONLY',()=>act(r,'a','settings',{settings:{capacity:7}}));
  assert.deepEqual(r.settings,settings);
  assert.deepEqual(r.players.map(p=>[p.id,p.seat]),seats);
  assert.equal(r.chat.at(-1).event,'hostChanged');
  assert.equal(r.chat.at(-1).data.name,'b');
});

test('disconnect grace, explicit leave and election use human join order despite subsequent seat swaps',()=>{
  const r=room({botCount:1});
  add(r,'older',T+10); add(r,'newer',T+20);
  const a=r.players.find(p=>p.id==='older'), b=r.players.find(p=>p.id==='newer');
  [a.seat,b.seat]=[b.seat,a.seat];
  r.players.sort((x,y)=>x.seat-y.seat);
  touchPlayer(r,'older',T+119_999);
  touchPlayer(r,'newer',T+119_999);
  assert.equal(reconcileHost(r,T+119_999),false);
  assert.equal(r.hostId,'a');
  touchPlayer(r,'a',T+119_999);
  assert.equal(reconcileHost(r,T+120_000),false);
  touchPlayer(r,'older',T+239_999);
  touchPlayer(r,'newer',T+239_999);
  assert.equal(reconcileHost(r,T+239_999),true);
  assert.equal(r.hostId,'older');
  touchPlayer(r,'a',T+240_000);
  assert.equal(r.hostId,'older');
  act(r,'older','leave',{},T+240_001);
  assert.equal(r.hostId,'a');
  act(r,'a','leave',{},T+240_002);
  assert.equal(r.hostId,'newer');
  act(r,'newer','leave',{},T+240_003);
  assert.equal(r.hostId,null);
  assert.deepEqual(r.players,[]);
  add(r,'arrival',T+250_000);
  assert.equal(r.hostId,'arrival');
});

function active(takeover) {
  const r=room({takeover,botSpeed:'fast',voiceMode:'free'});
  for (const id of ['b','c','d','e']) add(r,id);
  for (const p of r.players) act(r,p.id,'ready',{ready:true});
  act(r,'a','start');
  for (const p of r.players) act(r,p.id,'confirm');
  act(r,r.leaderId,'initialTeam',{team:['b','c'],quest:1});
  act(r,r.leaderId,'finalTeam',{team:['b','c'],quest:1});
  return r;
}

test('midgame removal with takeover preserves seat, role, knowledge and sealed ballot; AI completes remaining moves',()=>{
  const r=active(true);
  act(r,'b','vote',{approve:true});
  const before=structuredClone({roles:r.roles,inspections:r.inspections,votes:r.votes,team:r.team,leaderId:r.leaderId});
  const seat=r.players.find(p=>p.id==='b').seat;
  denied('STALE_PHASE',()=>act(r,'a','kick',{target:'b',phaseId:'lobby'}));
  act(r,'a','kick',{target:'b',ban:true});
  assert.equal(r.phase,'vote');
  assert.deepEqual({roles:r.roles,inspections:r.inspections,votes:r.votes,team:r.team,leaderId:r.leaderId},before);
  const p=r.players.find(p=>p.id==='b');
  assert.equal(p.seat,seat);assert.equal(p.botControlled,true);assert.equal(p.accessRevoked,true);
  denied('REMOVED',()=>touchPlayer(r,'b',T+2000));
  denied('REMOVED',()=>viewRoom(r,'b',T));
  denied('REMOVED',()=>act(r,'b','vote',{approve:false}));
  assert.equal(viewRoom(r,'b',T,'bot').voice.canReceive,false);
  for (const id of ['a','c','d','e']) act(r,id,'vote',{approve:true});
  assert.equal(r.history[0].votes.b,true);
  const next=r.revealState.endsAt;
  advanceClock(r,next);
  advanceBots(r,next+3000);
  assert.ok(Object.hasOwn(r.cards,'b'));
});

test('without takeover, removal ends the game without awarding a winner or losing submitted cards; rematch frees the seat',()=>{
  const r=active(false);
  for (const p of r.players) act(r,p.id,'vote',{approve:true});
  advanceClock(r,r.revealState.endsAt);
  act(r,'b','mission',{success:true});
  const ids=r.players.map(p=>p.id), oldRoles={...r.roles}, history=structuredClone(r.history);
  act(r,'a','kick',{target:'b',ban:true});
  assert.deepEqual(r.players.map(p=>p.id),ids);
  assert.deepEqual(r.roles,oldRoles); assert.deepEqual(r.cards,{b:true}); assert.deepEqual(r.history,history);
  assert.equal(r.phase,'ended'); assert.equal(r.winner,null); assert.equal(r.ending,'hostEnded');
  assert.equal(viewRoom(r,'c',T).revealed,null);
  assert.ok(!JSON.stringify(viewRoom(r,'a',T)).includes('hashb'));
  denied('REMOVED',()=>touchPlayer(r,'b'));
  act(r,'a','rematch');
  assert.equal(r.players.some(p=>p.id==='b'),false);
  denied('ROOM_BANNED',()=>joinRoom(r,'new_b','b',T,'hashb'));
  assert.equal(r.phase,'lobby');
});

test('aborting during reveal cancels pending phase progression and never grants game leadership to the host',()=>{
  const r=active(false);
  for (const p of r.players) act(r,p.id,'vote',{approve:true});
  const leader=r.leaderId;
  const next=r.revealState.endsAt;
  denied('HOST_ONLY',()=>act(r,'b','endGame'));
  act(r,'a','endGame');
  assert.equal(r.leaderId,leader);
  assert.equal(r.phase,'ended');
  assert.equal(advanceClock(r,next+10_000),false);
  assert.equal(r.phase,'ended');
  assert.deepEqual(r.results,[]);
});
