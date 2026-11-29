// Channel admission and the speaking clock use the same authoritative room as the game.
export const VOICE_DEFAULTS = {
  voiceEnabled: true, voiceMode: 'free', voiceDuringVote: false, voiceTurnSeconds: 45
};
const evilRoles = new Set(['assassin','morgana','mordred','minion','oberon']);
function reject(code) { throw Object.assign(new Error(code), {code}); }

export function validateVoiceSettings(settings) {
  if (typeof settings.voiceEnabled !== 'boolean' || typeof settings.voiceDuringVote !== 'boolean' ||
      !['free','sequential'].includes(settings.voiceMode) || !Number.isInteger(settings.voiceTurnSeconds) ||
      settings.voiceTurnSeconds < 5 || settings.voiceTurnSeconds > 300) reject('INVALID_CONFIG');
}

function clock(room, settings, now) {
  const state = room.voiceClock?.phase === room.phaseId ? room.voiceClock : null;
  const started = state?.since ?? room.phaseSince;
  const duration = settings.voiceTurnSeconds * 1000;
  const elapsed = Math.max(0, Math.floor((now - started) / duration));
  const index = (state?.index ?? 0) + elapsed;
  return {index, speakerId:room.players[index]?.id ?? null, endsAt:started+(elapsed+1)*duration};
}

// V2 keeps the cursor in the committed game state. A voice peer's clock can never
// silently move its speaker while the room waits for the current bot's audio.
export function discussionView(room) {
  const order = room.speakingOrder ?? [];
  let index = null, speakerId = null, nextSpeakerId = null, endsAt = null, completed = [];
  if (room.phase === 'discussion' && room.settings.voiceMode === 'sequential') {
    index = room.speechIndex;
    speakerId = order[index] ?? null;
    nextSpeakerId = order[index+1] ?? null;
    completed = order.slice(0,index);
    endsAt = room.speechEndsAt;
  } else if (room.phase === 'initialTeam' || room.phase === 'finalTeam') {
    speakerId = room.leaderId;
    if (room.phase === 'initialTeam') nextSpeakerId = order[0] ?? null;
    else completed = room.settings.voiceMode === 'sequential' ? order.slice(0,-1) : [];
  } else if (room.phase === 'freeDiscussion') {
    nextSpeakerId = room.leaderId;
    completed = order.slice(0,-1);
  } else if (!['lobby','reveal','discussion'].includes(room.phase)) {
    completed = order;
  }
  return {order,speakerId,nextSpeakerId,completed,endsAt};
}

export function voiceView(room, id, now = Date.now()) {
  const p = room.players.find(player => player.id === id);
  const settings = {...VOICE_DEFAULTS,...room.settings};
  let channel = 'off';
  if (p && settings.voiceEnabled) {
    if (['lobby','ended','propose','initialTeam','discussion','freeDiscussion','finalTeam','voteReveal','missionReveal'].includes(room.phase) ||
        (room.phase === 'vote' && settings.voiceDuringVote)) channel = 'public';
    if (room.phase === 'assassinate' && evilRoles.has(room.roles[id])) channel = 'evil';
  }
  let speakerId = null, endsAt = null;
  if (room.flowVersion === 2) {
    ({speakerId,endsAt} = discussionView(room));
    if (endsAt && room.playbackGate) endsAt = Math.max(endsAt,room.playbackGate.endsAt);
  } else if (channel === 'public' && room.phase === 'propose' && settings.voiceMode === 'sequential') {
    const turn = clock(room, settings, now);
    speakerId = turn.speakerId;
    if (speakerId) endsAt = turn.endsAt;
  }
  // Changing enabled state inside the same lobby also rotates its epoch. Returning from
  // an active game to the lobby gets a fresh phaseId independently.
  if (room.flowVersion === 2 && room.phase === 'discussion' && !room.playbackGate && endsAt && now >= endsAt) {
    // The next state refresh commits the handoff. Expired grants cannot send media in the meantime.
    channel = 'off';
  }
  const epoch = [room.phaseId, room.voiceEpoch ?? '0', channel, speakerId ?? '-'].join(':');
  return {
    channel, epoch, mode:speakerId ? 'sequential' : 'free', speakerId, endsAt,
    canSend:channel !== 'off' && !p?.isBot && !p?.botControlled && (!speakerId || speakerId === id)
  };
}

export function endVoiceTurn(room, id, epoch, now = Date.now()) {
  const v = voiceView(room,id,now);
  if (v.epoch !== epoch) reject('STALE_PHASE');
  if (v.mode !== 'sequential' || room.phase !== 'propose') reject('WRONG_PHASE');
  if (v.speakerId !== id) reject('ACCESS');
  const current = clock(room,{...VOICE_DEFAULTS,...room.settings},now);
  room.voiceClock = {phase:room.phaseId, index:current.index+1, since:now};
}

export function eligibleVoicePeer(room, caller, target, policy, now) {
  const p = room.players.find(player => player.id === target);
  if (!p || p.isBot || p.botControlled || caller === target || policy.channel === 'off') return false;
  if (policy.speakerId && ![caller,target].includes(policy.speakerId)) return false;
  return voiceView(room,target,now).epoch === policy.epoch;
}
