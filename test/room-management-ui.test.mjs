import test from 'node:test';
import assert from 'node:assert/strict';
import {roomText} from '../public/play-i18n.js';
import {playerMenu,removalConfirmation,managementSettings,roomNotices} from '../public/room-management.js';
import {selectLobbySeat} from '../public/seating.js';
import {victory} from '../public/phase-actions.js';

function state(lang='en') {
  return {ctx:{lang},managedId:'p2',t:(k,p)=>roomText(lang,k,p),
    v:{hostId:'p1',me:'p1',phase:'lobby',settings:{takeover:false},chat:[],
      players:[{id:'p1',name:'Host',seat:1,online:true},{id:'p2',name:'<Guest>',seat:5,online:true}],
      private:{bans:[],seatRequest:null,hostTransfer:null}}};
}

test('host opens the seat menu without sending a command and sees escaped names in both confirmations',()=>{
  for(const lang of ['en','zh']){
    const s=state(lang);
    selectLobbySeat(s,{dataset:{lobbySeat:'5',seatOccupant:'p2'}},()=>assert.fail('click submitted a mutation'),()=>{});
    assert.equal(s.modal,'managePlayer');
    let menu=playerMenu(s)[1];
    for(const action of ['manageSwap','offerHost','removePlayer','banPlayer'])assert.ok(menu.includes('data-room-action="'+action+'"'));
    for(const ban of [false,true]){
      s.banTarget=ban;
      assert.match(removalConfirmation(s)[1],/5.+&lt;Guest&gt;/);
      assert.match(removalConfirmation(s)[1],/doKick/);
    }
    s.v.private.seatRequest={id:'pending'};
    menu=playerMenu(s)[1];
    assert.match(menu,/data-room-action="manageSwap"[^>]+disabled/);
    assert.doesNotMatch(menu,/data-room-action="removePlayer"[^>]+disabled/);
    s.v.me='p2';delete s.v.private.bans;
    assert.equal(playerMenu(s),null);
    assert.equal(managementSettings(s),'');
  }
});

test('formal-game removal explicitly communicates its consequence, and an aborted game names no winner',()=>{
  const s=state();
  s.v.phase='vote';
  assert.doesNotMatch(playerMenu(s)[1],/manageSwap|offerHost/);
  assert.match(removalConfirmation(s)[1],/end the game without a winner/);
  s.v.settings.takeover=true;
  assert.match(removalConfirmation(s)[1],/AI will take over the same seat and role/);
  s.v.players[1].accessRevoked=true;
  assert.equal(playerMenu(s),null);
  s.v.phase='ended';s.v.winner=null;
  assert.match(victory(s),/without a winner/);
  assert.doesNotMatch(victory(s),/Evil wins/);
});

test('warnings surface at five minutes and again in the final minute, and the hard deadline has no extension',()=>{
  const s=state(),now=1_000_000;
  s.v.lifecycle={expiresAt:now+6*60_000,reason:'idle',canExtend:true};
  assert.equal(roomNotices(s,now),'');
  const early=roomNotices(s,now+60_000);
  assert.match(early,/within 5 min/);assert.match(early,/keepRoom/);
  const late=roomNotices(s,now+5*60_000);
  assert.match(late,/within 1 min/);assert.match(late,/data-urgent="true"/);
  s.v.lifecycle.reason='max-age';
  assert.match(roomNotices(s,now+60_000),/lifetime limit/);
  assert.doesNotMatch(roomNotices(s,now+60_000),/keepRoom/);
  s.v.private.hostTransfer={id:'offer',to:'p2',from:'p1',expiresAt:now+60_000};
  assert.doesNotMatch(roomNotices(s,now),/acceptHost/);
  s.v.me='p2';assert.match(roomNotices(s,now),/acceptHost/);
  assert.doesNotMatch(roomNotices(s,now+61_000),/acceptHost/);
});
