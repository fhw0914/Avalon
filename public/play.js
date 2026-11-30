import {appearance,changeAppearance} from './appearance.js';
import {mountAppearance} from './appearance-settings.js';
import {roomToolbar,roomToolTitle,moreTools,roomSettingsTabs,roomInfo} from './room-tools.js';
import {personalSettings,mountPersonalSettings,updatePersonalAudio} from './personal-settings.js';
import {helpPanel} from './room-help.js';
import {isOnlineHost,canManagePlayer,playerMenu,removalConfirmation,managementSettings,roomNotices,downloadMatch} from './room-management.js';
import {icon,esc,count,btn,tag,option,playerName,avatar,person} from './room-format.js';
import {numberedTable, privateClues, secretKnowledge, roundResult, resultRecord, seatReadback, leaderCanDraft} from './round-panels.js';
import {renderRecordPanel, recordLauncher, collapsedRail, clampWidth} from './match-records.js';
import {seatingModal, seatingAction, selectLobbySeat, resetBotDestination, pickBotDestination, refreshSeatTimer, seatingUpdate} from './seating.js';
import {phaseActions,assassination,victory} from './phase-actions.js';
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
  voiceEnabled:true, voiceMode:'sequential', voiceDuringVote:false, voiceTurnSeconds:0, revealSeconds:8, extraDiscussion:false
};
const marks=['uncertain','trusted','suspicious','maybeMerlin','maybeEvil'];
const states=new WeakMap();
function read(key,fallback) {try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function write(key,value) {try{localStorage.setItem(key,JSON.stringify(value))}catch{/* private browsing */}}
const checked=(v)=>v?' checked':'';
const handoffActions=new Set(['start','initialTeam','finalTeam','propose','endVoiceTurn','assassinate']);
const phaseAction=new Set(['skipAbsentSpeaker','start','confirm','draft','propose','initialTeam','finalTeam','endVoiceTurn','finishDiscussion','vote','mission','inspect','assassinate','rematch','takeSeat','requestSeatSwap','moveSeat','shuffleSeats','respondSeatRequest','cancelSeatRequest','kick','requestHostTransfer','respondHostTransfer','endGame','closeRoom','keepRoom']);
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
  refreshSeatTimer(s);
  const notices=s.root.querySelector('[data-room-notices]');
  if(notices)paintSlot(notices,roomNotices(s));
  for(const el of s.root.querySelectorAll('[data-room-countdown]')){
    const secs=Math.max(0,Math.ceil((Number(el.dataset.roomCountdown)-Date.now())/1000));
    el.textContent=el.hasAttribute('data-speaker-time')||el.classList.contains('v4-clock')?
      Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0'):s.t(secs?'timerLeft':'timerDone',{n:secs});
  }
}
function localNoteKey(v){return ['avalon.notes',v.code,v.gameId||'lobby',v.me].join('.')}
function prettyTime(s,at){return new Intl.DateTimeFormat(s.ctx.lang==='en'?'en-AU':'zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(at))}
function settingsRow(s,key,label,content) {return '<label class="rt-field"><span>'+esc(s.t(label))+'</span><select data-room-input="'+key+'">'+content+'</select></label>'}
function toggle(k,label,value){return '<label class="rt-switch"><span>'+esc(label)+'</span><input type="checkbox" data-room-input="'+esc(k)+'"'+checked(value)+'><i aria-hidden="true"></i></label>'}
function panelTitle(label,i){return '<div class="rt-panel-title">'+icon(i,21)+'<h2>'+esc(label)+'</h2></div>'}
function questTrack(s){
 const {v,t}=s, success=count(v.results,r=>r.success);
 const phase=v.phase==='discussion'&&v.settings.voiceMode!=='free'&&v.discussion?.speakerId?
   t('speakerPhase',{n:v.players.find(p=>p.id===v.discussion.speakerId)?.seat??'—'}):t(v.phase);
 const track=v.questSizes.map((n,index)=>{
   const q=index+1,result=v.results.find(r=>r.quest===q),state=result?(result.success?'success':'fail'):'pending';
   const current=!result&&v.quest===q&&!['ended','assassinate','lobby','reveal'].includes(v.phase);
   const label=t('quest',{n:q})+' · '+t('needN',{n})+' · '+t(state)+(q===4&&v.settings.capacity>=7?' · '+t('twoFail'):'');
   return '<span class="v4-quest '+(current?'current ': '')+state+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+(result?icon(result.success?'check':'cross',13):roman[index])+'</span>';
 }).join('');
 return '<div class="v4-progress"><strong data-current-phase>'+esc(phase)+'</strong><div class="v4-quest-track" aria-label="'+esc(t('quests'))+'">'+track+'</div><span class="v4-score" aria-label="'+esc(t('score',{g:success,e:v.results.length-success}))+'">'+icon('flag',14)+success+' – '+(v.results.length-success)+'</span></div>';
}
function roomHeading(s){
 const {v,t}=s,local=s.ctx.local||s.ctx.session?.local;
 const mode=v.settings.voiceMode==='free'?'free':'sequential';
 return '<div class="rt-heading-mode"><div class="v4-room-id">'+icon('shield',23)+'<div><small>'+esc(t(local?'practiceLocal':'room'))+'</small>'+
   (local?'<strong>Avalon</strong>':'<button data-room-action="copyCode" class="rt-code" title="'+esc(t('copyCode'))+'">'+esc(v.code)+icon('copy',13)+'</button>')+'</div></div>'+
   '<span class="rt-mode-tag" data-discussion-mode="'+mode+'" title="'+esc(t('voiceMode')+' · '+t(mode))+'">'+icon(mode==='free'?'users':'clock',14)+esc(t(mode==='free'?'openModeShort':'turnModeShort'))+'</span></div>';
}
function botBadge(s,p){
 if(!p.isBot&&!p.botControlled)return '';
 const label=s.t(p.botControlled?'botControlled':'bot');
 return '<span class="rt-bot-badge'+(p.botControlled?' managed':'')+'">'+esc(label)+'</span>';
}
function privateRole(s){
 const {v,t}=s,p=v.private,role=p.role;
 if(!role)return '';
 return '<div class="v4-private-owner">'+icon('lock',13)+esc(playerName(s,v.me))+'</div><div class="rt-character '+esc(p.faction)+'"><div class="rt-character-art"><span class="rt-card-seal">'+icon(p.faction==='good'?'sun':'sword',64)+'</span><img src="./art/role-'+encodeURIComponent(role)+'.webp" alt="" data-role-art></div><div class="rt-role-content">'+tag(t(p.faction),p.faction)+'<h3>'+esc(t(role))+'</h3><p>'+esc(t(role+'Desc'))+'</p></div></div>'
   +secretKnowledge(s)+(p.inspections?.length?'<div class="rt-knowledge"><h4>'+esc(t('ladyFindings'))+'</h4>'+p.inspections.map(x=>'<p>'+esc(t('inspected',{name:playerName(s,x.target),faction:t(x.faction)}))+'</p>').join('')+'</div>':'');
}
function lineup(s){
 const {v,t}=s, listing=roles.filter(role=>v.deck.includes(role));
 return '<section class="rt-panel rt-lineup">'+panelTitle(t('lineup'),'shield')+'<span class="rt-preset-summary">'+esc(t(v.settings.preset))+'</span><div class="rt-lineup-grid">'+listing.map(role=>{
 const good=['merlin','percival','loyal'].includes(role), num=count(v.deck,r=>r===role);
 return '<span class="rt-role-label '+(good?'good':'evil')+'">'+icon(good?'shield':'sword',16)+esc(t(role))+(num>1?' ×'+num:'')+'</span>'}).join('')+'</div><div class="rt-small-settings"><span>'+esc(t('ladyToggle'))+' · '+esc(t(v.settings.lady?'on':'off'))+'</span><span>'+esc(t('targeting'))+' · '+esc(t(v.settings.targeting?'on':'off'))+'</span></div></section>';
}
function eventText(s,m){
 const {t}=s,d=m.data||{};
 const personId=d.playerId||d.leaderId||d.from;
 const who=d.seat&&d.name?t('seatAndName',{n:d.seat,name:d.name}):personId?playerName(s,personId):d.name||'—';
 return t(m.event==='rematch'?'tableReset':m.event,{name:who,q:d.quest,f:d.failCount,target:playerName(s,d.target),winner:t(d.winner==='good'?'goodWin':'evilWin')});
}
function chatRecords(s){
 const {v,t}=s;
 const channel=v.conversation?.channel??'public', allowed=v.conversation?.canPost??true;
 const disabled=allowed?'':' disabled';
 let content='';
   content='<div class="rt-chat-list" data-room-scroll="chat" role="log" aria-label="'+esc(t('chat'))+'">'+(v.chat.length?v.chat.map(m=>{
     if(m.event)return '<div class="rt-sys-line">'+icon('flag',13)+'<span>'+esc(eventText(s,m))+'</span></div>';
     const author=v.players.find(p=>p.id===m.playerId);
     const oldName=author?.name||v.chat.findLast(e=>e.data?.playerId===m.playerId&&e.data.name)?.data.name;
     const byline=m.seat&&oldName?t('seatAndName',{n:m.seat,name:oldName}):playerName(s,m.playerId);
     const label=m.botSpeech?botBadge(s,author?.isBot?author:{botControlled:true}):'';
     const channel=m.channel==='evil'?tag(t('evilChannel'),'evil'):'';
     return '<div class="rt-chat-line"><header><strong>'+esc(byline)+label+channel+'</strong><time>'+esc(prettyTime(s,m.at))+'</time></header><p>'+esc(m.bilingual?.[s.ctx.lang]??m.text)+'</p></div>';
   }).join(''):'<p class="rt-muted">'+esc(t('noMessages'))+'</p>')+'</div><form class="rt-chat-compose" data-room-form="chat"><input type="text" autocomplete="off" maxlength="500" data-room-input="chat" aria-label="'+esc(t('chat'))+'" placeholder="'+esc(t(allowed?(channel==='evil'?'privateChannel':'say'):'chatPaused'))+'" value="'+esc(s.chatDraft)+'"'+disabled+'><button class="rt-btn rt-primary" type="submit" data-room-action="send"'+disabled+'>'+icon('send',17)+esc(t('send'))+'</button></form>';
   if(channel==='evil')content='<p class="v4-private-owner">'+icon('lock',14)+esc(t('evilChannel'))+'</p>'+content;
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
 const tabs=roomSettingsTabs(s);
 if(!tabs.includes(s.settingsTab))s.settingsTab='roomInfo';
 const nav=tabs.length===1?'':'<nav class="rt-setting-tabs" aria-label="'+esc(t('options'))+'">'+tabs.map(k=>'<button type="button" data-settings-tab="'+k+'" aria-pressed="'+(k===s.settingsTab)+'">'+esc(t(k))+'</button>').join('')+'</nav>';
 if(s.settingsTab==='roomInfo')return nav+roomInfo(s);
 if(s.settingsTab==='management')return nav+managementSettings(s);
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
   const presets=[0,30,60,90,120], seconds=Number(f.voiceTurnSeconds);
   const custom=s.customTurn||!presets.includes(seconds);
   body=selectKeys(s,'voiceMode','voiceMode',['sequential','free'],f.voiceMode)+
     '<p class="rt-help">'+esc(t(f.voiceMode==='free'?'openModeHint':'turnModeHint'))+'</p>'+
     (f.voiceMode==='free'?'':settingsRow(s,'turnPreset','voiceTurnSeconds',presets.map(n=>option(n,n?t('sec',{n}):t('unlimited'),!custom&&seconds===n)).join('')+option('custom',t('customTime'),custom))+
       (custom?numberField(s,'voiceTurnSeconds','customSeconds',seconds,5,300):'')+'<p class="rt-help">'+esc(t('automaticHandoff'))+'</p>')+
     (local?'':toggle('voiceEnabled',t('voiceEnabled'),f.voiceEnabled));

 }else{
   body=settingsRow(s,'capacity','capacity',[5,6,7,8,9,10].filter(n=>n>=humans).map(n=>option(n,t('people',{n}),n===f.capacity)).join(''))
     +selectKeys(s,'preset','preset',['basic','recommended','custom'],f.preset)
     +(f.preset==='custom'?'<fieldset class="rt-custom"><legend>'+esc(t('optional'))+'</legend>'+special.map(k=>toggle('role-'+k,t(k),f.customRoles.includes(k))).join('')+'</fieldset>':'')
     +toggle('lady',t('ladyToggle'),f.lady)+toggle('targeting',t('targeting'),f.targeting)
     +(v.flowVersion===1?['speechSeconds','voteSeconds']:['voteSeconds']).map(k=>settingsRow(s,k,k==='speechSeconds'?'speech':'voting',[...new Set([0,30,60,90,120,180,f[k]])].sort((a,b)=>a-b).map(n=>option(n,n?t('sec',{n}):t('off'),n===f[k])).join(''))).join('')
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
 case 'roster':return [t(v.revealed?'identities':'roster'),(v.phase==='lobby'?lineup(s):'')+remaining(s)];
 case 'moreTools':return [t('moreTools'),moreTools(s)];
 case 'help':return [t('helpRules'),helpPanel(s)];
 case 'showdown':return [t('finalAct'),assassination(s)];
 case 'victory':return [t('ended'),victory(s)+remaining(s)+'<div class="rt-actions">'+btn('downloadRecord',t('downloadRecord'),'book')+btn('close',t('backTable'),'shield')+btn('rematch',t('rematch'),'swords','primary')+'</div>'];
 case 'managePlayer':return playerMenu(s);
 case 'confirmEndGame':case 'confirmCloseRoom':{
   if(!isOnlineHost(s))return null;
   const closing=s.modal==='confirmCloseRoom',key=closing?'closeRoom':'endGame';
   return [t(key),'<p>'+esc(t(s.modal))+'</p><div class="rt-actions">'+btn(closing?'doCloseRoom':'doEndGame',t(key),closing?'leave':'flag','danger')+btn('close',t('cancel'))+'</div>'];
 }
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
 case 'askSeatSwap':case 'arrangeSeats':case 'shuffleConfirm':return seatingModal(s);
 case 'settings':return [roomToolTitle(s,'settings','options'),settingsPanel(s)];
 case 'botProfile':return [t('aiProfileFor',{name:playerName(s,s.profileId)}),
   selectKeys(s,'difficulty','difficulty',botDifficulties,s.profile.difficulty)
   +selectKeys(s,'personality','personality',botPersonalities,s.profile.personality)
   +btn('saveBot',t('applyProfile'),'check','primary')];
 case 'dictation':return [t('dictTitle'),dictationPanel(s)+(s.speechError?'<p class="rt-form-error" role="alert">'+esc(t(s.speechError))+'</p>':'')];
 case 'prefs':return [t('personalAudio'),personalSettings(s)];
 case 'leave':return [t('leaveConfirm'),(v.phase==='lobby'||v.phase==='ended'?'':'<p>'+esc(t('leaveActive'))+'</p>')+'<div class="rt-actions">'+btn('doLeave',t('leave'),'leave','danger')+btn('close',t('cancel'))+'</div>'];
 case 'kick':if(isOnlineHost(s))return removalConfirmation(s);return [t('remove'),'<p>'+esc(t('removeConfirm',{name:playerName(s,s.target)}))+'</p><div class="rt-actions">'+btn('doKick',t('remove'),'cross','danger')+btn('close',t('cancel'))+'</div>'];
 case 'strike':return [t('strike'),'<p>'+esc(t('strikeConfirm',{name:playerName(s,s.target)}))+'</p><div class="rt-actions">'+btn('doStrike',t('strike'),'sword','danger')+btn('close',t('cancel'))+'</div>'];
 case 'link':return [t('manualCopy'),'<input type="text" readonly data-room-input="copylink" value="'+esc(s.copyText)+'">'];
 default:return null;
 }
}
function renderOverlay(s) {
 const m=modalContent(s);
 if(!m)return '';
 const result=s.modal==='roundReveal'&&s.activeResult;
 const menu=['settings','prefs','help','moreTools'].includes(s.modal);
 const back=s.menuPath?.length?'<button type="button" class="rt-icon-btn v7-back" data-room-action="backMenu" title="'+esc(s.t('menuBack'))+'" aria-label="'+esc(s.t('menuBack'))+'">'+icon('back',17)+'</button>':'';
 const language=menu?'':'<button type="button" class="rt-dialog-language" data-room-action="language">'+(s.ctx.lang==='en'?'中文':'English')+'</button>';
 const animation=result&&result.live&&document.documentElement.dataset.motion!=='off'&&Date.now()-s.resultOpenedAt<680;
 return '<dialog class="rt-dialog '+(result?'rt-result-dialog ':'')+(animation?'rt-flip-in':'')+'" data-room-dialog data-modal="'+esc(s.modal)+'"'
   +(result?' data-result-kind="'+esc(result.kind)+'"':'')+' aria-labelledby="rt-modal-title"><header>'+back+'<h2 id="rt-modal-title" tabindex="-1">'+esc(m[0])+'</h2>'+language+'<button type="button" class="rt-icon-btn" data-room-action="close" aria-label="'+esc(s.t('close'))+'">'+icon('cross',19)+'</button></header><div class="rt-dialog-body" data-room-scroll="modal">'+m[1]+(s.modalError?'<p class="rt-form-error" role="alert">'+esc(translate(s.modalError,s.ctx.lang))+'</p>':'')+'</div></dialog>';
}
function remaining(s){
 const {v,t}=s;
 const row=p=>{
   const host=v.hostId===v.me;
   const sub=p.isBot?t('botNameplate',{d:t(p.difficulty),p:t(p.personality)}):t('sit',{n:p.seat})+(p.id===v.hostId?' · '+t('host'):'')+' · '+t(p.online?'online':'offline');
   let tools=v.phase==='lobby'?tag(t(p.ready?'ready':'notReady'),p.ready?'good':''):'';
   if(v.phase==='ended'){
     tools=v.revealed?.[p.id]?tag(t(v.revealed[p.id]),['merlin','loyal','percival'].includes(v.revealed[p.id])?'good':'evil'):'';
   }else if(host&&p.id!==v.me && (v.phase==='lobby' || canManagePlayer(s,p))){
     tools=(p.isBot && v.phase==='lobby'?'<button class="rt-icon-btn" type="button" data-edit-bot="'+esc(p.id)+'" aria-label="'+esc(t('aiProfileFor',{name:p.name}))+'">'+icon('gear',16)+'</button>':'')
       +'<button class="rt-icon-btn" data-kick="'+esc(p.id)+'" type="button" aria-label="'+esc(t('remove')+' · '+p.name)+'">'+icon('cross',15)+'</button>';
   }
   return '<li><div>'+avatar(s,p)+'<span><b>'+esc(playerName(s,p.id))+botBadge(s,p)+'</b><small>'+esc(sub)+'</small></span></div><div>'+tools+'</div></li>';
 };
 return '<section class="rt-panel rt-roster">'+panelTitle(t(v.revealed?'identities':'roster'),v.phase==='ended'?'eye':'users')+'<ul>'+v.players.map(row).join('')+'</ul></section>';
}
const snapshots=new WeakMap();
function paintSlot(node,markup) {
 if(snapshots.get(node)===markup)return;
 node.innerHTML=markup;
 snapshots.set(node,markup);
}
// Keep the native dialog in the top layer while its content updates. Reopening
// it on a language or room change would cover a handbook or audio dialog above it.
function paintOverlay(node,markup,modal){
 if(snapshots.get(node)===markup)return;
 const current=node.firstElementChild;
 if(current?.open && current.dataset.modal===modal && markup){
   const template=document.createElement('template');
   template.innerHTML=markup;
   const next=template.content.firstElementChild;
   current.className=next.className;
   current.replaceChildren(...next.childNodes);
   snapshots.set(node,markup);
 }else paintSlot(node,markup);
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
 s.root.innerHTML='<div class="rt-shell v4-workspace"><header class="v4-top"><div data-shell-heading></div><div data-shell-track></div><nav class="v4-tools" data-shell-tools></nav><aside data-room-notices aria-live="polite" aria-atomic="true"></aside></header><div class="rt-layout rr-layout"><div class="rt-main rr-main"></div><div class="rr-split" data-records-resize role="separator" tabindex="0" aria-orientation="vertical" aria-valuemin="26" aria-valuemax="46" aria-controls="records-panel"><i></i></div><aside class="rr-aside"><div data-ledger-rail></div><div data-ledger-host></div></aside></div><footer class="v4-dock"><div class="v4-media"><div class="rt-voice-slot" data-room-voice></div><div class="rt-speech-slot" data-room-speech></div><div data-ledger-launch></div></div><div class="v4-action-slot" data-action-slot></div></footer><button type="button" class="rr-backdrop" data-records-close tabindex="-1" aria-hidden="true"></button><div data-shell-overlay></div></div>';
}
function fitLedger(s) {
 if(!s.root.isConnected||s.narrow||s.collapsed)return;
 const aside=s.root.querySelector('.rr-aside');
 if(!aside)return;
 const height=s.root.querySelector('.rr-layout')?.clientHeight;
 if(height>0)aside.style.setProperty('--rr-height',height+'px');
}
function draw(s){
 const {root,v,t}=s;
 if(!v||!v.players.some(x=>x.id===v.me))return;
 const active=document.activeElement,hadFocus=active&&root.contains(active);
 let focusKey='',focusVal='',selStart=null,selEnd=null;
 if(hadFocus){
   for(const k of ['data-open-theme-panel','data-theme-choice','data-appearance-setting','data-appearance-reset','data-personal-language','data-personal-voice','data-personal-ai','data-personal-mic-device','data-personal-speaker-device','data-personal-volume','data-records-tab','data-record-summary','data-ledger-link','data-records-resize','data-records-collapse','data-records-open','data-records-close','data-records-notes','data-known-player','data-private-seat','data-lobby-seat','data-public-seat','data-plaque-player','data-draft-seat','data-open-vote','data-open-mission','data-room-input','data-unban','data-note-id','data-seat-id','data-room-action','data-kick','data-edit-bot','data-settings-tab']){
     if(active.hasAttribute(k)){focusKey=k;focusVal=active.getAttribute(k);break;}
   }
   if(active.tagName==='INPUT'||active.tagName==='TEXTAREA'){selStart=active.selectionStart;selEnd=active.selectionEnd;}
 }
 const scroll=s.scrollMem;root.querySelectorAll('[data-room-scroll]').forEach(el=>{
   if(!el.getClientRects().length)return;
   scroll[el.dataset.roomScroll]={y:el.scrollTop,atEnd:el.scrollHeight-el.clientHeight-el.scrollTop<8};
 });
 if(!s.modal && s.menuOpener)closeLocalDialog(s);
 const ended=v.phase==='ended',lobby=v.phase==='lobby',local=!!(s.ctx.local||s.ctx.session?.local);
 layoutShell(s);
 const shell=root.querySelector('.rt-shell');
 shell.className='rt-shell v4-workspace'+(document.documentElement.dataset.motion==='off'?' rt-no-motion':'')+(s.drawer?' rr-drawer-open':'')+(s.collapsed?' rr-folded':'');
 shell.lang=s.ctx.lang==='en'?'en':'zh-CN';
 shell.dataset.roomPhase=v.phase;
 if(v.phase==='missionReveal'&&v.reveal?.kind==='mission')shell.dataset.questResult=v.reveal.success?'success':'failure';else delete shell.dataset.questResult;
 if(ended&&v.winner)shell.dataset.winningSide=v.winner;else delete shell.dataset.winningSide;
 shell.style.setProperty('--records-w',s.width+'%');
 const split=shell.querySelector('[data-records-resize]');
 split.setAttribute('aria-valuenow',String(Math.round(s.width)));
 split.setAttribute('aria-label',recordsText(s.ctx.lang,'resize'));
 paintSlot(shell.querySelector('[data-shell-heading]'),roomHeading(s));
 paintSlot(shell.querySelector('[data-shell-track]'),questTrack(s));
 paintSlot(shell.querySelector('[data-shell-tools]'),roomToolbar(s));
 paintSlot(shell.querySelector('.rr-main'),(!lobby&&!ended?privateClues(s):'')+numberedTable(s));
 paintSlot(shell.querySelector('[data-action-slot]'),phaseActions(s));
 paintLedger(s,shell.querySelector('[data-ledger-host]'));
 paintSlot(shell.querySelector('[data-ledger-rail]'),collapsedRail(s));
 paintSlot(shell.querySelector('[data-ledger-launch]'),recordLauncher(s));
 const overlay=shell.querySelector('[data-shell-overlay]');
 paintOverlay(overlay,renderOverlay(s),s.modal);
 if(!local)s.ctx.mountVoice?.(root.querySelector('[data-room-voice]'), v, s.ctx);
 mountSpeechControls(root.querySelector('[data-room-speech]'),s.speech,v,s.ctx.lang);
 mountPersonalSettings(s);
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
 if(s.menuFocus){
   const scope=s.modal?root.querySelector('[data-room-dialog]'):root.querySelector('[data-shell-tools]');
   const button=scope?.querySelector('[data-room-action="'+CSS.escape(s.menuFocus)+'"]');
   (button || scope?.querySelector('h2,.v4-tool'))?.focus({preventScroll:true});
   s.menuFocus=null;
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
function enterMenu(s,modal,action=modal){
 if(!s.modal){
   s.menuPath=[];
   s.menuOpener=action;
 }else if(s.menuOpener && s.modal!==modal){
   s.menuPath.push({modal:s.modal,action});
 }
 s.modal=modal;
 s.menuFocus='heading';
}
function backMenu(s){
 const entry=s.menuPath?.pop();
 if(!entry){closeLocalDialog(s);return;}
 s.modal=entry.modal;s.modalError=null;s.menuFocus=entry.action;
}
function closeLocalDialog(s){
 if(s.menuOpener)s.menuFocus=s.narrow?'moreTools':s.menuOpener==='moreTools' ? (s.menuPath?.[1]?.modal || s.modal) : s.menuOpener;
 s.menuPath=[];s.menuOpener=null;
 if(s.modal==='dictation'){s.speech.stopInput(false);s.dictReview=null;s.speechError=null}
 s.modal=null;s.modalError=null;
}
function setup(root){
 const s={root,v:null,ctx:null,t:null,stamp:'',tab:'overview',modal:null,form:null,target:'',busy:false,chatDraft:'',notes:{},records:new Set(),closedRecords:new Set(),scrollMem:{},width:clampWidth(read('avalon.records.width',33.33)),collapsed:!!read('avalon.records.collapsed',false),drawer:false,prefs:{sound:read('avalon.play.preferences',{})?.sound===true,motion:appearance().motion!=='off'}};
 states.set(root,s);
 s.dictReview=null;s.settingsTab='roomInfo';s.menuPath=[];
 const events=new AbortController();s.events=events;
 window.addEventListener('avalon:appearance',()=>{
   s.prefs.motion=appearance().motion!=='off';
   root.querySelector('.rt-shell')?.classList.toggle('rt-no-motion',document.documentElement.dataset.motion==='off');
   const toggle=root.querySelector('[data-room-input="motion"]');
   if(toggle)toggle.checked=s.prefs.motion;
   mountAppearance(root.querySelector('[data-personal-group="appearance"]'),s.ctx?.lang||'zh');
 },{signal:events.signal});
 const media=window.matchMedia('(max-width:760px)');s.narrow=media.matches;
 media.addEventListener('change',e=>{s.narrow=e.matches;s.drawer=false;
   if(!s.narrow && s.modal==='moreTools')closeLocalDialog(s);
   else if(!s.narrow && s.menuPath[0]?.modal==='moreTools'){s.menuPath.shift();s.menuOpener=s.menuPath[0]?.modal||s.modal;}
   draw(s)},{signal:events.signal});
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
     if(s.speech&&s.v&&s.root.isConnected){
       mountSpeechControls(s.root.querySelector('[data-room-speech]'),s.speech,s.v,s.ctx.lang);
       updatePersonalAudio(s);
     }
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
   if(key==='target'){s.target=el.value;draw(s);return}
   if(key==='seatTarget'){resetBotDestination(s,el.value);draw(s);return}
   if(key==='seatNumber'){pickBotDestination(s,Number(el.value));draw(s);return}
   if(key==='quest'){act(s,'draft',{quest:Number(el.value),team:[]});return}
   if(s.modal==='prefs'&&['sound','motion'].includes(key)){
     if(key==='motion'){changeAppearance('motion',el.checked?'subtle':'off');return;}
     s.prefs.sound=el.checked;write('avalon.play.preferences',s.prefs);if(el.checked)sound();draw(s);return;
   }
   if(s.modal==='settings'&&key){
     if(key==='turnPreset'){
       s.customTurn=el.value==='custom';
       s.form.voiceTurnSeconds=s.customTurn?(s.form.voiceTurnSeconds||60):Number(el.value);
       draw(s);return;
     }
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
   const lobbySeat=e.target.closest('[data-lobby-seat],[data-lobby-plaque]');
   if(lobbySeat){selectLobbySeat(s,lobbySeat,act,draw);return;}
   const privateSeat=e.target.closest('[data-private-seat]'),publicSeat=e.target.closest('[data-public-seat]');
   if(privateSeat){
     const id=privateSeat.dataset.privateSeat;
     if(!s.cluesHidden && s.v.private.known.includes(id)){
       s.modal='role';draw(s);
       const row=root.querySelector('[data-known-player="'+CSS.escape(id)+'"]');
       row?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'});
     }return;
   }
   if(publicSeat){
     s.readbackId=publicSeat.dataset.publicSeat;
     if(canManagePlayer(s,s.v.players.find(p=>p.id===s.readbackId))){s.managedId=s.readbackId;s.modal='managePlayer';}
     else s.modal='seatReadback';
     draw(s);return;
   }
   const playerControl=e.target.closest('[data-manage-seat]');
   if(playerControl && canManagePlayer(s,s.v.players.find(p=>p.id===playerControl.dataset.manageSeat))){
     s.managedId=playerControl.dataset.manageSeat;s.modal='managePlayer';draw(s);return;
   }
   const unblock=e.target.closest('[data-unban]');
   if(unblock && isOnlineHost(s)){act(s,'unban',{target:unblock.dataset.unban});return;}
   const hit=e.target.closest('[data-plaque-player],[data-room-action],[data-open-vote],[data-open-mission],[data-settings-tab],[data-seat-id],[data-kick],[data-edit-bot],dialog');
   if(!hit||!root.contains(hit))return;
   if(hit.tagName==='DIALOG'){
     const r=hit.getBoundingClientRect();
     if(e.target===hit&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)){closeLocalDialog(s);draw(s)}
     return;
   }
   if(hit.hasAttribute('data-open-vote')||hit.hasAttribute('data-open-mission')){
     const vote=hit.hasAttribute('data-open-vote');
     s.activeResult={kind:vote?'vote':'mission',index:Number(vote?hit.dataset.openVote:hit.dataset.openMission),live:false};
     s.modal='roundReveal';draw(s);return;
   }
   if(hit.dataset.settingsTab){
     if(roomSettingsTabs(s).includes(hit.dataset.settingsTab)){s.settingsTab=hit.dataset.settingsTab;draw(s);}
     return;
   }
   if(hit.dataset.editBot){
     const p=s.v.players.find(p=>p.id===hit.dataset.editBot&&p.isBot);if(!p)return;
     s.profileId=p.id;s.profile={difficulty:p.difficulty,personality:p.personality};s.modal='botProfile';draw(s);return;
   }
   if(hit.dataset.kick){
     s.target=hit.dataset.kick;s.managedId=s.target;s.banTarget=false;
     s.modal=isOnlineHost(s)?'managePlayer':'kick';draw(s);return;
   }
   if(hit.dataset.seatId||hit.dataset.plaquePlayer){
     const {v,t}=s,id=hit.dataset.seatId||hit.dataset.plaquePlayer;
     if(!leaderCanDraft(v)||s.busy)return;
     const remove=v.team.includes(id),limit=v.questSizes[v.quest-1];
     if(!remove&&v.team.length>=limit){s.ctx.toast(t('teamLimit',{n:limit}));return}
     act(s,'draft',{quest:v.quest,team:remove?v.team.filter(x=>x!==id):[...v.team,id]});
     return;
   }
   const action=hit.dataset.roomAction;
   if(action==='send')return;
   if(!seatingAction(s,action,hit,act,draw))handle(s,action);
 });
 return s;
}
async function act(s,type,data={},onSuccess){
 if(s.busy)return;
 s.modalError=null;
 const {v}=s;
 const givesUpFloor=handoffActions.has(type)&&!(type==='initialTeam'&&v.settings.voiceMode==='free');
 s.busy=true;draw(s);
 try{
   if(phaseAction.has(type))data.phaseId=v.phaseId;
   if(['draft','initialTeam','finalTeam'].includes(type)&&Number.isInteger(v.teamRevision))data.teamRevision=v.teamRevision;
   if(givesUpFloor)window.dispatchEvent(new Event('avalon:voice-handoff'));
   const result=await s.ctx.act(type,data);
   if(result!==false)onSuccess?.();
 }catch(error){
   if(givesUpFloor)window.dispatchEvent(new Event('avalon:voice-handoff-rejected'));
   if(s.modal)s.modalError=error?.message||'UNAVAILABLE';
 }finally{s.busy=false;if(s.root.querySelector('.rt-shell'))draw(s)}
}
function postChat(s){
 const msg=s.chatDraft.trim();if(!msg||s.busy)return;
 if(s.v.conversation&&!s.v.conversation.canPost)return;
 act(s,'chat',{text:msg,channel:s.v.conversation?.channel||'public',phaseId:s.v.phaseId,epoch:s.v.voice?.epoch},()=>{if(s.chatDraft.trim()===msg)s.chatDraft='';});
}
async function copy(s,text,label){
 try{await navigator.clipboard.writeText(text);s.ctx.toast(s.t(label))}
 catch{s.copyText=text;enterMenu(s,'link',label==='copiedCode'?'copyCode':'invite');draw(s)}
}
async function handle(s,k){
 const {v,t}=s;
 s.modalError=null;
 const me=v.players.find(p=>p.id===v.me);
 switch(k){
 case 'ready':return act(s,'ready',{ready:!me.ready});
 case 'start':return act(s,'start');
 case 'viewVictory':s.modal='victory';break;
 case 'viewShowdown':s.modal='showdown';break;
 case 'moreTools':case 'prefs':case 'help':case 'roster':enterMenu(s,k);break;
 case 'backMenu':backMenu(s);break;
 case 'settings':s.customTurn=false;s.form={...botDefaults,...structuredClone(v.settings)};s.settingsTab='roomInfo';enterMenu(s,'settings');break;
 case 'fillBots':return act(s,'fillBots');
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
 case 'saveSettings':
   if(v.me!==v.hostId || v.phase!=='lobby')return;
   return act(s,'settings',{settings:s.form},()=>{closeLocalDialog(s);s.ctx.toast(t('saved'))});
 case 'rules':return s.ctx.rules();
 case 'language':return window.dispatchEvent(new CustomEvent('avalon:language',{detail:s.ctx.lang==='en'?'zh':'en'}));
 case 'showCard':s.modal='role';break;
 case 'close':closeLocalDialog(s);break;
 case 'toggleClues':s.cluesHidden=!s.cluesHidden;write(localNoteKey(v)+'.hideClues',s.cluesHidden);break;
 case 'skipAbsentSpeaker':return act(s,'skipAbsentSpeaker',{epoch:v.voice?.epoch});
 case 'endVoiceTurn':return act(s,'endVoiceTurn',{epoch:v.voice?.epoch});
 case 'finishDiscussion':return act(s,'finishDiscussion');
 case 'initialTeam':case 'finalTeam':return act(s,k,{quest:v.quest,team:[...v.team]});
 case 'viewReveal':if(!v.reveal)return;s.activeResult={kind:v.reveal.kind,live:true,phaseId:v.phaseId};s.modal='roundReveal';break;
 case 'confirm':return act(s,'confirm',{},()=>{s.modal=null});
 case 'leave':enterMenu(s,'leave');break;
 case 'doLeave':s.modal=null;draw(s);return s.ctx.leave();
 case 'manageSwap':{
   const p=v.players.find(p=>p.id===s.managedId);
   if(!canManagePlayer(s,p) || v.phase!=='lobby' || v.private.seatRequest)return;
   if(p.isBot)return act(s,'takeSeat',{seat:p.seat,occupant:p.id},()=>{s.modal=null;});
   s.swapTarget=p.id;s.swapSeat=p.seat;s.modal='askSeatSwap';break;
 }
 case 'offerHost':return act(s,'requestHostTransfer',{target:s.managedId},()=>{s.modal=null;s.ctx.toast(t('offerSent'));});
 case 'acceptHost':case 'declineHost':{
   const offer=v.private.hostTransfer;
   if(!offer || offer.to!==v.me || offer.id!==s.root.querySelector('[data-host-offer]')?.dataset.hostOffer)return;
   return act(s,'respondHostTransfer',{id:offer.id,accept:k==='acceptHost'});
 }
 case 'removePlayer':case 'banPlayer':s.banTarget=k==='banPlayer';s.modal='kick';break;
 case 'doKick':return act(s,'kick',isOnlineHost(s)?{target:s.managedId,ban:!!s.banTarget}:{target:s.target},()=>{s.modal=null;s.target=''});
 case 'promptCloseRoom':enterMenu(s,'confirmCloseRoom',k);break;
 case 'promptEndGame':enterMenu(s,'confirmEndGame',k);break;
 case 'doEndGame':return act(s,'endGame');
 case 'doCloseRoom':return act(s,'closeRoom');
 case 'keepRoom':return act(s,'keepRoom',{},()=>s.ctx.toast(t('roomExtended')));
 case 'downloadRecord':return downloadMatch(v);
 case 'copyCode':return copy(s,v.code,'copiedCode');
 case 'invite':{
   const u=new URL(window.location.href);u.search='';u.hash='';u.searchParams.set('room',v.code);
   if(v.lifecycle?.generation)u.searchParams.set('generation',v.lifecycle.generation);
   return copy(s,u.href,'copied');
 }
 case 'fullscreen':try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{s.ctx.toast(t('unsupported'))}break;
 case 'propose':return act(s,'propose',{quest:v.quest,team:v.team});
 case 'approve':case 'reject':return act(s,'vote',{approve:k==='approve'});
 case 'playSuccess':case 'playFail':return act(s,'mission',{success:k==='playSuccess'});
 case 'inspect':return act(s,'inspect',{target:s.target},()=>{s.target='';s.modal='role'});
 case 'strike':if(!s.target)return;s.modal='strike';break;
 case 'doStrike':return act(s,'assassinate',{target:s.target},()=>{s.target='';if(s.modal==='strike')s.modal=null});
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
   s.modal=null;s.menuOpener=null;s.menuPath=[];s.menuFocus=null;s.tab='overview';s.target='';s.chatDraft='';s.records.clear();s.closedRecords.clear();s.scrollMem={};s.drawer=false;s.notes=read(localNoteKey(view),{});s.stamp='';
 }else if(old.phaseId!==view.phaseId){
   s.target='';if(s.prefs.sound)sound();
   if(old.phase==='assassinate'||view.phase==='assassinate'){
     s.chatByAudience={};s.chatDraft='';s.chatChannel=view.phase==='assassinate'&&view.private.faction==='evil'?'evil':'public';
   }
   if(['strike','managePlayer','confirmCloseRoom','confirmEndGame','kick','settings','botProfile','arrangeSeats','askSeatSwap','shuffleConfirm'].includes(s.modal)||view.phase==='ended')s.modal=null;
 }
 if(changedPhase||reset){
   if(s.modal==='roundReveal'&&s.activeResult?.live)s.modal=null;
   if(view.phase==='assassinate')s.modal='showdown';
   if(view.phase==='ended')s.modal='victory';
   if(view.flowVersion===2&&view.phase==='reveal'&&!view.players.find(p=>p.id===view.me)?.confirmed)s.modal='role';
   if(view.reveal&&['voteReveal','missionReveal'].includes(view.phase)){
     s.activeResult={kind:view.reveal.kind,live:true,phaseId:view.phaseId};s.resultOpenedAt=Date.now();s.modal='roundReveal';
   }
 }
 s.v=view;s.ctx=context;s.lastLang=context.lang;s.lastOffline=context.offline;if(!context.offline)s.lastFresh=Date.now();s.t=(key,params)=>roomText(context.lang,key,params);
 if(['managePlayer','kick'].includes(s.modal) && old?.private.bans && !canManagePlayer(s,view.players.find(p=>p.id===s.managedId)))s.modal=null;
 if(old && old.phaseId!==view.phaseId){s.menuPath=[];s.menuOpener=null;s.menuFocus=null;}
 if(view.hostId!==view.me){
   s.settingsTab='roomInfo';
   if(['confirmCloseRoom','confirmEndGame','botProfile','arrangeSeats','shuffleConfirm'].includes(s.modal))closeLocalDialog(s);
 }
 seatingUpdate(s,old);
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
