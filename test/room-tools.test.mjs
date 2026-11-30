import test from 'node:test';
import assert from 'node:assert/strict';
import {roomText} from '../public/play-i18n.js';
import {roomToolbar,moreTools,roomSettingsTabs,roomInfo} from '../public/room-tools.js';

function table(){
  const v={me:'host',hostId:'host',phase:'lobby',private:{bans:[]},players:[{id:'host',seat:1,name:'<Host>'}],
    settings:{capacity:5,preset:'recommended',voiceMode:'sequential',voiceTurnSeconds:30},chat:[]};
  return {v,ctx:{lang:'en'},t:(k,p)=>roomText('en',k,p)};
}
test('desktop toolbar groups all tools in three labelled dialogs; phone exposes one labelled More entry',()=>{
  const s=table(),desktop=roomToolbar(s);
  assert.deepEqual([...desktop.matchAll(/data-room-action="([^"]+)"/g)].map(m=>m[1]),['settings','prefs','help']);
  assert.equal(desktop.match(/aria-haspopup="dialog"/g).length,3);
  assert.match(desktop,/Personal &amp; audio/);
  s.narrow=true;s.modal='help';s.menuPath=[{modal:'moreTools',action:'help'}];
  assert.match(roomToolbar(s),/data-room-action="moreTools"/);
  assert.match(roomToolbar(s),/aria-expanded="true"/);
  assert.equal(roomToolbar(s).match(/data-room-action=/g).length,1);
  assert.deepEqual([...moreTools(s).matchAll(/data-room-action="([^"]+)"/g)].map(m=>m[1]),['settings','prefs','help']);
});
test('only the lobby host edits rules; authenticated management and common room tools survive a running game',()=>{
  const s=table();
  assert.deepEqual(roomSettingsTabs(s),['roomInfo','ruleSettings','aiPlayers','voiceRoom','management']);
  s.v.phase='discussion';
  assert.deepEqual(roomSettingsTabs(s),['roomInfo','management']);
  assert.match(roomToolbar(s),/Room management/);
  s.v.me='guest';delete s.v.private.bans;
  assert.deepEqual(roomSettingsTabs(s),['roomInfo']);
  assert.match(roomToolbar(s),/Room info/);
  assert.match(roomInfo(s),/settings are locked/);
  for(const action of ['roster','invite','copyCode','leave'])assert.match(roomInfo(s),new RegExp('data-room-action="'+action+'"'));
  assert.match(roomInfo(s),/&lt;Host&gt;/);
  s.ctx.local=true;
  assert.doesNotMatch(roomInfo(s),/data-room-action="(?:invite|copyCode)"/);
});
