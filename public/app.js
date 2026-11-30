import {openAppearance} from './appearance-settings.js';
import {quotaCache,quotaError,isQuotaError,roomForPath} from './quota-client.js';
import {openRoomChannel} from './room-channel.js';
import {icon} from './icons.js';
import {translate} from './strings.js';
import {roleCatalog, openGuide, updateGuideLanguage} from './guide.js';
import {renderRoom, clearRoomMedia} from './play.js';
import {mountVoice, disconnectVoice} from './voice.js';
import {startPractice, restorePractice, hasPractice, practiceRequest, closePractice} from './local-practice.js';

const byId = id => document.getElementById(id);
const main = byId('main'), dialog = byId('entry');
const api = (window.AVALON_API || '').replace(/\/$/,'');
const store = {
  get(k) { try { return localStorage.getItem('avalon.'+k); } catch { return null; } },
  set(k,v) { try { localStorage.setItem('avalon.'+k,v); } catch { /* browser may block persistence */ } },
  remove(k) { try { localStorage.removeItem('avalon.'+k); } catch { /* unavailable */ } }
};
// Anonymous identity is sent only to the game's API. Keep it independent of nicknames
// and seat credentials so a plain removal and a room ban behave differently.
let memoryIdentity;
function browserIdentity() {
  const valid=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
  const saved=store.get('identity');
  if(valid(saved))return saved;
  try {
    const tab=sessionStorage.getItem('avalon.identity');
    if(valid(tab))memoryIdentity=tab;
  } catch {}
  if(!memoryIdentity)memoryIdentity=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  store.set('identity',memoryIdentity);
  try{sessionStorage.setItem('avalon.identity',memoryIdentity);}catch{}
  return memoryIdentity;
}
const seatLost=code=>['ACCESS','REMOVED','ROOM_BANNED','ROOM_NOT_FOUND','ROOM_CLOSED'].includes(code);
const budget=quotaCache(store,new URL(api||location.origin).host);
let resetTimer,appliedStop='',lastStage=null,reopenAfterBudget;
const httpInFlight=new Map();
function paused(){
  const items=budget.read(session?.code);
  return !session?.local && !!(items.QUOTA_STOPPED||items.QUOTA_ROOM_DORMANT);
}
function budgetMessage(data,room) {
  if(isQuotaError(data?.error)) {budget.record(data,room);syncBudget();}
}
function stopFor(path,body) {
  const code=budget.forPath(path,body);
  if(!code)return;
  syncBudget();
  throw quotaError({error:code,...budget.read(roomForPath(path))[code]});
}
function syncBudget() {
  const items=budget.read(session?.code);
  const code=!session?.local && ['QUOTA_STOPPED','QUOTA_ROOM_DORMANT','QUOTA_OPTIONAL'].find(scope=>items[scope]);
  const signature=code?JSON.stringify([code,items[code].resetAt,code==='QUOTA_ROOM_DORMANT'?session?.code:items[code].reason]):'';
  const previous=appliedStop,changed=signature!==previous;
  appliedStop=signature;
  if(changed && code) {
    const stop=items[code];
    window.dispatchEvent(new CustomEvent('avalon:quota-stop',{detail:{resetAt:stop.resetAt}}));
    for(const [controller,path] of httpInFlight) {
      if(code==='QUOTA_STOPPED' || code==='QUOTA_ROOM_DORMANT' && roomForPath(path)===session?.code || code==='QUOTA_OPTIONAL' && path.endsWith('/voice'))controller.abort();
    }
    if(code!=='QUOTA_OPTIONAL') {
      clearTimeout(pollTimer);roomChannel?.close(code);roomChannel=null;reopenAfterBudget=null;closeMedia();
      if(dialog.open) dialog.close();
      if(session)showRestore();
    } else {
      disconnectVoice();
      if(view)queueMicrotask(paintRoom);
    }
  }
  paintBudget(items);
  if(changed && previous && session && !session.local && !items.QUOTA_STOPPED && !items.QUOTA_ROOM_DORMANT) {
    if(!roomChannel){reopenAfterBudget=session;refresh();}
    else if(view)paintRoom();
  }
}
function observeStage(data) {
  const q=data?.quota;
  if(!q||!['normal','warning','restricted','optional-off','admission-closed','stopped'].includes(q.stage)) return;
  const before=lastStage;
  lastStage=q.stage==='normal'?null:q;
  // Every successful authoritative response can also report a threshold crossing.
  // Stop eligibility immediately, including active media, before its next heartbeat.
  const scopes={restricted:['QUOTA_CREATE'],'optional-off':['QUOTA_OPTIONAL'],
    'admission-closed':['QUOTA_OPTIONAL','QUOTA_ADMISSION'],stopped:['QUOTA_STOPPED']};
  let changed=false;
  for(const code of scopes[q.stage]||[]) {
    if(!budget.read()[code])changed=budget.record({error:code,reason:'reported-stage',resetAt:q.resetAt})||changed;
  }
  if(changed)syncBudget();
  else if(before?.stage!==lastStage?.stage || before?.resetAt!==lastStage?.resetAt)paintBudget();
}
function paintBudget(items=budget.read(session?.code)){
  clearTimeout(resetTimer);
  if(lastStage?.resetAt && lastStage.resetAt<=Date.now()) lastStage=null;
  const el=byId('quota-notice'),code=items.QUOTA_STOPPED?'QUOTA_STOPPED':Object.keys(items)[0];
  el.hidden=(!code&&!lastStage)||!!session?.local;el.replaceChildren();
  if(!el.hidden) {
    const stageText={warning:'quotaWarning',restricted:'QUOTA_CREATE','optional-off':'QUOTA_OPTIONAL','admission-closed':'QUOTA_ADMISSION',stopped:'QUOTA_STOPPED'};
    const message=document.createElement('strong');message.textContent=t(code||stageText[lastStage.stage]);el.append(message);
    const stop=code?items[code]:lastStage;
    const detail=document.createElement('span');
    if(stop.resetAt)detail.textContent=t('quotaReset')+' '+new Date(stop.resetAt).toLocaleString(lang==='zh'?'zh-CN':'en');
    else if(stop.reason==='sites-window-ended')detail.textContent=t('quotaWindow');
    else detail.textContent=t('quotaManual');
    el.append(detail);
    if(code && stop.resetAt===null && stop.reason!=='sites-window-ended'){
      const retry=document.createElement('button');retry.className='foot-guide';retry.textContent=t('quotaRecheck');
      retry.onclick=()=>{budget.clearManual(code);syncBudget();};
      el.append(retry);
    }
  }
  const next=Math.min(budget.nextChange(items)??Infinity,lastStage?.resetAt??Infinity);
  if(Number.isFinite(next))resetTimer=setTimeout(syncBudget,Math.min(2147483000,Math.max(1,next-Date.now()+1)));
}
let lang = store.get('language')==='en'?'en':'zh';
let roomChannel, refreshOwner, desiredRevision=-1;
let session = null, view = null, revision = -1, pollTimer, delay = 0, showingOffline = false;
let formInvite=null, arrivalNotice='';
let formMode = null, formBusy = false, formError = '', toastTimer;
const t = key => translate(key,lang);
const entryParams=new URL(location.href).searchParams;
const inviteAtLoad=entryParams.get('room'),inviteGeneration=entryParams.get('generation');
const seatKey = code => 'seat.'+code;
function savedSeat(code) {
  if (!code || !/^\d{6}$/.test(code)) return null;
  try {
    const s=JSON.parse(store.get(seatKey(code)));
    return s?.code===code && typeof s.token==='string' && s.token.length===64 ? s : null;
  } catch { return null; }
}
function roomUrl(code,generation=null) {
  const url = new URL(location.href);
  url.searchParams.delete('room');url.searchParams.delete('practice');url.searchParams.delete('generation');
  if(code==='practice')url.searchParams.set('practice','1');
  else if(code){url.searchParams.set('room',code);if(generation)url.searchParams.set('generation',generation);}
  history.replaceState(null,'',url);
}
function setMenu(open) {
  byId('language-menu').hidden=!open;
  byId('language').setAttribute('aria-expanded',String(open));
}
function header() {
  document.documentElement.lang=lang==='zh'?'zh-CN':'en';
  document.title=view?(session?.local?t('practice'):t('roomTitle')+view.code):t('lobbyTitle');
  byId('brand').setAttribute('aria-label',t('lobby'));
  byId('nav').setAttribute('aria-label',t('navigation'));
  byId('nav').innerHTML=[['lobby','hall'],['archive','cards'],['guide','book']].map(([key,i])=>'<button class="nav-link '+(key==='lobby'?'active':'')+'" data-nav="'+key+'" title="'+t(key)+'" aria-label="'+t(key)+'">'+icon(i,18)+'<span>'+t(key)+'</span></button>').join('');
  byId('language').innerHTML=icon('globe',16)+'<span>'+t('lang')+'</span>'+icon('down',13);
  const fullscreen=Boolean(document.fullscreenElement);
  byId('fullscreen').innerHTML=icon(fullscreen?'collapse':'full',18);
  byId('fullscreen').setAttribute('aria-label',t(fullscreen?'exitFull':'full'));
  byId('fullscreen').title=t(fullscreen?'exitFull':'full');
  byId('language-menu').querySelectorAll('[data-lang]').forEach(b=>b.setAttribute('aria-current',String(b.dataset.lang===lang)));
  byId('footer').innerHTML='<span class="foot-name">AVALON</span><button class="foot-guide" data-nav="guide">'+t('guide')+'</button><a class="foot-guide" href="./admin.html">'+t('quotaAdmin')+'</a>';
  paintBudget();
}
function setLanguage(next) {
  if(!['zh','en'].includes(next)) return;
  lang=next; store.set('language',lang); setMenu(false); header();
  if(view) paintRoom(); else if(session) showRestore(); else landing();
  if(formMode && dialog.open) paintForm();
  updateGuideLanguage(lang);
}
function guide(tab='rules',role=null) {openGuide({lang,tab,role,onLanguage:setLanguage});}
function tile(id) {
  const r=roleCatalog.find(role=>role.id===id);
  return '<button type="button" class="role-tile '+r.side+'" data-role="'+r.id+'" aria-label="'+t('archive')+' · '+r.name[lang]+'"><span class="role-image"><img src="'+r.art+'" alt="" decoding="async"><span class="role-banner">'+icon(r.side==='good'?'shield':'flame',13)+t(r.side)+'</span></span><span class="role-info"><span class="role-heading"><span class="role-name">'+r.name[lang]+'</span>'+(lang==='zh'?'<span class="role-alt">'+r.name.en+'</span>':'')+'</span><span class="role-desc">'+t(id)+'</span></span></button>';
}
function landing() {
  const notice=byId('arrival-notice');
  notice.hidden=!arrivalNotice;
  if(arrivalNotice)notice.textContent=t(arrivalNotice);
  byId('footer').hidden=false;
  const reserve=savedSeat(store.get('reserve'));
  main.innerHTML='<div class="landing"><section class="hero" aria-labelledby="hero-title"><div class="hero-bg" aria-hidden="true"></div><div class="hero-shade"></div><div aria-hidden="true" class="hero-frame"><i></i><i></i><i></i><i></i></div><div class="hero-copy"><div lang="en" class="herald-line">THE RESISTANCE</div><h1 id="hero-title">'+t('title')+'</h1><p>'+t('description')+'</p><div class="hero-facts"><span>'+icon('people',17)+t('seats')+'</span><span>'+icon('mask',17)+t('hidden')+'</span><span>'+icon('signal',16)+'<b class="fact-long">'+t('online')+'</b><b class="fact-short">'+t('onlineShort')+'</b></span></div><div class="hero-actions"><button class="brass-btn" id="create-room">'+icon('plus',20)+t('create')+'</button><button class="outline-btn" id="join-room">'+icon('door',20)+t('join')+'</button><button class="practice-link" id="practice-room">'+icon('shield',17)+t(hasPractice()?'practiceResume':'practice')+'</button></div></div><button type="button" class="hero-appearance" data-open-appearance aria-haspopup="dialog">'+icon('diamond',16)+(lang==='zh'?'外观':'Appearance')+'</button></section>'+(reserve?'<div class="resume-row"><button class="archive-more" id="resume-seat">'+t('recover')+' · '+reserve.code+'</button></div>':'')+'<section class="archive" aria-labelledby="archive-title"><div class="archive-heading"><div class="archive-title">'+icon('cards',27)+'<h2 id="archive-title">'+t('archive')+'</h2></div><span class="title-rule"></span><button class="archive-more" data-nav="archive">'+t('allRoles')+icon('next',14)+'</button></div><div class="role-grid">'+['merlin','percival','morgana','assassin'].map(tile).join('')+'</div></section></div>';
  main.querySelector('[data-open-appearance]').onclick=()=>openAppearance(lang);
  byId('create-room').onclick=()=>openEntry('create');
  byId('join-room').onclick=()=>openEntry('join');
  byId('practice-room').onclick=()=>hasPractice()?reopenPractice():openEntry('practice');
  paintBudget();
  if(reserve) byId('resume-seat').onclick=()=>resume(reserve);
}
function openEntry(mode,code='',generation=null) {
  formInvite=generation?{code,generation}:null;
  arrivalNotice='';byId('arrival-notice').hidden=true;
  formMode=mode;formError='';formBusy=false;
  paintForm({name:store.get('nickname')||'',code,size:5});
  if(!dialog.open) dialog.showModal();
  dialog.querySelector('input[name=name]').focus();
}
function paintForm(values) {
  const prior=dialog.querySelector('form');
  if(!values) values=prior?Object.fromEntries(new FormData(prior)):{};
  const create=formMode!=='join';
  dialog.setAttribute('aria-labelledby','entry-title');
  dialog.innerHTML='<div class="entry-inner"><button class="entry-lang" type="button" lang="'+(lang==='zh'?'en':'zh-CN')+'">'+icon('globe',15)+(lang==='zh'?'English':'简体中文')+'</button><button class="xbutton" type="button" aria-label="'+t('close')+'">'+icon('close')+'</button><div class="entry-icon">'+icon(create?'team':'door',26)+'</div><h2 id="entry-title">'+t(formMode)+'</h2><p>'+t(formMode==='practice'?'practiceHint':create?'newHint':'joinHint')+'</p><form id="entry-form" novalidate><label>'+t('name')+'<input name="name" autocomplete="nickname" maxlength="24" required placeholder="'+t('nameHint')+'"></label>'+(create?'<label>'+t('size')+'<select name="size">'+[5,6,7,8,9,10].map(n=>'<option value="'+n+'">'+n+t('playerUnit')+'</option>').join('')+'</select></label>':'<label>'+t('code')+'<input name="code" inputmode="numeric" autocomplete="off" required pattern="[0-9]{6}" maxlength="6" placeholder="'+t('codeHint')+'"></label>')+'<div class="entry-error" role="alert">'+(formError?t(formError):'')+'</div><button type="submit" class="brass-btn" '+(formBusy?'disabled':'')+'>'+icon(create?'plus':'door',18)+t(formBusy?'connecting':formMode)+'</button></form></div>';
  const form=byId('entry-form');
  form.elements.name.value=values.name||'';
  if(create) form.elements.size.value=values.size||'5';
  else {
    form.elements.code.value=values.code||'';
    form.elements.code.addEventListener('input',()=>{if(formInvite && form.elements.code.value!==formInvite.code)formInvite=null;});
  }
  dialog.querySelector('.xbutton').onclick=()=>{if(!formBusy)dialog.close()};
  dialog.querySelector('.entry-lang').onclick=()=>{if(!formBusy)setLanguage(lang==='zh'?'en':'zh');};
  form.onsubmit=enter;
}
async function request(path,{method='GET',body,token}={}) {
  if(path.startsWith('/api/rooms/practice/'))return practiceRequest(path,{method,body,token});
  stopFor(path,body);
  if(session && roomChannel?.ready && token===session.token){
    const base='/api/rooms/'+session.code+'/';
    const op=method==='GET'&&path===base+'state'?'state':method==='POST'&&path===base+'voice'?'voice':null;
    if(op) {
      try {const data=await roomChannel.read(op,body);observeStage(data);return data;}
      catch(error){stopFor(path,body);if(error.message!=='NETWORK')throw error;}
    }
  }
  stopFor(path,body);
  const headers={};
  if(token) headers.Authorization='Bearer '+token;
  if(token && path.endsWith('/state'))headers['X-Avalon-Identity']=browserIdentity();
  if(body) headers['Content-Type']='application/json';
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  httpInFlight.set(controller,path);
  let res,payload;
  try {
    res=await fetch(api+path,{method,headers,body:body?JSON.stringify(body):undefined,cache:'no-store',credentials:'omit',signal:controller.signal});
    try { payload=await res.json(); } catch { payload=null; }
  } catch {stopFor(path,body);throw new Error('NETWORK');}
  finally {clearTimeout(timeout);httpInFlight.delete(controller);}
  if(!res.ok) {
    const providerQuota=res.status===402 || res.status===429 && !['RATE_LIMIT','CHAT_TOO_FAST'].includes(payload?.error);
    if(providerQuota && !isQuotaError(payload?.error)){
      const delay=res.headers.get('Retry-After');
      const resetAt=delay && (/^\d+$/.test(delay)?Date.now()+Number(delay)*1000:Date.parse(delay));
      payload={error:'QUOTA_STOPPED',resetAt:Number.isFinite(resetAt)?resetAt:null,reason:'provider-limit'};
    }
    if(isQuotaError(payload?.error)){budgetMessage(payload,roomForPath(path));throw quotaError(payload);}
    throw new Error(payload?.error||'UNAVAILABLE');
  }
  if(!payload) throw new Error('UNAVAILABLE');
  observeStage(payload);
  return payload;
}
async function enter(e) {
  e.preventDefault();if(formBusy)return;
  const fields=Object.fromEntries(new FormData(e.currentTarget));
  const name=fields.name.trim();
  if(!name||formMode==='join'&&!/^\d{6}$/.test(fields.code)) {
    formError=name?'invalidCode':'emptyName';paintForm(fields);dialog.querySelector('[name='+(name?'code':'name')+']').focus();return;
  }
  formBusy=true;formError='';paintForm(fields);
  try {
    if(formMode==='practice') {
      const data=await startPractice({name,settings:{capacity:Number(fields.size)}});
      store.set('nickname',name);dialog.close();usePractice(data);return;
    }
    const generation=formMode==='join' && formInvite?.code===fields.code ?formInvite.generation:null;
    if(formMode==='join') {
      const seat=savedSeat(fields.code);
      if(seat) {
        try {
          const data=await request('/api/rooms/'+seat.code+'/state',{token:seat.token});
          if(generation && data.state?.lifecycle?.generation!==generation){
            formBusy=false;formError='ROOM_NOT_FOUND';paintForm(fields);return;
          }
          dialog.close();resume(seat,data);return;
        } catch(e) {
          if(!seatLost(e.message))throw e;
          store.remove(seatKey(fields.code));
          if(e.message!=='ACCESS')throw e;
        }
      }
    }
    const create=formMode==='create';
    const data=await request(create?'/api/rooms':'/api/rooms/'+fields.code+'/join',{method:'POST',body:{name,identity:browserIdentity(),...(create?{settings:{capacity:Number(fields.size)}}:generation?{generation}:{})}});
    store.set('nickname',name);
    const seat={token:data.token,code:data.code,playerId:data.playerId,generation:data.state?.lifecycle?.generation};
    store.set(seatKey(data.code),JSON.stringify(seat));dialog.close();resume(seat,data);
  } catch(e) {formBusy=false;if(paused()){if(dialog.open)dialog.close();paintBudget();return;}formError=e.message;paintForm(fields);}
}
function usePractice(data) {
  resume({code:data.code,token:data.token,playerId:data.playerId,local:true},data);
}
async function reopenPractice() {
  try {
    const data=await restorePractice();
    if(data){usePractice(data);return;}
    roomUrl(null);landing();openEntry('practice');
  } catch(e){roomUrl(null);landing();toast(t(e.message));}
}
function showRestore() {
  if(paused()){
    byId('footer').hidden=false;
    main.innerHTML='<section class="restore-panel"><h2>'+t('quotaSeatSaved')+'</h2><button class="outline-btn" id="restore-back">'+t('back')+'</button></section>';
    byId('restore-back').onclick=()=>detach(false);paintBudget();return;
  }
  byId('footer').hidden=true;
  main.innerHTML='<section class="restore-panel"><h2>'+t(showingOffline?'offline':'restoring')+'</h2><div class="restore-actions"><button class="outline-btn" id="restore-back">'+t('back')+'</button>'+(showingOffline?'<button class="brass-btn" id="restore-retry">'+t('retry')+'</button>':'')+'</div></section>';
  byId('restore-back').onclick=()=>detach(false);const retry=byId('restore-retry');if(retry)retry.onclick=()=>refresh();
}
function closeMedia() {
  disconnectVoice();
  const room=byId('room-root');
  if(room)clearRoomMedia(room);
}
window.addEventListener('pagehide',()=>{if(paused())syncBudget();closeMedia();roomChannel?.close();roomChannel=null;});
window.addEventListener('pageshow',e=>{if(e.persisted){syncBudget();if(session&&!session.local&&!paused()&&!roomChannel)startChannel(session);}});
function startChannel(seat) {
  roomChannel?.close();roomChannel=null;if(paused())return;
  roomChannel=openRoomChannel(api,seat,data=>{if(session===seat){observeStage(data);accept(data);}},rev=>{
    if(session!==seat||rev<=revision)return;
    desiredRevision=Math.max(desiredRevision,rev);
    if(refreshOwner!==seat){clearTimeout(pollTimer);pollTimer=setTimeout(refresh,50);}
  },(msg,op)=>{
    if(session!==seat)return;
    if((op==='open'||op==='state'||op==='voice')&&seatLost(msg.error)&&!(op==='voice'&&msg.error==='ACCESS')){arrivalNotice=msg.error;detach(true);return;}
    budgetMessage(msg,seat.code);
  },op=>session===seat&&!budget.forPath('/api/rooms/'+seat.code+'/'+(op==='voice'?'voice':'state')));
}
function resume(seat,data) {
  if(session && session!==seat)closeMedia();
  roomChannel?.close();roomChannel=null;reopenAfterBudget=null;desiredRevision=-1;
  arrivalNotice='';byId('arrival-notice').hidden=true;
  if(!seat.local)seat.identity=browserIdentity();
  session=seat;appliedStop='';view=null;revision=-1;delay=0;showingOffline=false;
  if(!seat.local)startChannel(seat);
  if(!seat.local){store.set('active',seat.code);store.remove('reserve');}
  roomUrl(seat.code,seat.generation);clearTimeout(pollTimer);
  if(data) {accept(data);schedule();} else {showRestore();refresh();}
}
function toast(msg) {
  const el=byId('toast');el.textContent=msg;el.hidden=false;clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.hidden=true,3300);
}
function paintRoom() {
  if(paused()){showRestore();return;}
  if(!view)return;
  byId('footer').hidden=true;
  if(!byId('room-root')) main.innerHTML='<div id="net-state" role="status"></div><div id="room-root"></div>';
  byId('net-state').innerHTML=showingOffline?'<div class="reconnect">'+t('offline')+'</div>':'';
  const active=session;
  const voiceRequest=(path,options={})=>{
    if(session!==active || path!=='/api/rooms/'+active.code+'/voice')return Promise.reject(new Error('ACCESS'));
    return request(path,{...options,token:active.token});
  };
  renderRoom(byId('room-root'),view,{lang,act,leave,rules:()=>guide(),toast,refresh,session,settings:{},
    mountVoice:active.local||budget.read().QUOTA_OPTIONAL?null:mountVoice,voiceRequest,local:!!active.local,offline:showingOffline});
}
function accept(data) {
  if(!session||data.code!==session.code||data.playerId!==session.playerId||data.revision<revision||!data.state)return;
  if(paused()){syncBudget();return;}
  const needsHeader = !view || view.code!==data.state.code;
  revision=data.revision;view=data.state;
  const generation=view.lifecycle?.generation;
  if(generation && !session.local && session.generation!==generation){
    session.generation=generation;
    store.set(seatKey(session.code),JSON.stringify({code:session.code,token:session.token,playerId:session.playerId,generation}));
    roomUrl(session.code,generation);
  }
  if(needsHeader)header();
  paintRoom();
}
function schedule() {
  clearTimeout(pollTimer);if(!session||paused())return;
  const interval=document.hidden?12000:session.local?650:roomChannel?.ready?2600:3000;
  pollTimer=setTimeout(refresh,delay||((desiredRevision>revision)?60:interval));
}
async function refresh() {
  clearTimeout(pollTimer);
  if(paused()){syncBudget();return;}
  const active=session;if(!active||refreshOwner===active)return;
  refreshOwner=active;
  try {
    const data=await request('/api/rooms/'+active.code+'/state',{token:active.token});
    if(session!==active)return;
    if(showingOffline)toast(t('backOnline'));
    delay=0;showingOffline=false;accept(data);
    if(reopenAfterBudget===active){reopenAfterBudget=null;if(!paused())startChannel(active);}
  } catch(e) {
    if(session!==active)return;
    if(seatLost(e.message)){arrivalNotice=e.message;detach(true);return;}
    if(paused()){showRestore();return;}
    showingOffline=true;delay=Math.min(12000,Math.max(2300,delay*2));if(view)paintRoom();else showRestore();
  } finally {if(refreshOwner===active)refreshOwner=null;if(session===active)schedule();}
}
function detach(forgetSeat) {
  closeMedia();roomChannel?.close();roomChannel=null;reopenAfterBudget=null;desiredRevision=-1;
  if(session?.local)closePractice();
  else if(session) {
    if(forgetSeat){store.remove(seatKey(session.code));if(store.get('reserve')===session.code)store.remove('reserve');}
    else store.set('reserve',session.code);
    if(store.get('active')===session.code)store.remove('active');
  }
  clearTimeout(pollTimer);session=null;view=null;revision=-1;delay=0;showingOffline=false;
  roomUrl(null);header();landing();window.scrollTo(0,0);
}
function newId() {
  return typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
}
async function send(type,fields) {
  const active=session;if(!active)throw new Error('ACCESS');
  const body={action:{type,...fields},requestId:newId()};
  const path='/api/rooms/'+active.code+'/action';
  let data;
  try {data=await request(path,{method:'POST',body,token:active.token});}
  catch(e) {
    if(e.message!=='NETWORK')throw e;
    data=await request(path,{method:'POST',body,token:active.token});
  }
  if(session===active&&data.closed){arrivalNotice='ROOM_NOT_FOUND';detach(true);}
  else if(session===active&&type!=='leave')accept(data);
  return data;
}
async function act(type,fields={}) {
  try{return await send(type,fields);}
  catch(e){toast(t(e.message));if(!isQuotaError(e.message))await refresh();throw e;}
}
async function leave() {
  try {const data=await send('leave',{});detach(!data.state);}
  catch(e){toast(t(e.message));if(!isQuotaError(e.message))await refresh();}
}
function navigate(key) {
  if(key==='guide')guide();
  else if(key==='archive') guide('roles');
  else if(view) {paintRoom();window.scrollTo(0,0);}
  else if(!session){landing();window.scrollTo(0,0);}
}
document.addEventListener('click',e=>{
  const target=e.target;
  if(!(target instanceof Element))return;
  if(!target.closest('.lang-wrap'))setMenu(false);
  const nav=target.closest('[data-nav]');if(nav)navigate(nav.dataset.nav);
  const role=target.closest('.role-tile');if(role)guide('roles',role.dataset.role);
});
byId('language').onclick=()=>setMenu(byId('language-menu').hidden);
byId('language-menu').onclick=e=>{const b=e.target.closest('[data-lang]');if(b){setLanguage(b.dataset.lang);byId('language').focus();}};
byId('brand').onclick=()=>navigate('lobby');
byId('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{toast(t('fullFail'));}};
dialog.addEventListener('cancel',e=>{if(formBusy)e.preventDefault()});
dialog.addEventListener('click',e=>{if(e.target===dialog&&!formBusy)dialog.close()});
dialog.addEventListener('close',()=>{formMode=null;formBusy=false;formError='';});
document.addEventListener('keydown',e=>{if(e.key==='Escape')setMenu(false)});
window.addEventListener('avalon:language',e=>setLanguage(e.detail));
document.addEventListener('fullscreenchange',header);
document.addEventListener('visibilitychange',()=>{syncBudget();if(session&&!paused())refresh()});
window.addEventListener('storage',e=>{if(e.key===null||e.key==='avalon.'+budget.key)syncBudget();});
window.addEventListener('online',()=>{if(session)refresh()});
header();
const restore=savedSeat(inviteAtLoad||store.get('active'));
if(!inviteAtLoad && new URL(location.href).searchParams.get('practice')==='1'){
  main.textContent=t('restoring');
  reopenPractice();
}
else if(restore && (!inviteGeneration || restore.generation===inviteGeneration))resume(restore);
else {
  landing();
  if(inviteAtLoad)openEntry('join',/^\d{6}$/.test(inviteAtLoad)?inviteAtLoad:'',inviteGeneration);
}
