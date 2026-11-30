// Authoritative state. Only viewRoom() output may cross the server boundary.
import {VOICE_DEFAULTS, validateVoiceSettings, voiceView, endVoiceTurn, discussionView, conversationView, RECONNECT_GRACE} from './voice-rules.mjs';
import {requireThat, randomInt} from './rule-utils.mjs';
import {openSeat, assignMissingSeats, seatsChanged, expireSeatRequests, seatRequestFor, actOnSeats} from './seating.mjs';

export const QUEST_SIZES = {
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
export function faction(role) {
  return GOOD.includes(role) ? 'good' : 'evil';
}
function recommended(n) {
  const roles = ['percival', 'morgana'];
  if (n === 7 || n === 10) roles.push('oberon');
  if (n >= 9) roles.push('mordred');
  return roles;
}
export function getDeck(settings) {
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
export function createRoom(code, playerId, nickname, options = {}, now = Date.now(), identityHash = null) {
  const defaults = {...DEFAULT_SETTINGS,voiceMode:'sequential',botSpeech:'tts'};
  const room = {code,flowVersion:2,hostId:playerId,players:[],settings:normalizeSettings(defaults,options),chat:[]};
  resetGame(room, now);
  joinRoom(room, playerId, nickname, now, identityHash);
  syncBotRoster(room, now);
  return room;
}
export function joinRoom(room, playerId, nickname, now = Date.now(), identityHash = null) {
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
export function touchPlayer(room, playerId, now = Date.now()) {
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
export function activateCaretakers(room, now) {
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

export function reconcileHost(room, now = Date.now()) {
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
export function advanceClock(room,now=Date.now()) {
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
export function applyAction(room, id, action, now = Date.now(), controller = 'human') {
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
export function viewRoom(room, id, now = Date.now(), controller = 'human') {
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
