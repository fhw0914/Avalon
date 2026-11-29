import {btn, count, esc, icon, option, person, playerName, tag} from './room-format.js';

const canEditTeam = phase => ['initialTeam', 'finalTeam', 'propose'].includes(phase);
const listPeople = (s, ids) => '<div class="rt-chips">' + ids.map(id => person(s,id)).join('') + '</div>';

export function questAttempt(s, quest=s.v.quest, attempt=s.v.attempt||1) {
  return s.t('questAttempt', {q:quest, a:attempt});
}
function knownType(v) {
  const p=v.private;
  if (p.knownType) return p.knownType;
  if (p.role==='merlin') return 'visibleEvil';
  if (p.role==='percival') return v.deck.includes('morgana')?'merlinCandidates':'merlin';
  if (p.faction==='evil'&&p.role!=='oberon') return 'evilAllies';
  return 'none';
}
const knownStyles={
  visibleEvil:{icon:'sword',line:'knownEvilRow',title:'knownEvil',style:'evil'},
  evilAllies:{icon:'shield',line:'evilAllyRow',title:'fellowEvil',style:'evil'},
  merlinCandidates:{icon:'eye',line:'candidateRow',title:'candidates',style:'candidate'},
  merlin:{icon:'eye',line:'merlinRow',title:'knownMerlin',style:'candidate'},
  none:{icon:'lock',line:'noneKnown',title:'knowledge',style:'neutral'}
};
const namedEvil = new Set(['assassin','morgana','mordred','minion']);

