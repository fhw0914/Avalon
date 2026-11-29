import {icon,esc,count,btn,tag,option,playerName,avatar,person} from './room-format.js';
import {numberedTable, privateClues, secretKnowledge, discussionPanel, roundResult, resultRecord, teamPhase, questAttempt, seatReadback} from './round-panels.js';
import {renderRecordPanel, recordLauncher, collapsedRail, clampWidth} from './match-records.js';
import {recordsText} from './records-i18n.js';
import {roomText} from './play-i18n.js';
import {translate} from './strings.js';
import {mountSpeechControls} from './speech-controls.js';
import {canDictate, createRoomSpeech} from './room-speech.js';

const roman=['Ⅰ','Ⅱ','Ⅲ','Ⅳ','Ⅴ'];
const special=['percival','morgana','mordred','oberon'];
const roles=['merlin','percival','loyal','assassin','morgana','mordred','oberon','minion'];
const botDifficulties = ['easy', 'normal', 'hard', 'expert'];
const botPersonalities = ['random', 'analytical', 'aggressive', 'cautious', 'sociable', 'quiet', 'unpredictable'];
const botDefaults = {
  botCount: 0, botDifficulty: 'normal', botPersonality: 'random', botSpeed: 'standard',
  botSpeech: 'text', takeover: false, takeoverSeconds: 60,
  voiceEnabled:true, voiceMode:'sequential', voiceDuringVote:false, voiceTurnSeconds:45, revealSeconds:8, extraDiscussion:false
};
const marks=['uncertain','trusted','suspicious','maybeMerlin','maybeEvil'];
const states=new WeakMap();
function read(key,fallback) {try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function write(key,value) {try{localStorage.setItem(key,JSON.stringify(value))}catch{/* private browsing */}}
const checked=(v)=>v?' checked':'';
const phaseAction=new Set(['start','confirm','draft','propose','initialTeam','finalTeam','endVoiceTurn','finishDiscussion','vote','mission','inspect','assassinate','rematch']);
function sound() {
  try {
    const Audio=window.AudioContext||window.webkitAudioContext;
    const a=new Audio(), o=a.createOscillator(), gain=a.createGain();
    o.type='sine';o.frequency.setValueAtTime(550,a.currentTime);o.frequency.exponentialRampToValueAtTime(735,a.currentTime+.09);
    gain.gain.setValueAtTime(.025,a.currentTime);gain.gain.exponentialRampToValueAtTime(.0001,a.currentTime+.22);
    o.connect(gain);gain.connect(a.destination);o.start();o.stop(a.currentTime+.24);o.onended=()=>a.close().catch(()=>{});
  } catch{/* optional sound */}
}
function countdown(s) {
  const el=s.root.querySelector('[data-room-countdown]');
  if(!el)return;
  const secs=Math.max(0,Math.ceil((Number(el.dataset.roomCountdown)-Date.now())/1000));
  el.textContent=s.t(secs?'timerLeft':'timerDone',{n:secs});
}
function localNoteKey(v){return ['avalon.notes',v.code,v.gameId||'lobby',v.me].join('.')}
function prettyTime(s,at){return new Intl.DateTimeFormat(s.ctx.lang==='en'?'en-AU':'zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(at))}
function settingsRow(s,key,label,content) {return '<label class="rt-field"><span>'+esc(s.t(label))+'</span><select data-room-input="'+key+'">'+content+'</select></label>'}
function toggle(k,label,value){return '<label class="rt-switch"><span>'+esc(label)+'</span><input type="checkbox" data-room-input="'+esc(k)+'"'+checked(value)+'><i aria-hidden="true"></i></label>'}
function panelTitle(label,i){return '<div class="rt-panel-title">'+icon(i,21)+'<h2>'+esc(label)+'</h2></div>'}
function stageTimer(s){
  const {phase,settings,phaseSince}=s.v;
  const seconds=phase==='vote'?settings.voteSeconds:phase==='propose'?settings.speechSeconds:0;
  return seconds?'<span class="rt-timer">'+icon('clock',15)+'<span data-room-countdown="'+(phaseSince+seconds*1000)+'"></span></span>':'';
}
function questTrack(s){
 const {v,t}=s, success=count(v.results,r=>r.success);
 return '<section class="rt-track rt-panel">'+panelTitle(t('quests'),'flag')+'<span class="rr-phase" data-current-phase>'+esc(t(v.phase))+'</span><span class="rt-score">'+esc(t('score',{g:success,e:v.results.length-success}))+'</span><div class="rt-quests">'+v.questSizes.map((n,idx)=>{
   const q=idx+1,result=v.results.find(r=>r.quest===q), current=!result&&v.quest===q&&!['ended','assassinate','lobby','reveal'].includes(v.phase), state=result?(result.success?'success':'fail'):'pending';
   const tip=t('quest',{n:q})+' · '+t('needN',{n})+' · '+t(state)+(q===4&&v.settings.capacity>=7?' · '+t('twoFail'):'');
   return '<div class="rt-q '+(result?state:current?'current':'')+'" aria-label="'+esc(tip)+'" title="'+esc(tip)+'"><span class="rt-q-id">'+(result?icon(result.success?'check':'cross',15):roman[idx])+'</span><span class="rt-q-name">'+esc(t('quest',{n:q}))+'</span><span class="rt-q-meta">'+(result?esc(t(state)):icon('users',13)+' '+n)+(q===4&&v.settings.capacity>=7?' <abbr title="'+esc(t('twoFail'))+'">✦</abbr>':'')+'</span></div>';
 }).join('')+'</div></section>';
}
function botBadge(s,p){
 if(!p.isBot&&!p.botControlled)return '';
 const label=s.t(p.botControlled?'botControlled':'bot');
 return '<span class="rt-bot-badge'+(p.botControlled?' managed':'')+'">'+esc(label)+'</span>';
}
function teamSummary(s,label='publicTeam'){
 const {v,t}=s;
 return '<div class="rt-team"><div class="rt-mini-label">'+esc(t(label))+'</div><div class="rt-chips">'+(v.team.length?v.team.map(id=>person(s,id)).join(''):'<span class="rt-muted">'+esc(t('noTeam'))+'</span>')+'</div></div>';
}
function lobbyAction(s){
 const {v,t}=s, ready=count(v.players,p=>p.ready), n=v.settings.capacity, me=v.players.find(p=>p.id===v.me);
 const full=v.players.length===n, all=ready===n, host=v.hostId===v.me;
 return '<div class="rt-stage-head">'+icon('crown',27)+'<h3>'+esc(t('lobby'))+'</h3></div><p>'+esc(!full?t('waitFull',{n:n-v.players.length}):all?t('canStart'):t('waitReady',{n:n-ready}))+'</p><div class="rt-meter"><i style="width:'+(ready/n*100)+'%"></i></div><div class="rt-mini-label">'+esc(t('readyCount',{n:ready,total:n}))+'</div><div class="rt-actions">'+btn('ready',t(me.ready?'unready':'readyButton'),'check',me.ready?'secondary':'primary')+(host?btn('start',t('start'),'swords','primary',!all):'')+'</div>';
}
function botLobby(s){
 const {v,t}=s;
 const humans=v.players.filter(p=>!p.isBot).length;
 const bots=v.players.length-humans;
 const open=v.settings.capacity-v.players.length;
 return '<div class="rt-bot-lobby"><div><b>'+esc(t('aiPlayers'))+'</b><small>'+esc(t('humanBotCount',{h:humans,b:bots}))+'</small></div>'
   +(open>0&&v.me===v.hostId?btn('fillBots',t('fillBots'),'users'):'')+'</div>';
}
function privateRole(s){
 const {v,t}=s,p=v.private,role=p.role;
 if(!role)return '';
 return '<div class="rt-character '+esc(p.faction)+'"><div class="rt-character-art"><span class="rt-card-seal">'+icon(p.faction==='good'?'sun':'sword',64)+'</span><img src="./art/role-'+encodeURIComponent(role)+'.webp" alt="" data-role-art></div><div class="rt-role-content">'+tag(t(p.faction),p.faction)+'<h3>'+esc(t(role))+'</h3><p>'+esc(t(role+'Desc'))+'</p></div></div>'
   +secretKnowledge(s)+(p.inspections?.length?'<div class="rt-knowledge"><h4>'+esc(t('ladyFindings'))+'</h4>'+p.inspections.map(x=>'<p>'+esc(t('inspected',{name:playerName(s,x.target),faction:t(x.faction)}))+'</p>').join('')+'</div>':'');
}
function stage(s){
 const {v,t}=s,p=v.private,me=v.players.find(x=>x.id===v.me);
 let body='';
 const q=v.quest, required=v.questSizes[q-1], need=()=>t('selected',{n:v.team.length,total:required});
 const text=(key,params)=>'<p>'+esc(t(key,params))+'</p>';
 const status=(key,params)=>'<div class="rt-status">'+icon('clock',15)+esc(t(key,params))+'</div>';
 const selectTarget=(ids)=>'<label class="rt-field">'+esc(t('chooseTarget'))+'<select data-room-input="target">'+option('','—',!s.target)+ids.map(id=>option(id,playerName(s,id),s.target===id)).join('')+'</select></label>';
 if(v.phase==='lobby')return '<section class="rt-panel rt-action">'+lobbyAction(s)+botLobby(s)+'</section>';
 if(v.phase==='reveal'){
   body=text('identityWaiting')+status('awaitingReveal',{n:count(v.players,x=>x.confirmed),total:v.players.length})+btn('showCard',t('showCard'),'eye','primary')+(me.confirmed?tag(t('confirmed'),'good'):'');
 }else if(['initialTeam','finalTeam'].includes(v.phase)){
   body=teamPhase(s);
 }else if(['discussion','freeDiscussion'].includes(v.phase)){
   body=discussionPanel(s);
 }else if(['voteReveal','missionReveal'].includes(v.phase)){
   body='<div class="rt-attempt">'+esc(questAttempt(s))+'</div>'+btn('viewReveal',t(v.phase==='voteReveal'?'viewVoteResult':'viewQuestResult'),'eye','primary');
   if(v.reveal?.endsAt)body+='<span class="rt-timer"><span data-room-countdown="'+v.reveal.endsAt+'"></span></span>';
 }else if(v.phase==='propose'){
   const leader=v.leaderId===v.me;
   if(leader&&v.settings.targeting)body+=settingsRow(s,'quest','chooseQuest',v.eligibleQuests.map(n=>option(n,t('availableQuests',{n,count:v.questSizes[n-1]}),n===q)).join(''));
   body+=text(leader?'chooseSeats':'leaderChoosing',{name:playerName(s,v.leaderId)})+teamSummary(s)+'<div class="rt-status">'+icon('users',16)+esc(need())+'</div>'+(q===4&&v.settings.capacity>=7?tag(t('twoFail')):'')+(leader?btn('propose',t('proposeButton'),'flag','primary',v.team.length!==required):'');
 }else if(v.phase==='vote'){
   body=teamSummary(s,v.flowVersion===2?'finalSquad':'publicTeam')+text('voteHint')+status('voteCount',{n:count(v.players,x=>x.voted),total:v.players.length})+(p.voted?text('voteSaved'):'<div class="rt-actions">'+btn('approve',t('approve'),'check','primary')+btn('reject',t('reject'),'cross')+'</div>');
 }else if(v.phase==='mission'){
   body=teamSummary(s)+text(v.team.includes(v.me)?'missionHint':'noMission')+status('cardsCount',{n:v.submissions,total:v.team.length})+(p.submitted?text('cardSaved'):v.team.includes(v.me)?'<div class="rt-actions">'+btn('playSuccess',t('playSuccess'),'check','primary')+(p.faction==='evil'?btn('playFail',t('playFail'),'cross','danger'):'')+'</div>':'');
 }else if(v.phase==='lady'){
   body=v.ladyId===v.me?text('inspectHint')+selectTarget(v.players.filter(x=>x.id!==v.me&&!v.ladyUsed.includes(x.id)).map(x=>x.id))+btn('inspect',t('inspectButton'),'water','primary',!s.target):text('ladyWait',{name:playerName(s,v.ladyId)});
 }else if(v.phase==='assassinate'){
   body=p.role==='assassin'?text('assassinHint')+selectTarget(p.assassinTargets)+btn('strike',t('strike'),'sword','danger',!s.target):text('assassinWait');
 }else if(v.phase==='ended'){
   const sec=Math.max(0,Math.floor((v.endedAt-v.startedAt)/1000));
   body='<h3 class="rt-victory '+esc(v.winner)+'">'+esc(t(v.winner==='good'?'goodWin':'evilWin'))+'</h3>'+text(v.ending)+(v.targetId?'<div class="rt-status">'+esc(t('target'))+' '+person(s,v.targetId)+'</div>':'')+status('duration',{n:Math.floor(sec/60),s:sec%60})+'<div class="rt-actions">'+btn('rematch',t('rematch'),'swords','primary')+btn('return',t('backRoom'))+'</div>';
 }
 const stageIcons={initialTeam:'crown',finalTeam:'crown',discussion:'chat',freeDiscussion:'chat',voteReveal:'shield',missionReveal:'flag',reveal:'eye',propose:'crown',vote:'shield',mission:'swords',lady:'water',assassinate:'sword',ended:'cup'};
 return '<section class="rt-panel rt-action rt-phase-'+esc(v.phase)+'"><div class="rt-stage-head">'+icon(stageIcons[v.phase],26)+'<h3>'+esc(t(v.phase))+'</h3></div>'+stageTimer(s)+body+'</section>';
}
function lineup(s){
 const {v,t}=s, listing=roles.filter(role=>v.deck.includes(role));
 return '<section class="rt-panel rt-lineup">'+panelTitle(t('lineup'),'shield')+'<span class="rt-preset-summary">'+esc(t(v.settings.preset))+'</span><div class="rt-lineup-grid">'+listing.map(role=>{
 const good=['merlin','percival','loyal'].includes(role), num=count(v.deck,r=>r===role);
 return '<span class="rt-role-label '+(good?'good':'evil')+'">'+icon(good?'shield':'sword',16)+esc(t(role))+(num>1?' ×'+num:'')+'</span>'}).join('')+'</div><div class="rt-small-settings"><span>'+esc(t('ladyToggle'))+' · '+esc(t(v.settings.lady?'on':'off'))+'</span><span>'+esc(t('targeting'))+' · '+esc(t(v.settings.targeting?'on':'off'))+'</span></div></section>';
}
function identitySummary(s){
 const {t,v}=s;
 return '<section class="rt-panel rt-identity">'+panelTitle(t('yourIntel'),'shield')+'<span class="rt-private">'+icon('lock',14)+esc(t('private'))+'</span>'+btn('showCard',t('showCard'),'eye')+(v.private.inspections?.length?'<div class="rt-inspected">'+icon('water',15)+esc(t('ladyFindings'))+' · '+v.private.inspections.length+'</div>':'')+'</section>';
}
function eventText(s,m){
 const {t}=s,d=m.data||{};
 const personId=d.playerId||d.leaderId||d.from;
 const who=d.seat&&d.name?t('seatAndName',{n:d.seat,name:d.name}):personId?playerName(s,personId):d.name||'—';
 return t(m.event==='rematch'?'tableReset':m.event,{name:who,q:d.quest,f:d.failCount,target:playerName(s,d.target),winner:t(d.winner==='good'?'goodWin':'evilWin')});
}
function chatRecords(s){
 const {v,t}=s;
 let content='';
   content='<div class="rt-chat-list" data-room-scroll="chat" role="log" aria-label="'+esc(t('chat'))+'">'+(v.chat.length?v.chat.map(m=>{
     if(m.event)return '<div class="rt-sys-line">'+icon('flag',13)+'<span>'+esc(eventText(s,m))+'</span></div>';
     const author=v.players.find(p=>p.id===m.playerId);
     const oldName=author?.name||v.chat.findLast(e=>e.data?.playerId===m.playerId&&e.data.name)?.data.name;
     const byline=m.seat&&oldName?t('seatAndName',{n:m.seat,name:oldName}):playerName(s,m.playerId);
     const label=m.botSpeech?botBadge(s,author?.isBot?author:{botControlled:true}):'';
     const channel=m.channel==='evil'?tag(t('evilChannel'),'evil'):'';
     return '<div class="rt-chat-line"><header><strong>'+esc(byline)+label+channel+'</strong><time>'+esc(prettyTime(s,m.at))+'</time></header><p>'+esc(m.bilingual?.[s.ctx.lang]??m.text)+'</p></div>';
   }).join(''):'<p class="rt-muted">'+esc(t('noMessages'))+'</p>')+'</div><form class="rt-chat-compose" data-room-form="chat"><input type="text" autocomplete="off" maxlength="500" data-room-input="chat" aria-label="'+esc(t('chat'))+'" placeholder="'+esc(t('say'))+'" value="'+esc(s.chatDraft)+'"><button class="rt-btn rt-primary" type="submit" data-room-action="send">'+icon('send',17)+esc(t('send'))+'</button></form>';
   if(v.phase==='assassinate'&&v.private.faction==='evil'){
     content=settingsRow(s,'chatChannel','chatAudience',['evil','public'].map(k=>option(k,t(k==='evil'?'privateChannel':'destPublic'),k===s.chatChannel)).join(''))+content;
   }
   if(v.settings.botSpeech==='interactive' && allowDictation(s)){
     content+='<div class="rt-speech-bar">'+(s.speech.supportsDictation?btn('dictate',t('dictate'),'chat'):'<small>'+esc(t('dictUnavailable'))+'</small>')+'</div>';
   }
 return content;
}
function privateNotes(s){
 const {v,t}=s;
 return '<div class="rt-journal-scroll" data-room-scroll="notes"><p class="rt-private">'+icon('lock',14)+esc(t('privateNotes'))+'</p><div class="rt-notes-list">'+v.players.filter(p=>p.id!==v.me).map(p=>'<label>'+person(s,p.id)+'<select data-note-id="'+esc(p.id)+'">'+marks.map(k=>option(k,t(k),(s.notes[p.id]||'uncertain')===k)).join('')+'</select></label>').join('')+'</div><label class="rt-field">'+esc(t('noteMemo'))+'<textarea rows="3" maxlength="3000" data-room-input="memo" placeholder="'+esc(t('notesPlaceholder'))+'">'+esc(s.notes._memo||'')+'</textarea></label></div>';
}
function selectKeys(s,key,label,keys,value){
 return settingsRow(s,key,label,keys.map(k=>option(k,s.t(k),k===value)).join(''));
}
function numberField(s,key,label,value,min,max){
 return '<label class="rt-field">'+esc(s.t(label))+'<input type="number" min="'+min+'" max="'+max+'" step="1" data-room-input="'+key+'" value="'+esc(value)+'"></label>';
}
function allowDictation(s) {
 return canDictate(s.v) && !s.ctx.offline && s.lastFresh+7000>Date.now() && !document.hidden;
}
function settingsPanel(s){
 const {v,t}=s,f=s.form,local=!!(s.ctx.local||s.ctx.session?.local);
 const humans=v.players.filter(p=>!p.isBot).length;
 const tabs=['ruleSettings','aiPlayers','voiceRoom'];
 const nav='<nav class="rt-setting-tabs">'+tabs.map(k=>'<button type="button" data-settings-tab="'+k+'" aria-pressed="'+(k===s.settingsTab)+'">'+esc(t(k))+'</button>').join('')+'</nav>';
 let body='';
 if(s.settingsTab==='aiPlayers'){
   const max=Math.max(0,f.capacity-humans);
   body=settingsRow(s,'botCount','botCount',Array.from({length:max+1},(_,n)=>option(n,n,n===f.botCount)).join(''))
     +selectKeys(s,'botDifficulty','botDifficulty',botDifficulties,f.botDifficulty)
     +selectKeys(s,'botPersonality','botPersonality',botPersonalities,f.botPersonality)
     +'<p class="rt-help">'+esc(t('bulkGuide'))+'</p>'
     +(v.players.some(p=>p.isBot)?btn('applyAllAI',t('applyAllAI'),'users'):'')
     +selectKeys(s,'botSpeed','botSpeed',['fast','standard','natural'],f.botSpeed)
     +selectKeys(s,'botSpeech','botSpeech',['text','tts','interactive'],f.botSpeech)
     +(!s.speech.supportsDictation?'<p class="rt-help">'+esc(t('otherClientsDictate'))+'</p>':'')
     +toggle('takeover',t('takeover'),f.takeover)
     +(f.takeover?numberField(s,'takeoverSeconds','takeoverSeconds',f.takeoverSeconds,15,600)+'<p class="rt-help">'+esc(t('takeoverHint'))+'</p>':'');
 }else if(s.settingsTab==='voiceRoom'){
   body=(local?'':toggle('voiceEnabled',t('voiceEnabled'),f.voiceEnabled))
     +selectKeys(s,'voiceMode','voiceMode',['free','sequential'],f.voiceMode)
     +(f.voiceMode==='sequential'?numberField(s,'voiceTurnSeconds','voiceTurnSeconds',f.voiceTurnSeconds,5,300)
       +(v.flowVersion===2?toggle('extraDiscussion',t('extraDiscussion'),f.extraDiscussion):''):'')
     +(!local&&f.voiceEnabled?toggle('voiceDuringVote',t('voiceDuringVote'),f.voiceDuringVote):'');
 }else{
   body=settingsRow(s,'capacity','capacity',[5,6,7,8,9,10].filter(n=>n>=humans).map(n=>option(n,t('people',{n}),n===f.capacity)).join(''))
     +selectKeys(s,'preset','preset',['basic','recommended','custom'],f.preset)
     +(f.preset==='custom'?'<fieldset class="rt-custom"><legend>'+esc(t('optional'))+'</legend>'+special.map(k=>toggle('role-'+k,t(k),f.customRoles.includes(k))).join('')+'</fieldset>':'')
     +toggle('lady',t('ladyToggle'),f.lady)+toggle('targeting',t('targeting'),f.targeting)
     +['speechSeconds','voteSeconds'].map((k,i)=>settingsRow(s,k,['speech','voting'][i],[...new Set([0,30,60,90,120,180,f[k]])].sort((a,b)=>a-b).map(n=>option(n,n?t('sec',{n}):t('off'),n===f[k])).join(''))).join('')
     +(v.flowVersion===2?numberField(s,'revealSeconds','resultWindow',f.revealSeconds,2,30):'')+'<p class="rt-help">'+esc(t('timerNote'))+'</p>';
 }
 return nav+'<div class="rt-settings-body">'+body+'</div><div class="rt-settings-footer"><small>'+esc(t('changes'))+'</small>'+btn('saveSettings',t('save'),'check','primary')+'</div>';
}
function dictationPanel(s){
 const t=s.t;
 if(s.speech.listening){
   return '<p role="status">'+esc(t(s.speech.stopping?'dictFinishing':'dictListening'))+'</p><div class="rt-actions">'+btn('finishDictation',t('dictFinish'),'check','primary',s.speech.stopping)+btn('close',t('cancel'))+'</div>';
 }
 if(s.dictReview){
   return '<label class="rt-field">'+esc(t('dictReview'))+'<textarea rows="4" maxlength="500" data-room-input="transcript">'+esc(s.dictReview.text)+'</textarea></label><small>'+esc(t('destPublic'))+'</small><div class="rt-actions">'+btn('postDictation',t('dictPost'),'send','primary')+btn('close',t('cancel'))+'</div>';
 }
 return '<p>'+esc(t('dictIntro'))+'</p><p>'+esc(t('dictReviewHint'))+'</p><div class="rt-actions">'+btn('startDictation',t('startDictation'),'chat','primary')+btn('close',t('cancel'))+'</div>';
}
function modalContent(s){
 const {v,t}=s;
 switch(s.modal){
 case 'notes':return [recordsText(s.ctx.lang,'notes'),privateNotes(s)];
 case 'seatReadback':return seatReadback(s,s.readbackId);
 case 'role':{
   const me=v.players.find(p=>p.id===v.me),need=v.phase==='reveal'&&!me.confirmed;
   return [t(need?'roleConfirmation':'yourIntel'),privateRole(s)+btn(need?'confirm':'close',t(need?'confirmCard':'hideCard'),need?'check':'lock','primary')];
 }
 case 'roundReveal':{
   const live=s.activeResult?.live&&s.activeResult?.phaseId===v.phaseId;
   const r=live?v.reveal:resultRecord(s,s.activeResult?.kind,s.activeResult?.index);
   if(!r)return null;
   return [t(r.kind==='vote'?'voteReveal':'missionReveal'),roundResult(s,r,live)];
 }
 case 'arrangeSeats':return [t('arrangeSeats'),'<p>'+esc(t('seatHint'))+'</p>'
   +settingsRow(s,'seatTarget','occupant',v.players.map(p=>option(p.id,playerName(s,p.id),p.id===s.seatTarget)).join(''))
   +settingsRow(s,'seatNumber','destination',Array.from({length:v.settings.capacity},(_,i)=>{const p=v.players.find(x=>x.seat===i+1);return option(i+1,p?playerName(s,p.id):t('seatOpen',{n:i+1}),s.seatNumber===i+1)}).join(''))
   +btn('moveSeat',t('moveSeat'),'check','primary',!v.players.some(p=>p.id===s.seatTarget)||v.players.find(p=>p.id===s.seatTarget)?.seat===s.seatNumber)];
 case 'settings':return [t('options'),settingsPanel(s)];
 case 'botProfile':return [t('aiProfileFor',{name:playerName(s,s.profileId)}),
   selectKeys(s,'difficulty','difficulty',botDifficulties,s.profile.difficulty)
   +selectKeys(s,'personality','personality',botPersonalities,s.profile.personality)
   +btn('saveBot',t('applyProfile'),'check','primary')];
 case 'dictation':return [t('dictTitle'),dictationPanel(s)+(s.speechError?'<p class="rt-form-error" role="alert">'+esc(t(s.speechError))+'</p>':'')];
 case 'prefs':return [t('personal'),toggle('sound',t('sound'),s.prefs.sound)+toggle('motion',t('motion'),s.prefs.motion)+btn('fullscreen',t(document.fullscreenElement?'exitFull':'fullscreen'),'full')];
 case 'leave':return [t('leaveConfirm'),(v.phase==='lobby'||v.phase==='ended'?'':'<p>'+esc(t('leaveActive'))+'</p>')+'<div class="rt-actions">'+btn('doLeave',t('leave'),'leave','danger')+btn('close',t('cancel'))+'</div>'];
 case 'kick':return [t('remove'),'<p>'+esc(t('removeConfirm',{name:playerName(s,s.target)}))+'</p><div class="rt-actions">'+btn('doKick',t('remove'),'cross','danger')+btn('close',t('cancel'))+'</div>'];
 case 'strike':return [t('strike'),'<p>'+esc(t('strikeConfirm',{name:playerName(s,s.target)}))+'</p><div class="rt-actions">'+btn('doStrike',t('strike'),'sword','danger')+btn('close',t('cancel'))+'</div>'];
 case 'link':return [t('manualCopy'),'<input type="text" readonly data-room-input="copylink" value="'+esc(s.copyText)+'">'];
 default:return null;
 }
}
function renderOverlay(s) {
 const m=modalContent(s);
 if(!m)return '';
 const result=s.modal==='roundReveal'&&s.activeResult;
 const animation=result&&result.live&&s.prefs.motion&&Date.now()-s.resultOpenedAt<680;
 return '<dialog class="rt-dialog '+(result?'rt-result-dialog ':'')+(animation?'rt-flip-in':'')+'" data-room-dialog data-modal="'+esc(s.modal)+'"'
   +(result?' data-result-kind="'+esc(result.kind)+'"':'')+' aria-labelledby="rt-modal-title"><header><h2 id="rt-modal-title">'+esc(m[0])+'</h2><button type="button" class="rt-dialog-language" data-room-action="language">'+(s.ctx.lang==='en'?'中文':'English')+'</button><button type="button" class="rt-icon-btn" data-room-action="close" aria-label="'+esc(s.t('close'))+'">'+icon('cross',19)+'</button></header><div class="rt-dialog-body" data-room-scroll="modal">'+m[1]+(s.modalError?'<p class="rt-form-error" role="alert">'+esc(translate(s.modalError,s.ctx.lang))+'</p>':'')+'</div></dialog>';
}
function remaining(s){
 const {v,t}=s;
 const row=p=>{
   const host=v.hostId===v.me;
   const sub=p.isBot?t('botNameplate',{d:t(p.difficulty),p:t(p.personality)}):t('sit',{n:p.seat})+(p.id===v.hostId?' · '+t('host'):'')+' · '+t(p.online?'online':'offline');
   let tools=tag(t(p.ready?'ready':'notReady'),p.ready?'good':'');
   if(v.phase==='ended'){
     tools=tag(t(v.revealed[p.id]),['merlin','loyal','percival'].includes(v.revealed[p.id])?'good':'evil');
   }else if(host&&p.id!==v.me){
     tools=(p.isBot?'<button class="rt-icon-btn" type="button" data-edit-bot="'+esc(p.id)+'" aria-label="'+esc(t('aiProfileFor',{name:p.name}))+'">'+icon('gear',16)+'</button>':'')
       +'<button class="rt-icon-btn" data-kick="'+esc(p.id)+'" type="button" aria-label="'+esc(t('remove')+' · '+p.name)+'">'+icon('cross',15)+'</button>';
   }
   return '<li><div>'+avatar(s,p)+'<span><b>'+esc(playerName(s,p.id))+botBadge(s,p)+'</b><small>'+esc(sub)+'</small></span></div><div>'+tools+'</div></li>';
 };
 return '<section class="rt-panel rt-roster">'+panelTitle(t(v.phase==='ended'?'identities':'roster'),v.phase==='ended'?'eye':'users')+'<ul>'+v.players.map(row).join('')+'</ul></section>';
}
const snapshots=new WeakMap();
function paintSlot(node,markup) {
 if(snapshots.get(node)===markup)return;
 node.innerHTML=markup;
 snapshots.set(node,markup);
}
function paintLedger(s,node) {
 const html=renderRecordPanel(s,s.tab==='chat'?chatRecords(s):'');
 if(snapshots.get(node)===html)return;
 const template=document.createElement('template');
 template.innerHTML=html;
 const fresh=template.content.firstElementChild;
 const old=node.firstElementChild;
 if(!old){node.replaceChildren(fresh)}
 else{
   old.setAttribute('aria-label',fresh.getAttribute('aria-label'));
   old.setAttribute('role',fresh.getAttribute('role'));
   if(fresh.hasAttribute('aria-modal'))old.setAttribute('aria-modal','true');else old.removeAttribute('aria-modal');
   const oldParts=[...old.children],newParts=[...fresh.children];
   newParts.forEach((next,i)=>{
     const prev=oldParts[i];
     if(prev.outerHTML===next.outerHTML)return;
     if(prev.classList.contains('rr-chat-body') && next.classList.contains('rr-chat-body')){
       // Keep a focused input and its IME composition when new chat messages arrive.
       const composer=prev.querySelector('form'), replacement=next.querySelector('form');
       const sameControls=composer?.querySelector('input')?.placeholder===replacement?.querySelector('input')?.placeholder;
       const keep=sameControls && composer && replacement;
       if(keep){
         for(const child of [...prev.children])if(child!==composer)child.remove();
         for(const child of [...next.children]){
           if(child===replacement)continue;
           if(child.compareDocumentPosition(replacement)&Node.DOCUMENT_POSITION_FOLLOWING)prev.insertBefore(child,composer);else prev.append(child);
         }
         const input=composer.querySelector('input');
         if(input.value!==s.chatDraft)input.value=s.chatDraft;
       }else prev.replaceWith(next);
     }else prev.replaceWith(next);
   });
 }
 snapshots.set(node,html);
}
function layoutShell(s) {
 if(s.root.querySelector('.rt-shell'))return;
 s.root.innerHTML='<div class="rt-shell"><div data-shell-heading></div><div data-shell-track></div><div class="rt-layout rr-layout"><div class="rt-main rr-main"></div><div class="rr-split" data-records-resize role="separator" tabindex="0" aria-orientation="vertical" aria-valuemin="26" aria-valuemax="46" aria-controls="records-panel"><i></i></div><aside class="rr-aside"><div data-ledger-rail></div><div data-ledger-host></div></aside></div><button type="button" class="rr-backdrop" data-records-close tabindex="-1" aria-hidden="true"></button><div data-ledger-launch></div><div data-shell-overlay></div></div>';
}
function fitLedger(s) {
 if(!s.root.isConnected||s.narrow||s.collapsed)return;
 const aside=s.root.querySelector('.rr-aside');
 if(!aside)return;
 const height=Math.max(235,Math.min(760,window.innerHeight-Math.max(12,aside.getBoundingClientRect().top)-12));
 aside.style.setProperty('--rr-height',Math.floor(height)+'px');
}
function draw(s){
 const {root,v,t}=s;
 if(!v||!v.players.some(x=>x.id===v.me))return;
 const active=document.activeElement,hadFocus=active&&root.contains(active);
 let focusKey='',focusVal='',selStart=null,selEnd=null;
 if(hadFocus){
   for(const k of ['data-records-tab','data-record-summary','data-ledger-link','data-records-resize','data-records-collapse','data-records-open','data-records-close','data-records-notes','data-private-seat','data-public-seat','data-plaque-player','data-draft-seat','data-open-vote','data-open-mission','data-room-input','data-note-id','data-seat-id','data-room-action','data-kick','data-edit-bot','data-settings-tab','data-room-tab']){
     if(active.hasAttribute(k)){focusKey=k;focusVal=active.getAttribute(k);break;}
   }
   if(active.tagName==='INPUT'||active.tagName==='TEXTAREA'){selStart=active.selectionStart;selEnd=active.selectionEnd;}
 }
 const scroll=s.scrollMem;root.querySelectorAll('[data-room-scroll]').forEach(el=>{
   if(!el.getClientRects().length)return;
   scroll[el.dataset.roomScroll]={y:el.scrollTop,atEnd:el.scrollHeight-el.clientHeight-el.scrollTop<8};
 });
 const ended=v.phase==='ended',lobby=v.phase==='lobby',local=!!(s.ctx.local||s.ctx.session?.local);
 layoutShell(s);
 const shell=root.querySelector('.rt-shell');
 shell.className='rt-shell'+(s.prefs.motion?'':' rt-no-motion')+(s.drawer?' rr-drawer-open':'')+(s.collapsed?' rr-folded':'');
 shell.lang=s.ctx.lang==='en'?'en':'zh-CN';
 shell.dataset.roomPhase=v.phase;
 if(v.phase==='missionReveal'&&v.reveal?.kind==='mission')shell.dataset.questResult=v.reveal.success?'success':'failure';else delete shell.dataset.questResult;
 if(ended&&v.winner)shell.dataset.winningSide=v.winner;else delete shell.dataset.winningSide;
 shell.style.setProperty('--records-w',s.width+'%');
 const split=shell.querySelector('[data-records-resize]');
 split.setAttribute('aria-valuenow',String(Math.round(s.width)));
 split.setAttribute('aria-label',recordsText(s.ctx.lang,'resize'));
 paintSlot(shell.querySelector('[data-shell-heading]'),'<header class="rt-heading"><div class="rt-heading-info"><span class="rt-header-emblem">'+icon('shield',25)+'</span><div><span class="rt-eyebrow">'+esc(t(local?'practiceLocal':'room'))+'</span>'+(local?'<strong class="rt-code">Avalon</strong>':'<button type="button" data-room-action="copyCode" title="'+esc(t('copyCode'))+'" class="rt-code">'+esc(v.code)+icon('copy',15)+'</button>')+'</div></div><div class="rt-header-tools">'+(local?'':btn('invite',t('invite'),'link'))+(lobby&&v.hostId===v.me?btn('settings',t('options'),'gear'):'')+'<button class="rt-icon-btn" title="'+esc(t('personal'))+'" aria-label="'+esc(t('personal'))+'" data-room-action="prefs" type="button">'+icon('sun',19)+'</button><button class="rt-icon-btn" title="'+esc(t('rulebook'))+'" aria-label="'+esc(t('rulebook'))+'" data-room-action="rules" type="button">'+icon('book',19)+'</button></div></header>');
 paintSlot(shell.querySelector('[data-shell-track]'),questTrack(s));
 const center=shell.querySelector('.rr-main');
 paintSlot(center,(v.phase!=='lobby'&&v.phase!=='ended'?privateClues(s):'')+numberedTable(s)+stage(s)+'<div class="rt-speech-slot" data-room-speech></div><div class="rt-voice-slot" data-room-voice></div>'+
   (v.phase!=='lobby'&&v.phase!=='ended'?identitySummary(s):'')+(lobby?lineup(s):'')+(lobby||ended?remaining(s):'')+
   '<button type="button" data-room-action="leave" class="rt-leave">'+icon('leave',16)+esc(t('leave'))+'</button>');
 paintLedger(s,shell.querySelector('[data-ledger-host]'));
 paintSlot(shell.querySelector('[data-ledger-rail]'),collapsedRail(s));
 paintSlot(shell.querySelector('[data-ledger-launch]'),recordLauncher(s));
 const overlay=shell.querySelector('[data-shell-overlay]');
 paintSlot(overlay,renderOverlay(s));
 if(!local)s.ctx.mountVoice?.(root.querySelector('[data-room-voice]'), v, s.ctx);
 mountSpeechControls(root.querySelector('[data-room-speech]'),s.speech,v,s.ctx.lang);
 if(s.modal){
   const dialog=root.querySelector('[data-room-dialog]');
   if(dialog&&!dialog.open)dialog.showModal();
 }
 root.querySelectorAll('[data-room-scroll]').forEach(el=>{
   const old=scroll[el.dataset.roomScroll];
   if(el.dataset.roomScroll==='chat'&&(!old||old.atEnd))el.scrollTop=el.scrollHeight;
   else if(old)el.scrollTop=old.y;
 });
 if(focusKey&&!active.isConnected){
   const scope=s.modal?root.querySelector('dialog'):root;
   const restore=Array.from(scope?.querySelectorAll('['+focusKey+']')||[]).find(el=>el.getAttribute(focusKey)===focusVal);
   if(restore&&!restore.disabled){restore.focus({preventScroll:true});if(selStart!==null&&restore.setSelectionRange)try{restore.setSelectionRange(selStart,selEnd)}catch{/* unsupported input */}}
 }
 if(s.modal==='link')root.querySelector('[data-room-input="copylink"]')?.select();
 // Cached fragments can survive many draws. Only undo disabled state introduced
 // by this pending action, leaving server/phase-disabled controls intact.
 for(const el of root.querySelectorAll('[data-awaiting-action]')){
   el.disabled=false;delete el.dataset.awaitingAction;
 }
 if(s.busy)root.querySelectorAll('[data-room-action],[data-seat-id]').forEach(el=>{
   if(el.tagName==='BUTTON'&&!el.disabled&&!['close','prefs','showCard','rules'].includes(el.dataset.roomAction)){
     el.dataset.awaitingAction='true';el.disabled=true;
   }
 });
 fitLedger(s);
 countdown(s);
}
function closeLocalDialog(s){
 if(s.modal==='dictation'){s.speech.stopInput(false);s.dictReview=null;s.speechError=null}
 s.modal=null;s.modalError=null;
}
function setup(root){
 const s={root,v:null,ctx:null,t:null,stamp:'',tab:'overview',modal:null,form:null,target:'',busy:false,chatDraft:'',notes:{},records:new Set(),closedRecords:new Set(),scrollMem:{},width:clampWidth(read('avalon.records.width',33.33)),collapsed:!!read('avalon.records.collapsed',false),drawer:false,prefs:read('avalon.play.preferences',{sound:false,motion:!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches})};
 states.set(root,s);
 s.dictReview=null;s.settingsTab='ruleSettings';
 const events=new AbortController();s.events=events;
 const media=window.matchMedia('(max-width:760px)');s.narrow=media.matches;
 media.addEventListener('change',e=>{s.narrow=e.matches;s.drawer=false;draw(s)},{signal:events.signal});
 let resizeFrame=0;
 const refit=()=>{if(!resizeFrame)resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;fitLedger(s);});};
 window.addEventListener('resize',refit,{signal:events.signal,passive:true});
 window.addEventListener('scroll',refit,{signal:events.signal,passive:true});
 const listen=(name,handler,capture=false)=>root.addEventListener(name,handler,{capture,signal:events.signal});
 s.speech=createRoomSpeech({
   onAction:(type,payload)=>s.ctx.act(type,payload||{}),
   getState:()=>s.v&&({view:s.v,lang:s.ctx.lang,offline:s.ctx.offline,freshUntil:s.lastFresh+7000,read:true,muted:[]}),
   onChange:()=>{
     if(s.root.isConnected && s.modal==='dictation'){
       if(!allowDictation(s)){closeLocalDialog(s);s.ctx.toast(s.t('dictStopped'))}
       draw(s);
     }
     if(s.speech&&s.v&&s.root.isConnected)mountSpeechControls(s.root.querySelector('[data-room-speech]'),s.speech,s.v,s.ctx.lang);
   },
   onResult:(text,phaseId,epoch)=>{if(s.modal==='dictation')s.dictReview={text,phaseId,epoch}},
   onError:key=>{if(s.modal==='dictation'){s.speechError=key;draw(s)}else s.ctx?.toast(s.t(key));}
 });
 listen('error',e=>{if(e.target.matches?.('[data-role-art]'))e.target.hidden=true},true);
 listen('cancel',e=>{if(e.target.matches('[data-room-dialog]')){e.preventDefault();closeLocalDialog(s);draw(s)}},true);
 function sizeRecords(width){
   s.width=clampWidth(width);
   const shell=root.querySelector('.rt-shell');
   shell?.style.setProperty('--records-w',s.width+'%');
   shell?.querySelector('[data-records-resize]')?.setAttribute('aria-valuenow',String(Math.round(s.width)));
 }
 listen('pointerdown',e=>{
   if(!e.target.closest('[data-records-resize]')||s.narrow||e.button!==0)return;
   e.preventDefault();root.setPointerCapture(e.pointerId);s.resizing=e.pointerId;
 });
 listen('pointermove',e=>{
   if(s.resizing!==e.pointerId)return;
   const r=root.querySelector('.rr-layout').getBoundingClientRect();
   sizeRecords(100*(r.right-e.clientX)/r.width);
 });
 const stopResize=e=>{if(s.resizing!==e.pointerId)return;s.resizing=null;write('avalon.records.width',s.width);};
 listen('pointerup',stopResize);listen('pointercancel',stopResize);
 listen('keydown',e=>{
   if(e.target.matches('[data-records-resize]')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
     e.preventDefault();sizeRecords(e.key==='Home'?26:e.key==='End'?46:s.width+(e.key==='ArrowLeft'?2:-2));write('avalon.records.width',s.width);return;
   }
   if(e.target.matches('[data-records-tab]')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
     e.preventDefault();const tabs=['overview','proposals','chat'],idx=tabs.indexOf(s.tab);
     s.tab=tabs[e.key==='Home'?0:e.key==='End'?2:(idx+(e.key==='ArrowLeft'?2:1))%3];
     draw(s);root.querySelector('[data-records-tab="'+s.tab+'"]').focus({preventScroll:true});return;
   }
   if(!s.drawer||!s.narrow||s.modal)return;
   if(e.key==='Escape'){e.preventDefault();s.drawer=false;draw(s);root.querySelector('[data-records-open]')?.focus({preventScroll:true});}
   if(e.key==='Tab'){
     const controls=[...root.querySelector('[data-records-panel]').querySelectorAll('button:not([disabled]),[tabindex="0"],summary,input,select,textarea')].filter(el=>el.tabIndex>=0&&el.getClientRects().length&&!el.closest('details:not([open]) :not(summary)'));
     if(controls.length&&((e.shiftKey&&e.target===controls[0])||(!e.shiftKey&&e.target===controls.at(-1)))){e.preventDefault();controls[e.shiftKey?controls.length-1:0].focus();}
   }
 });
 listen('input',e=>{
   const key=e.target.dataset.roomInput;
   if(key==='chat')s.chatDraft=e.target.value;
   if(key==='transcript'&&s.dictReview)s.dictReview.text=e.target.value;
   if(s.modal==='settings'&&['voiceTurnSeconds','takeoverSeconds','revealSeconds'].includes(key))s.form[key]=e.target.value===''?'':Number(e.target.value);
   if(key==='memo'){s.notes._memo=e.target.value;write(localNoteKey(s.v),s.notes)}
 });
 listen('change',e=>{
   const el=e.target,key=el.dataset.roomInput;
   if(el.dataset.noteId){s.notes[el.dataset.noteId]=el.value;write(localNoteKey(s.v),s.notes);return}
   if(s.modal==='botProfile'&&['difficulty','personality'].includes(key)){s.profile[key]=el.value;return}
   if(key==='chatChannel'){
     s.chatByAudience[s.chatChannel]=s.chatDraft;s.chatChannel=el.value;s.chatDraft=s.chatByAudience[el.value]||'';draw(s);return;
   }
   if(key==='target'){s.target=el.value;draw(s);return}
   if(key==='seatTarget'){s.seatTarget=el.value;s.seatNumber=s.v.players.find(p=>p.id===el.value)?.seat||1;draw(s);return}
   if(key==='seatNumber'){s.seatNumber=Number(el.value);draw(s);return}
   if(key==='quest'){act(s,'draft',{quest:Number(el.value),team:[]});return}
   if(s.modal==='prefs'&&['sound','motion'].includes(key)){
     s.prefs[key]=el.checked;write('avalon.play.preferences',s.prefs);if(key==='sound'&&el.checked)sound();draw(s);return;
   }
   if(s.modal==='settings'&&key){
     if(key.startsWith('role-')){const r=key.slice(5);s.form.customRoles=s.form.customRoles.filter(x=>x!==r);if(el.checked)s.form.customRoles.push(r)}
     else if(['capacity','speechSeconds','voteSeconds','botCount','takeoverSeconds','voiceTurnSeconds','revealSeconds'].includes(key)){
       s.form[key]=Number(el.value);
       if(key==='capacity')s.form.botCount=Math.min(s.form.botCount,s.form.capacity-s.v.players.filter(p=>!p.isBot).length);
     }
     else if(['lady','targeting','takeover','voiceEnabled','voiceDuringVote','extraDiscussion'].includes(key)){
       s.form[key]=el.checked;
       if(key==='takeover'||key==='voiceEnabled')draw(s);
     }
     else if(['botDifficulty','botPersonality','botSpeech','botSpeed','voiceMode'].includes(key)){s.form[key]=el.value;if(key==='voiceMode')draw(s)}
     else if(key==='preset'){s.form.preset=el.value;draw(s)}
   }
 });
 listen('submit',e=>{
   if(e.target.dataset.roomForm!=='chat')return;
   e.preventDefault();postChat(s);
 });
 listen('click',e=>{
   if(!s.v)return;
   const records=e.target.closest('[data-records-tab],[data-records-open],[data-records-close],[data-records-collapse],[data-records-notes],[data-ledger-link],[data-overview-index],[data-record-summary]');
   if(records){
     if(records.hasAttribute('data-records-tab'))s.tab=records.dataset.recordsTab;
     else if(records.hasAttribute('data-records-collapse')){s.collapsed=!s.collapsed;write('avalon.records.collapsed',s.collapsed);}
     else if(records.hasAttribute('data-records-open'))s.drawer=true;
     else if(records.hasAttribute('data-records-close'))s.drawer=false;
     else if(records.hasAttribute('data-records-notes'))s.modal='notes';
     else if(records.hasAttribute('data-record-summary')){
       e.preventDefault();const details=records.closest('details'),key=records.dataset.recordSummary;
       details.open=!details.open;
       if(details.open){s.records.add(key);s.closedRecords.delete(key)}else{s.records.delete(key);s.closedRecords.add(key)}
       return;
     }else{
       const index=records.dataset.ledgerLink??records.dataset.overviewIndex;
       s.tab='proposals';s.records.add(index);s.closedRecords.delete(index);draw(s);
       const summary=root.querySelector('[data-record-summary="'+index+'"]');
       const box=summary?.closest('[data-records-scroll]');
       if(box&&summary)box.scrollTop+=summary.getBoundingClientRect().top-box.getBoundingClientRect().top-8;
       summary?.focus({preventScroll:true});return;
     }
     draw(s);
     if(records.hasAttribute('data-records-open'))root.querySelector('.rr-close')?.focus({preventScroll:true});
     if(records.hasAttribute('data-records-close'))root.querySelector('[data-records-open]')?.focus({preventScroll:true});
     if(records.hasAttribute('data-records-collapse'))root.querySelector(s.collapsed?'.rr-collapsed':'.rr-hide')?.focus({preventScroll:true});
     return;
   }
   const privateSeat=e.target.closest('[data-private-seat]'),publicSeat=e.target.closest('[data-public-seat]');
   if(privateSeat){
     const id=privateSeat.dataset.privateSeat;
     if(!s.cluesHidden && s.v.private.known.includes(id)){
       s.modal='role';draw(s);root.querySelector('[data-known-player="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});
     }return;
   }
   if(publicSeat){s.readbackId=publicSeat.dataset.publicSeat;s.modal='seatReadback';draw(s);return;}
   const hit=e.target.closest('[data-plaque-player],[data-room-action],[data-room-tab],[data-open-vote],[data-open-mission],[data-settings-tab],[data-seat-id],[data-kick],[data-edit-bot],dialog');
   if(!hit||!root.contains(hit))return;
   if(hit.tagName==='DIALOG'){
     const r=hit.getBoundingClientRect();
     if(e.target===hit&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)){closeLocalDialog(s);draw(s)}
     return;
   }
   if(hit.dataset.roomTab){
     s.tab=hit.dataset.roomTab;const skip=hit.closest('.rt-journal')===null;
     draw(s);if(skip)root.querySelector('.rt-journal')?.scrollIntoView({behavior:'instant',block:'nearest'});return;
   }
   if(hit.hasAttribute('data-open-vote')||hit.hasAttribute('data-open-mission')){
     const vote=hit.hasAttribute('data-open-vote');
     s.activeResult={kind:vote?'vote':'mission',index:Number(vote?hit.dataset.openVote:hit.dataset.openMission),live:false};
     s.modal='roundReveal';draw(s);return;
   }
   if(hit.dataset.settingsTab){s.settingsTab=hit.dataset.settingsTab;draw(s);return}
   if(hit.dataset.editBot){
     const p=s.v.players.find(p=>p.id===hit.dataset.editBot&&p.isBot);if(!p)return;
     s.profileId=p.id;s.profile={difficulty:p.difficulty,personality:p.personality};s.modal='botProfile';draw(s);return;
   }
   if(hit.dataset.kick){s.target=hit.dataset.kick;s.modal='kick';draw(s);return}
   if(hit.dataset.seatId||hit.dataset.plaquePlayer){
     const {v,t}=s,id=hit.dataset.seatId||hit.dataset.plaquePlayer;
     if(!['propose','initialTeam','finalTeam'].includes(v.phase)||v.leaderId!==v.me||s.busy)return;
     const remove=v.team.includes(id),limit=v.questSizes[v.quest-1];
     if(!remove&&v.team.length>=limit){s.ctx.toast(t('teamLimit',{n:limit}));return}
     act(s,'draft',{quest:v.quest,team:remove?v.team.filter(x=>x!==id):[...v.team,id]});
     return;
   }
   const action=hit.dataset.roomAction;
   if(action==='send')return;
   handle(s,action);
 });
 return s;
}
async function act(s,type,data={},onSuccess){
 if(s.busy)return;
 s.modalError=null;
 const {v}=s;
 s.busy=true;draw(s);
 try{
   if(phaseAction.has(type))data.phaseId=v.phaseId;
   const result=await s.ctx.act(type,data);
   if(result!==false)onSuccess?.();
 }catch(error){
   if(s.modal)s.modalError=error?.message||'UNAVAILABLE';
 }finally{s.busy=false;if(s.root.querySelector('.rt-shell'))draw(s)}
}
function postChat(s){
 const msg=s.chatDraft.trim();if(!msg||s.busy)return;
 act(s,'chat',{text:msg,channel:s.chatChannel==='evil'?'evil':'public'},()=>{if(s.chatDraft.trim()===msg)s.chatDraft='';});
}
async function copy(s,text,label){
 try{await navigator.clipboard.writeText(text);s.ctx.toast(s.t(label))}
 catch{s.copyText=text;s.modal='link';draw(s)}
}
async function handle(s,k){
 const {v,t}=s;
 s.modalError=null;
 const me=v.players.find(p=>p.id===v.me);
 switch(k){
 case 'ready':return act(s,'ready',{ready:!me.ready});
 case 'start':return act(s,'start');
 case 'settings':s.form={...botDefaults,...structuredClone(v.settings)};s.settingsTab='ruleSettings';s.modal='settings';break;
 case 'fillBots':return act(s,'settings',{settings:{botCount:v.settings.capacity-v.players.filter(p=>!p.isBot).length}});
 case 'applyAllAI':return act(s,'botProfile',{target:'*',difficulty:s.form.botDifficulty,personality:s.form.botPersonality},()=>s.ctx.toast(t('saved')));
 case 'saveBot':return act(s,'botProfile',{target:s.profileId,...s.profile},()=>{s.modal=null;s.ctx.toast(t('saved'))});
 case 'dictate':if(!allowDictation(s))return;s.dictReview=null;s.modal='dictation';break;
 case 'startDictation':s.speechError=null;if(allowDictation(s))s.speech.start();return;
 case 'finishDictation':return s.speech.finish();
 case 'postDictation':{
   const review=s.dictReview;
   if(!review?.text.trim()||!allowDictation(s)||v.phaseId!==review.phaseId||v.voice.epoch!==review.epoch)return;
   return act(s,'chat',{text:review.text.trim(),dictated:true,phaseId:review.phaseId,epoch:review.epoch},()=>{s.dictReview=null;s.modal=null;});
 }
 case 'saveSettings':return act(s,'settings',{settings:s.form},()=>{s.modal=null;s.ctx.toast(t('saved'))});
 case 'prefs':s.modal='prefs';break;
 case 'rules':return s.ctx.rules();
 case 'language':return window.dispatchEvent(new CustomEvent('avalon:language',{detail:s.ctx.lang==='en'?'zh':'en'}));
 case 'showCard':s.modal='role';break;
 case 'close':closeLocalDialog(s);break;
 case 'toggleClues':s.cluesHidden=!s.cluesHidden;write(localNoteKey(v)+'.hideClues',s.cluesHidden);break;
 case 'arrangeSeats':s.seatTarget=v.me;s.seatNumber=v.players.find(p=>p.id===v.me)?.seat||1;s.modal='arrangeSeats';break;
 case 'moveSeat':return act(s,'moveSeat',{target:s.seatTarget,seat:s.seatNumber},()=>{s.modal=null});
 case 'shuffleSeats':return act(s,'shuffleSeats');
 case 'endVoiceTurn':case 'skipVoiceTurn':return act(s,'endVoiceTurn',{epoch:v.voice?.epoch});
 case 'finishDiscussion':return act(s,'finishDiscussion');
 case 'initialTeam':case 'finalTeam':return act(s,k,{quest:v.quest,team:[...v.team]});
 case 'viewReveal':if(!v.reveal)return;s.activeResult={kind:v.reveal.kind,live:true,phaseId:v.phaseId};s.modal='roundReveal';break;
 case 'confirm':return act(s,'confirm',{},()=>{s.modal=null});
 case 'leave':s.modal='leave';break;
 case 'doLeave':s.modal=null;draw(s);return s.ctx.leave();
 case 'doKick':return act(s,'kick',{target:s.target},()=>{s.modal=null;s.target=''});
 case 'copyCode':return copy(s,v.code,'copiedCode');
 case 'invite':{
   const u=new URL(window.location.href);u.search='';u.hash='';u.searchParams.set('room',v.code);
   return copy(s,u.href,'copied');
 }
 case 'fullscreen':try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{s.ctx.toast(t('unsupported'))}break;
 case 'propose':return act(s,'propose',{quest:v.quest,team:v.team});
 case 'approve':case 'reject':return act(s,'vote',{approve:k==='approve'});
 case 'playSuccess':case 'playFail':return act(s,'mission',{success:k==='playSuccess'});
 case 'inspect':return act(s,'inspect',{target:s.target},()=>{s.target='';s.modal='role'});
 case 'strike':if(!s.target)return;s.modal='strike';break;
 case 'doStrike':return act(s,'assassinate',{target:s.target},()=>{s.modal=null;s.target=''});
 case 'return':case 'rematch':return act(s,'rematch',{},()=>{s.modal=null;s.tab='overview'});
 default:return;
 }
 draw(s);
}
export function renderRoom(root,view,context){
 if(!root||!view?.players||!view.private)return;
 let s=states.get(root);if(!s)s=setup(root);
 const old=s.v, prevLang=s.lastLang, prevOffline=s.lastOffline;
 const changedPhase=!old||old.phaseId!==view.phaseId;
 const reset=!old||old.code!==view.code||old.me!==view.me||old.gameId!==view.gameId;
 if(reset){
   s.cluesHidden=read(localNoteKey(view)+'.hideClues',false);
   s.dictReview=null;s.speechError=null;
   s.modal=null;s.tab='overview';s.target='';s.chatDraft='';s.chatByAudience={};s.chatChannel=view.phase==='assassinate'&&view.private.faction==='evil'?'evil':'public';s.records.clear();s.closedRecords.clear();s.scrollMem={};s.drawer=false;s.notes=read(localNoteKey(view),{});s.stamp='';
 }else if(old.phaseId!==view.phaseId){
   s.target='';if(s.prefs.sound)sound();
   if(old.phase==='assassinate'||view.phase==='assassinate'){
     s.chatByAudience={};s.chatDraft='';s.chatChannel=view.phase==='assassinate'&&view.private.faction==='evil'?'evil':'public';
   }
   if(['strike','kick','settings','botProfile'].includes(s.modal)||view.phase==='ended')s.modal=null;
 }
 if(changedPhase||reset){
   if(s.modal==='roundReveal'&&s.activeResult?.live)s.modal=null;
   if(view.flowVersion===2&&view.phase==='reveal'&&!view.players.find(p=>p.id===view.me)?.confirmed)s.modal='role';
   if(view.reveal&&['voteReveal','missionReveal'].includes(view.phase)){
     s.activeResult={kind:view.reveal.kind,live:true,phaseId:view.phaseId};s.resultOpenedAt=Date.now();s.modal='roundReveal';
   }
 }
 s.v=view;s.ctx=context;s.lastLang=context.lang;s.lastOffline=context.offline;if(!context.offline)s.lastFresh=Date.now();s.t=(key,params)=>roomText(context.lang,key,params);
 if(s.modal==='dictation'&&(!allowDictation(s)||old?.voice?.epoch!==view.voice?.epoch)){
   closeLocalDialog(s);s.ctx.toast(s.t('dictStopped'));
 }
 s.speech.update();
 const stamp=JSON.stringify(view);
 if(stamp!==s.stamp||prevLang!==context.lang||prevOffline!==context.offline||!root.querySelector('.rt-shell')){s.stamp=stamp;draw(s)}
 if(!s.timer)s.timer=setInterval(()=>{
   if(!s.root.isConnected||!s.root.querySelector('.rt-shell')){clearInterval(s.timer);s.timer=null;return}countdown(s);
 },1000);
}

export function clearRoomMedia(root){
 const s=root&&states.get(root);
 if(!s)return;
 s.speech.destroy();s.events.abort();
 s.v=null;s.dictReview=null;s.speechError=null;s.modal=null;
 clearInterval(s.timer);s.timer=null;
 states.delete(root);
}
