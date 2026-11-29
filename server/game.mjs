// Authoritative state. Only viewRoom() output may cross the server boundary.
import {VOICE_DEFAULTS, validateVoiceSettings, voiceView, endVoiceTurn} from './voice-rules.mjs';

export const QUEST_SIZES = {
  5: [2, 3, 2, 3, 3], 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5], 9: [3, 4, 4, 5, 5], 10: [3, 4, 4, 5, 5],
};
const EVIL_COUNTS = {5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4};
const OPTIONAL = ['percival', 'morgana', 'mordred', 'oberon'];
const GOOD = ['merlin', 'percival', 'loyal'];
const DIFFICULTIES = ['easy','normal','hard','expert'];
const PERSONALITIES = ['analytical','aggressive','cautious','sociable','unpredictable'];
const BOT_NAMES = ['Aldric','Rowan','Isolde','Tamsin','Carys','Bedwyr','Arden','Elian','Bran','Nimue',
  'Eira','Taliesin','Orla','Bryn','Enid','Lucan','Gawain','Tristan','Igraine','Lynette','Kay','Owain'];
const DEFAULT_SETTINGS = {
  capacity: 5, preset: 'basic', customRoles: [], lady: false,
  targeting: false, speechSeconds: 0, voteSeconds: 0, ...VOICE_DEFAULTS,
  botCount: 0, botDifficulty:'normal', botPersonality:'random', botSpeech:'text',
  botSpeed:'standard', takeover:false, takeoverSeconds:60,
};
const READY_CUTOFF = 35_000;
const CHAT_LIMIT = 160;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (object, key) => Object.hasOwn(object, key);
function requireThat(condition, code) {
  if (!condition) throw Object.assign(new Error(code), {code});
}
export function faction(role) {
  return GOOD.includes(role) ? 'good' : 'evil';
}
function randomInt(limit) {
  // Rejection sampling prevents modulo bias for a non-power-of-two deck size.
  const array = new Uint32Array(1);
  const ceiling = 2 ** 32 - ((2 ** 32) % limit);
  do { crypto.getRandomValues(array); } while (array[0] >= ceiling);
  return array[0] % limit;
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
  return {...settings, customRoles: [...settings.customRoles]};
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
  return !!player.isBot || !player.botControlled && player.lastSeenAt !== null && now - player.lastSeenAt < READY_CUTOFF;
}
function enter(room, phase, now) {
  room.phase = phase;
  room.phaseSince = now;
  room.phaseId = crypto.randomUUID();
}
function chatEntry(room, entry, now) {
  // Keep the separate evil log from causing visible gaps or evictions in the public log.
  const log = entry.channel === 'evil' ? (room.evilChat ??= []) : room.chat;
  log.push({id: crypto.randomUUID(), at: now, ...entry});
  if (log.length > CHAT_LIMIT) log.splice(0, log.length - CHAT_LIMIT);
}
function event(room, key, data, now) {
  chatEntry(room, {event: key, data}, now);
}
function resetGame(room, now) {
  Object.assign(room, {
    gameId: null, roles: {}, inspections: {}, confirmed: {}, votes: {}, cards: {},
    leaderId: null, quest: 1, team: [], rejections: 0, history: [], results: [],
    ladyId: null, ladyUsed: [], startedAt: null, endedAt: null, winner: null,
    ending: null, targetId: null, finalSeats: null, evilChat:[], botTiming:null, voiceClock:null,
  });
  for (const p of room.players) { p.ready = !!p.isBot; p.botControlled = false; }
  enter(room, 'lobby', now);
}
export function createRoom(code, playerId, nickname, options = {}, now = Date.now()) {
  const room = {code, hostId: playerId, players: [], settings: normalizeSettings(DEFAULT_SETTINGS, options), chat: []};
  resetGame(room, now);
  joinRoom(room, playerId, nickname, now);
  syncBotRoster(room, now);
  return room;
}
export function joinRoom(room, playerId, nickname, now = Date.now()) {
  requireThat(room.phase === 'lobby', 'ROOM_STARTED');
  requireThat(room.players.length < room.settings.capacity, 'ROOM_FULL');
  requireThat(typeof playerId === 'string' && /^[a-z0-9_-]{1,128}$/i.test(playerId) &&
    !(playerId in Object.prototype) && !room.players.some(p => p.id === playerId), 'BAD_INPUT');
  const name = cleanText(nickname, 24);
  requireThat(!room.players.some(p => p.name.toLowerCase() === name.toLowerCase()), 'NAME_TAKEN');
  room.players.push({id: playerId, name, ready: false, lastSeenAt: now, lastChatAt: null});
  event(room, 'joined', {playerId, name}, now);
}
export function touchPlayer(room, playerId, now = Date.now()) {
  const p = activePlayer(room, playerId);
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
    room.players = room.players.filter(p => p.id !== removed.id);
    event(room,'removed',{playerId:removed.id,name:removed.name},now);
  }
  while (bots.length < room.settings.botCount) {
    const available = BOT_NAMES.filter(name => !room.players.some(p => p.name.toLowerCase() === name.toLowerCase()));
    const name = available[randomInt(available.length)];
    const id = 'bot-' + crypto.randomUUID();
    joinRoom(room,id,name,now);
    const p = room.players.at(-1);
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
function nextLeader(room) {
  const seat = room.players.findIndex(p => p.id === room.leaderId);
  return room.players[(seat + 1) % room.players.length].id;
}
function start(room, now) {
  requireThat(room.players.length === room.settings.capacity && room.players.every(p => p.ready), 'NOT_READY');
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
  room.finalSeats = room.players.map((p, i) => ({id: p.id, name: p.name, seat: i + 1}));
  enter(room, 'ended', now);
  event(room, 'gameEnded', {winner, ending}, now);
}
function updateTeam(room, id, action, now) {
  requireThat(room.leaderId === id, 'NOT_LEADER');
  requireThat(validQuests(room).includes(action.quest), 'ILLEGAL_QUEST');
  const team = action.team;
  const required = QUEST_SIZES[room.settings.capacity][action.quest - 1];
  requireThat(Array.isArray(team) && team.length <= required &&
    team.every(member => room.players.some(p => p.id === member)) &&
    new Set(team).size === team.length, 'ILLEGAL_TEAM');
  if (action.type === 'propose') {
    requireThat(team.length === required, 'ILLEGAL_TEAM');
    requireThat(!voiceView(room,id,now).speakerId, 'WRONG_PHASE');
  }
  room.team = [...team];
  room.quest = action.quest;
  if (action.type === 'propose') {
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
  room.history.push({quest: room.quest, leaderId: room.leaderId, team: [...room.team], votes: room.votes, approved});
  room.votes = {};
  event(room, approved ? 'teamApproved' : 'teamRejected', {quest: room.quest}, now);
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
  enter(room, 'propose', now);
}
function removePlayer(room, player, key, now) {
  room.players = room.players.filter(p => p.id !== player.id);
  if (room.hostId === player.id) {
    const humans = room.players.filter(p => !p.isBot);
    room.hostId = (humans.find(p => isOnline(p, now)) ?? humans[0])?.id ?? null;
    if (!room.hostId) room.players = [];
  }
  room.settings.botCount = room.players.filter(p => p.isBot).length;
  event(room, key, {playerId: player.id, name: player.name}, now);
}
const PHASE = {
  ready:'lobby', settings:'lobby', kick:'lobby', botProfile:'lobby', start:'lobby',
  endVoiceTurn:'propose',
  confirm:'reveal', draft:'propose', propose:'propose', vote:'vote', mission:'mission',
  inspect:'lady', assassinate:'assassinate', rematch:'ended',
};
const BOT_ACTIONS = ['confirm','draft','propose','vote','mission','inspect','assassinate','botChat','endVoiceTurn'];
export function applyAction(room, id, action, now = Date.now(), controller = 'human') {
  const player = activePlayer(room, id);
  requireThat(isObject(action) && typeof action.type === 'string', 'BAD_INPUT');
  const actingAsBot = controller === 'bot';
  requireThat(actingAsBot === !!(player.isBot || player.botControlled), 'ACCESS');
  if (actingAsBot) requireThat(BOT_ACTIONS.includes(action.type), 'ACCESS');
  if (has(PHASE, action.type)) {
    requireThat(room.phase === PHASE[action.type], 'WRONG_PHASE');
    if (!['settings', 'ready', 'kick', 'botProfile'].includes(action.type)) {
      requireThat(action.phaseId === room.phaseId, 'STALE_PHASE');
    }
  }
  if (['settings', 'kick', 'botProfile', 'start'].includes(action.type)) requireThat(id === room.hostId, 'HOST_ONLY');
  switch (action.type) {
    case 'ready':
      requireThat(typeof action.ready === 'boolean', 'BAD_INPUT');
      player.ready = action.ready;
      break;
    case 'settings': {
      const settings = normalizeSettings(room.settings, action.settings);
      const humanCount = room.players.filter(p => !p.isBot).length;
      requireThat(settings.capacity >= humanCount + settings.botCount, 'INVALID_CONFIG');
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
      }
      break;
    }
    case 'botProfile':
      configureBots(room,action);
      for (const p of room.players) if (!p.isBot) p.ready = false;
      break;
    case 'endVoiceTurn':
      endVoiceTurn(room,id,action.epoch,now);
      break;
    case 'kick': {
      const target = room.players.find(p => p.id === action.target);
      requireThat(target && target.id !== id, 'ILLEGAL_TARGET');
      removePlayer(room, target, 'removed', now);
      break;
    }
    case 'leave':
      if (['lobby', 'ended'].includes(room.phase)) removePlayer(room, player, 'left', now);
      else { player.lastSeenAt = null; player.leftAt = now; }
      return;
    case 'start': start(room, now); break;
    case 'confirm':
      requireThat(!has(room.confirmed, id), 'DUPLICATE');
      room.confirmed[id] = true;
      if (Object.keys(room.confirmed).length === room.players.length) enter(room, 'propose', now);
      break;
    case 'draft':
    case 'propose': updateTeam(room, id, action, now); break;
    case 'vote': vote(room, id, action.approve, now); break;
    case 'mission': mission(room, id, action.success, now); break;
    case 'inspect': inspect(room, id, action.target, now); break;
    case 'assassinate':
      requireThat(room.roles[id] === 'assassin', 'NOT_ASSASSIN');
      requireThat(typeof action.target === 'string' && has(room.roles, action.target) &&
        faction(room.roles[action.target]) === 'good', 'ILLEGAL_TARGET');
      room.targetId = action.target;
      if (room.roles[action.target] === 'merlin') finish(room, 'evil', 'merlinFound', now);
      else finish(room, 'good', 'merlinSafe', now);
      break;
    case 'rematch': {
      const host = room.players.find(p => p.id === room.hostId);
      if (!host || !isOnline(host, now)) room.hostId = id;
      resetGame(room, now);
      room.chat = [];
      event(room, 'rematch', {}, now);
      break;
    }
    case 'botChat': {
      requireThat(actingAsBot, 'ACCESS');
      requireThat(action.phaseId === room.phaseId, 'STALE_PHASE');
      const v = voiceView(room,id,now);
      const evilChannel = room.phase === 'assassinate' && faction(room.roles[id]) === 'evil';
      requireThat((room.phase === 'propose' && (!v.speakerId || v.speakerId === id) && action.channel === 'public') ||
        (evilChannel && action.channel === 'evil'), 'ACCESS');
      const bilingual = {en:cleanText(action.bilingual?.en,500),zh:cleanText(action.bilingual?.zh,500)};
      chatEntry(room,{playerId:id,text:bilingual.en,bilingual,botSpeech:true,channel:action.channel,
        phaseId:room.phaseId,epoch:v.epoch},now);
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
      player.lastChatAt = now;
      const channel = action.channel ?? 'public';
      requireThat(channel === 'public' || (channel === 'evil' && room.phase === 'assassinate' &&
        faction(room.roles[id]) === 'evil'), 'ACCESS');
      chatEntry(room, {playerId: id, text, channel}, now);
      break;
    }
    default: requireThat(false, 'BAD_INPUT');
  }
  if (!actingAsBot) player.lastSeenAt = now;
}
function knowledge(room, id) {
  const role = room.roles[id];
  if (!role) return [];
  return room.players.filter(p => {
    if (p.id === id) return false;
    const other = room.roles[p.id];
    if (role === 'merlin') return faction(other) === 'evil' && other !== 'mordred';
    if (role === 'percival') return other === 'merlin' || other === 'morgana';
    return faction(role) === 'evil' && role !== 'oberon' && faction(other) === 'evil' && other !== 'oberon';
  }).map(p => p.id);
}
export function viewRoom(room, id, now = Date.now()) {
  activePlayer(room, id);
  const role = room.roles[id] ?? null;
  const roster = room.finalSeats ?? room.players;
  const players = roster.map((seat, i) => {
    const p = room.players.find(current => current.id === seat.id);
    return {id:seat.id, name:seat.name, seat:i + 1, ready:!!p?.ready, online:!!p && isOnline(p, now),
      confirmed:has(room.confirmed, seat.id), voted:has(room.votes, seat.id),
      isBot:!!p?.isBot,botControlled:!!p?.botControlled,avatar:p?.avatar ?? null,
      difficulty:p?.isBot ? p.difficulty : p?.botControlled ? 'normal' : null,
      personality:p?.isBot ? p.personality : p?.botControlled ? 'analytical' : null};
  });
  const assassinTargets = room.phase === 'assassinate' && role === 'assassin'
    ? room.players.filter(p => faction(room.roles[p.id]) === 'good').map(p => p.id) : [];
  const chat = room.phase === 'assassinate' && faction(role) === 'evil'
    ? [...room.chat,...(room.evilChat ?? [])].sort((a,b) => a.at-b.at) : room.chat;
  return {
    code:room.code, hostId:room.hostId, me:id, phase:room.phase, phaseId:room.phaseId,
    phaseSince:room.phaseSince, gameId:room.gameId, settings:{...DEFAULT_SETTINGS,...room.settings},voice:voiceView(room,id,now),
    deck:getDeck(room.settings), questSizes:QUEST_SIZES[room.settings.capacity],
    players, leaderId:room.leaderId, quest:room.quest, eligibleQuests:validQuests(room),
    team:room.team, rejections:room.rejections, history:room.history, results:room.results,
    submissions:Object.keys(room.cards).length, ladyId:room.ladyId, ladyUsed:room.ladyUsed,
    private:{role, faction:role ? faction(role) : null, known:knowledge(room, id),
      inspections:room.inspections[id] ?? [], submitted:has(room.cards, id),
      voted:has(room.votes, id), assassinTargets},
    chat, startedAt:room.startedAt, endedAt:room.endedAt,
    winner:room.winner, ending:room.ending, targetId:room.targetId,
    revealed:room.phase === 'ended' ? room.roles : null,
  };
}