function allyRole(v,id) {
  const intel=v.private;
  if(!namedEvil.has(intel.role)||!intel.known.includes(id))return null;
  const role=intel.knownRoles?.[id];
  return namedEvil.has(role)?role:null;
}
function privateSeats(v) {
  return v.players.filter(p=>v.private.known.includes(p.id)).sort((a,b)=>a.seat-b.seat);
}
function roleLabel(s,role){
  return '<small class="rt-ally-role" data-known-role="'+esc(role)+'">'+esc(s.t(role))+'</small>';
}
export function secretKnowledge(s) {
  const {v,t}=s, p=v.private, type=knownType(v), style=knownStyles[type]||knownStyles.none;
  // Candidate rows have identical labels and appear in public seat order.
  const rows=privateSeats(v).map(seat=>{
    const role=allyRole(v,seat.id);
    return '<li data-known-seat="'+seat.seat+'" data-known-player="'+esc(seat.id)+'" tabindex="-1"><strong class="rt-known-number">'+seat.seat+'</strong>'
      +'<span><b>'+esc(seat.name)+'</b>'+(role?roleLabel(s,role):'<small>'+esc(t(style.line))+'</small>')+'</span>'+icon(style.icon,19)+'</li>';
  }).join('');
  const none=p.role==='oberon'?'oberonIsolation':type==='evilAllies'?'noVisibleAllies':'noneKnown';
  return '<section class="rt-knowledge rt-known-panel '+style.style+'" data-known-type="'+esc(type)+'"><h4>'+icon('lock',16)+esc(t(style.title))+'</h4>'
    +(rows?'<ul>'+rows+'</ul>':'<p>'+esc(t(none))+'</p>')+'</section>'
    +'<section class="rt-role-goal"><h4>'+icon('flag',16)+esc(t('yourObjective'))+'</h4><p>'+esc(t(p.faction==='good'?'goodGoal':'evilGoal'))+'</p></section>';
}
export function privateClues(s) {
  const {v,t}=s;
  if(!v.private.role||['lobby','ended'].includes(v.phase))return '';
  if(s.cluesHidden)return '<section class="rt-private-clues concealed" data-private-clues data-concealed="true"><span>'+icon('lock',16)+esc(t('hiddenClues'))+'</span>'+btn('toggleClues',t('showClues'),'eye')+'</section>';
  const type=knownType(v), style=knownStyles[type]||knownStyles.none;
  const noIntel=v.private.role==='oberon'?'oberonIsolation':type==='evilAllies'?'noVisibleAllies':'noneKnown';
  const chips=privateSeats(v).map(p=>{
    const role=allyRole(v,p.id);
    return '<span class="rt-knowledge-chip" data-clue-seat="'+p.seat+'"><b>'+p.seat+'</b><span>'+esc(p.name)+(role?roleLabel(s,role):'')+'</span>'+icon(style.icon,16)+'</span>';
  }).join('');
  return '<section class="rt-private-clues '+style.style+'" data-private-clues data-known-type="'+esc(type)+'"><header><span class="rt-private">'+icon('lock',14)+esc(t('private'))+'</span>'
    +'<button type="button" class="rt-clue-toggle" data-room-action="toggleClues">'+icon('eye',15)+esc(t('hideClues'))+'</button></header><h2>'+esc(t(style.title))+'</h2>'
    +(chips?'<div class="rt-clue-chips">'+chips+'</div>':'<p>'+esc(t(noIntel))+'</p>')+'</section>';
}
function privateMark(s,p) {
  if(s.cluesHidden||s.v.phase==='lobby'||s.v.phase==='ended'||!s.v.private.known.includes(p.id))return '';
  const type=knownType(s.v), style=knownStyles[type]||knownStyles.none;
  const label=s.t('seatClueFor',{name:playerName(s,p.id),clue:s.t(allyRole(s.v,p.id)||style.line)});
  const symbol=type==='merlinCandidates'?'?':icon(style.icon,12);
  return '<button type="button" class="rt-seat-intel '+style.style+'" data-private-seat="'+esc(p.id)+'" data-private-seat-mark="'+esc(type)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+symbol+'</button>';
}
function seatState(v,p) {
  const classes=[];
  if(p.id===v.me)classes.push('own');
  if(p.id===v.leaderId)classes.push('leader');
  if(p.id===v.discussion?.speakerId)classes.push('turn-current');
  if(!p.online)classes.push('away');
  if(v.team.includes(p.id)) {
    classes.push('in-team');
    classes.push(['propose','initialTeam','discussion','freeDiscussion'].includes(v.phase)?'initial-member':'final-member');
  }else if(v.phase==='finalTeam'&&v.initialTeam?.includes(p.id))classes.push('initial-member');
  return classes;
}
function publicStatus(s,p,states) {
  const {v,t}=s;
  const labels=[];
  if(states.includes('own'))labels.push(t('you'));
  if(p.isBot||p.botControlled)labels.push(t(p.isBot?'bot':'botControlled'));
  if(states.includes('leader'))labels.push(t('leader'));
  if(states.includes('initial-member'))labels.push(t('initialSquad'));
  if(states.includes('final-member'))labels.push(t('finalSquad'));
  if(states.includes('turn-current'))labels.push(t('currentSpeaker'));
  if(states.includes('away'))labels.push(t('offline'));
  if(p.id===v.ladyId)labels.push(t('ladyHolder'));
  if(v.phase==='lobby')labels.push(t(p.ready?'ready':'notReady'));
  return labels;
}
// A touch-readable copy of even a long nickname. All fields here are public.
export function seatReadback(s,id) {
  const p=s.v.players.find(player=>player.id===id);
  if(!p)return null;
  const states=seatState(s.v,p),labels=publicStatus(s,p,states);
  const body='<div class="rt-seat-readback"><b>'+p.seat+'</b><div><strong>'+esc(p.name)+'</strong>'
    +(labels.length?'<small>'+esc(labels.join(' · '))+'</small>':'')+'</div></div>'+btn('close',s.t('close'),'check','primary');
  return [s.t('seatDetails'),body];
}
function seat(s,p,n,isEditable) {
  const {v,t}=s,angle=(n-1)*2*Math.PI/v.settings.capacity-Math.PI/2;
  const geometry=' style="--cos:'+Math.cos(angle).toFixed(6)+';--sin:'+Math.sin(angle).toFixed(6)+'"';
  const states=p?seatState(v,p):[], classes=states.join(' ');
  const name=p?playerName(s,p.id):t('seatOpen',{n});
  const label=p?[name,...publicStatus(s,p,states)].join(' · '):name;
  const draft=!!p&&isEditable;
  const pressed=draft?' aria-pressed="'+v.team.includes(p.id)+'"'+(s.busy?' disabled':''):'';
  const plaqueTag=draft?'button':'span';
  const plaque='<'+plaqueTag+(draft?' type="button" data-plaque-player="'+esc(p.id)+'" aria-label="'+esc(label)+'"'+pressed:' aria-hidden="true"')
    +' class="rt-seat-plaque rt-seat-number '+classes+'" data-plaque-seat="'+n+'"'+geometry+'>'
    +'<span>'+n+'</span>'+(states.includes('leader')?'<i class="rt-plaque-crown">'+icon('crown',14)+'</i>':'')
    +(states.includes('final-member')?'<i class="rt-plaque-shield">'+icon('shield',11)+'</i>':'')+'</'+plaqueTag+'>';
  if(!p)return plaque+'<div class="rt-seat empty" data-seat-number="'+n+'"'+geometry+'><span class="rt-empty-name">'+esc(t('empty'))+'</span></div>';
  const action=draft?'data-draft-seat':'data-public-seat';
  const nick='<button type="button" class="rt-name-target" '+action+'="'+esc(p.id)+'"'+pressed+' aria-label="'+esc(label)+'" title="'+esc(label)+'"><strong class="rt-seat-name">'+esc(p.name)+'</strong>'
    +(p.isBot||p.botControlled?'<small class="rt-bot-badge" aria-hidden="true">AI</small>':'')+'</button>';
  return plaque+'<div class="rt-seat occupied '+classes+'" data-seat-id="'+esc(p.id)+'" data-seat-number="'+n+'"'+geometry+'>'
    +nick+privateMark(s,p)+(p.online?'':'<span class="rt-disconnected" role="img" aria-label="'+esc(t('offline'))+'" title="'+esc(t('offline'))+'">!</span>')+'</div>';
}
export function numberedTable(s) {
  const {v,t}=s, n=v.settings.capacity, lobby=v.phase==='lobby';
  const editable=canEditTeam(v.phase)&&v.leaderId===v.me;
  const caption=lobby?t('memberCount',{n:v.players.length,total:n}):t('nowLeader',{name:playerName(s,v.leaderId)});
  const seats=Array.from({length:n},(_,i)=>seat(s,v.players.find(p=>p.seat===i+1),i+1,editable)).join('');
  const veto=lobby?'':'<div class="rt-track-veto"><span>'+esc(t('rejection'))+'</span><div>'
    +Array.from({length:5},(_,i)=>'<i class="'+(i<v.rejections?'filled':'')+'"></i>').join('')+'</div><b>'+v.rejections+'/5</b></div>';
  const actions=lobby&&v.me===v.hostId&&v.players.length>0?'<div class="rt-seat-tools">'+btn('arrangeSeats',t('arrangeSeats'),'users')
    +(v.players.length>1?btn('shuffleSeats',t('shuffleSeats'),'star'):'')+'</div>':'';
  const last=v.history.length?'<button type="button" class="rt-text-btn" data-open-vote="'+(v.history.length-1)+'">'+icon('chatHistory',15)+esc(t('lastBallot'))+'</button>':'';
  return '<section class="rt-table-panel rt-panel"><div class="rt-table-heading"><div class="rt-panel-title">'+icon('swords',21)+'<h2>'+esc(t('roundTable'))+'</h2></div><span class="rt-table-caption">'+esc(caption)+'</span></div>'
    +'<div class="rt-table rt-round-board" data-seats="'+n+'"><div class="rt-table-disc" aria-hidden="true"><div class="rt-table-filigree"></div><div class="rt-round-seal">'+icon(lobby?'swords':v.phase==='ended'?'cup':'shield',40)+'</div></div>'
    +seats+'</div>'+veto+'<div class="rt-board-foot">'+(v.ladyId?'<span class="rt-lady-label">'+icon('water',14)+esc(t('ladyHolder'))+' · '+esc(playerName(s,v.ladyId))+'</span>':'')+last+'</div>'+actions+'</section>';
}

