// The seat's server projection is the only source of an audio grant. An epoch
// change invalidates all previous media, including offers and delayed capture.
export function canListen(policy) {
  return Boolean(policy?.epoch && policy.canReceive !== false &&
    (policy.channel === 'public' || policy.channel === 'evil'));
}
export function speakerAllowed(policy, id, now = Date.now()) {
  return canListen(policy) && (!policy.speakerId || policy.speakerId === id) &&
    (!policy.endsAt || now < policy.endsAt);
}
export function transceiverDirection(policy, me) {
  if (!canListen(policy)) return 'inactive';
  if (policy.speakerId) {
    if (policy.speakerId !== me) return 'recvonly';
    return policy.canSend ? 'sendonly' : 'inactive';
  }
  return policy.canSend ? 'sendrecv' : 'recvonly';
}
export function channelLabel(view, policy) {
  if (view.settings.voiceEnabled === false) return 'disabled';
  if (view.phase === 'assassinate') return canListen(policy) && policy.channel === 'evil' ? 'assassinTalk' : 'assassinSilent';
  if (!canListen(policy)) {
    if (view.phase === 'reveal') return 'identitySilent';
    if (view.phase === 'vote' || view.phase === 'voteReveal') return 'ballotSilent';
    if (view.phase === 'mission' || view.phase === 'missionReveal') return 'questSilent';
    if (view.phase === 'lady') return 'ladySilent';
    return 'blocked';
  }
  if (view.phase === 'lobby') return 'lobbyTalk';
  if (view.phase === 'ended') return 'reviewTalk';
  if (policy.speakerId) return policy.speakerId === view.me ? 'yourFloor' : 'seatFloor';
  return 'free';
}
