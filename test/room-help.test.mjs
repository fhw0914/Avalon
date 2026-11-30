import assert from 'node:assert/strict';
import test from 'node:test';
import {createRoom,viewRoom} from '../server/game.mjs';
import {helpPanel} from '../public/room-help.js';
import {roomText} from '../public/play-i18n.js';

function help(v,lang) {
  return helpPanel({v,ctx:{lang},t:(key)=>roomText(lang,key)});
}

test('room help uses the current public deck, quest sizes, vote threshold and bilingual phase guidance',()=>{
  const small=viewRoom(createRoom('213540','host','Host'),'host');
  const large=viewRoom(createRoom('213541','host','Host',{capacity:10,preset:'recommended'}),'host');
  assert.match(help(small,'zh'),/至少需要 3 票赞成/);
  assert.match(help(small,'en'),/one Fail card is enough/);
  assert.doesNotMatch(help(small,'en'),/<dt>Morgana/);
  assert.match(help(large,'en'),/needs 6 approvals/);
  assert.match(help(large,'en'),/Quest IV needs two Fail/);
  assert.match(help(large,'en'),/<dt>Morgana<\/dt>/);
  assert.match(help(large,'zh'),/第四项任务需要两张失败牌/);
  assert.ok(help(large,'en').includes(large.questSizes.map(n=>'<td>'+n+'</td>').join('')));
  assert.match(help({...large,phase:'mission'},'zh'),/只有入选队员提交任务牌/);
  assert.match(help({...large,phase:'discussion'},'en'),/starting after the Leader/);
  assert.match(help({...large,phase:'discussion',settings:{...large.settings,voiceMode:'free'}},'en'),/discuss the initial team together/);
});

test('reference is readable without any seat, private identity or action permissions',()=>{
  const v=viewRoom(createRoom('213542','host','Private test nickname'),'host');
  const publicOnly={phase:'assassinate',deck:v.deck,settings:v.settings,questSizes:v.questSizes};
  const restricted=new Proxy(publicOnly,{get(target,key){
    assert.ok(Object.hasOwn(target,key),'Read non-reference field '+String(key));
    return target[key];
  }});
  const markup=help(restricted,'en');
  assert.match(markup,/the Assassin chooses one Good player/);
  assert.doesNotMatch(markup,/Private test nickname/);
  assert.deepEqual([...markup.matchAll(/data-room-action="([^"]+)"/g)].map(x=>x[1]),['rules']);
  assert.doesNotMatch(markup,/<a\s|<input/);
});
