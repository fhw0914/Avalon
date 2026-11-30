// Channel admission and the speaking clock use the same authoritative room as the game.
export const VOICE_DEFAULTS = {
  voiceEnabled: true, voiceMode: 'sequential', voiceDuringVote: false, voiceTurnSeconds: 0
};
const evilRoles = new Set(['assassin','morgana','mordred','minion','oberon']);
function reject(code) { throw Object.assign(new Error(code), {code}); }

export function validateVoiceSettings(settings) {
  if (typeof settings.voiceEnabled !== 'boolean' || typeof settings.voiceDuringVote !== 'boolean' ||
      !['free','sequential'].includes(settings.voiceMode) || !Number.isInteger(settings.voiceTurnSeconds) ||
      (settings.voiceTurnSeconds !== 0 && settings.voiceTurnSeconds < 5) || settings.voiceTurnSeconds > 300) reject('INVALID_CONFIG');
}

function clock(room, settings, now) {
  const state = room.voiceClock?.phase === room.phaseId ? room.voiceClock : null;
  const started = state?.since ?? room.phaseSince;
  const duration = settings.voiceTurnSeconds * 1000;
  const elapsed = duration > 0 ? Math.max(0, Math.floor((now - started) / duration)) : 0;
  const index = (state?.index ?? 0) + elapsed;
  return {index, speakerId:room.players[index]?.id ?? null, endsAt:duration > 0 ? started+(elapsed+1)*duration : null};
}

// V2 keeps the cursor in the committed game state. A voice peer's clock can never
// silently move its speaker while the room waits for the current bot's audio.
export const RECONNECT_GRACE = 60_000;
const HOST_SKIP_DELAY = 5 * 60_000;

export function discussionView(room,id,now = Date.now()) {
  if (room.settings.voiceMode === 'free') {
    return {order:[],speakerId:null,nextSpeakerId:null,completed:[],endsAt:null,canSkip:false};
  }
  const order = room.speakingOrder ?? [];
  let index = null, speakerId = null, nextSpeakerId = null, endsAt = null, completed = [];
  if (room.phase === 'discussion') {
    index = room.speechIndex;
    speakerId = order[index] ?? null;
    nextSpeakerId = order[index+1] ?? null;
    completed = order.slice(0,index);
    endsAt = room.speechEndsAt;
  } else if (room.phase === 'initialTeam' || room.phase === 'finalTeam') {
    speakerId = room.leaderId;
    if (room.phase === 'initialTeam') nextSpeakerId = order[0] ?? null;
    else completed = order.slice(0,-1);
  } else if (room.phase === 'freeDiscussion') {
    nextSpeakerId = room.leaderId;
    completed = order.slice(0,-1);
  } else if (!['lobby','reveal','discussion'].includes(room.phase)) {
    completed = order;
  }
  const canSkip = room.phase === 'discussion' && id === room.hostId && id !== speakerId &&
    !room.playbackGate && now - (room.speechStartedAt ?? room.phaseSince) >= HOST_SKIP_DELAY;
  return {order,speakerId,nextSpeakerId,completed,endsAt,canSkip};
}

function floor(room,id,now) {
  const settings = {...VOICE_DEFAULTS,...room.settings};
  let channel = 'off', speakerId = null, endsAt = null;
  if (room.flowVersion === 2) {
    ({speakerId,endsAt} = discussionView(room,id,now));
    if (endsAt && room.playbackGate) endsAt = Math.max(endsAt,room.playbackGate.endsAt);
  } else if (room.phase === 'propose' && room.settings.voiceMode === 'sequential') {
    // An in-progress V1 game keeps its existing cursor. Once it reaches the end,
    // the legacy leader can confirm the team and microphones stay silent.
    const turn = clock(room,settings,now);
    speakerId = turn.speakerId;
    if (speakerId) endsAt = turn.endsAt;
  }
  if (room.players.some(p=>p.id===id)) {
    if (['lobby','ended'].includes(room.phase) || (room.flowVersion === 2 && settings.voiceMode==='free' &&
        ['initialTeam','discussion','finalTeam'].includes(room.phase))) channel = 'public';
    else if (['initialTeam','discussion','finalTeam','propose'].includes(room.phase) && speakerId)
      channel = 'public';
    else if (room.phase === 'assassinate' && evilRoles.has(room.roles[id])) channel = 'evil';
  }
  if (room.phase === 'discussion' && !room.playbackGate && endsAt && now >= endsAt) channel = 'off';
  return {channel,speakerId,endsAt};
}

export function conversationView(room,id,now=Date.now()) {
  const {channel,speakerId} = floor(room,id,now);
  // An old match that completed its speaking queue can still type a final
  // proposal. Its leader never receives a new microphone grant for that step.
  if (room.phase==='propose' && room.flowVersion!==2 && !speakerId)
    return {channel:'public',canPost:id===room.leaderId};
  return {channel,canPost:channel!=='off' && (!speakerId || speakerId===id)};
}

export function voiceView(room, id, now = Date.now()) {
  const p = room.players.find(player => player.id === id);
  const grant = floor(room,id,now);
  const {speakerId,endsAt} = grant;
  const channel = room.settings.voiceEnabled===false ? 'off' : grant.channel;
  const human = !!p && !p.isBot && !p.botControlled && p.lastSeenAt !== null;
  const epoch = [room.phaseId, room.voiceEpoch ?? '0', channel, speakerId ?? '-'].join(':');
  return {
    channel, epoch, mode:speakerId ? 'sequential' : 'free', speakerId, endsAt,
    canReceive:channel !== 'off' && human,
    canSend:channel !== 'off' && human && (!speakerId || speakerId === id)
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
  if (!p || caller === target || !policy.canReceive) return false;
  if (policy.speakerId && ![caller,target].includes(policy.speakerId)) return false;
  const peer = voiceView(room,target,now);
  return peer.canReceive && peer.epoch === policy.epoch;
}
