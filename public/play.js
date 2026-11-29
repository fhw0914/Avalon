import {roomText} from './play-i18n.js';
import {translate} from './strings.js';
import {canDictate, createRoomSpeech} from './room-speech.js';

const shapes = {
 shield:'<path d="M12 2.5 20 6v6c0 4.7-4.5 7.8-8 9.5C8.5 19.8 4 16.7 4 12V6Z"/>',
 crown:'<path d="m3 7 4.5 3L12 4l4.5 6L21 7l-2 10H5zM6 20h12"/>',
 sword:'<path d="m15 3 6-1-1 6-10 10-4-4ZM4 12l8 8m-5-3-4 4m-2-2 4 4"/>',
 swords:'<path d="m3 2 5 1 12 13-3 3L4 7ZM2 16l6 6m-5-1 4-4m12-15-5 1-3 3m6 4 3-3 1-5m-5 20 6-6m-4 2 3 3M10 14l-4 4"/>',
 book:'<path d="M12 6c-2-2-6-2.5-10-1v14c4-1.5 8-1 10 1 2-2 6-2.5 10-1V5c-4-1.5-8-1-10 1Zm0 0v14"/>',
 user:'<circle cx="12" cy="7" r="3.7"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/>',
 users:'<circle cx="9" cy="8" r="3"/><path d="M2 20a7 7 0 0 1 14 0m1-15a3.5 3.5 0 0 1 0 7m1 3a6 6 0 0 1 4 5"/>',
 send:'<path d="m3 3 18 9-18 9 3-9Zm3 9h14"/>', copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V4H4v12h4"/>',
 link:'<path d="m10 8 2-2a4 4 0 0 1 6 6l-3 3m-1 1-2 2a4 4 0 0 1-6-6l3-3m0 6 6-6"/>',
 gear:'<path d="m9 4 1-2h4l1 2 3 2 2 0 2 4-2 2v2l1 2-2 3-3-1-2 2h-4l-2-2-3 1-2-3 1-3-1-3 2-4h2Z"/><circle cx="12" cy="11" r="3"/>',
 check:'<path d="m4 12 5 5L20 6"/>', cross:'<path d="m5 5 14 14m0-14L5 19"/>',
 eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 chat:'<path d="M3 4h18v13H9l-6 4z"/>', notes:'<path d="M4 3h13v18H4zM7 8h6m-6 4h6m-6 4h4m9-11v13"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>', flag:'<path d="M4 21V4c5-5 10 4 16 0v11c-6 4-11-5-16 0"/>',
 chatHistory:'<path d="M4 8a9 9 0 1 1-1 8M2 3v6h6m4-3v6l4 2"/>',
 cup:'<path d="M6 3h12v6c0 5-4 6-6 6s-6-1-6-6ZM6 5H2v4l5 3m11-7h4v4l-5 3m-5 3v5m-5 1h10"/>',
 leave:'<path d="M12 4H4v16h8m-1-8h11m-4-4 4 4-4 4"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
 water:'<path d="M12 2s-7 7-7 12a7 7 0 0 0 14 0c0-5-7-12-7-12Z"/>',
 full:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2m0-16-2 2M6 18l-2 2"/>',
 star:'<path d="m12 2 2.6 6.6 7.1.5-5.5 4.7 1.8 7-6-3.9-6 3.9 1.8-7-5.5-4.7 7.1-.5Z"/>'
};
const icon=(name,size=18)=>'<svg class="rt-icon" aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">'+(shapes[name]||'')+'</svg>';
const esc=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const roman=['Ⅰ','Ⅱ','Ⅲ','Ⅳ','Ⅴ'];
const special=['percival','morgana','mordred','oberon'];
const roles=['merlin','percival','loyal','assassin','morgana','mordred','oberon','minion'];
const botDifficulties = ['easy', 'normal', 'hard', 'expert'];
const botPersonalities = ['random', 'analytical', 'aggressive', 'cautious', 'sociable', 'unpredictable'];
const botDefaults = {
  botCount: 0, botDifficulty: 'normal', botPersonality: 'random', botSpeed: 'standard',
  botSpeech: 'text', takeover: false, takeoverSeconds: 60,
  voiceEnabled: true, voiceMode: 'free', voiceDuringVote: false, voiceTurnSeconds: 45
};
const marks=['uncertain','trusted','suspicious','maybeMerlin','maybeEvil'];
const states=new WeakMap();
function read(key,fallback) {try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function write(key,value) {try{localStorage.setItem(key,JSON.stringify(value))}catch{/* private browsing */}}
const count=(xs,predicate)=>xs.filter(predicate).length;
const btn=(action,label,i='',kind='secondary',disabled=false)=>'<button type="button" data-room-action="'+esc(action)+'" class="rt-btn rt-'+kind+'"'+(disabled?' disabled':'')+'>'+(i?icon(i):'')+esc(label)+'</button>';
const tag=(text,cls='')=>'<span class="rt-tag '+cls+'">'+esc(text)+'</span>';
const option=(id,name,picked)=>'<option value="'+esc(id)+'"'+(picked?' selected':'')+'>'+esc(name)+'</option>';
const checked=(v)=>v?' checked':'';
const phaseAction=new Set(['start','confirm','draft','propose','vote','mission','inspect','assassinate','rematch']);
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
function playerName(s,id){
 if(!id)return '—';
 const current=s.v.players.find(p=>p.id===id);
 if(current)return current.name;
 return s.v.chat.findLast(m=>m.data?.playerId===id&&m.data.name)?.data.name??'—';
}
function avatar(s,p){
  const initials=Array.from(p.name.trim())[0]||'?';
  return '<span class="rt-avatar rt-tone-'+(p.seat%5)+'" aria-hidden="true">'+esc(initials.toLocaleUpperCase())+'</span>';
}
function person(s,id){
  const p=s.v.players.find(x=>x.id===id);
  return p?'<span class="rt-chip">'+avatar(s,p)+esc(p.name)+'</span>':'';
}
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
 return '<section class="rt-track rt-panel">'+panelTitle(t('quests'),'flag')+'<span class="rt-score">'+esc(t('score',{g:success,e:v.results.length-success}))+'</span><div class="rt-quests">'+v.questSizes.map((n,idx)=>{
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
function table(s){
 const {v,t}=s, n=v.settings.capacity, isLobby=v.phase==='lobby', draft=v.phase==='propose'&&v.leaderId===v.me;
 const footer=isLobby?t('memberCount',{n:v.players.length,total:n}):t('nowLeader',{name:playerName(s,v.leaderId)});
 return '<section class="rt-table-panel rt-panel">'+panelTitle(t('roundTable'),'swords')+'<span class="rt-table-caption">'+esc(footer)+'</span><div class="rt-table" data-seats="'+n+'"><div class="rt-table-disc" aria-hidden="true"><div class="rt-table-filigree"></div><div class="rt-round-seal">'+icon(isLobby?'swords':v.phase==='ended'?'cup':'shield',40)+'</div></div>'+Array.from({length:n},(_,i)=>{
   const p=v.players[i], a=(i/n)*2*Math.PI-Math.PI/2,x=(50+40*Math.cos(a)).toFixed(3),y=(50+38*Math.sin(a)).toFixed(3);
   if(!p)return '<div class="rt-seat empty" style="--x:'+x+'%;--y:'+y+'%"><span class="rt-avatar">'+icon('user',18)+'</span><span>'+esc(t('empty'))+'</span></div>';
   const inTeam=v.team.includes(p.id), own=v.me===p.id, lead=v.leaderId===p.id, host=v.hostId===p.id;
   const label=[t('sit',{n:p.seat}),p.name,own?t('you'):'',host?t('host'):'',lead?t('leader'):'',t(p.online?'online':'offline'),inTeam?t('member'):'',p.isBot?t('aiPlayers'):p.botControlled?t('botControlled'):''].filter(Boolean).join(' · ');
   const status=p.botControlled?'botControlled':!p.online?'offline':isLobby?(p.ready?'ready':'notReady'):v.phase==='vote'&&p.voted?'voted':v.phase==='reveal'&&p.confirmed?'confirmed':inTeam?'member':lead?'leader':own?'you':'';
   const element=draft?'button':'div';
   return '<'+element+(draft?' type="button" aria-pressed="'+inTeam+'" '+(s.busy?'disabled ':''):' ')+'class="rt-seat occupied '+(own?'own ':'')+(inTeam?'in-team ':'')+(lead?'leader ':'')+(!p.online?'away':'')+'" data-seat-id="'+esc(p.id)+'" style="--x:'+x+'%;--y:'+y+'%" title="'+esc(label)+'" aria-label="'+esc(label)+'"><span class="rt-avatar-wrap">'+avatar(s,p)+(lead||(host&&isLobby)?'<i class="rt-crown">'+icon('crown',13)+'</i>':'')+(inTeam?'<i class="rt-member">'+icon('check',11)+'</i>':'')+(v.ladyId===p.id?'<i class="rt-lady">'+icon('water',11)+'</i>':'')+(p.isBot?botBadge(s,p):'')+'</span><strong>'+esc(p.name)+(own?' <small>· '+esc(t('you'))+'</small>':'')+'</strong><small class="rt-seat-state '+(p.ready&&isLobby?'ready':'')+'">'+(status?esc(t(status)):'&nbsp;')+'</small></'+element+'>';
 }).join('')+'</div>'+(isLobby?'':'<div class="rt-track-veto"><span>'+esc(t('rejection'))+'</span><div aria-label="'+v.rejections+'/5">'+Array.from({length:5},(_,i)=>'<i class="'+(i<v.rejections?'filled':'')+'"></i>').join('')+'</div><b>'+v.rejections+'/5</b></div>')+(v.ladyId?'<div class="rt-lady-label">'+icon('water',14)+esc(t('ladyHolder'))+' · '+esc(playerName(s,v.ladyId))+'</div>':'')+'</section>';
}
function teamSummary(s){
 const {v,t}=s;
 return '<div class="rt-team"><div class="rt-mini-label">'+esc(t('publicTeam'))+'</div><div class="rt-chips">'+(v.team.length?v.team.map(id=>person(s,id)).join(''):'<span class="rt-muted">'+esc(t('noTeam'))+'</span>')+'</div></div>';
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
 const {v,t}=s,p=v.private,role=p.role,known=p.known||[], kind=role==='merlin'?'knownEvil':role==='percival'?'candidates':'fellowEvil';
 if(!role)return '';
 return '<div class="rt-character '+esc(p.faction)+'"><div class="rt-character-art"><span class="rt-card-seal">'+icon(p.faction==='good'?'sun':'sword',64)+'</span><img src="./art/role-'+encodeURIComponent(role)+'.webp" alt="" data-role-art></div><div class="rt-role-content">'+tag(t(p.faction),p.faction)+'<h3>'+esc(t(role))+'</h3><p>'+esc(t(role+'Desc'))+'</p></div></div><div class="rt-knowledge"><h4>'+esc(t(known.length?kind:'knowledge'))+'</h4>'+(known.length?'<div class="rt-chips">'+known.map(id=>person(s,id)).join('')+'</div>':'<p>'+esc(t('noneKnown'))+'</p>')+'</div>'+(p.inspections?.length?'<div class="rt-knowledge"><h4>'+esc(t('ladyFindings'))+'</h4>'+p.inspections.map(x=>'<p>'+esc(t('inspected',{name:playerName(s,x.target),faction:t(x.faction)}))+'</p>').join('')+'</div>':'');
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
 }else if(v.phase==='propose'){
   const leader=v.leaderId===v.me;
   if(leader&&v.settings.targeting)body+=settingsRow(s,'quest','chooseQuest',v.eligibleQuests.map(n=>option(n,t('availableQuests',{n,count:v.questSizes[n-1]}),n===q)).join(''));
   body+=text(leader?'chooseSeats':'leaderChoosing',{name:playerName(s,v.leaderId)})+teamSummary(s)+'<div class="rt-status">'+icon('users',16)+esc(need())+'</div>'+(q===4&&v.settings.capacity>=7?tag(t('twoFail')):'')+(leader?btn('propose',t('proposeButton'),'flag','primary',v.team.length!==required):'');
 }else if(v.phase==='vote'){
   body=teamSummary(s)+text('voteHint')+status('voteCount',{n:count(v.players,x=>x.voted),total:v.players.length})+(p.voted?text('voteSaved'):'<div class="rt-actions">'+btn('approve',t('approve'),'check','primary')+btn('reject',t('reject'),'cross')+'</div>');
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
 const stageIcons={reveal:'eye',propose:'crown',vote:'shield',mission:'swords',lady:'water',assassinate:'sword',ended:'cup'};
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
 return '<section class="rt-panel rt-identity">'+panelTitle(t('meCard'),'shield')+'<span class="rt-private">'+icon('lock',14)+esc(t('private'))+'</span>'+btn('showCard',t('showCard'),'eye')+(v.private.inspections?.length?'<div class="rt-inspected">'+icon('water',15)+esc(t('ladyFindings'))+' · '+v.private.inspections.length+'</div>':'')+'</section>';
}
function eventText(s,m){
 const {t}=s,d=m.data||{};
 return t(m.event==='rematch'?'tableReset':m.event,{name:d.name||playerName(s,d.leaderId||d.from),q:d.quest,f:d.failCount,target:playerName(s,d.target),winner:t(d.winner==='good'?'goodWin':'evilWin')});
}
function journals(s){
 const {v,t}=s;
 let content='';
 if(s.tab==='chat'){
   content='<div class="rt-chat-list" data-room-scroll="chat" role="log" aria-label="'+esc(t('chat'))+'">'+(v.chat.length?v.chat.map(m=>{
     if(m.event)return '<div class="rt-sys-line">'+icon('flag',13)+'<span>'+esc(eventText(s,m))+'</span></div>';
     const author=v.players.find(p=>p.id===m.playerId);
     const label=m.botSpeech?botBadge(s,author?.isBot?author:{botControlled:true}):'';
     const channel=m.channel==='evil'?tag(t('evilChannel'),'evil'):'';
     return '<div class="rt-chat-line"><header><strong>'+esc(playerName(s,m.playerId))+label+channel+'</strong><time>'+esc(prettyTime(s,m.at))+'</time></header><p>'+esc(m.bilingual?.[s.ctx.lang]??m.text)+'</p></div>';
   }).join(''):'<p class="rt-muted">'+esc(t('noMessages'))+'</p>')+'</div><form class="rt-chat-compose" data-room-form="chat"><input type="text" autocomplete="off" maxlength="500" data-room-input="chat" aria-label="'+esc(t('chat'))+'" placeholder="'+esc(t('say'))+'" value="'+esc(s.chatDraft)+'"><button class="rt-btn rt-primary" type="submit" data-room-action="send">'+icon('send',17)+esc(t('send'))+'</button></form>';
   if(v.phase==='assassinate'&&v.private.faction==='evil'){
     content=settingsRow(s,'chatChannel','chatAudience',['evil','public'].map(k=>option(k,t(k==='evil'?'privateChannel':'destPublic'),k===s.chatChannel)).join(''))+content;
   }
   if(v.settings.botSpeech==='interactive' && allowDictation(s)){
     content+='<div class="rt-speech-bar">'+(s.speech.supportsDictation?btn('dictate',t('dictate'),'chat'):'<small>'+esc(t('dictUnavailable'))+'</small>')+'</div>';
   }
 }else if(s.tab==='history'){
   content='<div class="rt-journal-scroll" data-room-scroll="journal">'+(v.history.length?[...v.history].reverse().map((h,i)=>{
     const res=h.approved?v.results.find(r=>r.quest===h.quest):null,y=count(Object.values(h.votes),Boolean);
     const key=v.history.length-i-1;
     return '<article class="rt-ballot"><header><strong>'+esc(t('quest',{n:h.quest}))+'</strong>'+tag(t(h.approved?'approved':'rejected'),h.approved?'good':'evil')+'</header><p>'+esc(t('nowLeader',{name:playerName(s,h.leaderId)}))+'</p><p>'+esc(t('team'))+' · '+h.team.map(id=>esc(playerName(s,id))).join(' · ')+'</p><details data-record="'+key+'" '+(s.records.has(String(key))?'open':'')+'><summary>'+esc(t('votesSummary',{y,n:Object.keys(h.votes).length-y}))+'</summary><div class="rt-chips">'+Object.entries(h.votes).map(([id,yes])=>tag(playerName(s,id)+' · '+t(yes?'approve':'reject'),yes?'good':'evil')).join('')+'</div></details>'+(res?'<div class="rt-result '+(res.success?'good':'evil')+'">'+icon(res.success?'check':'cross',16)+'<strong>'+esc(t(res.success?'success':'fail'))+'</strong> · '+esc(t('anonymousCards',{s:res.successCount,f:res.failCount}))+'</div>':'')+'</article>';
   }).join(''):'<div class="rt-empty">'+icon('chatHistory',28)+'<p>'+esc(t('noHistory'))+'</p></div>')+'</div>';
 }else{
   content='<div class="rt-journal-scroll" data-room-scroll="notes"><p class="rt-private">'+icon('lock',14)+esc(t('privateNotes'))+'</p><div class="rt-notes-list">'+v.players.filter(p=>p.id!==v.me).map(p=>'<label>'+person(s,p.id)+'<select data-note-id="'+esc(p.id)+'">'+marks.map(k=>option(k,t(k),(s.notes[p.id]||'uncertain')===k)).join('')+'</select></label>').join('')+'</div><label class="rt-field">'+esc(t('noteMemo'))+'<textarea rows="3" maxlength="3000" data-room-input="memo" placeholder="'+esc(t('notesPlaceholder'))+'">'+esc(s.notes._memo||'')+'</textarea></label></div>';
 }
 return '<section class="rt-panel rt-journal"><div class="rt-tabs" role="tablist">'+['chat','history','notes'].map((tab,i)=>'<button type="button" role="tab" aria-selected="'+(tab===s.tab)+'" class="'+(s.tab===tab?'active':'')+'" data-room-tab="'+tab+'">'+icon(['chat','chatHistory','notes'][i],17)+esc(t(tab))+'</button>').join('')+'</div><div role="tabpanel">'+content+'</div></section>';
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
 const {v,t}=s,f=s.form;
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
     +toggle('takeover',t('takeover'),f.takeover)
     +(f.takeover?numberField(s,'takeoverSeconds','takeoverSeconds',f.takeoverSeconds,15,600)+'<p class="rt-help">'+esc(t('takeoverHint'))+'</p>':'');
 }else if(s.settingsTab==='voiceRoom'){
   body=toggle('voiceEnabled',t('voiceEnabled'),f.voiceEnabled)
     +(f.voiceEnabled?selectKeys(s,'voiceMode','voiceMode',['free','sequential'],f.voiceMode)
       +(f.voiceMode==='sequential'?numberField(s,'voiceTurnSeconds','voiceTurnSeconds',f.voiceTurnSeconds,5,300):'')
       +toggle('voiceDuringVote',t('voiceDuringVote'),f.voiceDuringVote):'');
 }else{
   body=settingsRow(s,'capacity','capacity',[5,6,7,8,9,10].filter(n=>n>=humans).map(n=>option(n,t('people',{n}),n===f.capacity)).join(''))
     +selectKeys(s,'preset','preset',['basic','recommended','custom'],f.preset)
     +(f.preset==='custom'?'<fieldset class="rt-custom"><legend>'+esc(t('optional'))+'</legend>'+special.map(k=>toggle('role-'+k,t(k),f.customRoles.includes(k))).join('')+'</fieldset>':'')
     +toggle('lady',t('ladyToggle'),f.lady)+toggle('targeting',t('targeting'),f.targeting)
     +['speechSeconds','voteSeconds'].map((k,i)=>settingsRow(s,k,['speech','voting'][i],[...new Set([0,30,60,90,120,180,f[k]])].sort((a,b)=>a-b).map(n=>option(n,n?t('sec',{n}):t('off'),n===f[k])).join(''))).join('')
     +'<p class="rt-help">'+esc(t('timerNote'))+'</p>';
 }
 return nav+'<div class="rt-settings-body">'+body+'</div><div class="rt-settings-footer"><small>'+esc(t('changes'))+'</small>'+btn('saveSettings',t('save'),'check','primary')+'</div>';
}
function aiPreferences(s){
 const {v,t}=s;
 if(!v.players.some(p=>p.isBot||p.botControlled)&&!v.settings.takeover)return '';
 const active=v.settings.botSpeech!=='text';
 if(!active||!s.speech.supportsRead){
   return '<div class="rt-media-prefs"><h3>'+esc(t('aiPreferences'))+'</h3><p class="rt-help">'+esc(t(active?'ttsUnavailable':'botTextOnly'))+'</p></div>';
 }
 const botRows=v.players.filter(p=>p.isBot||p.botControlled).map(p=>toggle('readSeat-'+p.id,p.name,!s.mutedBots.includes(p.id))).join('');
 return '<div class="rt-media-prefs"><h3>'+esc(t('aiPreferences'))+'</h3>'+toggle('aiRead',t('aiRead'),s.prefs.aiRead!==false)
   +'<p class="rt-help">'+esc(t('audioHint'))+'</p>'+(s.prefs.aiRead!==false&&botRows?'<fieldset class="rt-custom"><legend>'+esc(t('mutedBots'))+'</legend>'+botRows+'</fieldset>':'')+'</div>';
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
 case 'role':{
   const me=v.players.find(p=>p.id===v.me),need=v.phase==='reveal'&&!me.confirmed;
   return [t('meCard'),privateRole(s)+btn(need?'confirm':'close',t(need?'confirmCard':'hideCard'),need?'check':'lock','primary')];
 }
 case 'settings':return [t('options'),settingsPanel(s)];
 case 'botProfile':return [t('aiProfileFor',{name:playerName(s,s.profileId)}),
   selectKeys(s,'difficulty','difficulty',botDifficulties,s.profile.difficulty)
   +selectKeys(s,'personality','personality',botPersonalities,s.profile.personality)
   +btn('saveBot',t('applyProfile'),'check','primary')];
 case 'dictation':return [t('dictTitle'),dictationPanel(s)+(s.speechError?'<p class="rt-form-error" role="alert">'+esc(t(s.speechError))+'</p>':'')];
 case 'prefs':return [t('personal'),toggle('sound',t('sound'),s.prefs.sound)+toggle('motion',t('motion'),s.prefs.motion)+aiPreferences(s)+btn('fullscreen',t(document.fullscreenElement?'exitFull':'fullscreen'),'full')];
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
 return '<dialog class="rt-dialog" data-room-dialog aria-labelledby="rt-modal-title"><header><h2 id="rt-modal-title">'+esc(m[0])+'</h2><button type="button" class="rt-dialog-language" data-room-action="language">'+(s.ctx.lang==='en'?'中文':'English')+'</button><button type="button" class="rt-icon-btn" data-room-action="close" aria-label="'+esc(s.t('close'))+'">'+icon('cross',19)+'</button></header><div class="rt-dialog-body" data-room-scroll="modal">'+m[1]+(s.modalError?'<p class="rt-form-error" role="alert">'+esc(translate(s.modalError,s.ctx.lang))+'</p>':'')+'</div></dialog>';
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
   return '<li><div>'+avatar(s,p)+'<span><b>'+esc(p.name)+botBadge(s,p)+'</b><small>'+esc(sub)+'</small></span></div><div>'+tools+'</div></li>';
 };
 return '<section class="rt-panel rt-roster">'+panelTitle(t(v.phase==='ended'?'identities':'roster'),v.phase==='ended'?'eye':'users')+'<ul>'+v.players.map(row).join('')+'</ul></section>';
}
function recent(s){
 const {v,t}=s, r=v.results.at(-1), h=v.history.at(-1);
 if(!r&&!h)return '';
 const ballot=h?'<div class="rt-last-ballot"><div class="rt-mini-label">'+esc(t('lastProposal'))+' · '+esc(t('quest',{n:h.quest}))+'</div><div class="rt-latest-line">'+tag(t(h.approved?'approved':'rejected'),h.approved?'good':'evil')+'</div><div class="rt-chips">'+Object.entries(h.votes).map(([id,yes])=>tag(playerName(s,id)+' · '+t(yes?'approve':'reject'),yes?'good':'evil')).join('')+'</div></div>':'';
 return '<section class="rt-panel rt-latest">'+panelTitle(t('journals'),'flag')+(r?'<div class="rt-mini-label">'+esc(t('previousQuest'))+'</div><div class="rt-latest-line">'+tag(t('quest',{n:r.quest}))+tag(t(r.success?'success':'fail'),r.success?'good':'evil')+'</div><p>'+esc(t('anonymousCards',{s:r.successCount,f:r.failCount}))+'</p>':'')+ballot+'<button type="button" class="rt-text-btn" data-room-tab="history">'+esc(t('history'))+'</button></section>';
}
function draw(s){
 const {root,v,t}=s;
 if(!v||!v.players.some(x=>x.id===v.me))return;
 const active=document.activeElement,hadFocus=active&&root.contains(active);
 let focusKey='',focusVal='',selStart=null,selEnd=null;
 if(hadFocus){
   for(const k of ['data-room-input','data-note-id','data-seat-id','data-room-action','data-kick','data-edit-bot','data-settings-tab','data-room-tab']){
     if(active.hasAttribute(k)){focusKey=k;focusVal=active.getAttribute(k);break;}
   }
   if(active.tagName==='INPUT'||active.tagName==='TEXTAREA'){selStart=active.selectionStart;selEnd=active.selectionEnd;}
 }
 const scroll={};root.querySelectorAll('[data-room-scroll]').forEach(el=>{
   scroll[el.dataset.roomScroll]={y:el.scrollTop,atEnd:el.scrollHeight-el.clientHeight-el.scrollTop<8};
 });
 s.root.querySelectorAll('dialog[open]').forEach(d=>d.close());
 const ended=v.phase==='ended',lobby=v.phase==='lobby';
 const stateClass='rt-shell'+(s.prefs.motion?'':' rt-no-motion');
 root.innerHTML='<div class="'+stateClass+'" data-room-phase="'+esc(v.phase)+'" lang="'+(s.ctx.lang==='en'?'en':'zh-CN')+'"><header class="rt-heading"><div class="rt-heading-info"><span class="rt-header-emblem">'+icon('shield',25)+'</span><div><span class="rt-eyebrow">'+esc(t('room'))+'</span><button type="button" data-room-action="copyCode" title="'+esc(t('copyCode'))+'" class="rt-code">'+esc(v.code)+icon('copy',15)+'</button></div></div><div class="rt-header-tools">'+btn('invite',t('invite'),'link')+(lobby&&v.hostId===v.me?btn('settings',t('options'),'gear'):'')+'<button class="rt-icon-btn" title="'+esc(t('personal'))+'" aria-label="'+esc(t('personal'))+'" data-room-action="prefs" type="button">'+icon('sun',19)+'</button><button class="rt-icon-btn" title="'+esc(t('rulebook'))+'" aria-label="'+esc(t('rulebook'))+'" data-room-action="rules" type="button">'+icon('book',19)+'</button></div></header>'+(lobby?'':questTrack(s))+'<div class="rt-layout"><div class="rt-main">'+table(s)+'<div class="rt-voice-slot" data-room-voice></div>'+journals(s)+'</div><aside class="rt-aside">'+stage(s)+(lobby?lineup(s):ended?'':v.phase==='reveal'?'':identitySummary(s))+(lobby||ended?remaining(s):recent(s))+'<button type="button" data-room-action="leave" class="rt-leave">'+icon('leave',16)+esc(t('leave'))+'</button></aside></div>'+renderOverlay(s)+'</div>';
 s.ctx.mountVoice?.(root.querySelector('[data-room-voice]'), v, s.ctx);
 if(s.modal){
   const dialog=root.querySelector('[data-room-dialog]');
   if(dialog)dialog.showModal();
 }
 root.querySelectorAll('[data-room-scroll]').forEach(el=>{
   const old=scroll[el.dataset.roomScroll];
   if(el.dataset.roomScroll==='chat'&&(!old||old.atEnd))el.scrollTop=el.scrollHeight;
   else if(old)el.scrollTop=old.y;
 });
 if(focusKey){
   const scope=s.modal?root.querySelector('dialog'):root;
   const restore=Array.from(scope?.querySelectorAll('['+focusKey+']')||[]).find(el=>el.getAttribute(focusKey)===focusVal);
   if(restore&&!restore.disabled){restore.focus({preventScroll:true});if(selStart!==null&&restore.setSelectionRange)try{restore.setSelectionRange(selStart,selEnd)}catch{/* unsupported input */}}
 }
 if(s.modal==='link')root.querySelector('[data-room-input="copylink"]')?.select();
 if(s.busy)root.querySelectorAll('[data-room-action],[data-seat-id]').forEach(el=>{
   if(el.tagName==='BUTTON'&&!['close','prefs','showCard','rules'].includes(el.dataset.roomAction))el.disabled=true;
 });
 countdown(s);
}
function closeLocalDialog(s){
 if(s.modal==='dictation'){s.speech.stopInput(false);s.dictReview=null;s.speechError=null}
 s.modal=null;s.modalError=null;
}
function setup(root){
 const s={root,v:null,ctx:null,t:null,stamp:'',tab:'chat',modal:null,form:null,target:'',busy:false,chatDraft:'',notes:{},records:new Set(),prefs:read('avalon.play.preferences',{sound:false,motion:!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches})};
 states.set(root,s);
 s.mutedBots=[];s.dictReview=null;s.settingsTab='ruleSettings';
 const events=new AbortController();s.events=events;
 const listen=(name,handler,capture=false)=>root.addEventListener(name,handler,{capture,signal:events.signal});
 s.speech=createRoomSpeech({
   getState:()=>s.v&&({view:s.v,lang:s.ctx.lang,offline:s.ctx.offline,freshUntil:s.lastFresh+7000,read:s.prefs.aiRead!==false,muted:s.mutedBots}),
   onChange:()=>{
     if(s.root.isConnected && s.modal==='dictation'){
       if(!allowDictation(s)){closeLocalDialog(s);s.ctx.toast(s.t('dictStopped'))}
       draw(s);
     }
   },
   onResult:(text,phaseId,epoch)=>{if(s.modal==='dictation')s.dictReview={text,phaseId,epoch}},
   onError:key=>{if(s.modal==='dictation'){s.speechError=key;draw(s)}else s.ctx?.toast(s.t(key));}
 });
 listen('error',e=>{if(e.target.matches?.('[data-role-art]'))e.target.hidden=true},true);
 listen('cancel',e=>{if(e.target.matches('[data-room-dialog]')){e.preventDefault();closeLocalDialog(s);draw(s)}},true);
 listen('toggle',e=>{if(e.target.hasAttribute?.('data-record')){if(e.target.open)s.records.add(e.target.dataset.record);else s.records.delete(e.target.dataset.record)}},true);
 listen('input',e=>{
   const key=e.target.dataset.roomInput;
   if(key==='chat')s.chatDraft=e.target.value;
   if(key==='transcript'&&s.dictReview)s.dictReview.text=e.target.value;
   if(s.modal==='settings'&&['voiceTurnSeconds','takeoverSeconds'].includes(key))s.form[key]=e.target.value===''?'':Number(e.target.value);
   if(key==='memo'){s.notes._memo=e.target.value;write(localNoteKey(s.v),s.notes)}
 });
 listen('change',e=>{
   const el=e.target,key=el.dataset.roomInput;
   if(el.dataset.noteId){s.notes[el.dataset.noteId]=el.value;write(localNoteKey(s.v),s.notes);return}
   if(s.modal==='prefs'&&key==='aiRead'){s.prefs.aiRead=el.checked;write('avalon.play.preferences',s.prefs);s.speech.update();draw(s);return}
   if(s.modal==='prefs'&&key?.startsWith('readSeat-')){
     const id=key.slice(9);
     s.mutedBots=s.mutedBots.filter(x=>x!==id);
     if(!el.checked)s.mutedBots.push(id);
     write('avalon.ai-mutes.'+s.v.code+'.'+s.v.me,s.mutedBots);
     s.speech.mutePlayback();draw(s);return;
   }
   if(s.modal==='botProfile'&&['difficulty','personality'].includes(key)){s.profile[key]=el.value;return}
   if(key==='chatChannel'){
     s.chatByAudience[s.chatChannel]=s.chatDraft;s.chatChannel=el.value;s.chatDraft=s.chatByAudience[el.value]||'';draw(s);return;
   }
   if(key==='target'){s.target=el.value;draw(s);return}
   if(key==='quest'){act(s,'draft',{quest:Number(el.value),team:[]});return}
   if(s.modal==='prefs'&&['sound','motion'].includes(key)){
     s.prefs[key]=el.checked;write('avalon.play.preferences',s.prefs);if(key==='sound'&&el.checked)sound();draw(s);return;
   }
   if(s.modal==='settings'&&key){
     if(key.startsWith('role-')){const r=key.slice(5);s.form.customRoles=s.form.customRoles.filter(x=>x!==r);if(el.checked)s.form.customRoles.push(r)}
     else if(['capacity','speechSeconds','voteSeconds','botCount','takeoverSeconds','voiceTurnSeconds'].includes(key)){
       s.form[key]=Number(el.value);
       if(key==='capacity')s.form.botCount=Math.min(s.form.botCount,s.form.capacity-s.v.players.filter(p=>!p.isBot).length);
     }
     else if(['lady','targeting','takeover','voiceEnabled','voiceDuringVote'].includes(key)){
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
   const hit=e.target.closest('[data-room-action],[data-room-tab],[data-settings-tab],[data-seat-id],[data-kick],[data-edit-bot],dialog');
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
   if(hit.dataset.settingsTab){s.settingsTab=hit.dataset.settingsTab;draw(s);return}
   if(hit.dataset.editBot){
     const p=s.v.players.find(p=>p.id===hit.dataset.editBot&&p.isBot);if(!p)return;
     s.profileId=p.id;s.profile={difficulty:p.difficulty,personality:p.personality};s.modal='botProfile';draw(s);return;
   }
   if(hit.dataset.kick){s.target=hit.dataset.kick;s.modal='kick';draw(s);return}
   if(hit.dataset.seatId){
     const {v,t}=s,id=hit.dataset.seatId;
     if(v.phase!=='propose'||v.leaderId!==v.me||s.busy)return;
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
 case 'return':case 'rematch':return act(s,'rematch',{},()=>{s.modal=null;s.tab='chat'});
 default:return;
 }
 draw(s);
}
export function renderRoom(root,view,context){
 if(!root||!view?.players||!view.private)return;
 let s=states.get(root);if(!s)s=setup(root);
 const old=s.v, prevLang=s.lastLang, prevOffline=s.lastOffline;
 const reset=!old||old.code!==view.code||old.me!==view.me||old.gameId!==view.gameId;
 if(reset){
   s.mutedBots=read('avalon.ai-mutes.'+view.code+'.'+view.me,[]);
   s.dictReview=null;s.speechError=null;
   s.modal=null;s.tab='chat';s.target='';s.chatDraft='';s.chatByAudience={};s.chatChannel=view.phase==='assassinate'&&view.private.faction==='evil'?'evil':'public';s.records.clear();s.notes=read(localNoteKey(view),{});s.stamp='';
 }else if(old.phaseId!==view.phaseId){
   s.target='';if(s.prefs.sound)sound();
   if(old.phase==='assassinate'||view.phase==='assassinate'){
     s.chatByAudience={};s.chatDraft='';s.chatChannel=view.phase==='assassinate'&&view.private.faction==='evil'?'evil':'public';
   }
   if(['strike','kick','settings','botProfile'].includes(s.modal)||view.phase==='ended')s.modal=null;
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
