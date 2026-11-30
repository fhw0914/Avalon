import {canManagePlayer,isOnlineHost} from './room-management.js';
import {btn, esc, icon, option, playerName} from './room-format.js';

const labels = {
  take:['入座 {n} 号','Take seat {n}'],
  swapBot:['与 {name} 的 AI 直接换座','Swap seats with {name} (AI)'],
  swapHuman:['向 {name} 申请换座','Request a seat swap with {name}'],
  ask:['申请交换座位','Request seat swap'],
  askDetails:['你在 {from} 号。{name} 同意后，你们将交换座位。','You are in seat {from}. You will swap seats if {name} agrees.'],
  incoming:['{name} 想和你交换座位','{name} would like to swap seats'],
  outgoing:['等待 {name} 同意换座','Waiting for {name} to agree'],
  shuffleTitle:['随机排座','Shuffle seats'],
  shuffleIntro:['所有真人同意后才会重新分配座位。你的确认将算作第一票。','Seats will be shuffled once every human agrees. Your confirmation counts as the first vote.'],
  shuffleSolo:['将随机分配你和 AI 的座位。','Your seat and the AI seats will be randomly reassigned.'],
  proposeShuffle:['发起随机排座','Propose shuffle'],
  shuffleNow:['确认随机排座','Shuffle now'],
  shuffleProposal:['{name} 提议随机排座','{name} proposed shuffling the seats'],
  consents:['{yes}/{total} 人已同意','{yes}/{total} agreed'],
  accepted:['你已同意','You agreed'],
  accept:['同意','Accept'], decline:['拒绝','Decline'], cancel:['撤回申请','Cancel request'],
  aboutSeats:['点空位入座，点玩家换座。','Select an empty seat to move, or a player to swap.'],
  manage:['调整 AI 座位','Move AI seats'],
  manageTip:['选择一名 AI，移到空位或与另一名 AI 换座。','Move an AI to an empty seat or swap two AI players.'],
  changed:['座位已更新，请重新选择。','The seating has changed. Choose a seat again.'],
  complete:['座位已更新','Seats updated'], closed:['排座申请已结束','Seating request closed'], expired:['排座申请已超时','Seating request expired'],
  pending:['请先处理当前的座位申请。','Complete the current seating request first.'],
};

function text(s,key,vars={}) {
  return labels[key][s.ctx.lang==='en'?1:0].replace(/\{(\w+)\}/g,(_,name)=>String(vars[name]??''));
}
const occupantAt = (view,number) => view.players.find(person=>person.seat===number);
const myRequest = s => s.v.private.seatRequest;

export function lobbySeat(s,p,n,geometry,classes,status) {
  const {v,t}=s;
  const own=p?.id===v.me;
  const name=p?playerName(s,p.id):'';
  const manage=canManagePlayer(s,p);
  const label=manage?t('managePlayer',{name}):own?status:p?text(s,p.isBot?'swapBot':'swapHuman',{name})+' · '+t(p.ready?'ready':'notReady'):text(s,'take',{n});
  const hostLabel=!own && p?.id===v.hostId ? ' · '+t('host') : '';
  const disabled=!own&&!manage&&myRequest(s)?' disabled':'';
  const identity=' data-seat-occupant="'+esc(p?.id||'')+'"';
  const title=' aria-label="'+esc(label+hostLabel)+'" title="'+esc(label+hostLabel)+'"';
  const plaque='<button type="button" data-lobby-plaque="'+n+'" tabindex="-1" aria-hidden="true" class="rt-seat-plaque rt-seat-number '+classes+'" data-plaque-seat="'+n+'"'+geometry+identity+disabled+'><span>'+n+'</span></button>';
  const target='data-lobby-seat="'+n+'"'+identity+title+disabled;
  if(!p)return plaque+'<button type="button" class="rt-seat empty" data-seat-number="'+n+'" '+target+geometry+'><span class="rt-empty-name">'+esc(t('empty'))+'</span></button>';
  const badge=p.isBot?'<small class="rt-bot-badge" aria-hidden="true">AI</small>':'';
  const ready=p.ready?'<span class="ls-ready" aria-label="'+esc(t('ready'))+'" title="'+esc(t('ready'))+'">'+icon('check',10)+'</span>':'';
  return plaque+'<div class="rt-seat occupied '+classes+'" data-seat-id="'+esc(p.id)+'" data-seat-number="'+n+'"'+geometry+'>'
    +'<button type="button" class="rt-name-target" data-public-seat="'+esc(p.id)+'" '+target+'><strong class="rt-seat-name">'+esc(p.name)+'</strong>'+badge+'</button>'
    +ready+(p.online?'':'<span class="rt-disconnected" role="img" aria-label="'+esc(t('offline'))+'">!</span>')+'</div>';
}

