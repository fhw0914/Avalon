import {btn,count,esc,icon,option,playerName} from './room-format.js';
import {teamPhase,discussionPanel} from './round-panels.js';

function stageText(s,key,fields) {
  return '<span class="v4-action-status">'+esc(s.t(key,fields))+'</span>';
}
function targetSelect(s,ids) {
  return '<label class="v4-select"><span>'+esc(s.t('chooseTarget'))+'</span><select data-room-input="target">'+option('','—',!s.target)+ids.map(id=>option(id,playerName(s,id),id===s.target)).join('')+'</select></label>';
}
export function assassination(s) {
  const {v,t}=s;
  return '<div class="v4-event-head evil">'+icon('sword',34)+'<h3>'+esc(t('assassinate'))+'</h3></div>'
    +(v.private.role==='assassin'?'<p>'+esc(t('assassinHint'))+'</p>'+targetSelect(s,v.private.assassinTargets)+btn('strike',t('strike'),'sword','danger',!s.target):
      '<p>'+esc(t('assassinWait'))+'</p>')+btn('close',t('backTable'),'shield');
}
export function victory(s) {
  const {v,t}=s,good=v.winner==='good';
  if(!v.winner)return '<div class="v4-event-head">'+icon('flag',30)+'<h3>'+esc(t('gameAborted'))+'</h3></div>';
  return '<div class="v4-event-head '+(good?'good':'evil')+'">'+icon(good?'cup':'swords',34)+'<h3 class="rt-victory">'+esc(t(good?'goodWin':'evilWin'))+'</h3></div>'
    +'<p>'+esc(t(v.ending))+'</p>'+(v.targetId?'<p>'+esc(t('target'))+' · '+esc(playerName(s,v.targetId))+'</p>':'');
}
export function phaseActions(s) {
  const {v,t}=s,p=v.private,me=v.players.find(player=>player.id===v.me);
  const ready=count(v.players,player=>player.ready), n=v.settings.capacity;
  let html='';
  switch(v.phase){
    case 'lobby':
      html=stageText(s,'readyCount',{n:ready,total:n});
      if(v.me===v.hostId&&v.players.length<n)html+=btn('fillBots',t('fillBotsShort'),'users');
      html+=btn('ready',t(me.ready?'unready':'readyButton'),'check',me.ready?'secondary':'primary');
      if(v.me===v.hostId)html+=btn('start',t('start'),'swords','primary',ready!==n);
      break;
    case 'reveal':
      html=stageText(s,'awaitingReveal',{n:count(v.players,player=>player.confirmed),total:v.players.length});
      if(!me.confirmed)html+=btn('showCard',t('showCard'),'eye','primary');
      break;
    case 'propose':case 'initialTeam':case 'finalTeam':
      html=teamPhase(s);break;
    case 'discussion':case 'freeDiscussion':
      html=discussionPanel(s);break;
    case 'vote':
      html=stageText(s,'voteCount',{n:count(v.players,player=>player.voted),total:v.players.length});
      html+=p.voted?stageText(s,'voteSaved'):btn('approve',t('approve'),'check','primary')+btn('reject',t('reject'),'cross');
      break;
    case 'voteReveal':case 'missionReveal':
      html=btn('viewReveal',t(v.phase==='voteReveal'?'viewVoteResult':'viewQuestResult'),'eye');break;
    case 'mission':
      html=stageText(s,'cardsCount',{n:v.submissions,total:v.team.length});
      if(p.submitted)html+=stageText(s,'cardSaved');
      else if(v.team.includes(v.me))html+=btn('playSuccess',t('playSuccess'),'check','primary')+(p.faction==='evil'?btn('playFail',t('playFail'),'cross','danger'):'');
      break;
    case 'lady':
      html=v.ladyId===v.me?targetSelect(s,v.players.filter(player=>player.id!==v.me&&!v.ladyUsed.includes(player.id)).map(player=>player.id))+btn('inspect',t('inspectButton'),'water','primary',!s.target):
        stageText(s,'ladyWait',{name:playerName(s,v.ladyId)});
      break;
    case 'assassinate':
      html=btn('viewShowdown',t(p.role==='assassin'?'strike':'assassinate'),'sword',p.role==='assassin'?'danger':'secondary');break;
    case 'ended':
      html=btn('viewVictory',t('showResult'),'cup')+btn('rematch',t('rematch'),'swords','primary');break;
  }
  const deadline=v.phase==='vote'&&v.settings.voteSeconds?v.phaseSince+v.settings.voteSeconds*1000:
    v.phase==='propose'&&v.settings.speechSeconds?v.phaseSince+v.settings.speechSeconds*1000:null;
  if(deadline)html+='<span class="v4-clock" data-room-countdown="'+deadline+'"></span>';
  return '<div class="v4-actions rt-phase-'+esc(v.phase)+'" data-phase-actions>'+html+'</div>';
}
