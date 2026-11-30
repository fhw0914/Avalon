// Generated from the canonical offline practice, game and bot modules.
// Regenerate with node scripts/build-practice.mjs.
const mod_voice_rules = (() => {
// Channel admission and the speaking clock use the same authoritative room as the game.
const VOICE_DEFAULTS = {
  voiceEnabled: true, voiceMode: 'sequential', voiceDuringVote: false, voiceTurnSeconds: 0
};
const evilRoles = new Set(['assassin','morgana','mordred','minion','oberon']);
function reject(code) { throw Object.assign(new Error(code), {code}); }

function validateVoiceSettings(settings) {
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
const RECONNECT_GRACE = 60_000;
const HOST_SKIP_DELAY = 5 * 60_000;

function discussionView(room,id,now = Date.now()) {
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

function conversationView(room,id,now=Date.now()) {
  const {channel,speakerId} = floor(room,id,now);
  // An old match that completed its speaking queue can still type a final
  // proposal. Its leader never receives a new microphone grant for that step.
  if (room.phase==='propose' && room.flowVersion!==2 && !speakerId)
    return {channel:'public',canPost:id===room.leaderId};
  return {channel,canPost:channel!=='off' && (!speakerId || speakerId===id)};
}

function voiceView(room, id, now = Date.now()) {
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

function endVoiceTurn(room, id, epoch, now = Date.now()) {
  const v = voiceView(room,id,now);
  if (v.epoch !== epoch) reject('STALE_PHASE');
  if (v.mode !== 'sequential' || room.phase !== 'propose') reject('WRONG_PHASE');
  if (v.speakerId !== id) reject('ACCESS');
  const current = clock(room,{...VOICE_DEFAULTS,...room.settings},now);
  room.voiceClock = {phase:room.phaseId, index:current.index+1, since:now};
}

function eligibleVoicePeer(room, caller, target, policy, now) {
  const p = room.players.find(player => player.id === target);
  if (!p || caller === target || !policy.canReceive) return false;
  if (policy.speakerId && ![caller,target].includes(policy.speakerId)) return false;
  const peer = voiceView(room,target,now);
  return peer.canReceive && peer.epoch === policy.epoch;
}

return {VOICE_DEFAULTS, validateVoiceSettings, RECONNECT_GRACE, discussionView, conversationView, voiceView, endVoiceTurn, eligibleVoicePeer};
})();

const mod_rule_utils = (() => {
function requireThat(condition, code) {
  if (!condition) throw Object.assign(new Error(code), {code});
}

// Rejection sampling keeps seat and card arrangements unbiased.
function randomInt(limit) {
  const array = new Uint32Array(1);
  const ceiling = 2 ** 32 - ((2 ** 32) % limit);
  do { crypto.getRandomValues(array); } while (array[0] >= ceiling);
  return array[0] % limit;
}

return {requireThat, randomInt};
})();

const mod_seating = (() => {
const {requireThat, randomInt} = mod_rule_utils;

const REQUEST_LIFETIME = 45_000;

function openSeat(room) {
  let seat = 1;
  while (room.players.some(p => p.seat === seat)) seat++;
  return seat;
}

// Historic lobbies used the roster's order as the chair number. Preserve that
// order on first write without migrating the phase or redealing an active game.
function assignMissingSeats(room) {
  for (const player of room.players) {
    if (player.seat == null) player.seat = openSeat(room);
  }
}

function expireSeatRequests(room, now) {
  if (!room.seatRequests?.some(request => request.expiresAt <= now)) return false;
  room.seatRequests = room.seatRequests.filter(request => request.expiresAt > now);
  return true;
}

function seatRequestFor(room, id, now) {
  if (room.phase !== 'lobby') return null;
  const request = room.seatRequests?.find(r => r.expiresAt > now && r.required.includes(id));
  return request ? {...request, accepted:[...request.accepted], required:[...request.required]} : null;
}

// Any change to the physical table invalidates a proposed whole-table shuffle.
// A separate pair's consent survives unrelated joins, leaves and seat changes.
function seatsChanged(room, movedIds = []) {
  if (!room.seatRequests?.length) return;
  room.seatRequests = room.seatRequests.filter(r => r.kind !== 'shuffle' &&
    !r.required.some(id => movedIds.includes(id)));
}

function finishMove(room) {
  room.players.sort((a,b) => a.seat - b.seat);
  for (const p of room.players) p.ready = !!p.isBot;
}

function move(room, player, seat, occupant) {
  const oldSeat = player.seat;
  if (oldSeat === seat) return;
  player.seat = seat;
  if (occupant) occupant.seat = oldSeat;
  seatsChanged(room, occupant ? [player.id, occupant.id] : [player.id]);
  finishMove(room);
}

function shuffle(room) {
  const positions = Array.from({length:room.settings.capacity}, (_,i) => i + 1);
  for (const player of room.players) {
    player.seat = positions.splice(randomInt(positions.length),1)[0];
  }
  room.seatRequests = [];
  finishMove(room);
}

function proposal(room, from, target, now) {
  const required = target ? [from.id,target.id] : room.players.filter(p => !p.isBot).map(p => p.id);
  const requests = room.seatRequests ?? [];
  requireThat(!requests.some(r => r.required.some(id => required.includes(id))), 'SEAT_PENDING');
  if (!target && required.length === 1) return shuffle(room);
  const request = {
    id:crypto.randomUUID(), kind:target ? 'swap' : 'shuffle', from:from.id, to:target?.id ?? null,
    fromSeat:from.seat, toSeat:target?.seat ?? null, required, accepted:[from.id], expiresAt:now + REQUEST_LIFETIME,
  };
  (room.seatRequests ??= []).push(request);
}

function answer(room, from, action) {
  const request = room.seatRequests?.find(r => r.id === action.id && r.required.includes(from.id));
  requireThat(request, 'SEAT_EXPIRED');
  if (action.type === 'cancelSeatRequest') {
    requireThat(request.from === from.id, 'ACCESS');
  } else {
    requireThat(typeof action.accept === 'boolean', 'BAD_INPUT');
    requireThat(request.from !== from.id, 'ACCESS');
    requireThat(!request.accepted.includes(from.id), 'DUPLICATE');
    if (action.accept) {
      if (request.accepted.length + 1 < request.required.length) {
        request.accepted.push(from.id);
        return;
      }
      if (request.kind === 'shuffle') return shuffle(room);
      const other = room.players.find(p => p.id === request.from);
      requireThat(other?.seat === request.fromSeat && from.id === request.to && from.seat === request.toSeat, 'SEAT_CHANGED');
      return move(room,other,from.seat,from);
    }
  }
  room.seatRequests = room.seatRequests.filter(r => r.id !== request.id);
}

function actOnSeats(room, from, action, now) {
  assignMissingSeats(room);
  expireSeatRequests(room,now);
  switch (action.type) {
    case 'respondSeatRequest':
    case 'cancelSeatRequest':
      return answer(room,from,action);
    case 'shuffleSeats':
      return proposal(room,from,null,now);
  }
  requireThat(Number.isInteger(action.seat) && action.seat >= 1 && action.seat <= room.settings.capacity, 'BAD_INPUT');
  const occupant = room.players.find(p => p.seat === action.seat);
  if (action.type === 'requestSeatSwap') {
    requireThat(typeof action.target === 'string' && occupant?.id === action.target, 'SEAT_CHANGED');
    requireThat(!occupant.isBot && occupant.id !== from.id, 'ILLEGAL_TARGET');
    return proposal(room,from,occupant,now);
  }
  const player = action.type === 'moveSeat' ? room.players.find(p => p.id === action.target) : from;
  requireThat(player && (action.type !== 'moveSeat' || player.isBot), 'ILLEGAL_TARGET');
  // Match the actual clicked occupant. A stale empty chair can never be read
  // as authorization to displace a newcomer after a concurrent CAS retry.
  requireThat(action.occupant === null || typeof action.occupant === 'string', 'BAD_INPUT');
  requireThat(action.occupant === (occupant?.id ?? null), 'SEAT_CHANGED');
  requireThat(!occupant || occupant.isBot || occupant.id === player.id, 'ILLEGAL_TARGET');
  move(room,player,action.seat,occupant);
}

return {openSeat, assignMissingSeats, expireSeatRequests, seatRequestFor, seatsChanged, actOnSeats};
})();

const mod_game = (() => {
// Authoritative state. Only viewRoom() output may cross the server boundary.
const {VOICE_DEFAULTS, validateVoiceSettings, voiceView, endVoiceTurn, discussionView, conversationView, RECONNECT_GRACE} = mod_voice_rules;
const {requireThat, randomInt} = mod_rule_utils;
const {openSeat, assignMissingSeats, seatsChanged, expireSeatRequests, seatRequestFor, actOnSeats} = mod_seating;

const QUEST_SIZES = {
  5: [2, 3, 2, 3, 3], 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5], 9: [3, 4, 4, 5, 5], 10: [3, 4, 4, 5, 5],
};
const EVIL_COUNTS = {5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4};
const OPTIONAL = ['percival', 'morgana', 'mordred', 'oberon'];
const GOOD = ['merlin', 'percival', 'loyal'];
const MUTUALLY_VISIBLE_EVIL = new Set(['assassin','morgana','mordred','minion']);
const DIFFICULTIES = ['easy','normal','hard','expert'];
const PERSONALITIES = ['analytical','aggressive','cautious','sociable','quiet','unpredictable'];
const BOT_NAMES = ['Aldric','Rowan','Isolde','Tamsin','Carys','Bedwyr','Arden','Elian','Bran','Nimue',
  'Eira','Taliesin','Orla','Bryn','Enid','Lucan','Gawain','Tristan','Igraine','Lynette','Kay','Owain'];
const DEFAULT_SETTINGS = {
  capacity: 5, preset: 'basic', customRoles: [], lady: false,
  targeting: false, speechSeconds: 0, voteSeconds: 0, ...VOICE_DEFAULTS,
  botCount: 0, botDifficulty:'normal', botPersonality:'random', botSpeech:'text',
  botSpeed:'standard', takeover:false, takeoverSeconds:60, revealSeconds:8, extraDiscussion:false,
};
const CLOSED_BALLOTS = {voiceDuringVote:false,extraDiscussion:false};
const READY_CUTOFF = 35_000;
const HOST_RECONNECT_GRACE = 120_000;
const HOST_TRANSFER_TTL = 60_000;
const CHAT_LIMIT = 160;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (object, key) => Object.hasOwn(object, key);
function faction(role) {
  return GOOD.includes(role) ? 'good' : 'evil';
}
function recommended(n) {
  const roles = ['percival', 'morgana'];
  if (n === 7 || n === 10) roles.push('oberon');
  if (n >= 9) roles.push('mordred');
  return roles;
}
function getDeck(settings) {
  const {capacity, preset, customRoles} = settings;
  requireThat(Number.isInteger(capacity) && has(QUEST_SIZES, capacity), 'INVALID_CONFIG');
  requireThat(['basic', 'recommended', 'custom'].includes(preset), 'INVALID_CONFIG');
  requireThat(Array.isArray(customRoles) && customRoles.every(r => OPTIONAL.includes(r))
    && new Set(customRoles).size === customRoles.length, 'INVALID_CONFIG');
  const special = preset === 'basic' ? [] : preset === 'custom' ? customRoles : recommended(capacity);
  const blue = ['merlin', ...special.filter(r => faction(r) === 'good')];
  const red = ['assassin', ...special.filter(r => faction(r) === 'evil')];
  const evilCount = EVIL_COUNTS[capacity];
  requireThat(blue.length <= capacity - evilCount && red.length <= evilCount, 'INVALID_CONFIG');
  if (capacity === 5 && blue.includes('percival')) {
    requireThat(red.includes('morgana') || red.includes('mordred'), 'INVALID_CONFIG');
  }
  return [...blue, ...Array(capacity - evilCount - blue.length).fill('loyal'),
    ...red, ...Array(evilCount - red.length).fill('minion')];
}
function normalizeSettings(previous, update) {
  requireThat(isObject(update) && Object.keys(update).every(k => has(DEFAULT_SETTINGS, k)), 'INVALID_CONFIG');
  const settings = {...DEFAULT_SETTINGS, ...previous, ...update};
  validateVoiceSettings(settings);
  requireThat(Number.isInteger(settings.revealSeconds) && settings.revealSeconds >= 2 &&
    settings.revealSeconds <= 30 && typeof settings.extraDiscussion === 'boolean','INVALID_CONFIG');
  requireThat(Number.isInteger(settings.botCount) && settings.botCount >= 0 && settings.botCount < settings.capacity,
    'INVALID_CONFIG');
  requireThat(DIFFICULTIES.includes(settings.botDifficulty) &&
    (settings.botPersonality === 'random' || PERSONALITIES.includes(settings.botPersonality)) &&
    ['text','tts','interactive'].includes(settings.botSpeech) &&
    ['fast','standard','natural'].includes(settings.botSpeed) && typeof settings.takeover === 'boolean' &&
    Number.isInteger(settings.takeoverSeconds) && settings.takeoverSeconds >= 15 && settings.takeoverSeconds <= 600,
    'INVALID_CONFIG');
  getDeck(settings);
  requireThat(typeof settings.lady === 'boolean' && typeof settings.targeting === 'boolean', 'INVALID_CONFIG');
  for (const seconds of [settings.speechSeconds, settings.voteSeconds]) {
    requireThat(Number.isInteger(seconds) && seconds >= 0 && seconds <= 3600, 'INVALID_CONFIG');
  }
  return {...settings, ...CLOSED_BALLOTS, customRoles: [...settings.customRoles]};
}
function cleanText(value, maxLength) {
  requireThat(typeof value === 'string', 'BAD_INPUT');
  const text = value.normalize('NFKC').trim();
  requireThat(text.length > 0 && [...text].length <= maxLength &&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text), 'BAD_INPUT');
  return text;
}
function activePlayer(room, id) {
  const player = room.players.find(p => p.id === id);
  requireThat(player, 'ACCESS');
  return player;
}
function isOnline(player, now) {
  return !!player.isBot || !player.accessRevoked && !player.botControlled && player.lastSeenAt != null && now - player.lastSeenAt < READY_CUTOFF;
}
function enter(room, phase, now) {
  room.phase = phase;
  room.phaseSince = now;
  room.phaseId = crypto.randomUUID();
}
function chatEntry(room, entry, now) {
  // Keep the separate evil log from causing visible gaps or evictions in the public log.
  const log = entry.channel === 'evil' ? (room.evilChat ??= []) : room.chat;
  const msg = {id: crypto.randomUUID(), at: now, ...entry};
  log.push(msg);
  if (log.length > CHAT_LIMIT) log.splice(0, log.length - CHAT_LIMIT);
  return msg;
}
function event(room, key, data, now) {
  chatEntry(room, {event: key, data}, now);
}
function resetGame(room, now) {
  Object.assign(room, {
    gameId: null, seatRequests:[], hostTransfer:null, roles: {}, inspections: {}, confirmed: {}, votes: {}, cards: {},
    leaderId: null, quest: 1, team: [], rejections: 0, history: [], results: [],
    ladyId: null, ladyUsed: [], startedAt: null, endedAt: null, winner: null,
    ending: null, targetId: null, finalSeats: null, evilChat:[], botTiming:null, voiceClock:null,
  });
  if (room.flowVersion === 2) {
    Object.assign(room,{attemptId:null,initialTeam:[],speakingOrder:[],speechIndex:0,
      speechEndsAt:null,revealState:null,playbackGate:null});
  }
  for (const p of room.players) { p.ready = !!p.isBot; p.botControlled = false; }
  enter(room, 'lobby', now);
}
function createRoom(code, playerId, nickname, options = {}, now = Date.now(), identityHash = null) {
  const defaults = {...DEFAULT_SETTINGS,voiceMode:'sequential',botSpeech:'tts'};
  const room = {code,flowVersion:2,hostId:playerId,players:[],settings:normalizeSettings(defaults,options),chat:[]};
  resetGame(room, now);
  joinRoom(room, playerId, nickname, now, identityHash);
  syncBotRoster(room, now);
  return room;
}
function joinRoom(room, playerId, nickname, now = Date.now(), identityHash = null) {
  requireThat(!identityHash || !room.bans?.some(ban => ban.identityHash === identityHash), 'ROOM_BANNED');
  requireThat(room.phase === 'lobby', 'ROOM_STARTED');
  requireThat(room.players.length < room.settings.capacity, 'ROOM_FULL');
  requireThat(typeof playerId === 'string' && /^[a-z0-9_-]{1,128}$/i.test(playerId) &&
    !(playerId in Object.prototype) && !room.players.some(p => p.id === playerId), 'BAD_INPUT');
  const name = cleanText(nickname, 24);
  requireThat(!room.players.some(p => p.name.toLowerCase() === name.toLowerCase()), 'NAME_TAKEN');
  const player = {id:playerId,name,ready:false,joinedAt:now,lastSeenAt:now,lastChatAt:null,identityHash};
  room.joinOrder = (room.joinOrder ?? room.players.length) + 1;
  player.joinOrder = room.joinOrder;
  assignMissingSeats(room);
  player.seat = openSeat(room);
  seatsChanged(room);
  room.players.push(player);
  room.players.sort((a,b)=>a.seat-b.seat);
  event(room, 'joined', {playerId,name,seat:player.seat},now);
  if (!room.hostId) reconcileHost(room,now);
}
function touchPlayer(room, playerId, now = Date.now()) {
  const p = activePlayer(room, playerId);
  requireThat(!p.accessRevoked, 'REMOVED');
  requireThat(!p.isBot, 'ACCESS');
  if (p.botControlled) {
    p.botControlled = false;
    event(room, 'humanReturned', {playerId:p.id, name:p.name}, now);
  }
  p.lastSeenAt = now;
  delete p.leftAt;
}
function personality(value) {
  return value === 'random' ? PERSONALITIES[randomInt(PERSONALITIES.length)] : value;
}
function syncBotRoster(room, now) {
  const bots = room.players.filter(p => p.isBot);
  while (bots.length > room.settings.botCount) {
    const removed = bots.pop();
    seatsChanged(room,[removed.id]);
    room.players = room.players.filter(p => p.id !== removed.id);
    event(room,'removed',{playerId:removed.id,name:removed.name,seat:removed.seat},now);
  }
  while (bots.length < room.settings.botCount) {
    const available = BOT_NAMES.filter(name => !room.players.some(p => p.name.toLowerCase() === name.toLowerCase()));
    const name = available[randomInt(available.length)];
    const id = 'bot-' + crypto.randomUUID();
    joinRoom(room,id,name,now);
    const p = activePlayer(room,id);
    Object.assign(p,{isBot:true, ready:true, difficulty:room.settings.botDifficulty,
      personality:personality(room.settings.botPersonality), avatar:randomInt(16)});
    bots.push(p);
  }
}
function configureBots(room, action) {
  const all = action.target === '*';
  const targets = room.players.filter(p => p.isBot && (all || p.id === action.target));
  requireThat(targets.length > 0, 'ILLEGAL_TARGET');
  requireThat(action.difficulty !== undefined || action.personality !== undefined, 'INVALID_CONFIG');
  requireThat(action.difficulty === undefined || DIFFICULTIES.includes(action.difficulty), 'INVALID_CONFIG');
  requireThat(action.personality === undefined || action.personality === 'random' ||
    PERSONALITIES.includes(action.personality), 'INVALID_CONFIG');
  for (const target of targets) {
    if (action.difficulty !== undefined) target.difficulty = action.difficulty;
    if (action.personality !== undefined) target.personality = personality(action.personality);
  }
  if (all) {
    if (action.difficulty !== undefined) room.settings.botDifficulty = action.difficulty;
    if (action.personality !== undefined) room.settings.botPersonality = action.personality;
  }
}
function activateCaretakers(room, now) {
  if (!room.settings.takeover || room.phase === 'lobby' || room.phase === 'ended') return false;
  let changed = false;
  for (const p of room.players) {
    if (p.isBot || p.botControlled) continue;
    const absentSince = p.lastSeenAt ?? p.leftAt ?? room.phaseSince;
    if (now - absentSince < room.settings.takeoverSeconds * 1000) continue;
    p.botControlled = true;
    event(room,'botTookOver',{playerId:p.id,name:p.name},now);
    changed = true;
  }
  return changed;
}
function validQuests(room) {
  const completed = new Set(room.results.map(r => r.quest));
  const wins = room.results.filter(r => r.success).length;
  const choices = [1, 2, 3, 4, 5].filter(q => !completed.has(q));
  return room.settings.targeting ? choices.filter(q => q !== 5 || wins >= 2) : choices.slice(0, 1);
}
function beginAttempt(room,now) {
  if (room.flowVersion !== 2) return enter(room,'propose',now);
  room.attemptId = crypto.randomUUID();
  room.initialTeam = [];
  room.team = [];
  room.teamRevision = 0;
  room.speechIndex = 0;
  room.speechEndsAt = null;
  const seat = room.players.findIndex(p=>p.id===room.leaderId);
  room.speakingOrder = room.players.map((_,i)=>room.players[(seat+i+1)%room.players.length].id);
  enter(room,'initialTeam',now);
}
function startSpeech(room,now) {
  room.speechStartedAt = now;
  const seconds = room.settings.voiceTurnSeconds ?? 0;
  room.speechEndsAt = seconds ? now + seconds * 1000 : null;
}
function advanceSpeaker(room,now) {
  room.speechIndex++;
  if (room.speechIndex < room.speakingOrder.length - 1) startSpeech(room,now);
  else {
    room.speechEndsAt = null;
    enter(room,'finalTeam',now);
  }
}
function nextLeader(room) {
  const seat = room.players.findIndex(p => p.id === room.leaderId);
  return room.players[(seat + 1) % room.players.length].id;
}
function start(room, now) {
  requireThat(room.players.length === room.settings.capacity && room.players.every(p => p.ready), 'NOT_READY');
  if (room.flowVersion !== 2) {
    room.flowVersion = 2;
    assignMissingSeats(room);
  }
  room.settings = normalizeSettings(DEFAULT_SETTINGS,room.settings);
  room.seatRequests = [];
  room.hostTransfer = null;
  const deck = getDeck(room.settings);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const seat = randomInt(deck.length);
  room.leaderId = room.players[seat].id;
  room.ladyId = room.settings.lady ? room.players[(seat + deck.length - 1) % deck.length].id : null;
  room.roles = Object.fromEntries(room.players.map((p, i) => [p.id, deck[i]]));
  room.gameId = crypto.randomUUID();
  room.startedAt = now;
  enter(room, 'reveal', now);
  event(room, 'started', {}, now);
}
function finish(room, winner, ending, now) {
  room.winner = winner;
  room.ending = ending;
  room.endedAt = now;
  room.finalSeats = room.players.map((p, i) => ({id: p.id, name: p.name, seat: p.seat ?? i+1}));
  room.revealState = null;
  room.playbackGate = null;
  room.botTiming = null;
  room.speechEndsAt = null;
  enter(room, 'ended', now);
  event(room, ending === 'hostEnded' ? 'gameAborted' : 'gameEnded', {winner, ending}, now);
}
function updateTeam(room, id, action, now) {
  requireThat(room.leaderId === id, 'NOT_LEADER');
  requireThat(validQuests(room).includes(action.quest), 'ILLEGAL_QUEST');
  const team = action.team;
  const required = QUEST_SIZES[room.settings.capacity][action.quest - 1];
  requireThat(Array.isArray(team) && team.length <= required &&
    team.every(member => room.players.some(p => p.id === member)) &&
    new Set(team).size === team.length, 'ILLEGAL_TEAM');
  if (room.flowVersion===2 && ['discussion','finalTeam'].includes(room.phase))
    requireThat(action.quest===room.quest,'ILLEGAL_QUEST');
  if (action.teamRevision !== undefined)
    requireThat(action.teamRevision===(room.teamRevision??0),'STALE_PHASE');
  if (['initialTeam','finalTeam'].includes(action.type)) {
    requireThat(team.length === required,'ILLEGAL_TEAM');
    if (room.settings.voiceMode==='free') room.playbackGate=null;
    else requireThat(!room.playbackGate,'WRONG_PHASE');
  }
  if (action.type === 'propose') {
    requireThat(team.length === required, 'ILLEGAL_TEAM');
    requireThat(!voiceView(room,id,now).speakerId, 'WRONG_PHASE');
  }
  if (action.type!=='draft' || room.quest!==action.quest || team.length!==room.team.length ||
      team.some((member,i)=>room.team[i]!==member)) room.teamRevision=(room.teamRevision??0)+1;
  room.team = [...team];
  room.quest = action.quest;
  if (action.type === 'initialTeam') {
    room.initialTeam = [...team];
    enter(room,'discussion',now);
    if (room.settings.voiceMode!=='free') startSpeech(room,now);
  }
  if (action.type === 'propose' || action.type === 'finalTeam') {
    room.votes = {};
    enter(room, 'vote', now);
    event(room, 'proposed', {quest: room.quest, leaderId: id, team: [...team]}, now);
  }
}
function vote(room, id, approve, now) {
  requireThat(typeof approve === 'boolean', 'BAD_INPUT');
  requireThat(!has(room.votes, id), 'DUPLICATE');
  room.votes[id] = approve;
  const votes = Object.values(room.votes);
  if (votes.length !== room.players.length) return;
  const approved = votes.filter(Boolean).length > votes.length / 2;
  const record = {quest:room.quest,leaderId:room.leaderId,team:[...room.team],votes:room.votes,approved};
  if (room.flowVersion === 2) {
    const yes = votes.filter(Boolean).length;
    Object.assign(record,{id:room.attemptId,attempt:room.rejections+1,initialTeam:[...room.initialTeam],yes,no:votes.length-yes});
  }
  room.history.push(record);
  room.votes = {};
  event(room, approved ? 'teamApproved' : 'teamRejected', {quest: room.quest}, now);
  if (room.flowVersion === 2) {
    room.rejections = approved ? 0 : room.rejections + 1;
    enter(room,'voteReveal',now);
    Object.assign(record,{rejections:room.rejections,nextPhase:approved?'mission':room.rejections===5?'ended':'initialTeam',
      nextLeaderId:approved?room.leaderId:room.rejections===5?null:nextLeader(room)});
    room.revealState = {...record,kind:'vote',endsAt:now+room.settings.revealSeconds*1000};
    return;
  }
  if (approved) {
    room.rejections = 0;
    room.cards = {};
    enter(room, 'mission', now);
  } else if (++room.rejections === 5) {
    finish(room, 'evil', 'fiveRejections', now);
  } else {
    room.team = [];
    room.leaderId = nextLeader(room);
    enter(room, 'propose', now);
  }
}
function mission(room, id, success, now) {
  requireThat(room.team.includes(id), 'NOT_MEMBER_OF_TEAM');
  requireThat(typeof success === 'boolean', 'BAD_INPUT');
  requireThat(success || faction(room.roles[id]) === 'evil', 'GOOD_CANNOT_FAIL');
  requireThat(!has(room.cards, id), 'DUPLICATE');
  room.cards[id] = success;
  const cards = Object.values(room.cards);
  if (cards.length !== room.team.length) return;
  const failCount = cards.filter(c => !c).length;
  const threshold = room.settings.capacity >= 7 && room.quest === 4 ? 2 : 1;
  const passed = failCount < threshold;
  room.results.push({quest: room.quest, team: [...room.team], leaderId: room.leaderId,
    success: passed, failCount, successCount: cards.length - failCount});
  room.cards = {}; // Discard individual ballots permanently when the Quest resolves.
  event(room, passed ? 'questSuccess' : 'questFail', {quest: room.quest, failCount}, now);
  const wins = room.results.filter(r => r.success).length;
  if (room.flowVersion === 2) {
    const fails = room.results.length - wins;
    const nextPhase = fails===3?'ended':wins===3?'assassinate':
      (room.settings.lady && room.results.length>=2 && room.results.length<=4)?'lady':'initialTeam';
    const record = room.results.at(-1);
    Object.assign(record,{id:room.attemptId,attempt:room.history.at(-1).attempt,threshold,
      goodScore:wins,evilScore:fails,nextPhase,nextLeaderId:['ended','assassinate'].includes(nextPhase)?null:nextLeader(room)});
    enter(room,'missionReveal',now);
    room.revealState = {...record,kind:'mission',endsAt:now+room.settings.revealSeconds*1000};
    return;
  }
  if (room.results.length - wins === 3) return finish(room, 'evil', 'threeFails', now);
  if (wins === 3) return enter(room, 'assassinate', now);
  room.leaderId = nextLeader(room);
  room.team = [];
  room.quest = validQuests(room)[0];
  const count = room.results.length;
  enter(room, room.settings.lady && count >= 2 && count <= 4 ? 'lady' : 'propose', now);
}
function inspect(room, id, target, now) {
  requireThat(id === room.ladyId, 'NOT_HOLDER');
  requireThat(typeof target === 'string' && target !== id && !room.ladyUsed.includes(target) &&
    has(room.roles, target), 'ILLEGAL_TARGET');
  (room.inspections[id] ??= []).push({target, faction: faction(room.roles[target])});
  room.ladyUsed.push(id);
  room.ladyId = target;
  event(room, 'ladyPassed', {from: id, target}, now);
  beginAttempt(room,now);
}
function setHost(room, successor, now) {
  const id = successor?.id ?? null;
  if (room.hostId === id) return false;
  room.hostId = id;
  room.hostTransfer = null;
  if (successor) event(room,'hostChanged',{playerId:id,name:successor.name},now);
  return true;
}

function successor(room, now, departing) {
  const candidates = room.players.filter(p => p.id !== departing && !p.isBot && isOnline(p,now));
  // Older saves may lack joinedAt; their original join events retain the order
  // even after a seat exchange. Historic players precede newly admitted ones.
  const joined = p => p.joinedAt ?? room.chat.find(m => m.event === 'joined' && m.data?.playerId === p.id)?.at ?? 0;
  return candidates.sort((a,b) => joined(a)-joined(b) || (a.joinOrder ?? 0)-(b.joinOrder ?? 0))[0];
}

function reconcileHost(room, now = Date.now()) {
  let changed = false;
  if (room.hostTransfer && (room.hostTransfer.expiresAt <= now || room.phase !== 'lobby')) {
    room.hostTransfer = null;
    changed = true;
  }
  const host = room.players.find(p => p.id === room.hostId);
  if (host && !host.isBot && !host.accessRevoked) {
    if (now < (host.lastSeenAt ?? host.leftAt ?? room.phaseSince) + HOST_RECONNECT_GRACE) return changed;
  }
  const next = successor(room,now,room.hostId);
  // Preserve a disconnected human host when nobody else is present. Whoever
  // returns first can subsequently claim responsibility after the grace period.
  return next ? setHost(room,next,now) : changed;
}

function removePlayer(room, player, key, now) {
  seatsChanged(room,[player.id]);
  if (room.hostTransfer?.to === player.id) room.hostTransfer = null;
  room.players = room.players.filter(p => p.id !== player.id);
  if (room.hostId === player.id) setHost(room,successor(room,now,player.id),now);
  if (!room.players.some(p => !p.isBot && !p.accessRevoked)) room.players = [];
  room.settings.botCount = room.players.filter(p => p.isBot).length;
  event(room, key, {playerId:player.id,name:player.name,seat:player.seat},now);
}

function kickPlayer(room, actor, action, now) {
  if (action.phaseId !== undefined || room.phase !== 'lobby') requireThat(action.phaseId === room.phaseId,'STALE_PHASE');
  const p = room.players.find(seat => seat.id === action.target);
  requireThat(p && p.id !== actor && !p.accessRevoked,'ILLEGAL_TARGET');
  requireThat(action.ban === undefined || typeof action.ban === 'boolean','BAD_INPUT');
  const inGame = !['lobby','ended'].includes(room.phase);
  requireThat(!p.isBot || (!inGame && !action.ban),'ILLEGAL_TARGET');
  if (action.ban) {
    requireThat(p.identityHash,'IDENTITY_REQUIRED');
    if (!room.bans?.some(b => b.identityHash === p.identityHash)) {
      (room.bans ??= []).push({id:crypto.randomUUID(),name:p.name,identityHash:p.identityHash,at:now});
    }
  }
  if (!inGame) return removePlayer(room,p,'removed',now);
  // Preserve the seat as the identity of all sealed ballots and prior events.
  // The revoked human credential can never resume this particular seat.
  Object.assign(p,{accessRevoked:true,lastSeenAt:null,leftAt:now,playbackEnabled:false,botControlled:!!room.settings.takeover});
  releasePlayback(room,p.id);
  event(room,'removed',{playerId:p.id,name:p.name,seat:p.seat},now);
  if (p.botControlled) event(room,'botTookOver',{playerId:p.id,name:p.name},now);
  else finish(room,null,'hostEnded',now);
}

function hostTransfer(room,id,action,now) {
  requireThat(room.phase === 'lobby','WRONG_PHASE');
  requireThat(action.phaseId === room.phaseId,'STALE_PHASE');
  if (action.type === 'requestHostTransfer') {
    requireThat(room.hostId === id,'HOST_ONLY');
    const next = room.players.find(p => p.id === action.target);
    requireThat(next && next.id !== id && !next.isBot && isOnline(next,now),'ILLEGAL_TARGET');
    requireThat(!room.hostTransfer || room.hostTransfer.expiresAt <= now,'HOST_TRANSFER_PENDING');
    room.hostTransfer = {id:crypto.randomUUID(),from:id,to:next.id,expiresAt:now+HOST_TRANSFER_TTL};
    return;
  }
  const proposal = room.hostTransfer;
  requireThat(proposal && proposal.id === action.id && proposal.from === room.hostId && proposal.expiresAt > now,'HOST_TRANSFER_EXPIRED');
  requireThat(proposal.to === id,'ACCESS');
  requireThat(typeof action.accept === 'boolean','BAD_INPUT');
  if (action.accept) setHost(room,activePlayer(room,id),now);
  else room.hostTransfer = null;
}
// Older saves may include an optional extra discussion or a vote-microphone
// option. Preserve their explicit discussion choice, roster and sealed ballots.
function upgradeVoiceFlow(room,now) {
  if (room.flowVersion!==2) return false;
  const extra=room.phase==='freeDiscussion';
  const mode=room.settings.voiceMode??'sequential';
  const outdated=extra || room.settings.voiceMode!==mode ||
    Object.entries(CLOSED_BALLOTS).some(([key,value])=>room.settings[key]!==value);
  if (!outdated) return false;
  Object.assign(room.settings,CLOSED_BALLOTS,{voiceMode:mode});
  if (extra) {
    room.playbackGate=null;
    room.botTiming=null;
    enter(room,'finalTeam',now);
  }
  return true;
}
// Advance a persisted deadline only through the same transaction as every player command.
function advanceClock(room,now=Date.now()) {
  let changed = reconcileHost(room,now);
  changed = upgradeVoiceFlow(room,now) || changed;
  if (room.phase === 'lobby') return expireSeatRequests(room,now) || changed;
  if (room.flowVersion !== 2) return changed;
  if (room.playbackGate) {
    const g = room.playbackGate;
    const pending = g.pending.filter(id=>room.players.some(p=>p.id===id && p.playbackEnabled && isOnline(p,now)));
    if (now >= g.endsAt || !pending.length) {
      room.playbackGate = null;
      changed = true;
    } else if (pending.length !== g.pending.length) {
      g.pending = pending;
      changed = true;
    }
    if (room.playbackGate) return changed;
  }
  if (room.phase === 'discussion' && room.settings.voiceMode!=='free') {
    const speaker = room.players.find(p=>p.id===room.speakingOrder[room.speechIndex]);
    const lastPresent = Math.max(room.speechStartedAt ?? room.phaseSince,
      speaker?.lastSeenAt ?? speaker?.leftAt ?? room.phaseSince);
    const absent = !speaker || (!speaker.isBot && !speaker.botControlled && now-lastPresent>=RECONNECT_GRACE);
    if (absent || (room.speechEndsAt != null && now >= room.speechEndsAt)) {
      advanceSpeaker(room,now);
      return true;
    }
  }
  if (room.revealState && now >= room.revealState.endsAt) {
    const r = room.revealState;
    room.revealState = null;
    if (r.nextPhase === 'ended') finish(room,'evil',r.kind==='vote'?'fiveRejections':'threeFails',now);
    else if (r.nextPhase === 'mission') { room.cards = {}; enter(room,'mission',now); }
    else if (r.nextPhase === 'assassinate') enter(room,'assassinate',now);
    else {
      room.leaderId = r.nextLeaderId;
      room.team = [];
      if (r.kind==='mission') room.quest = validQuests(room)[0];
      if (r.nextPhase === 'lady') enter(room,'lady',now);
      else beginAttempt(room,now);
    }
    return true;
  }
  return changed;
}
function releasePlayback(room,id) {
  const g = room.playbackGate;
  if (g) {
    g.pending = g.pending.filter(member=>member!==id);
    if (!g.pending.length) room.playbackGate = null;
  }
}
const PHASE = {
  ready:'lobby', settings:'lobby', fillBots:'lobby', moveSeat:'lobby',shuffleSeats:'lobby', botProfile:'lobby', start:'lobby',
  takeSeat:'lobby', requestSeatSwap:'lobby', respondSeatRequest:'lobby', cancelSeatRequest:'lobby',
  endVoiceTurn:'propose',
  confirm:'reveal', draft:'propose', propose:'propose', vote:'vote', mission:'mission',
  inspect:'lady', assassinate:'assassinate', rematch:'ended',
};
const NEW_PHASES = {...PHASE,initialTeam:'initialTeam',finalTeam:'finalTeam',draft:['initialTeam','finalTeam'],
  endVoiceTurn:'discussion',skipAbsentSpeaker:'discussion',finishDiscussion:['discussion','freeDiscussion']};
const BOT_ACTIONS = ['confirm','draft','propose','vote','mission','inspect','assassinate','botChat','endVoiceTurn','initialTeam','finalTeam','finishDiscussion'];
function applyAction(room, id, action, now = Date.now(), controller = 'human') {
  const player = activePlayer(room, id);
  requireThat(isObject(action) && typeof action.type === 'string', 'BAD_INPUT');
  const actingAsBot = controller === 'bot';
  requireThat(actingAsBot || !player.accessRevoked, 'REMOVED');
  requireThat(actingAsBot === !!(player.isBot || player.botControlled), 'ACCESS');
  if (actingAsBot) requireThat(BOT_ACTIONS.includes(action.type), 'ACCESS');
  upgradeVoiceFlow(room,now);
  const phases = room.flowVersion === 2 ? NEW_PHASES : PHASE;
  if (has(phases,action.type)) {
    const expected = phases[action.type];
    const openEdit=room.flowVersion===2 && room.phase==='discussion' &&
      room.settings.voiceMode==='free' && ['draft','finalTeam'].includes(action.type);
    requireThat(openEdit || (Array.isArray(expected)?expected.includes(room.phase):room.phase===expected),'WRONG_PHASE');
    if (!['settings', 'fillBots', 'ready', 'kick', 'botProfile'].includes(action.type)) {
      requireThat(action.phaseId === room.phaseId, 'STALE_PHASE');
    }
  }
  if (['settings', 'fillBots', 'kick', 'unban', 'endGame', 'botProfile', 'start','moveSeat','shuffleSeats'].includes(action.type)) requireThat(id === room.hostId, 'HOST_ONLY');
  switch (action.type) {
    case 'takeSeat': case 'moveSeat': case 'shuffleSeats':
    case 'requestSeatSwap': case 'respondSeatRequest': case 'cancelSeatRequest':
      actOnSeats(room,player,action,now);
      break;
    case 'setPlayback':
      requireThat(!actingAsBot && typeof action.enabled === 'boolean','BAD_INPUT');
      player.playbackEnabled = action.enabled;
      if (!action.enabled) releasePlayback(room,id);
      break;
    case 'playbackAck':
      requireThat(action.phaseId === room.phaseId,'STALE_PHASE');
      requireThat(!!room.playbackGate && room.playbackGate.messageId === action.messageId &&
        room.playbackGate.pending.includes(id),'ACCESS');
      releasePlayback(room,id);
      break;
    case 'ready':
      requireThat(typeof action.ready === 'boolean', 'BAD_INPUT');
      player.ready = action.ready;
      break;
    case 'fillBots':
    case 'settings': {
      const humanCount = room.players.filter(p => !p.isBot).length;
      const filling = action.type === 'fillBots';
      if (filling && room.players.length === room.settings.capacity) break;
      let update = filling ? {botCount: room.settings.capacity - humanCount} : action.settings;
      if (Number.isInteger(update?.capacity) && update.capacity < room.settings.capacity && update.botCount === undefined) {
        update = {...update,botCount:Math.min(room.settings.botCount ?? 0,update.capacity-humanCount)};
      }
      const settings = normalizeSettings(room.settings, update);
      requireThat(settings.capacity >= humanCount + settings.botCount, 'INVALID_CONFIG');
      const resized = settings.capacity !== room.settings.capacity;
      if (resized) {
        assignMissingSeats(room);
        // A host choosing a smaller table may move their own chair. Other
        // humans keep their numbers until they choose an available lower seat.
        requireThat(room.players.every(p => p.isBot || p.id === id || p.seat <= settings.capacity), 'SEAT_CHANGED');
        room.seatRequests = [];
      }
      if (JSON.stringify(settings) !== JSON.stringify(room.settings)) {
        for (const p of room.players) {
          if (p.isBot) {
            if (settings.botDifficulty !== room.settings.botDifficulty) p.difficulty = settings.botDifficulty;
            if (settings.botPersonality !== room.settings.botPersonality) p.personality = personality(settings.botPersonality);
          } else p.ready = false;
        }
        if (settings.voiceEnabled !== (room.settings.voiceEnabled ?? VOICE_DEFAULTS.voiceEnabled)) {
          room.voiceEpoch = crypto.randomUUID();
        }
        room.settings = settings;
        syncBotRoster(room,now);
        if (resized) {
          for (const p of room.players) if (p.seat>settings.capacity) p.seat=openSeat(room);
          room.players.sort((a,b)=>a.seat-b.seat);
        }
      }
      break;
    }
    case 'botProfile':
      configureBots(room,action);
      for (const p of room.players) if (!p.isBot) p.ready = false;
      break;
    case 'endVoiceTurn':
      if (room.flowVersion === 2) {
        const v = voiceView(room,id,now);
        requireThat(room.settings.voiceMode==='sequential','WRONG_PHASE');
        requireThat(action.epoch===v.epoch && (!v.endsAt || now<v.endsAt),'STALE_PHASE');
        requireThat(v.speakerId===id && !room.playbackGate,'ACCESS');
        advanceSpeaker(room,now);
      } else endVoiceTurn(room,id,action.epoch,now);
      break;
    case 'skipAbsentSpeaker': {
      requireThat(id === room.hostId && room.flowVersion === 2,'ACCESS');
      requireThat(action.epoch === voiceView(room,id,now).epoch,'STALE_PHASE');
      requireThat(discussionView(room,id,now).canSkip,'ACCESS');
      advanceSpeaker(room,now);
      break;
    }
    case 'finishDiscussion':
      requireThat(room.flowVersion===2 && room.phase==='discussion' && room.settings.voiceMode==='free','WRONG_PHASE');
      requireThat(id===room.leaderId,'NOT_LEADER');
      room.playbackGate=null;
      enter(room,'finalTeam',now);
      break;
    case 'kick':
      kickPlayer(room,id,action,now);
      break;
    case 'unban': {
      requireThat(room.bans?.some(b => b.id === action.target),'ILLEGAL_TARGET');
      room.bans = room.bans.filter(b => b.id !== action.target);
      break;
    }
    case 'requestHostTransfer': case 'respondHostTransfer':
      hostTransfer(room,id,action,now);
      break;
    case 'endGame':
      requireThat(!['lobby','ended'].includes(room.phase),'WRONG_PHASE');
      requireThat(room.phaseId === action.phaseId,'STALE_PHASE');
      finish(room,null,'hostEnded',now);
      break;
    case 'leave':
      if (['lobby', 'ended'].includes(room.phase)) removePlayer(room, player, 'left', now);
      else {
        player.lastSeenAt = null;
        player.leftAt = now;
        if (room.hostId === id) setHost(room,successor(room,now,id),now);
      }
      return;
    case 'start': start(room, now); break;
    case 'confirm':
      requireThat(!has(room.confirmed, id), 'DUPLICATE');
      room.confirmed[id] = true;
      if (Object.keys(room.confirmed).length === room.players.length) beginAttempt(room,now);
      break;
    case 'initialTeam':
    case 'finalTeam':
    case 'draft':
    case 'propose':
      requireThat(has(phases,action.type),'WRONG_PHASE');
      updateTeam(room,id,action,now);
      break;
    case 'vote': vote(room, id, action.approve, now); break;
    case 'mission': mission(room, id, action.success, now); break;
    case 'inspect': inspect(room, id, action.target, now); break;
    case 'assassinate':
      requireThat(room.roles[id] === 'assassin', 'NOT_ASSASSIN');
      requireThat(!room.playbackGate,'WRONG_PHASE');
      requireThat(typeof action.target === 'string' && has(room.roles, action.target) &&
        faction(room.roles[action.target]) === 'good', 'ILLEGAL_TARGET');
      room.targetId = action.target;
      if (room.roles[action.target] === 'merlin') finish(room, 'evil', 'merlinFound', now);
      else finish(room, 'good', 'merlinSafe', now);
      break;
    case 'rematch': {
      reconcileHost(room,now);
      room.players = room.players.filter(p => !p.accessRevoked);
      if (room.flowVersion !== 2) {
        room.flowVersion=2;
        room.settings=normalizeSettings(DEFAULT_SETTINGS,room.settings);
        room.players.forEach((p,i)=>p.seat=i+1);
      }
      resetGame(room, now);
      room.chat = [];
      event(room, 'rematch', {}, now);
      break;
    }
    case 'botChat': {
      requireThat(actingAsBot, 'ACCESS');
      requireThat(action.phaseId === room.phaseId, 'STALE_PHASE');
      const v = voiceView(room,id,now);
      const conversation = conversationView(room,id,now);
      requireThat(!room.playbackGate,'WRONG_PHASE');
      requireThat(!['lobby','ended'].includes(room.phase) && conversation.canPost && conversation.channel===action.channel,'ACCESS');
      const bilingual = {en:cleanText(action.bilingual?.en,500),zh:cleanText(action.bilingual?.zh,500)};
      const replyTo = typeof action.replyTo === 'string' && room.chat.some(m=>m.id===action.replyTo && !m.botSpeech && m.playerId)
        ? action.replyTo : undefined;
      const msg = chatEntry(room,{playerId:id,seat:player.seat,text:bilingual.en,bilingual,botSpeech:true,channel:action.channel,
        replyTo,attemptId:room.attemptId,phaseId:room.phaseId,epoch:v.epoch},now);
      if (room.flowVersion === 2 && room.settings.botSpeech!=='text' && v.channel===action.channel) {
        const pending = room.players.filter(p=>!p.isBot && p.playbackEnabled && isOnline(p,now) &&
          voiceView(room,p.id,now).channel===action.channel).map(p=>p.id);
        if (pending.length) room.playbackGate = {messageId:msg.id,speakerId:id,channel:action.channel,pending,endsAt:now+120_000};
      }
      break;
    }
    case 'chat': {
      if (action.dictated) {
        const v = voiceView(room,id,now);
        requireThat(room.settings.botSpeech === 'interactive' && v.canSend &&
          v.channel === 'public' && (action.channel ?? 'public') === 'public' &&
          v.epoch === action.epoch && action.phaseId === room.phaseId,'ACCESS');
      }
      const text = cleanText(action.text, 500);
      requireThat(player.lastChatAt === null || now - player.lastChatAt >= 450, 'CHAT_TOO_FAST');
      const channel = action.channel ?? 'public';
      const floor = conversationView(room,id,now);
      requireThat(floor.canPost && floor.channel === channel,'ACCESS');
      if (action.phaseId !== undefined) requireThat(action.phaseId===room.phaseId,'STALE_PHASE');
      if (action.epoch !== undefined) requireThat(action.epoch===voiceView(room,id,now).epoch,'STALE_PHASE');
      player.lastChatAt = now;
      chatEntry(room,{playerId:id,seat:player.seat,text,channel,attemptId:room.attemptId,phaseId:room.phaseId},now);
      break;
    }
    default: requireThat(false, 'BAD_INPUT');
  }
  if (!actingAsBot) player.lastSeenAt = now;
}
function knowledge(room, id) {
  const role = room.roles[id];
  if (!role) return [];
  const roster = room.finalSeats ?? room.players;
  return roster.filter(p => {
    if (p.id === id) return false;
    const other = room.roles[p.id];
    if (role === 'merlin') return faction(other) === 'evil' && other !== 'mordred';
    if (role === 'percival') return other === 'merlin' || other === 'morgana';
    return MUTUALLY_VISIBLE_EVIL.has(role) && MUTUALLY_VISIBLE_EVIL.has(other);
  }).map(p => p.id);
}
function teamChanges(initial,team) {
  if (!initial?.length) return null;
  return {added:team.filter(id=>!initial.includes(id)),removed:initial.filter(id=>!team.includes(id))};
}
function publicProposal(record) {
  return {...record,finalTeam:record.team,teamChanges:teamChanges(record.initialTeam,record.team)};
}
function viewRoom(room, id, now = Date.now(), controller = 'human') {
  const viewer = activePlayer(room,id);
  requireThat(!viewer.accessRevoked || (controller === 'bot' && viewer.botControlled), 'REMOVED');
  const role = room.roles[id] ?? null;
  const known = knowledge(room,id);
  // V3 house rule. Only cards already visible to this Evil seat get an exact label.
  // Derive the map at read time so reconnects and older saved games need no migration.
  const knowsAllies = MUTUALLY_VISIBLE_EVIL.has(role);
  const knownRoles = knowsAllies ? Object.fromEntries(known.map(ally=>[ally,room.roles[ally]])) : {};
  const roster = room.finalSeats ?? room.players;
  const players = roster.map((seat, i) => {
    const p = room.players.find(current => current.id === seat.id);
    return {id:seat.id, name:seat.name, seat:seat.seat ?? i+1, ready:!!p?.ready, online:!!p && isOnline(p, now),
      confirmed:has(room.confirmed, seat.id), voted:has(room.votes, seat.id),
      accessRevoked:!!p?.accessRevoked,isBot:!!p?.isBot,botControlled:!!p?.botControlled,avatar:p?.avatar ?? null,
      difficulty:p?.isBot ? p.difficulty : p?.botControlled ? 'normal' : null,
      personality:p?.isBot ? p.personality : p?.botControlled ? 'analytical' : null};
  });
  const assassinTargets = room.phase === 'assassinate' && role === 'assassin'
    ? room.players.filter(p => faction(room.roles[p.id]) === 'good').map(p => p.id) : [];
  const chat = room.phase === 'assassinate' && faction(role) === 'evil'
    ? [...room.chat,...(room.evilChat ?? [])].sort((a,b) => a.at-b.at) : room.chat;
  const hasAttempt=!['lobby','reveal','lady','propose'].includes(room.phase);
  const initial=hasAttempt?(room.initialTeam??[]):[];
  const locked=['vote','voteReveal','mission','missionReveal','assassinate','ended'].includes(room.phase);
  return {
    flowVersion:room.flowVersion ?? 1, code:room.code, hostId:room.hostId, me:id, phase:room.phase, phaseId:room.phaseId,
    phaseSince:room.phaseSince, gameId:room.gameId, settings:{...DEFAULT_SETTINGS,...room.settings,...(room.flowVersion===2 || room.phase==='lobby'?CLOSED_BALLOTS:{})},voice:voiceView(room,id,now),
    deck:getDeck(room.settings), questSizes:QUEST_SIZES[room.settings.capacity],
    players, leaderId:room.leaderId, quest:room.quest, eligibleQuests:validQuests(room),
    initialTeam:initial,finalTeam:locked?room.team:[],teamRevision:room.teamRevision??0,
    teamChanges:teamChanges(initial,room.team),attemptId:room.attemptId ?? null,
    attempt:room.revealState?.attempt ?? (['vote','initialTeam','discussion','freeDiscussion','finalTeam'].includes(room.phase)?room.rejections+1:room.history.at(-1)?.attempt ?? 1),
    conversation:conversationView(room,id,now),
    discussion:room.flowVersion===2?discussionView(room,id,now):null,
    reveal:room.revealState?.kind==='vote'?publicProposal(room.revealState):room.revealState??null,
    playback:room.playbackGate && (room.playbackGate.channel==='public' || (room.phase==='assassinate' && faction(role)==='evil'))
      ? {messageId:room.playbackGate.messageId,speakerId:room.playbackGate.speakerId,endsAt:room.playbackGate.endsAt,
        channel:room.playbackGate.channel,needsAck:room.playbackGate.pending.includes(id)} : null,
    team:room.team, rejections:room.rejections, history:room.history.map(publicProposal), results:room.results,
    submissions:Object.keys(room.cards).length, ladyId:room.ladyId, ladyUsed:room.ladyUsed,
    private:{role,known,knownRoles,
      hostTransfer:room.hostTransfer?.expiresAt > now && [room.hostTransfer.from,room.hostTransfer.to].includes(id) ? {...room.hostTransfer} : null,
      ...(id===room.hostId ? {bans:(room.bans??[]).map(({id,name,at})=>({id,name,at}))} : {}),
      seatRequest:seatRequestFor(room,id,now),playbackEnabled:!!viewer.playbackEnabled,
      knownType:role==='merlin'?'visibleEvil':role==='percival'?(getDeck(room.settings).includes('morgana')?'merlinCandidates':'merlin'):
        knowsAllies?'evilAllies':'none',faction:role ? faction(role) : null,
      inspections:room.inspections[id] ?? [], submitted:has(room.cards, id),
      voted:has(room.votes, id), assassinTargets},
    chat, startedAt:room.startedAt, endedAt:room.endedAt,
    winner:room.winner, ending:room.ending, targetId:room.targetId,
    revealed:room.phase === 'ended' && room.ending !== 'hostEnded' ? room.roles : null,
  };
}

return {QUEST_SIZES, faction, getDeck, createRoom, joinRoom, touchPlayer, activateCaretakers, reconcileHost, advanceClock, applyAction, viewRoom};
})();

const mod_dialogue = (() => {
// Table conversation is reconstructed from one seat's authorized, bounded transcript.
// Public claims are opinions. Only the game history supplies facts about votes and cards.
const numerals=['','一','二','三','四','五','六','七','八','九','十'];
const words=['','one','two','three','four','five','six','seven','eight','nine','ten'];
const ordinals=['','first','second','third','fourth','fifth'];
const asNumber=value=>{
  const s=value.toLowerCase();
  if(/^\d+$/.test(s))return Number(s);
  return Math.max(numerals.indexOf(s),words.indexOf(s),ordinals.indexOf(s));
};
const normalize=s=>String(s??'').normalize('NFKC').trim();
const publicPhase=new Set(['propose','initialTeam','discussion','freeDiscussion','finalTeam']);
const seatReferences=/(?:\bseat\s*(?:number\s*)?#?\s*|#|\bnumber\s+|\bplayer\s+(?:number\s*)?)(10|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten)\b|(?:^|[^\d])(10|[1-9]|十|[一二三四五六七八九])\s*号(?:位|玩家)?/giu;
function seatMentions(s) {
  return Array.from(s.matchAll(seatReferences),m=>({seat:asNumber(m[1]??m[2]),start:m.index,raw:m[0].trim()}));
}
function questRefs(s){
  const explicit=/(?:\bquest\s*(?:number\s*)?(five|four|three|two|one|[1-5]|IV|III|II|V|I)\b)|(?:\b(first|second|third|fourth|fifth)\s+quest\b)|(?:第\s*([一二三四五1-5])\s*(?:次|项|轮|个)?\s*任务)|(?:任务\s*([一二三四五1-5]))/giu;
  return [...new Set(Array.from(s.matchAll(explicit),m=>{
    const value=(m[1]??m[2]??m[3]??m[4]).toLowerCase();
    return ({i:1,ii:2,iii:3,iv:4,v:5})[value]??asNumber(value);
  }))];
}
const pair=(zh,en)=>({zh,en});
const join=(...parts)=>pair(parts.filter(Boolean).map(x=>x.zh).join(''),parts.filter(Boolean).map(x=>x.en).join(' '));
const visibleChat=(v)=>(v.chat??[]).filter(m=>(!m.channel || m.channel==='room' || m.channel==='public') && m.at >= (v.startedAt??0));
const lineText=m=>normalize(m.bilingual?.en??m.text);
const askPattern=/[?？]|(?:为什[么麼]|为何|怎么|如何|谁|能否|解释|想问|请问|说说|怎样|几张|哪些|你觉得|你认为|能不能)|\b(?:why|how|who|what|which|can you|could you|did you|would you|are you|do you|explain|tell me|walk me through)\b/iu;
const morePattern=/^(?:那|所以|然后|还有|但是|可是|具体|为什|怎么|能再|你说|那再|what about|and |but |so |why|how so|which one|tell me more|could you elaborate|can you explain|what changed)/iu;
const approve=/(?:我(?:会|想|倾向于)?(?:投)?(?:赞成|支持|同意)|\bI(?:’ll| will| would|’d)? (?:vote )?(?:approve|support|back)\b)/iu;
const reject=/(?:我(?:会|想|倾向于)?(?:投)?反对|我不支持|\bI(?:’ll| will| would|’d)? (?:vote )?(?:reject|oppose)\b)/iu;
const stanceOf=text=>reject.test(text)?false:approve.test(text)?true:null;
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function addressee(s,players,mentions){
  // The seat addressed as a vocative (or as "can seat 3 explain …") wins over
  // later mentions. A question about seat 3 is not automatically addressed to 3.
  if(mentions.length){
    const first=mentions[0], prefix=s.slice(0,first.start).trim();
    if(!prefix || /(?:问(?:一下|下)?|请|给|想听|呼叫|hey|hi|ask|calling|can|could|question for|to|@)\s*$/iu.test(prefix))
      return players.find(p=>p.seat===first.seat)?.id??null;
  }
  for(const p of players){
    const expression=new RegExp('^(?:@|hey\\s+|hi\\s+|请问\\s*|问一下\\s*)?'+escape(normalize(p.name))+'(?:[\\s,:，：、?？]|$)','iu');
    if(expression.test(s))return p.id;
  }
  return null;
}
function parseTableQuestion(v,message,prior=null) {
  const text=normalize(message.text);
  if(!askPattern.test(text) && !(prior && morePattern.test(text)))return null;
  const mentions=seatMentions(text);
  const addressed=addressee(text,v.players,mentions);
  if(addressed!==v.me && !(addressed===null && prior && morePattern.test(text)))return null;
  let topic='clarify';
  if(/(?:赞成|反对|投票|投.*车|\b(?:vote[ds]?|reject(?:ed)?|approv(?:e|ed))\b)/iu.test(text))topic='vote';
  else if(/(?:失败牌|成功牌|双炸|炸车|任务|\b(?:fail(?:ed|s)?|sabotag\w*|quests?|cards?)\b)/iu.test(text))topic='quest';
  else if(/(?:带我|带谁|上车|组队|换|保留|队伍|车型|下车|\b(?:team|swap|drop|keep|roster|choose|pick|include|leave me|put me)\b)/iu.test(text))topic='team';
  else if(/(?:说过|刚才说|之前说|矛盾|改口|观点|\b(?:said|say|claim|contradict|earlier|changed your mind)\b)/iu.test(text))topic='statement';
  else if(/(?:怀疑|信任|可疑|像坏人|\b(?:suspect|trust|suspicious|evil)\b)/iu.test(text))topic='read';
  let reference=questRefs(text);
  if(!reference.length && prior && morePattern.test(text))reference=prior.quests??[];
  if(topic==='clarify' && prior && morePattern.test(text))topic=prior.topic;
  const bodyRefs=mentions.filter((x,i)=>i!==0 || !addressed);
  return {id:message.id,askerId:message.playerId,attemptId:message.attemptId??null,topic,quests:reference,seat:bodyRefs[0]?.seat??prior?.seat??null,
    expectedVote:/(?:反对|投否|不支持|\b(?:reject|against|oppose)\w*)/iu.test(text)?false:
      /(?:赞成|同意|\b(?:approve|support)\w*)/iu.test(text)?true:null,
    earlier:/上一轮|上次|之前|last|previous|earlier/iu.test(text),
    includeMe:/带我|选我|让我上车|(?:take|pick|choose|include|bring|added?) me/iu.test(text),
    followup:!addressed && Boolean(prior),source:text};
}
function pendingBotQuestion(v) {
  if(!publicPhase.has(v.phase))return null;
  const messages=visibleChat(v).slice(-100);
  const answered=new Set(messages.filter(m=>m.botSpeech && m.playerId===v.me && m.replyTo).map(m=>m.replyTo));
  const latestAnswerByAsker=new Map(), questions=new Map();
  let i=0;
  for(const m of messages){
    if(!m.playerId)continue;
    i++;
    if(m.botSpeech){
      if(m.playerId===v.me && m.replyTo && questions.has(m.replyTo)){
        const orig=questions.get(m.replyTo);
        latestAnswerByAsker.set(orig.askerId,{...orig,atIndex:i});
      }else if(m.replyTo){
        const other=messages.find(q=>q.id===m.replyTo);
        if(other)latestAnswerByAsker.delete(other.playerId);
      }
      continue;
    }
    if(!m.id || m.playerId===v.me)continue;
    const prior=latestAnswerByAsker.get(m.playerId);
    const q=parseTableQuestion(v,m,prior && i-prior.atIndex<=6 ? prior : null);
    if(q)questions.set(m.id,{...q,atIndex:i});
  }
  // Favor the oldest outstanding address. Allow a targeted question to survive
  // the end of a speaking turn, while a discussion from many rounds ago expires.
  return [...questions.values()].find(q=>!answered.has(q.id) && i-q.atIndex<=32)??null;
}
function extractSuggestion(v,msg) {
  const s=lineText(msg);
  const refs=seatMentions(s);
  if(!/(?:换(?:下|上|成|掉|入)?|替换|替下|带上|换我|让我上车|建议带|\b(?:replace|swap|instead of|take me|add me|include me|bring in|take seat|add seat)\b)/iu.test(s))return null;
  const ids=refs.map(x=>v.players.find(p=>p.seat===x.seat)?.id).filter(Boolean);
  if(/\b(?:take me|add me|include me)\b|带我|让我上车/u.test(s.toLowerCase()))return {add:msg.playerId,drop:null,by:msg.playerId};
  if(ids.length>=2) {
    const reverse=/\binstead of\b|\bfor\b.*\bin place of\b|替下|替换掉/u.test(s.toLowerCase()) || /用.*(?:换下|替换|换掉)/u.test(s);
    return {drop:ids[reverse?1:0],add:ids[reverse?0:1],by:msg.playerId};
  }
  if(ids.length===1){
    const dropping=/换下|换掉|\bdrop\b|\breplace\b/u.test(s.toLowerCase());
    return {drop:dropping?ids[0]:null,add:dropping?null:ids[0],by:msg.playerId};
  }
  return null;
}
function proposalSuggestions(v){
  return visibleChat(v).filter(m=>m.playerId && m.playerId!==v.me && !askPattern.test(lineText(m)) &&
    (v.attemptId && m.attemptId ? m.attemptId===v.attemptId : m.at>=v.phaseSince))
    .slice(-18).map(m=>extractSuggestion(v,m)).filter(Boolean);
}
function seats(v,ids) {
  const ns=ids.map(id=>v.players.find(p=>p.id===id)?.seat).filter(Boolean);
  return pair(ns.map(n=>n+'号').join('、'),(ns.length===1?'seat ':'seats ')+englishSeats.format(ns.map(String)));
}
const englishSeats = new Intl.ListFormat('en',{type:'conjunction'});
const last=(list)=>list[list.length-1];
const sameTeam=(a,b)=>a.length===b.length && a.every(x=>b.includes(x));
function teamChange(v,oldTeam,team){
  const lost=oldTeam.filter(id=>!team.includes(id)), gained=team.filter(id=>!oldTeam.includes(id));
  if(!lost.length&&!gained.length)return pair('两份名单相同。','The two line-ups are identical.');
  const out=seats(v,lost), ins=seats(v,gained);
  if(lost.length && gained.length)return pair('这次'+ins.zh+'上车，'+out.zh+'换下。','This time '+ins.en+' come'+(gained.length===1?'s':'')+' in for '+out.en+'.');
  return lost.length ? pair('这次少了'+out.zh+'。','This team leaves out '+out.en+'.') : pair('这次多了'+ins.zh+'。','This team adds '+ins.en+'.');
}
function questFact(v,q,includeTeam=true){
  const team=seats(v,q.team), f=q.failCount;
  return pair('任务'+q.quest+(includeTeam?'的'+team.zh:'')+(q.success?'成功':'失败')+'，有'+f+'张失败牌。',
    'Quest '+q.quest+(includeTeam?' with '+team.en:'')+' '+(q.success?'succeeded':'failed')+' with '+f+' Fail '+(f===1?'card':'cards')+'.');
}
function visibleQuote(msg){
  function shorten(s){const t=normalize(s);return Array.from(t).slice(0,54).join('')+(Array.from(t).length>54?'…':'');}
  return pair('“'+shorten(msg.bilingual?.zh??msg.text)+'”','“'+shorten(msg.bilingual?.en??msg.text)+'”');
}
function mostRecentStance(v,id,attempt){
  return visibleChat(v).findLast(m=>m.playerId===id && (!attempt || m.attemptId===attempt) &&
    stanceOf(m.bilingual?.en??m.text)!==null);
}
function currentStance(support){return support ? pair('我目前倾向赞成。','I would approve it as it stands.') : pair('我目前倾向反对。','I would reject it as it stands.');}
function answer(v,q,team,support) {
  // A question may wait until a later legal speaking turn. Resolve "last round"
  // relative to the proposal where it was asked, not the later answer time.
  const original=q.attemptId && q.attemptId!==v.attemptId ? v.history.findIndex(h=>h.id===q.attemptId) : -1;
  const available=original>=0 ? v.history.slice(0,original) : v.history;
  if(original>=0 && ['team','vote'].includes(q.topic))team=v.history[original].initialTeam??v.history[original].team;
  const candidates=q.quests.length ? available.filter(h=>q.quests.includes(h.quest)) : available;
  const h=last(candidates);
  const r=q.quests.length ? v.results.find(x=>x.quest===last(q.quests)) : last(v.results);
  const id=(q.seat && v.players.find(p=>p.seat===q.seat)?.id) || (q.topic==='read'?q.askerId:v.me);
  const subject=seats(v,[id]), chosen=seats(v,team);
  const unknown=pair('你指哪一次组队？告诉我任务编号或哪两位队员，我可以对照记录。','Which proposal do you mean? Give me its Quest number or two teammates and I can compare the record.');
  if(q.topic==='vote'){
    if(!h || !Object.hasOwn(h.votes,v.me))return pair('我还没有这次公开投票的记录。当前的投票要等全员交齐才会揭晓。','I don’t have a revealed vote for that proposal. Current ballots are revealed together.');
    const prev=h.votes[v.me], old=seats(v,h.team);
    const actual=prev?'赞成':'反对';
    const correction=q.expectedVote!==null && prev!==q.expectedVote;
    const fact=pair((correction?'你可能记反了：':'')+'任务'+h.quest+'那次，'+old.zh+'在队，我投了'+actual+'。',
      (correction?'I remember that ballot differently. ':'')+'On Quest '+h.quest+', with '+old.en+', I voted '+(prev?'Approve':'Reject')+'.');
    const difference=team.length?teamChange(v,h.team,team):null;
    const rationale=mostRecentStance(v,v.me,h.attemptId??h.id);
    if(difference && !sameTeam(h.team,team))return join(fact,difference,q.includeMe && team.includes(q.askerId)
      ?pair('我可以接受你和不同队友一起再试。','I’m open to testing you with different teammates.') : currentStance(support));
    if(rationale && (h.attemptId || h.id)){
      const quoted=visibleQuote(rationale);
      return join(fact,pair('我当时说的是'+quoted.zh+'。','My comment then was '+quoted.en+'.'));
    }
    if(team.length && sameTeam(h.team,team))return join(fact,difference,currentStance(support));
    return fact;
  }
  if(q.topic==='quest'){
    if(!r || q.quests.some(num=>!v.results.some(x=>x.quest===num)))return pair('你提到的任务还没有公开结果。我只能根据已完成的任务判断。','There is no published result for that Quest yet. I can only work from completed Quests.');
    const first=q.quests.length>=2 ? v.results.find(x=>x.quest===q.quests[0]) : null;
    if(first && first.quest!==r.quest)return join(questFact(v,first,false),questFact(v,r,false),teamChange(v,first.team,r.team));
    return join(questFact(v,r),r.failCount ? pair('结果能约束嫌疑范围，出牌人始终匿名。','That narrows the possibilities, but individual cards remain anonymous.')
      : pair('我会保留队中一部分人继续观察；坏人也能交成功牌。','I’d keep part of that team under observation. Evil can play Success too.'));
  }
  if(q.topic==='team'){
    if(!team.length)return pair('这轮还没有公开名单。你提一个人选，我们可以比较。','There is no public line-up yet. Name someone you would include and we can compare.');
    const why=q.includeMe ? (team.includes(q.askerId)?pair('你在现在的名单里。','You are on the current team.'):
      pair('你不在现在的名单里。','You are not on the current team.')) :pair('目前的名单是'+chosen.zh+'。','The current line-up is '+chosen.en+'.');
    const previous=v.initialTeam?.length && !sameTeam(v.initialTeam,team)?v.initialTeam:h?.team;
    return join(why,previous?teamChange(v,previous,team):pair('还没有上一份已投票的队伍可以比较。','There is no earlier voted proposal to compare.'),currentStance(support));
  }
  if(q.topic==='statement'){
    const record=visibleChat(v).findLast(m=>m.playerId===id && m.id!==q.id && (m.text || m.bilingual) && !askPattern.test(lineText(m)));
    if(!record)return pair('我找不到那位玩家之前公开说过这句话的记录。你指的是哪句？','I can’t find that earlier statement in the visible discussion. Which remark do you mean?');
    const quoted=visibleQuote(record);
    return join(pair(subject.zh+'之前说'+quoted.zh+'。',subject.en+' said '+quoted.en+'.'),currentStance(support));
  }
  if(q.topic==='read'){
    const result=v.results.findLast(x=>x.team.includes(id));
    if(result)return join(questFact(v,result),result.failCount ?pair('我想再看'+subject.zh+'换一组队友的表现。','I’d test '+subject.en+' with different teammates before drawing a conclusion.')
      :pair('这能作为暂时保留'+subject.zh+'的理由，还不能确认身份。','I’d consider keeping '+subject.en+' for now. That result does not settle their loyalty.'));
    return pair(subject.zh+'还没执行过已结算的任务。我不会只凭一句话判定阵营。',
      subject.en+' has not been on a completed Quest. One remark gives me too little to call their loyalty.');
  }
  return unknown;
}
function resultAndEvidence(v,team){
  const results=[...v.results].reverse();
  const concern=results.find(r=>r.failCount && r.team.some(id=>team.includes(id)));
  if(concern){
    const overlap=seats(v,concern.team.filter(id=>team.includes(id)));
    return pair('任务'+concern.quest+'有'+concern.failCount+'张失败牌，这次仍有'+overlap.zh+'在车上。',
      'Quest '+concern.quest+' had '+concern.failCount+' Fail '+(concern.failCount===1?'card':'cards')+' and '+overlap.en+' '+(concern.team.filter(id=>team.includes(id)).length===1?'is':'are')+' on this team again.');
  }
  const earlier=results.find(r=>r.team.some(id=>team.includes(id)));
  if(earlier)return pair('任务'+earlier.quest+'没有失败牌，这次保留了'+seats(v,earlier.team.filter(id=>team.includes(id))).zh+'。',
    'Quest '+earlier.quest+' had no Fail cards. This team keeps '+seats(v,earlier.team.filter(id=>team.includes(id))).en+'.');
  return null;
}
function proposalReason(v,team,final,support,questionReply=null) {
  if(!team.length)return null;
  const chosen=seats(v,team);
  const opening=final ? (v.initialTeam?.length && !sameTeam(v.initialTeam,team) ? teamChange(v,v.initialTeam,team)
    :pair('最终名单保留'+chosen.zh+'。','I’m keeping '+chosen.en+' on the final team.'))
    : pair('我的初始队伍是'+chosen.zh+'。','My opening proposal is '+chosen.en+'.');
  if(questionReply)return join(opening,questionReply);
  const claim=proposalSuggestions(v).findLast(s=>team.includes(s.add) && (!s.drop || !team.includes(s.drop)));
  if(final && claim){const by=seats(v,[claim.by]);return join(opening,pair(by.zh+'建议的调整和这份名单一致。我愿意用任务结果检验它。',
    'That matches the suggestion from '+by.en+'. I’m willing to test it on a Quest.'));}
  const reason=resultAndEvidence(v,team);
  if(reason)return join(opening,reason);
  const previous=last(v.history);
  if(previous && !final)return join(opening,teamChange(v,previous.team,team));
  if(v.results.length)return join(opening,pair('我想用这次的结果和先前几队对照。','I want a result we can compare with the earlier teams.'));
  const free=team.map(id=>v.players.find(p=>p.id===id).seat).join('、');
  return join(opening,final?pair('还没出过任务，我宁愿先拿到一个可检验的结果。','We have no Quest result yet. I’d rather get a result we can test.')
    :pair('还没有任务线索。你们最想把'+free+'当中的谁换下？','We have no Quest evidence yet. Which member would you change first?'));
}
function skeleton(text) {
  return normalize(text).toLowerCase().replace(/[0-9]+/g,'#').replace(/[’']/g,'').match(/[\p{L}#]+/gu)??[];
}
function similarity(a,b){
  const A=new Set(a), B=new Set(b);let n=0;for(const x of A)if(B.has(x))n++;
  return n/(A.size+B.size-n||1);
}
function discussion(v,team,support,o,model,suggestion) {
  const publicLines=visibleChat(v).filter(m=>m.playerId);
  const ownLines=publicLines.filter(m=>m.playerId===v.me);
  const old=publicLines.filter(m=>m.botSpeech).slice(-14).map(m=>skeleton(lineText(m)));
  const own=ownLines.slice(-8).map(m=>skeleton(lineText(m)));
  const candidates=[];
  const add=(priority,text)=>{if(text)candidates.push({priority,text});};
  const critical=v.rejections>=3 || v.results.filter(q=>q.success).length===2 || v.results.filter(q=>!q.success).length===2;
  const evidence=resultAndEvidence(v,team), lastTeam=last(v.history);
  if(suggestion && (evidence || lastTeam)){
    const remove=seats(v,[suggestion.drop]), addSeat=seats(v,[suggestion.add]);
    add(o.personality==='aggressive'?3.65:2.85,join(pair('我建议把'+remove.zh+'换成'+addSeat.zh+'试一次。','Replace '+remove.en+' with '+addSeat.en+' for one trial.'),evidence??currentStance(support)));
  }
  const personality=o.personality;
  const stance=currentStance(support);
  const meOn=team.includes(v.me);
  if(evidence)add(personality==='analytical'?3.2:2.3,join(evidence,stance));
  if(v.rejections>=3)add(3.1,pair('已经连续否决'+v.rejections+'次。要换人，现在最好直接说希望谁上车。','We’ve rejected '+v.rejections+' teams in a row. If you want a change, name the replacement now.'));
  if(lastTeam && team.length){
    const changes=teamChange(v,lastTeam.team,team);
    const mine=lastTeam.votes[v.me];
    if(typeof mine==='boolean')add(personality==='unpredictable'||(mine!==support)?3:1.4,join(pair('我上次投了'+(mine?'赞成':'反对')+'。','I voted '+(mine?'Approve':'Reject')+' last time.'),changes,stance));
  }
  const statements=publicLines.filter(m=>m.playerId!==v.me && !m.botSpeech && !askPattern.test(lineText(m))).slice(-6);
  const claim=statements.findLast(m=>stanceOf(m.text)!==null || extractSuggestion(v,m));
  if(claim){
    const speaker=seats(v,[claim.playerId]), quote=visibleQuote(claim);
    const claimStance=stanceOf(claim.text);
    add(personality==='sociable'?3.7:2.9,join(pair(speaker.zh+'刚才说'+quote.zh+'。',speaker.en+' said '+quote.en+'.'),
      claimStance===null ? (evidence??stance) : claimStance===support
        ?pair('目前这一点我们意见一致。','For this proposal, we see it the same way.')
        :pair('我对这份名单的判断不同。','I read this particular team differently.'),evidence?stance:null));
  }
  const contradiction=v.players.find((p,i)=>p.id!==v.me && model.info[i].contradictions>0);
  if(contradiction && (personality==='aggressive' || personality==='analytical'))add(3.35,pair(contradiction.seat+'号，前面有一次你的公开表态和最后投票不同。是哪处改动影响了你？',
    'Seat '+contradiction.seat+', an earlier vote differed from your stated position. What made you reconsider?'));
  const marked=v.results.findLast(r=>r.failCount && r.team.some(id=>team.includes(id) && id!==v.me));
  if(marked){
    const overlap=marked.team.filter(id=>id!==v.me && team.includes(id));
    const candidate=overlap.reduce((a,b)=>model.evilP[model.index.get(a)]>=model.evilP[model.index.get(b)]?a:b);
    const p=seats(v,[candidate]), fail=marked.failCount;
    add(personality==='aggressive'?3.75:2.1,pair('我想单独测试'+p.zh+'。任务'+marked.quest+'出了'+fail+'张失败牌，换一名队友比猜谁出牌更有用。',
      'I’d test '+p.en+' with different teammates. Quest '+marked.quest+' had '+fail+' Fail '+(fail===1?'card':'cards')+', but we never saw who played them.'));
  }
  if(v.quest===4 && v.players.length>=7)add(1.8,pair('这队要两张失败牌才会失败。我会按这个门槛来考虑。','This team needs two Fail cards to fail. That changes how I weigh its risk.'));
  if(team.length && !v.results.length){
    const leader=seats(v,[v.leaderId]);
    const t=seats(v,team);
    add(personality==='cautious'?2.5:1.7,pair('我等'+leader.zh+'确认最终名单再定。现在'+t.zh+'只是初选。',
      'I’ll wait for '+leader.en+' to confirm. '+t.en+' '+(team.length===1?'is':'are')+' only the initial pick.'));
    add(personality==='aggressive'?2.5:1.5,pair('队长，如果只能从'+t.zh+'中换下一位，你会换谁？我想听这个选择的理由。',
      'Leader, if you had to change one of '+t.en+', who would it be? That choice could tell us something.'));
    add(personality==='sociable'?2.5:1.5,pair('我想先听一位'+(meOn?'没上车':'上车')+'的人谈谈这份名单，大家看到的信息还少。',
      'I’d like to hear someone '+(meOn?'outside':'inside')+' the proposed team. There’s little evidence yet.'));
  }
  if(personality==='quiet' && !critical && !evidence && !claim){
    return null;
  }
  add(1.55,stance);
  add(1.20,pair('我暂时保留判断，想先听下一位。','I’m reserving judgment. I’d like to hear the next seat.'));
  const ownLast=own.at(-1);
  for(const c of candidates){
    const tokens=skeleton(c.text.en);
    let repeat=0;
    for(const h of old)repeat=Math.max(repeat,similarity(tokens,h)*2.3);
    for(const h of own)repeat=Math.max(repeat,similarity(tokens,h)*4.4);
    const opening=ownLast && tokens.slice(0,3).join(' ')===ownLast.slice(0,3).join(' ')?0.9:0;
    c.score=c.priority+o.rng()*.38-repeat-opening;
  }
  candidates.sort((a,b)=>b.score-a.score);
  return candidates[0]?.score>0?candidates[0].text:null;
}
function tableRemark(v,o,model,{intent,team=v.team,support=true,question=null,suggestion=null}={}) {
  if(!publicPhase.has(v.phase))return null;
  const addressed=question??pendingBotQuestion(v);
  const reply=addressed?answer(v,addressed,team,support):null;
  if(intent==='initial' || intent==='final')return proposalReason(v,team,intent==='final',support,reply);
  return reply??discussion(v,team,support,o,model,suggestion);
}

return {parseTableQuestion, pendingBotQuestion, proposalSuggestions, tableRemark};
})();

const mod_strategy = (() => {
const {pendingBotQuestion: readQuestion, proposalSuggestions, tableRemark} = mod_dialogue;
// Input boundary: every decision starts with the same projected view delivered to this seat.
// No room, persistence handles, other bots' beliefs, audio, or ballots enter this module.
const EVIL = new Set(['assassin','morgana','mordred','oberon','minion']);
const levels = {
  easy:   {memory:1, vote:0.04, speech:0.75, noise:0.48, worldSearch:false},
  normal: {memory:5, vote:0.38, speech:0.33, noise:0.22, worldSearch:false},
  hard:   {memory:5, vote:0.70, speech:0.42, noise:0.105, worldSearch:false},
  expert: {memory:5, vote:0.86, speech:0.46, noise:0.075, worldSearch:true},
};
const temperaments = {
  analytical:   {caution:0.02, social:0.7, noise:0.9, bold:0},
  aggressive:   {caution:-0.08, social:0.9, noise:1, bold:0.16},
  cautious:     {caution:0.11, social:0.78, noise:0.75, bold:-0.11},
  sociable:     {caution:-0.035, social:1.45, noise:1, bold:-0.035},
  quiet:        {caution:0.06, social:0.55, noise:0.78, bold:-0.02},
  unpredictable:{caution:0, social:1.1, noise:1.85, bold:0.06},
};
function profile(o = {}) {
  const difficulty = Object.hasOwn(levels, o.difficulty) ? o.difficulty : 'normal';
  const requestedPersonality = o.personality==='silent' ? 'quiet' : o.personality;
  const personality = Object.hasOwn(temperaments, requestedPersonality) ? requestedPersonality : 'analytical';
  return {difficulty, personality, ...levels[difficulty], ...temperaments[personality],
    jitter:levels[difficulty].noise * temperaments[personality].noise, rng:o.rng ?? Math.random};
}
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(v, hi));
const count = new Uint8Array(1024);
for (let i=1;i<count.length;i++) count[i] = count[i>>1] + (i & 1);
const maskOf = (ids, positions) => ids.reduce((m, id) => m | (positions.has(id) ? 1 << positions.get(id) : 0), 0);
const sigmoid = x => 1 / (1 + Math.exp(-x));
const choose = (list, rng) => list[Math.min(list.length-1, Math.floor(rng()*list.length))];
const sum = list => list.reduce((a,b) => a+b,0);
function binomial(n,k,p) {
  if (n < k) return 0;
  let ways = 1;
  for (let i=1;i<=k;i++) ways *= (n+1-i)/i;
  return ways * p**k * (1-p)**(n-k);
}
// Three plausible patterns of Evil play. The shared mixture correlates individual
// actions, unlike treating each teammate's action as an independent fixed risk.
function sabotagePolicies(urgent) {
  return urgent ? [[0.4,0.15],[0.74,0.4],[0.93,0.45]] : [[0.28,0.3],[0.57,0.45],[0.82,0.25]];
}
function outcomeChance(red, threshold, policies) {
  return sum(policies.map(([p,w]) => w * (1-(1-p)**red - (threshold===2 && red ? red*p*(1-p)**(red-1) : 0))));
}

const against = /(?:我(?:会|想|倾向于)?(?:投)?反对|我不支持|(?:I(?:’ll| will)? (?:vote )?reject|I (?:oppose|object to|would reject))\b)/iu;
const inFavor = /(?:我(?:会|想|倾向于)?(?:投)?(?:赞成|支持|同意)|(?:I(?:’ll| will)? (?:vote )?approve|I (?:support|back|would approve))\b)/iu;
const suspicious = /(?:可疑|怀疑|不信任|不太相信|不放心|像坏人|distrust|suspect|suspicious|don.t trust|do not trust|looks? evil)/iu;
const trusting = /(?:信任|值得信赖|我相信|比较可信|信得过|trust|reliable|seems? good|confiden(?:t|ce) in)/iu;
function publicSignals(v, index) {
  const ids = v.players.map(p=>p.id);
  const n = ids.length;
  const histories = v.history ?? [];
  const info = ids.map(()=>({positive:0,negative:0,contradictions:0,matched:0,votesFor:0,votesAgainst:0,quests:0,merlinClaim:false,evilSuggestions:0}));
  for (const row of histories) for (const [id,approve] of Object.entries(row.votes)) {
    if (index.has(id)) info[index.get(id)][approve?'votesFor':'votesAgainst']++;
  }
  for (const quest of v.results) for (const id of quest.team) info[index.get(id)].quests++;
  const claims = new Map();
  let completed = 0;
  const messages = (v.chat ?? []).filter(m => (!m.channel || m.channel==='public' || m.channel==='room') && m.at >= (v.startedAt ?? 0));
  const settlements = messages.filter(m=>m.event==='teamApproved' || m.event==='teamRejected').length;
  let historyOffset = Math.max(0, histories.length-settlements);
  let challenged = null;
  for (const m of messages) {
    if (m.event === 'teamApproved' || m.event === 'teamRejected') {
      const result = histories[historyOffset + completed++];
      if (result) for (const [id,claim] of claims) {
        const changedTeam=result.initialTeam?.some(member=>!result.team.includes(member));
        if (!changedTeam && Object.hasOwn(result.votes, id)) {
          const speaker = info[index.get(id)];
          if (claim !== result.votes[id]) speaker.contradictions++;
          else speaker.matched++;
        }
      }
      claims.clear();
      continue;
    }
    const speaker = index.get(m.playerId);
    if (speaker === undefined) continue;
    const text = String(m.bilingual?.en ?? m.text ?? '').slice(0,500).replace(/[“"][^”"]*[”"]/gu,'');
    if (/(?:我是梅林|我就是梅林|I(?: am|’m|'m) Merlin)/iu.test(text)) info[speaker].merlinClaim=true;
    const intent = against.test(text) ? false : inFavor.test(text) ? true : null;
    if (intent !== null) claims.set(m.playerId,intent);
    const isNegative = suspicious.test(text);
    if (!isNegative && !trusting.test(text)) continue;
    const reliability = 1 / (1+info[speaker].contradictions*.65);
    // Treat a name/seat reference as hearsay, never a factual identity observation.
    for (const [i,p] of v.players.entries()) {
      if (i===speaker) continue;
      const lower = text.toLocaleLowerCase();
      const named = lower.includes(p.name.toLocaleLowerCase()) ||
        new RegExp('(?:seat\\s*#?'+p.seat+'(?!\\d)|(?:^|[^\\d])'+p.seat+'\\s*号)', 'i').test(text);
      if (!named) continue;
      info[i][isNegative?'negative':'positive'] += reliability;
      if (p.id===v.me && isNegative) challenged = m.playerId;
    }
  }
  // Final Evil discussion is a legal, per-seat input only during assassination.
  // Recommendations from teammates are opinions with modest weight, not revelations.
  if(v.phase==='assassinate' && v.private.faction==='evil') {
    for(const msg of (v.chat ?? []).filter(m=>m.channel==='evil' && m.playerId!==v.me).slice(-8)){
      const text=String(msg.bilingual?.en ?? msg.text ?? '').slice(0,500);
      const candidate=/(?:lean toward seat|keep seat|suspect seat|merlin is seat)\s*(10|[1-9])\b/i.exec(text)
        ?? /(?:倾向于|我怀疑|梅林是|把)\s*(10|[1-9])\s*号/u.exec(text);
      const i=candidate && v.players.findIndex(p=>p.seat===Number(candidate[1]));
      if(candidate && i>=0) info[i].evilSuggestions++;
    }
  }
  return {info, challenged};
}

// Ordinary and Hard agents compress evidence into a player's capped, noisy log odds.
// Experts retain complete feasible faction masks and condition role weights in each.
function inference(v,o) {
  const ids = v.players.map(p=>p.id), n=ids.length, end=1<<n;
  const index = new Map(ids.map((id,i)=>[id,i]));
  const self=index.get(v.me), mine=1<<self, role=v.private.role;
  const red=EVIL.has(role), redCount=v.deck.filter(r=>EVIL.has(r)).length;
  const hasMordred=v.deck.includes('mordred'), hasOberon=v.deck.includes('oberon'), hasMorgana=v.deck.includes('morgana');
  const known=maskOf(v.private.known,index);
  // Exact allied cards come only from this seat's private projection. A missing
  // map in a saved pre-V3 observation retains the original uncertainty.
  const namedAllies = red && role!=='oberon' ? (v.private.knownRoles ?? {}) : {};
  const morganaSeat = v.private.known.find(id=>namedAllies[id]==='morgana');
  const mordredSeat = v.private.known.find(id=>namedAllies[id]==='mordred');
  const mordredSightMask = role==='mordred' ? mine : mordredSeat ? 1<<index.get(mordredSeat) : 0;
  let mustEvil = red ? mine : 0, mustGood = red ? 0 : mine;
  if (role==='merlin' || (red && role!=='oberon')) mustEvil |= known;
  for(const result of v.private.inspections){
    if (result.faction==='evil') mustEvil |= 1<<index.get(result.target); else mustGood |= 1<<index.get(result.target);
  }
  if (role==='assassin' && v.phase==='assassinate') mustGood |= maskOf(v.private.assassinTargets,index);
  const {info,challenged}=publicSignals(v,index);
  const quests = v.results.slice(-o.memory).map(q=>({...q, mask:maskOf(q.team,index)}));
  const polls = v.history.slice(o.difficulty==='easy' ? -1 : -18).map(h=>({
    team:maskOf(h.team,index), leader:index.get(h.leaderId), yes:maskOf(Object.keys(h.votes).filter(id=>h.votes[id]),index),
  }));
  const heat = info.map(x=>clamp(x.negative-x.positive,-3,3)*0.16*o.speech*o.social
    +clamp(x.contradictions-.2*x.matched,-1,3)*.23*o.vote);
  const worlds=[];
  const evilP=Array(n).fill(0), merlinP=Array(n).fill(0), morganaP=Array(n).fill(0);
  const crude = [...heat];
  for (const q of quests) {
    // A single failed card spread over a large team is weaker evidence per member.
    const delta = (q.failCount ? 1.8*q.failCount/q.team.length : -.4) * (o.difficulty==='easy'?1.4:1);
    for(const id of q.team) crude[index.get(id)]+=delta;
  }
  for (const poll of polls) {
    const avg=sum(crude.filter((_,i)=>poll.team & (1<<i)))/count[poll.team];
    for(let i=0;i<n;i++) crude[i]+=clamp(avg,-.6,.9)*((poll.yes & (1<<i)) ? 0.1 : -.1)*o.vote;
  }
  const resultLikelihood=quests.map((q,k)=>{
    const decisive = k>=3;
    const policies=sabotagePolicies(decisive);
    return Array.from({length:redCount+1},(_,reds)=>sum(policies.map(([p,w])=>w*binomial(reds,q.failCount,p))));
  });
  for(let mask=0;mask<end;mask++) {
    if(count[mask]!==redCount || (mask & mustEvil)!==mustEvil || (mask & mustGood)) continue;
    const unknownEvil=mask & ~(known|mine);
    if(role==='merlin' && count[unknownEvil]!==Number(hasMordred)) continue;
    if(red && role!=='oberon' && count[unknownEvil]!==Number(hasOberon)) continue;
    if(role==='percival' && (count[known & mask]!==Number(hasMorgana) || count[known & ~mask]!==1)) continue;
    const hiddenSpecial = role==='merlin' || (red && role!=='oberon') ? unknownEvil : 0;
    let logWeight=0, feasible=true;
    for(const [j,q] of quests.entries()){
      const reds=count[mask&q.mask];
      if(reds<q.failCount){feasible=false;break;}
      if(o.worldSearch) logWeight+=Math.log(resultLikelihood[j][reds]);
    }
    if(!feasible) continue;
    const perceptive=Array(n).fill(0);
    for(const poll of polls){
      const dirty=count[mask&poll.team];
      // A perceptive Merlin can still endorse a team that includes an invisible Mordred.
      const visibleDanger=count[mask & ~mordredSightMask & poll.team]/count[poll.team];
      const danger=dirty/count[poll.team];
      for(let i=0;i<n;i++){
        const bit=1<<i, yes=!!(poll.yes&bit), seated=!!(poll.team&bit), evil=!!(mask&bit);
        const attentive=(yes ? 1 : -1) * (0.40-visibleDanger) - (seated && yes ? 0.06 : 0);
        perceptive[i]+=attentive+(poll.leader===i ? (0.4-visibleDanger)*.7 : 0);
        if(o.worldSearch){
          // Downweight voting relative to card counts; bluffing, self-selection and bandwagons matter.
          const expected=clamp(.54+(seated?.17:0)+(poll.leader===i?.09:0)+(evil?(dirty?.055:-.075):-.035*dirty),.18,.88);
          logWeight+=0.38*Math.log(yes ? expected : 1-expected);
        }
      }
    }
    const merlin=Array(n).fill(0), morgana=Array(n).fill(0);
    for(let i=0;i<n;i++){
      const bit=1<<i, evil=!!(mask&bit);
      if(evil) logWeight+=o.worldSearch ? heat[i] : crude[i]*(o.difficulty==='easy'?.8:1.15);
      if(!evil && (role==='merlin'?i===self:i!==self) && (role!=='percival' || (known&bit))){
        // Claims can be bluffs. Novices give a self-claim more credit than experts.
        const claim=info[i].merlinClaim ? (o.difficulty==='easy' ? .85 : o.difficulty==='normal' ? .20 : -.10) : 0;
        merlin[i]=Math.exp(clamp(perceptive[i]*o.vote*1.55 + claim + Math.min(2,info[i].evilSuggestions)*o.speech*.45 + (info[i].positive*.06-info[i].contradictions*.12)*o.speech, -3,3));
      }
      if(hasMorgana && evil && !(hiddenSpecial&bit) &&
          (!morganaSeat || ids[i]===morganaSeat) &&
          (!namedAllies[ids[i]] || namedAllies[ids[i]]==='morgana') &&
          (role==='morgana'?i===self:i!==self) && (role!=='percival' || (known&bit))){
        morgana[i]=Math.exp(clamp(perceptive[i]*o.vote*.65+info[i].positive*.08*o.speech,-2,2));
      }
    }
    const mTotal=sum(merlin), fTotal=sum(morgana);
    if(!mTotal || (hasMorgana&&!fTotal)) continue;
    // Marginalize exchangeable loyal servants/minions and unobserved specials. Their
    // multiplicities are constant across the surviving assignments at a fixed deck.
    if(o.worldSearch) logWeight+=Math.log(mTotal)+(hasMorgana ? Math.log(fTotal) : 0);
    worlds.push({mask,logWeight,merlin,morgana,mTotal,fTotal});
  }
  if(!worlds.length) throw new Error('No plausible roles match this seat’s legal observations');
  const biggest=Math.max(...worlds.map(w=>w.logWeight));
  let mass=0;
  for(const w of worlds){w.p=Math.exp(w.logWeight-biggest);mass+=w.p;}
  for(const w of worlds){
    w.p/=mass;
    for(let i=0;i<n;i++){
      if(w.mask&(1<<i)) evilP[i]+=w.p;
      merlinP[i]+=w.p*w.merlin[i]/w.mTotal;
      if(w.fTotal) morganaP[i]+=w.p*w.morgana[i]/w.fTotal;
    }
  }
  // Estimate how much the current player's *public* voting/proposal pattern resembles
  // a discerning guide. Do not estimate exposure using true hidden-card assignments.
  const publicReads = polls.reduce((a,r) => {
    const quest=quests.find(q=>q.mask===r.team);
    return quest ? a + (((r.yes&mine)!==0)===quest.success ? .10 : -.06) + (r.leader===self && quest.success ? .06 : 0) : a;
  },0);
  const exposure=clamp(.18+publicReads+clamp(info[self].positive,0,3)*.05);
  return {ids,index,n,self,role,red,worlds,evilP,merlinP,morganaP,info,challenged,exposure};
}

function riskEvaluator(v,m,o) {
  const urgent=v.results.filter(q=>q.success).length>=2 || v.results.filter(q=>!q.success).length>=2;
  const scenarios=sabotagePolicies(urgent);
  const riskByThreshold=[null,...[1,2].map(k=>Array.from({length:6},(_,red)=>outcomeChance(red,k,scenarios)))];
  return (mask,quest) => {
    const threshold=v.players.length>=7 && quest===4 ? 2 : 1;
    if(o.worldSearch) {
      let value=0;
      for(const w of m.worlds) value+=w.p*riskByThreshold[threshold][count[w.mask&mask]];
      return value;
    }
    // Approximate predictive card count for the lighter agents.
    const p=urgent?.73:.57;
    let p0=1,p1=0;
    for(let i=0;i<m.n;i++) if(mask&(1<<i)) {
      const fail=m.evilP[i]*p;
      p1=p1*(1-fail)+p0*fail; p0*=1-fail;
    }
    return clamp(1-p0-(threshold===2?p1:0));
  };
}
function assessBot(view,options={}) {
  if(!view.private?.role || view.phase==='ended') return null;
  const o=profile(options), m=inference(view,o), risk=riskEvaluator(view,m,o);
  const players=Object.fromEntries(m.ids.map((id,i)=>[id,{
    good:clamp(1-m.evilP[i]),evil:clamp(m.evilP[i]),merlin:clamp(m.merlinP[i]),morgana:clamp(m.morganaP[i]),
    trust:clamp(1-m.evilP[i]+clamp(m.info[i].matched-m.info[i].contradictions,-3,3)*.012),
    votesFor:m.info[i].votesFor,votesAgainst:m.info[i].votesAgainst,quests:m.info[i].quests,
    contradictions:m.info[i].contradictions,consistentStatements:m.info[i].matched,
  }]));
  return {players,teamRisk:risk(maskOf(view.team,m.index),view.quest),exposure:m.exposure,possibleFactions:m.worlds.length};
}

function questValue(v,m,o,risk,mask,quest) {
  const size=count[mask], onTeam=!!(mask&(1<<m.self));
  const wins=v.results.filter(q=>q.success).length;
  const fails=v.results.length-wins;
  const danger=risk(mask,quest);
  const urgency=wins===2 || fails===2;
  const swing=(wins===2 ? .22 : 0)+(fails===2 ? .36 : 0);
  let score=(m.red ? danger : 1-danger)*(1+swing);
  const obvious=v.results.reduce((a,q)=> {
    const matching=count[mask & maskOf(q.team,m.index)]/size;
    return a + (q.failCount ? matching*q.failCount/q.team.length : -.1*matching);
  },0);
  const likelyGood = [];
  for(let i=0;i<m.n;i++) if(mask&(1<<i)) likelyGood.push(i);
  // Role-specific team incentives are secondary to the chance to win a decisive Quest.
  const cover=urgency?.3:1;
  switch(m.role) {
    case 'merlin': score+=(onTeam ? .05 : 0) - cover*m.exposure*.11*Math.max(0,obvious<0?-obvious:0);break;
    case 'percival': score+=cover*.1*sum(likelyGood.map(i=>m.merlinP[i]-m.morganaP[i]));break;
    case 'loyal': score+=onTeam?.09:0;break;
    case 'assassin': score+=cover*.06*sum(likelyGood.filter(i=>i!==m.self).map(i=>m.merlinP[i]))-.085*cover*obvious;break;
    case 'morgana': score+=cover*(onTeam?.12:0)-.25*cover*obvious;break;
    case 'mordred': score+=onTeam?.20:0;score-=cover*.10*obvious;break;
    case 'oberon': score+=onTeam?.21:0;break;
    case 'minion': score+=onTeam?.10:0;score-=cover*.09*obvious;break;
  }
  if(o.worldSearch) {
    // One-step response tree: the table either accepts this team (outcome model
    // above), or rejects and passes to the next Leader. A publicly controversial
    // proposal can be worse than a slightly less favourable but electable team.
    const next=(m.index.get(v.leaderId)+1)%m.n;
    const support=sigmoid(1.15+.26*v.rejections-.88*obvious
      +.08*sum(likelyGood.map(i=>clamp(m.info[i].positive-m.info[i].negative,-2,2))));
    const ifRejected=v.rejections>=4 ? Number(m.red)*(1+swing)
      : (.43+.19*(m.red ? m.evilP[next] : 1-m.evilP[next]))*(1+swing);
    score=score*support+(1-support)*ifRejected;
  }
  return score;
}
function bestTeam(v,m,o,risk) {
  let best=null, bestScore=-Infinity;
  // Evaluate every eligible team on every eligible Quest. At 10 seats there
  // are at most 252 teams for a given size. Cache the expensive risk by threshold.
  const byThreshold=[new Map(),new Map()];
  const cachedRisk=(mask,quest)=>{
    const cache=byThreshold[Number(quest===4 && m.n>=7)];
    if(!cache.has(mask)) cache.set(mask,risk(mask,quest));
    return cache.get(mask);
  };
  const finalizing=v.phase==='finalTeam';
  const initialMask=maskOf(v.initialTeam??[],m.index);
  const adjustments=finalizing ? proposalSuggestions(v).map(s=>({
    add:s.add ? 1<<m.index.get(s.add) : 0, drop:s.drop ? 1<<m.index.get(s.drop) : 0,
    // Anyone can bluff; public suggestions carry limited, reputation-weighted evidence.
    weight:.105*o.social/(1+m.info[m.index.get(s.by)].contradictions),
  })) : [];
  for(const quest of finalizing ? [v.quest] : v.eligibleQuests) {
    const size=v.questSizes[quest-1];
    for(let mask=1;mask<(1<<m.n);mask++){
      if(count[mask]!==size) continue;
      // Easy and Normal leaders usually include themselves in early proposals.
      if(o.difficulty==='easy' && !(mask&(1<<m.self))) continue;
      let score=questValue(v,m,o,cachedRisk,mask,quest)+o.rng()*o.jitter*(finalizing?.32:1);
      if(finalizing){
        score+=.105*count[initialMask&mask]/size;
        let groupSupport=0;
        for(const a of adjustments)if((mask&a.add)===a.add && !(mask&a.drop))groupSupport+=a.weight;
        score+=Math.min(.24,groupSupport);
      }
      if(score>bestScore){
        bestScore=score;
        best={quest,team:m.ids.filter((_,i)=>mask&(1<<i))};
      }
    }
  }
  return best;
}
function voteScore(v,m,o,risk,proposedTeam=v.team) {
  if(v.rejections===4) return m.red?0:1;
  const mask=maskOf(proposedTeam,m.index), bad=risk(mask,v.quest);
  const onTeam=proposedTeam.includes(v.me), early=v.results.length===0;
  const unlikely=Math.min(.15,m.info[m.index.get(v.leaderId)].contradictions*.045);
  // Compare the current proposal with what a team of this size normally risks.
  const threshold=v.quest===4 && m.n>=7?2:1;
  const baseline=outcomeChance(Math.round(proposedTeam.length * v.deck.filter(x=>EVIL.has(x)).length / m.n),threshold,sabotagePolicies(false));
  const standard=clamp(.14+.78*baseline+.10*v.rejections+(early?.025:0),.32,.87) - o.caution;
  let support=m.red ? .49+(bad-standard)*.70 : .5+(standard-bad)*.98;
  support+=onTeam?.09:0;
  support+=v.leaderId===v.me?.23:0;
  support-=unlikely*o.vote;
  if(m.red && ['morgana','assassin'].includes(m.role) && v.results.length<2) support+=.10;
  if(m.role==='percival') support+=.055*sum(proposedTeam.map(id=>m.merlinP[m.index.get(id)]-m.morganaP[m.index.get(id)]));
  return clamp(support);
}
function missionCard(v,m,o) {
  if(!m.red) return true;
  const wins=v.results.filter(q=>q.success).length, fails=v.results.length-wins;
  const double=v.quest===4 && m.n>=7;
  const others=v.team.filter(id=>id!==v.me);
  const otherRed=sum(others.map(id=>m.evilP[m.index.get(id)]));
  const slot=v.players[m.self].seat;
  // A public seat-order convention can reduce conspicuous double fails. It is
  // only a guess; independent bots neither coordinate secretly nor see choices.
  const priorAllies=others.filter(id=>m.evilP[m.index.get(id)]>.998 && v.players[m.index.get(id)].seat<slot).length;
  if(o.difficulty==='easy') return o.rng()>.90;
  let sabotage={assassin:.54,morgana:.40,mordred:.64,oberon:.77,minion:.67}[m.role]+o.bold;
  if(double) sabotage += otherRed>.55 ? .22 : -.32;
  if(!double && priorAllies>0) sabotage-=o.difficulty==='normal'?.16:.34;
  if(wins===2 || fails===2) sabotage=Math.max(sabotage,.94-(double && otherRed<.10?.28:0));
  else if(v.results.length===0 && ['assassin','morgana','mordred'].includes(m.role)) sabotage-=.1;
  return o.rng()>clamp(sabotage,.10,.98);
}
function bestTarget(candidates,metric,o){
  let best=null,bestScore=-Infinity;
  for(const id of candidates) {
    const s=metric(id)+o.rng()*o.jitter;
    if(s>bestScore){bestScore=s;best=id;}
  }
  return best;
}
function decideBot(v,options={},rng) {
  const o=profile(rng ? {...options,rng} : options);
  const me=v.players.find(p=>p.id===v.me);
  if(!me || !v.private) return null;
  const action=(type,fields={})=>({type,...fields,phaseId:v.phaseId});
  switch(v.phase){
    case 'lobby': return me.ready ? null : {type:'ready',ready:true};
    case 'reveal': return me.confirmed ? null : action('confirm');
    case 'initialTeam':
    case 'finalTeam': if(v.leaderId!==v.me)return null; break;
    case 'propose': if(v.leaderId!==v.me || v.voice?.speakerId) return null;break;
    case 'vote': if(v.private.voted) return null;break;
    case 'mission':
      if(v.private.submitted || !v.team.includes(v.me)) return null;
      if(v.private.faction==='good') return action('mission',{success:true});
      break;
    case 'lady': if(v.ladyId!==v.me) return null;break;
    case 'assassinate': if(v.private.role!=='assassin') return null;break;
    default: return null;
  }
  const m=inference(v,o), risk=riskEvaluator(v,m,o);
  switch(v.phase){
    case 'initialTeam':
    case 'finalTeam':
    case 'propose': return action(v.phase,bestTeam(v,m,o,risk));
    case 'vote': {
      const score=voteScore(v,m,o,risk);
      return action('vote',{approve:score+(o.rng()-.5)*o.jitter*1.5>=.5});
    }
    case 'mission':return action('mission',{success:missionCard(v,m,o)});
    case 'lady':{
      const candidates=m.ids.filter(id=>id!==v.me && !v.ladyUsed.includes(id));
      const target=bestTarget(candidates,id=>{
        const i=m.index.get(id), p=m.evilP[i], uncertainty=4*p*(1-p);
        return m.red ? .55*p + .32*uncertainty : uncertainty+.10*(1-p);
      },o);
      return target ? action('inspect',{target}) : null;
    }
    case 'assassinate': {
      const candidates=v.private.assassinTargets;
      const target=bestTarget(candidates,id=>m.merlinP[m.index.get(id)]*2,o);
      return target ? action('assassinate',{target}) : null;
    }
  }
  return null;
}

const line=(zh,en)=>({zh,en});
const pickLine=(choices,used,rng)=>{
  const fresh=choices.filter(c=>!used.has(c.en));
  return choose(fresh.length?fresh:choices,rng);
};
function pendingBotQuestion(v) {return readQuestion(v);}
function botSpeech(v,options={},rng) {
  if(!v.private?.role || !['initialTeam','discussion','freeDiscussion','finalTeam','propose','assassinate'].includes(v.phase)) return null;
  if(v.phase==='assassinate' && (v.private.faction!=='evil' || options.channel!=='evil')) return null;
  if(v.phase!=='assassinate' && options.channel==='evil')return null;
  if(v.phase==='discussion' && v.discussion?.speakerId && v.discussion.speakerId!==v.me)return null;
  if(['initialTeam','finalTeam'].includes(v.phase) && v.leaderId!==v.me)return null;
  const o=profile(rng ? {...options,rng} : options);
  const m=inference(v,o);
  // Use seat numbers (stable, bilingual and safe in text-to-speech). Build claims
  // using public evidence and uncertain language rather than announcing private sight.
  const seat=id=>v.players[m.index.get(id)].seat;
  const used=new Set(v.chat.filter(x=>x.playerId===v.me && x.botSpeech).slice(-6).map(x=>x.bilingual?.en));
  if(v.phase==='assassinate'){
    const candidates=v.private.assassinTargets?.length ? v.private.assassinTargets : m.ids.filter(id=>id!==v.me && m.evilP[m.index.get(id)]<.995);
    if(!candidates.length) return null;
    const target=bestTarget(candidates,id=>m.merlinP[m.index.get(id)],o), n=seat(target);
    return pickLine([
      line('我倾向于 '+n+' 号；回头看一下他们在哪几次组队时明确表了态。','I lean toward seat '+n+'. Check which proposals they took a clear position on.'),
      line('把 '+n+' 号也放进候选吧。如果我是梅林，我也会尽量让自己的理由听起来自然。','Keep seat '+n+' in the running. Merlin would want their reasoning to sound ordinary.'),
    ],used,o.rng);
  }
  const team=options.team??v.team;
  const support=voteScore(v,m,o,riskEvaluator(v,m,o),team)>=.5;
  const intent=options.intent??(v.phase==='initialTeam'?'initial':v.phase==='finalTeam'?'final':'discussion');
  let suggestion=null;
  const formal=v.phase==='discussion' || v.phase==='freeDiscussion' || v.phase==='propose';
  if(formal && !support && team.length && team.length<m.n){
    const baseline=maskOf(team,m.index);
    const risk=riskEvaluator(v,m,o);
    const before=risk(baseline,v.quest);
    let gain=.065;
    for(const drop of team)for(const add of m.ids){
      if(team.includes(add))continue;
      const after=risk((baseline & ~(1<<m.index.get(drop)))|(1<<m.index.get(add)),v.quest);
      const improvement=m.red?after-before:before-after;
      if(improvement>gain){gain=improvement;suggestion={add,drop};}
    }
  }
  return tableRemark(v,o,m,{intent,team,support,question:options.question,suggestion});
}

return {assessBot, decideBot, pendingBotQuestion, botSpeech};
})();

const mod_bots = (() => {
const {activateCaretakers, applyAction, viewRoom, advanceClock} = mod_game;
const {botSpeech, decideBot, pendingBotQuestion} = mod_strategy;

// Timing depends on the phase, seat and selected pace; never on a secret ballot or role.
const DELAY = {fast: 550, standard: 1450, natural: 2400};
function jitter(id, key) {
  let hash = 2166136261;
  for (const ch of id + key) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return (hash >>> 0) / 4294967296;
}
const profile = p => ({difficulty:p.difficulty ?? 'normal',personality:p.personality ?? 'analytical'});
function eligible(view) {
  const seat = view.players.find(p => p.id === view.me);
  switch (view.phase) {
    case 'reveal': return !seat.confirmed;
    case 'propose': return view.me === view.leaderId && !view.voice.speakerId;
    case 'vote': return !view.private.voted;
    case 'mission': return view.team.includes(view.me) && !view.private.submitted;
    case 'lady': return view.ladyId === view.me;
    case 'assassinate': return view.private.role === 'assassin';
    default: return false;
  }
}
function speak(room, view, opts, timing, now, channel) {
  const line = botSpeech(view,{...opts,channel});
  timing.spoken[view.me] = true;
  if (line) {
    applyAction(room,view.me,{type:'botChat',phaseId:view.phaseId,channel,bilingual:line},now,'bot');
    const tts = view.settings.botSpeech !== 'text';
    const wordCount = line.en.trim().split(/\s+/).length;
    const readTime = Math.max(wordCount * 310, [...line.zh].length * 170);
    const endOfLine = now + (tts ? Math.min(12_000,Math.max(2800,readTime)) : 900);
    timing.holdUntil = Math.min(endOfLine,view.voice.endsAt ?? Infinity);
  }
  return true;
}
// This is called under the room's revision CAS. No unauthenticated timer endpoint is needed.
// A request from any connected participant advances the same schedule.
function advanceBots(room, now = Date.now()) {
  let changed = activateCaretakers(room,now);
  if (room.flowVersion === 2) {
    const clockChanged = advanceClock(room,now);
    if (clockChanged) return true;
    return advanceImmersiveBots(room,now) || changed;
  }
  if (room.phase === 'lobby') return advanceClock(room,now) || changed;
  if (room.phase === 'ended') return changed;
  const bots = room.players.filter(p => p.isBot || p.botControlled);
  if (!bots.length) return changed;
  const phaseId = room.phaseId;
  if (!room.botTiming || room.botTiming.phaseId !== phaseId) {
    room.botTiming = {phaseId,spoken:{},holdUntil:0,publicLines:0,lastActionAt:0};
    changed = true;
  }
  const timing = room.botTiming;
  const pace = DELAY[room.settings.botSpeed] ?? DELAY.standard;
  const elapsed = now - room.phaseSince;
  if (elapsed < pace * .5 || now < timing.holdUntil || now < timing.lastActionAt + pace * .45) return changed;
  // Role-independent ordering varies by phase, so the same bot never always speaks first.
  bots.sort((a,b) => jitter(a.id,phaseId)-jitter(b.id,phaseId));
  // Publish the bot leader's proposed team during discussion, so everyone can
  // actually review the same named team before the sealed vote begins.
  const botLeader = room.phase === 'propose' && bots.find(p => p.id === room.leaderId);
  if (botLeader) {
    const v = structuredClone(viewRoom(room,botLeader.id,now,'bot'));
    const incomplete = v.team.length !== v.questSizes[v.quest - 1];
    const planned = (!timing.drafted || incomplete) && decideBot(v,profile(botLeader));
    if (planned?.type === 'propose') {
      applyAction(room,botLeader.id,{type:'draft',quest:planned.quest,team:planned.team,phaseId},now,'bot');
      timing.drafted = now;
      return true;
    }
  }
  let actions = 0;
  for (const seat of bots) {
    if (elapsed < pace * (.55 + jitter(seat.id,phaseId) * .85)) continue;
    // Strategy only receives the same serialized, per-seat payload available to a human.
    const view = structuredClone(viewRoom(room,seat.id,now,'bot'));
    const opts = profile(seat);
    const speaker = view.voice.speakerId;
    if (view.phase === 'propose' && speaker) {
      if (speaker !== seat.id) continue;
      if (timing.spoken[seat.id] !== view.voice.epoch) {
        speak(room,view,opts,timing,now,'public');
        timing.spoken[seat.id] = view.voice.epoch;
        return true;
      }
      applyAction(room,seat.id,{type:'endVoiceTurn',epoch:view.voice.epoch,phaseId},now,'bot');
      return true;
    }
    const privateDiscussion = view.phase === 'assassinate' && view.private.faction === 'evil';
    const discussion = (view.phase === 'propose' && view.conversation.canPost) || privateDiscussion;
    const latestQuestion = view.phase === 'propose' && view.conversation.canPost && view.chat.findLast(m => m.at >= view.phaseSince &&
      m.playerId && !m.botSpeech && typeof m.text === 'string' && /[?？]|why|what|how|为什么|怎么|为何|解释/i.test(m.text));
    if (latestQuestion && timing.answered !== latestQuestion.id && (timing.replies ?? 0) < 2) {
      const mySeat = view.players.find(p => p.id === view.me);
      const addressed = latestQuestion.text.toLowerCase().includes(mySeat.name.toLowerCase()) ||
        new RegExp('(?:seat\\s*|#)'+mySeat.seat+'(?!\\d)|(?<!\\d)'+mySeat.seat+'\\s*号','i').test(latestQuestion.text);
      if (addressed) {
        timing.answered = latestQuestion.id;
        timing.replies = (timing.replies ?? 0) + 1;
        return speak(room,view,opts,timing,now,'public');
      }
    }
    if (discussion && !timing.spoken[seat.id]) {
      const leader = seat.id === view.leaderId;
      const maxLines = view.phase === 'assassinate' ? 2 : 2 + Number(opts.personality === 'sociable');
      if (timing.publicLines < maxLines && (leader || timing.publicLines === 0 ||
          elapsed >= pace * (opts.personality === 'sociable' ? 1 : 2))) {
        ++timing.publicLines;
        return speak(room,view,opts,timing,now,privateDiscussion ? 'evil' : 'public');
      }
    }
    if (!eligible(view)) continue;
    const discussionFloor = {fast:3500,standard:10000,natural:16000}[view.settings.botSpeed] ?? 10000;
    if (view.phase === 'propose' && now - (timing.drafted ?? room.phaseSince) < discussionFloor) continue;
    if (view.phase === 'assassinate' && elapsed < discussionFloor) continue;
    const action = view.phase === 'propose' && timing.drafted ?
      {type:'propose',quest:view.quest,team:view.team} : decideBot(view,opts);
    if (action) {
      applyAction(room,seat.id,{...action,phaseId},now,'bot');
      timing.lastActionAt = now;
      changed = true;
      ++actions;
      if (room.phaseId !== phaseId || actions === 2) break;
    }
  }
  return changed;
}

function advanceImmersiveBots(room,now) {
  if (['lobby','ended','voteReveal','missionReveal'].includes(room.phase) || room.playbackGate) return false;
  const seats=room.players.filter(p=>p.isBot || p.botControlled);
  if (!seats.length) return false;
  const phaseId=room.phaseId;
  const pace=DELAY[room.settings.botSpeed] ?? DELAY.standard;
  const elapsed=now-room.phaseSince;
  let timing=room.botTiming;
  // Create timing lazily. Persist it only when some bot actually acts or speaks.
  if (!timing || timing.phaseId!==phaseId) timing={phaseId,spoken:{},drafted:false,freeLines:0,holdUntil:0,lastActionAt:0};
  if (elapsed<pace*.5 || now<timing.holdUntil || now<timing.lastActionAt+pace*.4) return false;
  seats.sort((a,b)=>jitter(a.id,phaseId)-jitter(b.id,phaseId));
  const act=(id,command)=>{
    applyAction(room,id,{...command,phaseId},now,'bot');
    timing.lastActionAt=now;
    room.botTiming=timing;
  };
  function say(v,opts,channel,intent,question) {
    const line=botSpeech(v,{...opts,channel,intent,team:v.team,question});
    if (!line) return false;
    act(v.me,{type:'botChat',channel,bilingual:line,replyTo:question?.id});
    // Confirmed playback governs enrolled listeners. Give the subtitle time on
    // text-only clients; an accessibility or connection failure cannot stall a game.
    timing.holdUntil=now+(room.playbackGate?0:Math.max(700,pace*.75));
    return true;
  }
  const open=room.settings.voiceMode==='free';
  const recentHuman=open && room.chat.findLast(m=>m.phaseId===phaseId && m.channel==='public' && m.playerId && !m.botSpeech);
  const humanQuiet=!recentHuman || now-recentHuman.at>=2_500;
  if (open && room.phase==='discussion') {
    // Open tables have no per-seat microphone turns. Give people the floor, bound
    // unsolicited comments and prefer an explicit question to a volunteer.
    const duration={fast:7_000,standard:16_000,natural:25_000}[room.settings.botSpeed]??16_000;
    const leader=seats.find(seat=>seat.id===room.leaderId);
    if (leader && elapsed>=duration && (humanQuiet || elapsed>=duration*3)) {
      act(leader.id,{type:'finishDiscussion'});
      return true;
    }
    const lastLine=room.chat.findLast(m=>m.phaseId===phaseId && m.botSpeech && m.channel==='public');
    const gap=Math.max(4_000,pace*3);
    if (!humanQuiet || now-(lastLine?.at??room.phaseSince)<gap || timing.freeLines>=4) return false;
    const volunteers=[];
    for (const seat of seats) {
      const view=structuredClone(viewRoom(room,seat.id,now,'bot'));
      const question=recentHuman?pendingBotQuestion(view):null;
      if (question && say(view,profile(seat),'public','reply',question)) {
        ++timing.freeLines;
        return true;
      }
      if (!timing.spoken[seat.id] && seat.id!==leader?.id && seat.personality!=='quiet') volunteers.push([seat,view]);
    }
    if (timing.freeLines >= (recentHuman ? 2 : 1)) return false;
    for (const [seat,view] of volunteers) {
      timing.spoken[seat.id]=true;
      if (say(view,profile(seat),'public','discussion')) {
        ++timing.freeLines;
        return true;
      }
    }
    return false;
  }
  for (const seat of seats) {
    if (elapsed<pace*(.5+jitter(seat.id,phaseId)*.65)) continue;
    const v=structuredClone(viewRoom(room,seat.id,now,'bot'));
    const opts=profile(seat);
    if (['initialTeam','finalTeam'].includes(v.phase)) {
      if (v.me!==v.leaderId) continue;
      const complete=v.team.length===v.questSizes[v.quest-1];
      if (!timing.drafted || !complete) {
        const plan=decideBot(v,opts);
        if (!plan) continue;
        act(v.me,{type:'draft',quest:plan.quest,team:plan.team});
        timing.drafted=true;
        return true;
      }
      if (!timing.spoken[v.me]) {
        timing.spoken[v.me]=true;
        if ((!open || humanQuiet) && say(v,opts,'public',v.phase==='initialTeam'?'initial':'final',pendingBotQuestion(v))) return true;
      }
      act(v.me,{type:v.phase,quest:v.quest,team:v.team});
      return true;
    }
    if (v.phase==='discussion') {
      if (v.me!==v.discussion.speakerId) continue;
      if (timing.spoken[v.me]!==v.voice.epoch) {
        timing.spoken[v.me]=v.voice.epoch;
        if (say(v,opts,'public','discussion',pendingBotQuestion(v))) return true;
      }
      act(v.me,{type:'endVoiceTurn',epoch:v.voice.epoch});
      return true;
    }
    const evil = v.phase==='assassinate' && v.private.faction==='evil';
    if (evil) {
      if (!timing.spoken[v.me] && timing.freeLines<2) {
        timing.spoken[v.me]=true;
        ++timing.freeLines;
        if (say(v,opts,'evil','discussion')) return true;
      }
      const floor={fast:3500,standard:10000,natural:16000}[v.settings.botSpeed] ?? 10000;
      if (elapsed<floor) continue;
    }
    if (!eligible(v)) continue;
    const decision=decideBot(v,opts);
    if (decision) { act(v.me,decision); return true; }
  }
  return false;
}

return {advanceBots};
})();

const mod_practice_runtime = (() => {
const {createRoom, applyAction, viewRoom, touchPlayer} = mod_game;
const {advanceBots} = mod_bots;

// This authority exists only inside the solo worker. Online rooms never import it.
// Every response passes through the same seat projection as a multiplayer response.
function fail(code) { throw Object.assign(new Error(code),{code}); }
function presented(save,now) {
  return {code:'practice',local:true,token:save.token,playerId:save.playerId,revision:save.revision,
    state:save.room.players.some(p=>p.id===save.playerId) ? viewRoom(save.room,save.playerId,now) : null};
}
function practiceTransition(previous,command,now=Date.now()) {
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

return {practiceTransition};
})();

const entryModule = mod_practice_runtime;

export const {practiceTransition}=entryModule;