function requestNotice(s,req) {
  const title=req.kind==='shuffle'?text(s,'shuffleProposal',{name:playerName(s,req.from)})
    :text(s,req.from===s.v.me?'outgoing':'incoming',{name:playerName(s,req.from===s.v.me?req.to:req.from)});
  const accepted=req.accepted.includes(s.v.me);
  const detail=req.kind==='shuffle'?text(s,'consents',{yes:req.accepted.length,total:req.required.length}):'';
  let controls='';
  if(req.from===s.v.me)controls=btn('cancelSeatRequest',text(s,'cancel'));
  else if(!accepted)controls=btn('acceptSeatRequest',text(s,'accept'),'check','primary')+btn('declineSeatRequest',text(s,'decline'));
  else controls='<span>'+esc(text(s,'accepted'))+'</span>';
  return '<div class="ls-notice" data-seat-request="'+esc(req.kind)+'" data-request-id="'+esc(req.id)+'"><div role="status"><strong>'+esc(title)+'</strong><small>'
    +(detail?esc(detail)+' · ':'')+'<span role="timer" aria-live="off" data-seat-deadline="'+Number(req.expiresAt)+'"></span></small></div><div class="ls-controls">'+controls+'</div></div>';
}
export function lobbySeatTools(s) {
  const {v,t}=s, req=myRequest(s);
  if(req)return requestNotice(s,req);
  const host=v.me===v.hostId,bots=v.players.filter(p=>p.isBot).length;
  const movableBots=bots>0&&(bots>1||v.players.length<v.settings.capacity);
  const controls=(host&&movableBots?btn('arrangeSeats',text(s,'manage'),'users'):'')
    +(host&&v.players.length>1?btn('shuffleSeats',t('shuffleSeats'),'star'):'');
  return '<div class="rt-seat-tools ls-tools"><small>'+esc(isOnlineHost(s)?t('seatMenu'):text(s,'aboutSeats'))+'</small>'+controls+'</div>';
}

export function resetBotDestination(s,id) {
  s.seatTarget=id;
  s.seatNumber=s.v.players.find(p=>p.id===id)?.seat||0;
  s.seatOccupant=id;
}
export function pickBotDestination(s,n) {
  s.seatNumber=n;
  s.seatOccupant=occupantAt(s.v,n)?.id??null;
}

export function seatingModal(s) {
  const {v,t}=s;
  if(v.phase!=='lobby')return null;
  if(s.modal==='askSeatSwap') {
    const p=occupantAt(v,s.swapSeat);
    const valid=!!p && p.id===s.swapTarget && !myRequest(s);
    return [text(s,'ask'),'<p>'+esc(valid?text(s,'askDetails',{from:v.players.find(p=>p.id===v.me).seat,name:playerName(s,p.id)}):text(s,'changed'))+'</p><div class="rt-actions">'
      +btn('requestSeatSwap',text(s,'ask'),'users','primary',!valid)+btn('close',t('cancel'))+'</div>'];
  }
  if(s.modal==='shuffleConfirm') {
    const several=v.players.filter(p=>!p.isBot).length>1;
    return [text(s,'shuffleTitle'),'<p>'+esc(text(s,several?'shuffleIntro':'shuffleSolo'))+'</p><div class="rt-actions">'
      +btn('confirmShuffle',text(s,several?'proposeShuffle':'shuffleNow'),'star','primary',!!myRequest(s))+btn('close',t('cancel'))+'</div>'];
  }
  if(s.modal==='arrangeSeats'){
    const bots=v.players.filter(p=>p.isBot),target=bots.find(p=>p.id===s.seatTarget),dest=occupantAt(v,s.seatNumber);
    const opts=Array.from({length:v.settings.capacity},(_,i)=>i+1).filter(n=>!occupantAt(v,n)||occupantAt(v,n).isBot);
    const valid=target&&opts.includes(s.seatNumber)&&(dest?.id??null)===s.seatOccupant&&target.seat!==s.seatNumber&&!myRequest(s);
    return [text(s,'manage'),'<p>'+esc(text(s,'manageTip'))+'</p><label class="rt-field"><span>AI</span><select data-room-input="seatTarget">'
      +bots.map(p=>option(p.id,playerName(s,p.id),p.id===s.seatTarget)).join('')+'</select></label><label class="rt-field"><span>'+esc(t('destination'))+'</span><select data-room-input="seatNumber">'
      +opts.map(n=>{const p=occupantAt(v,n);return option(n,p?playerName(s,p.id):t('seatOpen',{n}),n===s.seatNumber)}).join('')+'</select></label>'
      +btn('moveSeat',t('moveSeat'),'check','primary',!valid)];
  }
  return null;
}

