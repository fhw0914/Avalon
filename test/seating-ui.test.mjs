import test from 'node:test';
import assert from 'node:assert/strict';
import {roomText} from '../public/play-i18n.js';
import {lobbySeat, lobbySeatTools, pickBotDestination, refreshSeatTimer, resetBotDestination, seatingAction, seatingModal, seatingUpdate, selectLobbySeat} from '../public/seating.js';

function state(me='first',lang='en'){
  const players=[{id:'first',name:'Ada',seat:1},{id:'bot',name:'Birch',seat:2,isBot:true},{id:'second',name:'Oak <oak>',seat:4}];
  return {v:{phase:'lobby',me,hostId:'first',settings:{capacity:5},players,private:{seatRequest:null}},
    t:(key,args)=>roomText(lang,key,args),ctx:{lang,toast(message){this.notice=message;}}};
}
const tile=(seat,id)=>({dataset:{lobbySeat:String(seat),seatOccupant:id??''}});
const noop=()=>{};

test('empty and AI controls take exactly the clicked seat; a human click requires a second explicit action',()=>{
  const s=state(),sent=[];
  const act=(_s,type,fields)=>sent.push({type,...fields});
  selectLobbySeat(s,tile(3,null),act,noop);
  selectLobbySeat(s,tile(2,'bot'),act,noop);
  selectLobbySeat(s,tile(4,'second'),act,noop);
  assert.deepEqual(sent,[{type:'takeSeat',seat:3,occupant:null},{type:'takeSeat',seat:2,occupant:'bot'}]);
  assert.equal(s.modal,'askSeatSwap');
  const [title,body]=seatingModal(s);
  assert.equal(title,'Request seat swap');
  assert.ok(body.includes('Oak &lt;oak&gt;'));
  seatingAction(s,'requestSeatSwap',null,act,noop);
  assert.deepEqual(sent.at(-1),{type:'requestSeatSwap',seat:4,target:'second'});
  selectLobbySeat(s,tile(4,null),act,noop);
  assert.equal(sent.length,3);
  assert.ok(s.ctx.notice.includes('changed'));
  selectLobbySeat(s,tile(1,'first'),act,noop);
  assert.equal(s.modal,'seatReadback');
  const zh=state('second','zh');
  assert.ok(lobbySeat(zh,null,3,'','','').includes('入座 3 号'));
});

test('swap and shuffle notices present only the viewer’s valid choice and bind it to the displayed request',()=>{
  const s=state('second'),sent=[];
  const req={id:'test123',kind:'swap',from:'first',to:'second',required:['first','second'],accepted:['first'],expiresAt:Date.now()+45_000};
  s.v.private.seatRequest=req;
  const notice=lobbySeatTools(s);
  assert.ok(notice.includes('Ada would like to swap seats'));
  assert.ok(notice.includes('data-room-action="acceptSeatRequest"'));
  assert.ok(notice.includes('data-room-action="declineSeatRequest"'));
  assert.ok(!notice.includes('data-room-action="cancelSeatRequest"'));
  const clicked=id=>({closest:()=>({dataset:{requestId:id}})});
  const act=(_s,type,fields)=>sent.push({type,...fields});
  seatingAction(s,'acceptSeatRequest',clicked('old'),act,noop);
  seatingAction(s,'acceptSeatRequest',clicked(req.id),act,noop);
  req.expiresAt=Date.now()-1;
  seatingAction(s,'declineSeatRequest',clicked(req.id),act,noop);
  assert.deepEqual(sent,[{type:'respondSeatRequest',id:req.id,accept:true}]);
  req.kind='shuffle';req.expiresAt=Date.now()+45_000;
  req.accepted.push('second');req.required.push('third');
  assert.ok(lobbySeatTools(s).includes('2/3 agreed'));
  assert.ok(lobbySeatTools(s).includes('You agreed'));
  s.v.me='first';
  assert.ok(lobbySeatTools(s).includes('data-room-action="cancelSeatRequest"'));
});

test('host AI management omits all humans; random seats require a separate confirmation',()=>{
  const s=state(),sent=[];
  const act=(_s,type,fields)=>sent.push({type,...fields});
  seatingAction(s,'shuffleSeats',null,act,noop);
  assert.deepEqual(sent,[]);assert.equal(s.modal,'shuffleConfirm');
  assert.ok(seatingModal(s)[1].includes('every human agrees'));
  seatingAction(s,'confirmShuffle',null,act,noop);
  assert.deepEqual(sent,[{type:'shuffleSeats'}]);
  seatingAction(s,'arrangeSeats',null,act,noop);
  resetBotDestination(s,'bot');pickBotDestination(s,3);
  const body=seatingModal(s)[1];
  assert.ok(body.includes('value="bot"')&&body.includes('value="3" selected'));
  assert.ok(!body.includes('value="first"')&&!body.includes('value="1"')&&!body.includes('value="4"'));
  seatingAction(s,'moveSeat',null,act,noop);
  assert.deepEqual(sent.at(-1),{type:'moveSeat',target:'bot',seat:3,occupant:null});
  s.v.players[2].seat=3;
  assert.ok(seatingModal(s)[1].includes(' disabled'));
  s.v.me='second';
  assert.ok(!lobbySeatTools(s).includes('data-room-action="arrangeSeats"'));
});

test('an expired consent disables its controls between polls; a changed destination resets the host picker',()=>{
  const s=state();
  const buttons=[{disabled:false},{disabled:false}];
  const timer={dataset:{seatDeadline:String(Date.now()-1)},closest:()=>({querySelectorAll:()=>buttons})};
  s.root={querySelector:()=>timer};
  refreshSeatTimer(s);
  assert.equal(timer.textContent,'Time elapsed');
  assert.ok(buttons.every(el=>el.disabled));
  resetBotDestination(s,'bot');pickBotDestination(s,3);
  s.modal='arrangeSeats';
  const previous=structuredClone(s.v);
  s.v.players[2].seat=3;
  seatingUpdate(s,previous);
  assert.equal(s.seatNumber,2);
  assert.equal(s.seatOccupant,'bot');
});
