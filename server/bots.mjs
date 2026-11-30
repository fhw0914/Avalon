import {activateCaretakers, applyAction, viewRoom, advanceClock} from './game.mjs';
import {botSpeech, decideBot, pendingBotQuestion} from './strategy.mjs';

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
export function advanceBots(room, now = Date.now()) {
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