// The clicked control carries the occupant seen by the player so concurrent changes
// cannot silently turn an empty-seat move into a swap with a newly arrived player.
export function selectLobbySeat(s,el,act,draw) {
  if(s.busy||s.v.phase!=='lobby')return;
  const seat=Number(el.dataset.lobbySeat||el.dataset.lobbyPlaque);
  const occupant=el.dataset.seatOccupant||null, p=occupantAt(s.v,seat);
  if((p?.id??null)!==occupant){s.ctx.toast(text(s,'changed'));return;}
  if(p?.id===s.v.me){s.readbackId=p.id;s.modal='seatReadback';draw(s);return;}
  if(canManagePlayer(s,p)){
    s.managedId=p.id;s.swapTarget=p.id;s.swapSeat=p.seat;s.modal='managePlayer';draw(s);return;
  }
  if(myRequest(s)){s.ctx.toast(text(s,'pending'));return;}
  if(!p||p.isBot){act(s,'takeSeat',{seat,occupant});return;}
  s.swapTarget=p.id;s.swapSeat=seat;s.modal='askSeatSwap';draw(s);
}

export function seatingAction(s,key,el,act,draw) {
  if(s.v.phase!=='lobby')return false;
  const req=myRequest(s), close=()=>{s.modal=null;};
  switch(key){
    case 'requestSeatSwap':act(s,'requestSeatSwap',{target:s.swapTarget,seat:s.swapSeat},close);break;
    case 'shuffleSeats':s.modal='shuffleConfirm';draw(s);break;
    case 'confirmShuffle':act(s,'shuffleSeats',{},close);break;
    case 'arrangeSeats':{
      const bot=s.v.players.find(p=>p.isBot);
      if(bot){resetBotDestination(s,bot.id);s.modal='arrangeSeats';draw(s);}
      break;
    }
    case 'moveSeat':act(s,'moveSeat',{target:s.seatTarget,seat:s.seatNumber,occupant:s.seatOccupant},close);break;
    case 'acceptSeatRequest':
    case 'declineSeatRequest':
    case 'cancelSeatRequest':{
      const id=el?.closest('[data-request-id]')?.dataset.requestId;
      if(!req||req.id!==id||Date.now()>=req.expiresAt)break;
      if(key==='cancelSeatRequest')act(s,'cancelSeatRequest',{id});
      else act(s,'respondSeatRequest',{id,accept:key==='acceptSeatRequest'});
      break;
    }
    default:return false;
  }
  return true;
}

export function refreshSeatTimer(s) {
  const timer=s.root.querySelector('[data-seat-deadline]');
  if(!timer)return;
  const seconds=Math.max(0,Math.ceil((Number(timer.dataset.seatDeadline)-Date.now())/1000));
  timer.textContent=s.t(seconds?'timerLeft':'timerDone',{n:seconds});
  if(!seconds)for(const el of timer.closest('[data-seat-request]').querySelectorAll('button'))el.disabled=true;
}
export function seatingUpdate(s,previous) {
  if(previous?.phase!=='lobby'||s.v.phase!=='lobby'||previous.code!==s.v.code)return;
  const before=previous.private.seatRequest,after=myRequest(s);
  if(after && after.id!==before?.id && ['askSeatSwap','arrangeSeats','shuffleConfirm'].includes(s.modal))s.modal=null;
  if(s.modal==='arrangeSeats'){
    const selected=s.v.players.find(p=>p.isBot&&p.id===s.seatTarget);
    const dest=occupantAt(s.v,s.seatNumber)?.id??null;
    if(!selected||dest!==s.seatOccupant||s.seatNumber>s.v.settings.capacity){
      const bot=selected??s.v.players.find(p=>p.isBot);
      if(bot)resetBotDestination(s,bot.id);else s.modal=null;
    }
  }
  if(before && !after){
    const moved=before.kind==='swap' && occupantAt(s.v,before.fromSeat)?.id===before.to && occupantAt(s.v,before.toSeat)?.id===before.from;
    s.ctx.toast(text(s,moved?'complete':Date.now()>=before.expiresAt?'expired':'closed'));
  }
}
