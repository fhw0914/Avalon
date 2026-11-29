// Authoritative state. Only viewRoom() output may cross the server boundary.
export const QUEST_SIZES = {
  5: [2, 3, 2, 3, 3], 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5], 9: [3, 4, 4, 5, 5], 10: [3, 4, 4, 5, 5],
};
const EVIL_COUNTS = {5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4};
const OPTIONAL = ['percival', 'morgana', 'mordred', 'oberon'];
const GOOD = ['merlin', 'percival', 'loyal'];
const DEFAULT_SETTINGS = {
  capacity: 5, preset: 'basic', customRoles: [], lady: false,
  targeting: false, speechSeconds: 0, voteSeconds: 0,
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
  const settings = {...previous, ...update};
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
  return player.lastSeenAt !== null && now - player.lastSeenAt < READY_CUTOFF;
}
function enter(room, phase, now) {
  room.phase = phase;
  room.phaseSince = now;
  room.phaseId = crypto.randomUUID();
}
function chatEntry(room, entry, now) {
  room.chat.push({id: crypto.randomUUID(), at: now, ...entry});
  if (room.chat.length > CHAT_LIMIT) room.chat.splice(0, room.chat.length - CHAT_LIMIT);
}
function event(room, key, data, now) {
  chatEntry(room, {event: key, data}, now);
}
function resetGame(room, now) {
  Object.assign(room, {
    gameId: null, roles: {}, inspections: {}, confirmed: {}, votes: {}, cards: {},
    leaderId: null, quest: 1, team: [], rejections: 0, history: [], results: [],
    ladyId: null, ladyUsed: [], startedAt: null, endedAt: null, winner: null,
    ending: null, targetId: null, finalSeats: null,
  });
  for (const p of room.players) p.ready = false;
  enter(room, 'lobby', now);
}
export function createRoom(code, playerId, nickname, options = {}, now = Date.now()) {
  const room = {code, hostId: playerId, players: [], settings: normalizeSettings(DEFAULT_SETTINGS, options), chat: []};
  resetGame(room, now);
  joinRoom(room, playerId, nickname, now);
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
  activePlayer(room, playerId).lastSeenAt = now;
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
  if (action.type === 'propose') requireThat(team.length === required, 'ILLEGAL_TEAM');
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
    room.hostId = (room.players.find(p => isOnline(p, now)) ?? room.players[0])?.id ?? null;
  }
  event(room, key, {playerId: player.id, name: player.name}, now);
}
const PHASE = {
  ready:'lobby', settings:'lobby', kick:'lobby', start:'lobby',
  confirm:'reveal', draft:'propose', propose:'propose', vote:'vote', mission:'mission',
  inspect:'lady', assassinate:'assassinate', rematch:'ended',
};
export function applyAction(room, id, action, now = Date.now()) {
  const player = activePlayer(room, id);
  requireThat(isObject(action) && typeof action.type === 'string', 'BAD_INPUT');
  if (has(PHASE, action.type)) {
    requireThat(room.phase === PHASE[action.type], 'WRONG_PHASE');
    if (!['settings', 'ready', 'kick'].includes(action.type)) {
      requireThat(action.phaseId === room.phaseId, 'STALE_PHASE');
    }
  }
  if (['settings', 'kick', 'start'].includes(action.type)) requireThat(id === room.hostId, 'HOST_ONLY');
  switch (action.type) {
    case 'ready':
      requireThat(typeof action.ready === 'boolean', 'BAD_INPUT');
      player.ready = action.ready;
      break;
    case 'settings': {
      const settings = normalizeSettings(room.settings, action.settings);
      requireThat(settings.capacity >= room.players.length, 'INVALID_CONFIG');
      if (JSON.stringify(settings) !== JSON.stringify(room.settings)) {
        room.settings = settings;
        for (const p of room.players) p.ready = false;
      }
      break;
    }
    case 'kick': {
      const target = room.players.find(p => p.id === action.target);
      requireThat(target && target.id !== id, 'ILLEGAL_TARGET');
      removePlayer(room, target, 'removed', now);
      break;
    }
    case 'leave':
      if (['lobby', 'ended'].includes(room.phase)) removePlayer(room, player, 'left', now);
      else player.lastSeenAt = null;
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
    case 'chat': {
      const text = cleanText(action.text, 500);
      requireThat(player.lastChatAt === null || now - player.lastChatAt >= 450, 'CHAT_TOO_FAST');
      player.lastChatAt = now;
      chatEntry(room, {playerId: id, text}, now);
      break;
    }
    default: requireThat(false, 'BAD_INPUT');
  }
  player.lastSeenAt = now;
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
      confirmed:has(room.confirmed, seat.id), voted:has(room.votes, seat.id)};
  });
  const assassinTargets = room.phase === 'assassinate' && role === 'assassin'
    ? room.players.filter(p => faction(room.roles[p.id]) === 'good').map(p => p.id) : [];
  return {
    code:room.code, hostId:room.hostId, me:id, phase:room.phase, phaseId:room.phaseId,
    phaseSince:room.phaseSince, gameId:room.gameId, settings:room.settings,
    deck:getDeck(room.settings), questSizes:QUEST_SIZES[room.settings.capacity],
    players, leaderId:room.leaderId, quest:room.quest, eligibleQuests:validQuests(room),
    team:room.team, rejections:room.rejections, history:room.history, results:room.results,
    submissions:Object.keys(room.cards).length, ladyId:room.ladyId, ladyUsed:room.ladyUsed,
    private:{role, faction:role ? faction(role) : null, known:knowledge(room, id),
      inspections:room.inspections[id] ?? [], submitted:has(room.cards, id),
      voted:has(room.votes, id), assassinTargets},
    chat:room.chat, startedAt:room.startedAt, endedAt:room.endedAt,
    winner:room.winner, ending:room.ending, targetId:room.targetId,
    revealed:room.phase === 'ended' ? room.roles : null,
  };
}
