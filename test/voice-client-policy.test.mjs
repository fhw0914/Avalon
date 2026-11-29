import assert from 'node:assert/strict';
import test from 'node:test';
import {canListen, channelLabel, speakerAllowed, transceiverDirection} from '../public/voice-policy.js';

const open={epoch:'public/table',channel:'public',canReceive:true,canSend:true,speakerId:null,endsAt:null};
const floor={...open,speakerId:'four',epoch:'turn/four'};

test('free room voice is two-way, a formal turn negotiates one-way media, and a forbidden audience is inactive',()=>{
  assert.equal(transceiverDirection(open,'four'),'sendrecv');
  assert.equal(transceiverDirection(floor,'four'),'sendonly');
  assert.equal(transceiverDirection({...floor,canSend:false},'five'),'recvonly');
  assert.equal(transceiverDirection({...floor,canSend:false},'four'),'inactive');
  for(const channel of ['off','unknown'])assert.equal(transceiverDirection({...open,channel},'four'),'inactive');
  assert.equal(transceiverDirection({...open,channel:'evil',canReceive:false},'four'),'inactive');
  assert.equal(transceiverDirection({...open,channel:'evil'},'four'),'sendrecv');
});

test('the expected talker and inclusive deadline independently gate actual received audio',()=>{
  assert.equal(speakerAllowed(floor,'four',1000),true);
  assert.equal(speakerAllowed(floor,'five',1000),false);
  assert.equal(speakerAllowed({...floor,endsAt:1001},'four',1000),true);
  assert.equal(speakerAllowed({...floor,endsAt:1000},'four',1000),false);
  assert.equal(speakerAllowed({...floor,canReceive:false},'four',1000),false);
  assert.equal(canListen({...open,epoch:''}),false);
});

test('toolbar descriptions track the authenticated seat and never disclose the private audience to Good',()=>{
  const view={settings:{voiceEnabled:true},me:'four'};
  const label=(phase,policy)=>channelLabel({...view,phase},policy);
  assert.equal(label('lobby',open),'lobbyTalk');
  assert.equal(label('discussion',floor),'yourFloor');
  assert.equal(label('discussion',{...floor,speakerId:'five'}),'seatFloor');
  for(const [phase,key] of Object.entries({reveal:'identitySilent',vote:'ballotSilent',voteReveal:'ballotSilent',mission:'questSilent',missionReveal:'questSilent',lady:'ladySilent',assassinate:'assassinSilent'})){
    assert.equal(label(phase,{...open,channel:'off',canReceive:false}),key);
  }
  assert.equal(label('assassinate',{...open,channel:'evil'}),'assassinTalk');
  assert.equal(label('ended',open),'reviewTalk');
});
