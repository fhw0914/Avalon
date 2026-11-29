import {createRoom, applyAction, viewRoom, touchPlayer} from './game.mjs';
import {advanceBots} from './bots.mjs';

// This authority exists only inside the solo worker. Online rooms never import it.
// Every response passes through the same seat projection as a multiplayer response.
function fail(code) { throw Object.assign(new Error(code),{code}); }
function presented(save,now) {
  return {code:'practice',local:true,token:save.token,playerId:save.playerId,revision:save.revision,
    state:save.room.players.some(p=>p.id===save.playerId) ? viewRoom(save.room,save.playerId,now) : null};
}
export function practiceTransition(previous,command,now=Date.now()) {
  if (command.type==='start') {
    const playerId=crypto.randomUUID();
    const capacity=command.settings?.capacity ?? 5;
    const settings={...command.settings,capacity,botCount:capacity-1,takeover:false};
    const room=createRoom('practice',playerId,command.name,settings,now);
    const save={version:1,room,playerId,token:crypto.randomUUID(),revision:1,recent:[]};
    return {value:presented(save,now),save};
  }
  if (!previous) {
    if (command.type==='restore') return {value:null};
    fail('ROOM_NOT_FOUND');
  }
  if (previous.version!==1) fail('UNAVAILABLE');
  const {room,playerId}=previous;
  if (command.type!=='restore' && command.token!==previous.token) fail('ACCESS');
  const seat=room.players.find(p=>p.id===playerId);
  if (!seat || seat.isBot) fail('ACCESS');
  if (command.type==='action' && previous.recent.includes(command.requestId)) {
    return {value:presented(previous,now)};
  }
  let changed=false;
  if (command.type==='action' || command.type==='restore' || seat.lastSeenAt===null ||
      now-seat.lastSeenAt >= 12000 || seat.botControlled) {
    touchPlayer(room,playerId,now);
    changed=true;
  }
  if (command.type==='action') {
    if (typeof command.requestId!=='string' || !/^[A-Za-z0-9_-]{8,100}$/.test(command.requestId)) fail('BAD_INPUT');
    let action=command.action;
    // Resizing an offline table always reserves exactly one seat for the human.
    if (action?.type==='settings' && action.settings) {
      action={...action,settings:{...action.settings,takeover:false,
        ...(action.settings.capacity===undefined?{}:{botCount:action.settings.capacity-1})}};
    }
    applyAction(room,playerId,action,now);
    previous.recent.push(command.requestId);
    if (previous.recent.length>64) previous.recent.shift();
    changed=true;
  } else if (command.type==='state' || command.type==='restore') {
    if (advanceBots(room,now)) changed=true;
  } else fail('BAD_INPUT');
  if (changed) previous.revision++;
  const value=presented(previous,now);
  return {value,...(changed ? {save:value.state ? previous : null} : {})};
}