function teamBox(s,label,ids) {
  return '<section class="rt-squad"><h4>'+icon('shield',15)+esc(s.t(label))+'</h4>'
    +(ids?.length?listPeople(s,ids):'<p class="rt-muted">'+esc(s.t('noTeam'))+'</p>')+'</section>';
}
export function teamPhase(s) {
  const {v,t}=s, final=v.phase==='finalTeam', leader=v.leaderId===v.me;
  const limit=v.questSizes[v.quest-1], label=final?'finalTeam':'initialTeam', act=label;
  const picker=leader&&!final&&v.settings.targeting?'<label class="rt-field">'+esc(t('chooseQuest'))+'<select data-room-input="quest">'
    +v.eligibleQuests.map(q=>option(q,t('availableQuests',{n:q,count:v.questSizes[q-1]}),q===v.quest)).join('')+'</select></label>':'';
  const hint=leader?t(final?'finalHint':'chooseSeats'):t(final?'leaderSumming':'leaderChoosing',{name:playerName(s,v.leaderId)});
  const position=v.settings.voiceMode==='sequential'&&v.discussion?turnOrder(s,v.discussion,final?'final':'opening'):'';
  return '<div class="rt-attempt">'+esc(questAttempt(s))+'</div><p>'+esc(hint)+'</p>'+picker
    +(final?teamBox(s,'initialSquad',v.initialTeam):'')+teamBox(s,final?'finalSquad':'initialSquad',v.team)
    +'<div class="rt-status">'+icon('users',16)+esc(t('selected',{n:v.team.length,total:limit}))+'</div>'
    +(v.quest===4&&v.settings.capacity>=7?tag(t('twoFail')):'')
    +(leader?btn(act,t(final?'lockFinal':'submitInitial'),'flag','primary',v.team.length!==limit||!!v.playback):'')+position;
}
function turnOrder(s,d,mode='formal') {
  const {v,t}=s, order=d.order||[], speaker=d.speakerId;
  const rows=order.map(id=>{
    const p=v.players.find(player=>player.id===id);
    if(!p)return '';
    const state=id===speaker&&mode!=='opening'?'current':d.completed?.includes(id)?'complete':'waiting';
    return '<li data-turn-seat="'+p.seat+'" data-turn-state="'+state+'"><span class="rt-order-number">'+p.seat+'</span><b>'+esc(p.name)+'</b>'
      +'<small>'+esc(t(state==='current'?'speakingTurn':state==='complete'?'turnComplete':id===v.leaderId?'leaderWrap':'turnWaiting'))+'</small></li>';
  }).join('');
  return '<div class="rt-turn-summary"><div><small>'+esc(t('currentSpeaker'))+'</small><strong data-current-speaker="'+esc(speaker)+'">'+esc(playerName(s,speaker))+'</strong></div><div><small>'+esc(t('nextSpeaker'))+'</small><strong data-next-speaker="'+esc(d.nextSpeakerId)+'">'+esc(d.nextSpeakerId?playerName(s,d.nextSpeakerId):t('toBallot'))+'</strong></div></div>'
    +'<h4 class="rt-order-heading">'+esc(t('speakingOrder'))+'</h4><ol class="rt-order" data-speech-order>'+rows+'</ol>';
}
export function discussionPanel(s) {
  const {v,t}=s,d=v.discussion||{};
  const ordered=v.phase==='discussion'&&v.settings.voiceMode==='sequential';
  const clock=d.endsAt?'<span class="rt-timer">'+icon('clock',15)+'<span data-room-countdown="'+d.endsAt+'"></span></span>':'';
  const speaker=d.speakerId;
  let body='<div class="rt-attempt">'+esc(questAttempt(s))+'</div>'+teamBox(s,'initialSquad',v.initialTeam);
  if(ordered){
    body+=turnOrder(s,d)+clock;
    if(speaker===v.me)body+='<div class="rt-actions">'+btn('endVoiceTurn',t('endSpeech'),'check','primary')+btn('skipVoiceTurn',t('passSpeech'))+'</div>';
  }else{
    body+='<p>'+esc(t('openFloor'))+'</p>';
    if(v.me===v.leaderId)body+=btn('finishDiscussion',t('goToSummary'),'check','primary');
  }
  return body;
}

