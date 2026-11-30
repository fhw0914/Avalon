import {btn,esc,icon,playerName} from './room-format.js';
import {publicAttempts} from './match-records.js';

export function isOnlineHost(s) {
  return !s.ctx.local && !s.ctx.session?.local && s.v.me===s.v.hostId && Array.isArray(s.v.private.bans);
}

export function canManagePlayer(s,player) {
  return isOnlineHost(s) && !!player && player.id!==s.v.me && !player.accessRevoked &&
    s.v.phase!=='ended' && (!player.isBot || s.v.phase==='lobby');
}

export function playerMenu(s) {
  const {v,t}=s, player=v.players.find(p=>p.id===s.managedId);
  if(!canManagePlayer(s,player))return null;
  const lobby=v.phase==='lobby';
  const swap=lobby?btn('manageSwap',t('requestSwap'),'users','secondary',!!v.private.seatRequest):'';
  const offer=lobby && !player.isBot?btn('offerHost',t('transferHost'),'crown','secondary',!player.online || !!v.private.hostTransfer):'';
  const ban=player.isBot?'':btn('banPlayer',t('removeBan'),'lock','danger');
  return [t('managePlayer',{name:playerName(s,player.id)}),'<div class="rm-seat-menu">'+swap+offer+
    btn('removePlayer',t('remove'),'leave','danger')+ban+'</div>'];
}

export function removalConfirmation(s) {
  const {v,t}=s, player=v.players.find(p=>p.id===s.managedId);
  if(!canManagePlayer(s,player))return null;
  const label=s.banTarget?'removeBan':'remove';
  const consequence=v.phase==='lobby'?'':'<p>'+esc(t(v.settings.takeover?'hostTakeover':'expelEndsGame'))+'</p>';
  return [t(label),'<p>'+esc(t(s.banTarget?'banConfirm':'removeConfirm',{name:playerName(s,player.id)}))+'</p>'+consequence+
    '<div class="rt-actions">'+btn('doKick',t(label),'leave','danger')+btn('close',t('cancel'))+'</div>'];
}

export function managementSettings(s) {
  if(!isOnlineHost(s))return '';
  const {v,t}=s, bans=v.private.bans;
  const rows=bans.map(b=>'<li><strong>'+esc(b.name)+'</strong><button class="rt-btn rt-secondary" type="button" data-unban="'+esc(b.id)+'">'+esc(t('liftBan'))+'</button></li>').join('');
  const close=['lobby','ended'].includes(v.phase);
  const seats=close?'':'<ul>'+v.players.filter(p=>canManagePlayer(s,p)).map(p=>'<li><strong>'+esc(playerName(s,p.id))+'</strong><button class="rt-btn rt-secondary" type="button" data-manage-seat="'+esc(p.id)+'">'+esc(t('management'))+'</button></li>').join('')+'</ul>';
  return seats+'<section class="rm-settings"><h3>'+esc(t('banList'))+'</h3>'+
    (rows?'<ul>'+rows+'</ul>':'<p>'+esc(t('banEmpty'))+'</p>')+
    '<p class="rt-help">'+esc(t('banHint'))+'</p></section><div class="rt-settings-footer">'+
    btn(close?'promptCloseRoom':'promptEndGame',t(close?'closeRoom':'endGame'),close?'leave':'flag','danger')+'</div>';
}

export function roomNotices(s,now=Date.now()) {
  const {v,t}=s, offer=v.private.hostTransfer, life=v.lifecycle;
  let markup='';
  if(offer && now<offer.expiresAt) {
    const incoming=offer.to===v.me;
    const who=playerName(s,incoming?offer.from:offer.to);
    markup='<div class="rm-notice" data-host-offer="'+esc(offer.id)+'"><span>'+icon('crown',16)+esc(t(incoming?'hostOffer':'waitingHost',{name:who}))+'</span>'+
      (incoming?'<div>'+btn('acceptHost',t('acceptHost'),'check','primary')+btn('declineHost',t('declineHost'))+'</div>':'')+'</div>';
  }
  if(!life || !Number.isFinite(life.expiresAt))return markup;
  const minutes=Math.ceil((life.expiresAt-now)/60000);
  const idle=life.reason==='idle';
  const idleStage=idle && (life.idle===true || Number.isFinite(life.idleAt) && now>=life.idleAt);
  if(minutes>5 && !idleStage)return markup;
  const reason=minutes<=0?'checkingExpiry':idle?(minutes>5?'idleNotice':'expiryIdle'):
    life.reason==='lobby-age'?'expiryLobby':life.reason==='empty'?'expiryEmpty':'expiryHard';
  return markup+'<div class="rm-notice" data-life-warning="'+esc(life.reason)+'" data-urgent="'+(minutes<=1)+'"><span>'+
    icon('clock',17)+esc(t(reason,{n:Math.max(1,minutes)}))+'</span>'+
    (minutes>0 && idle && life.canExtend?btn('keepRoom',t('keepRoom'),'check','secondary',s.busy||s.ctx.offline):'')+'</div>';
}

export function downloadMatch(view) {
  if(view.phase!=='ended')return;
  const record={room:view.code,game:view.gameId,startedAt:view.startedAt,endedAt:view.endedAt,winner:view.winner,ending:view.ending,
    seats:view.players.map(({id,name,seat})=>({id,name,seat,...(view.revealed?.[id]?{role:view.revealed[id]}:{})})),
    proposals:publicAttempts(view.history,view.results),
    chat:view.chat.filter(m=>m.channel!=='evil').map(({at,event,data,playerId,seat,text,bilingual})=>({at,event,data,playerId,seat,text,bilingual}))};
  const blob=new Blob([JSON.stringify(record,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download='Avalon-'+view.code+'-'+view.gameId+'.json';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}
