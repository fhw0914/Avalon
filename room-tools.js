import {btn,esc,icon,playerName} from './room-format.js';
import {isOnlineHost} from './room-management.js';

const categories=[
  ['settings','options','gear'],
  ['prefs','personalAudio','user'],
  ['help','helpRules','book'],
];

export function roomToolTitle(s,action,key) {
  if(action==='settings'){
    if(s.v.me!==s.v.hostId)return s.t('roomInfo');
    if(s.v.phase!=='lobby')return s.t(isOnlineHost(s)?'management':'roomInfo');
  }
  return s.t(key);
}
export function roomToolbar(s) {
  const items=s.narrow?[['moreTools','moreTools','more']]:categories;
  return items.map(([action,key,glyph])=>{
    const label=esc(roomToolTitle(s,action,key));
    const expanded=s.modal===action || s.menuPath?.some(entry=>entry.modal===action);
    return '<button type="button" data-room-action="'+action+'" class="v4-tool" title="'+label+'" aria-label="'+label+
      '" aria-haspopup="dialog" aria-expanded="'+!!expanded+'">'+icon(glyph,18)+'<span class="v7-tool-label">'+label+'</span></button>';
  }).join('');
}

export function moreTools(s) {
  return '<div class="v7-more-list">'+categories.map(([action,key,glyph])=>
    '<button type="button" class="rt-btn rt-secondary" aria-haspopup="dialog" data-room-action="'+action+'">'+icon(glyph,19)+
    '<span>'+esc(roomToolTitle(s,action,key))+'</span>'+icon('chevron',15)+'</button>').join('')+'</div>';
}

export function roomSettingsTabs(s) {
  const {v}=s;
  const editable=v.me===v.hostId && v.phase==='lobby';
  return ['roomInfo',...(editable?['ruleSettings','aiPlayers','voiceRoom']:[]),...(isOnlineHost(s)?['management']:[])];
}

export function roomInfo(s) {
  const {v,t}=s,local=s.ctx.local||s.ctx.session?.local;
  const facts=[
    [t('host'),playerName(s,v.hostId)],
    [t('capacity'),t('seatsTaken',{n:v.players.length,total:v.settings.capacity})],
    [t('voiceMode'),t(v.settings.voiceMode==='free'?'free':'sequential')],
    ...(v.settings.voiceMode==='free'?[]:[[t('voiceTurnSeconds'),v.settings.voiceTurnSeconds?t('sec',{n:v.settings.voiceTurnSeconds}):t('unlimited')]]),
    [t('preset'),t(v.settings.preset)],
  ];
  const current='<section class="v7-panel-group"><h3>'+esc(t('currentSetup'))+'</h3>'+
    '<dl class="v7-room-facts">'+facts.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>'+
    (v.phase!=='lobby'?'<p class="rt-help" data-room-lock>'+icon('lock',14)+' '+esc(t('setupLocked'))+'</p>':'')+'</section>';
  const actions=btn('roster',t(v.revealed?'identities':'roster'),'users')+
    (local?'':btn('invite',t('invite'),'link')+btn('copyCode',t('copyCode'),'copy'))+
    btn('leave',t('leave'),'leave','danger');
  return current+'<section class="v7-panel-group"><h3>'+esc(t('roomActions'))+'</h3><div class="v7-room-actions">'+actions+'</div></section>';
}