export function resultRecord(s,kind,index) {
  const {v}=s;
  const list=kind==='vote'?v.history:v.results, record=list[index];
  if(!record)return null;
  let result;
  if(kind==='vote'){
    const yes=record.yes??count(Object.values(record.votes),Boolean);
    result={...record,yes,no:record.no??Object.keys(record.votes).length-yes};
    result.attempt??=1+list.slice(0,index).filter(h=>h.quest===record.quest&&!h.approved).length;
    result.rejections??=record.approved?0:result.attempt;
    result.nextPhase??=record.approved?'mission':result.rejections===5?'ended':'initialTeam';
  }else{
    const earlier=list.slice(0,index+1),good=earlier.filter(r=>r.success).length;
    result={...record,goodScore:record.goodScore??good,evilScore:record.evilScore??earlier.length-good};
    result.threshold??=record.quest===4&&v.settings.capacity>=7?2:1;
    result.nextPhase??=result.goodScore===3?'assassinate':result.evilScore===3?'ended':(v.settings.lady&&index>=1&&index<=3?'lady':'initialTeam');
    if(result.nextLeaderId===undefined&&result.nextPhase!=='ended'&&result.nextPhase!=='assassinate'){
      const i=v.players.findIndex(p=>p.id===result.leaderId);
      result.nextLeaderId=i<0?null:v.players[(i+1)%v.players.length].id;
    }
  }
  return {...result,kind};
}
export function roundResult(s,r,live=false) {
  const {v,t}=s;
  if(!r)return '';
  const vote=r.kind==='vote', passed=vote?r.approved:r.success;
  const cls=passed?'positive':'negative';
  const header='<div class="rt-reveal-hero '+cls+'"><span class="rt-reveal-seal">'+icon(passed?'check':'cross',30)+'</span><div>'
    +'<small>'+esc(vote?questAttempt(s,r.quest,r.attempt):t('quest',{n:r.quest}))+'</small><h3>'+esc(t(vote?(passed?'approved':'rejected'):(passed?'questWon':'questLost')))+'</h3></div></div>';
  const stats=pairs=>'<div class="rt-reveal-stats">'+pairs.map(([k,a])=>'<span><b>'+esc(a)+'</b><small>'+esc(t(k))+'</small></span>').join('')+'</div>';
  const leader='<div class="rt-reveal-leader">'+icon('crown',17)+esc(t('nowLeader',{name:playerName(s,r.leaderId)}))+'</div>';
  let details='';
  if(vote){
    const ballot=v.players.filter(p=>Object.hasOwn(r.votes,p.id)).map(p=>{
      const approve=r.votes[p.id];
      return '<div class="rt-vote-card '+(approve?'yes':'no')+'" data-vote-seat="'+p.seat+'"><span class="rt-vote-back" aria-hidden="true">'+icon('shield',22)+'</span>'
        +'<span class="rt-vote-face"><b>'+p.seat+'</b><span>'+esc(p.name)+'</span><strong>'+icon(approve?'check':'cross',13)+esc(t(approve?'approve':'reject'))+'</strong></span></div>';
    }).join('');
    details=stats([['approve',r.yes],['reject',r.no],['rejection',r.rejections+'/5']])+leader+teamBox(s,'finalSquad',r.team)
      +'<div class="rt-vote-wall" aria-label="'+esc(t('individualVotes'))+'">'+ballot+'</div>';
  }else{
    details=stats([['successCards',r.successCount],['failCards',r.failCount],['failThreshold',r.threshold]])
      +teamBox(s,'member',r.team)+'<p class="rt-result-score">'+esc(t('score',{g:r.goodScore,e:r.evilScore}))+'</p>'
      +(r.nextLeaderId?'<p>'+esc(t('nextLeader',{name:playerName(s,r.nextLeaderId)}))+'</p>':'')
      +'<p class="rt-private">'+icon('lock',14)+esc(t('anonymousOnly'))+'</p>';
  }
  const next=r.nextPhase?t('nextStage',{stage:t(r.nextPhase)}):'';
  return header+details+'<div class="rt-reveal-footer"><div><strong>'+esc(next)+'</strong>'
    +(live&&r.endsAt?'<small data-room-countdown="'+r.endsAt+'"></small>':'')+'</div>'+btn('close',t(live?'hideResult':'close'),'check')+'</div>';
}
