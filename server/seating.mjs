import {requireThat, randomInt} from './rule-utils.mjs';

const REQUEST_LIFETIME = 45_000;

export function openSeat(room) {
  let seat = 1;
  while (room.players.some(p => p.seat === seat)) seat++;
  return seat;
}

// Historic lobbies used the roster's order as the chair number. Preserve that
// order on first write without migrating the phase or redealing an active game.
export function assignMissingSeats(room) {
  for (const player of room.players) {
    if (player.seat == null) player.seat = openSeat(room);
  }
}

export function expireSeatRequests(room, now) {
  if (!room.seatRequests?.some(request => request.expiresAt <= now)) return false;
  room.seatRequests = room.seatRequests.filter(request => request.expiresAt > now);
  return true;
}

export function seatRequestFor(room, id, now) {
  if (room.phase !== 'lobby') return null;
  const request = room.seatRequests?.find(r => r.expiresAt > now && r.required.includes(id));
  return request ? {...request, accepted:[...request.accepted], required:[...request.required]} : null;
}

// Any change to the physical table invalidates a proposed whole-table shuffle.
// A separate pair's consent survives unrelated joins, leaves and seat changes.
export function seatsChanged(room, movedIds = []) {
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

export function actOnSeats(room, from, action, now) {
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
