import {esc,icon,playerName} from './room-format.js';
import {recordsText} from './records-i18n.js';

const clampWidth=n=>Math.min(46,Math.max(26,Number(n)||33.33));
export {clampWidth};
const tabs=['overview','proposals','chat'];
const text=(s,k,p)=>recordsText(s.ctx.lang,k,p);
const badge=(name,style='')=>'<span class="rr-badge '+style+'">'+esc(name)+'</span>';

function teamChanges(initial,team) {
  if(!Array.isArray(initial))return null;
  return {added:team.filter(id=>!initial.includes(id)),removed:initial.filter(id=>!team.includes(id))};
}

// Derive a public ledger from settled proposals and aggregate quest results only.
// A rejected targeted quest can change number before the next attempt. In older
// saves the rejection track supplies the ordinal and the initial team was not saved.
export function publicAttempts(history=[],results=[]) {
  let ordinal=1;
  const scores=new Map();
  let good=0,evil=0;
  results.forEach((r,i)=>{if(r.success)good++;else evil++;scores.set(i,[r.goodScore??good,r.evilScore??evil]);});
  return history.map((h,index)=>{
    const questIndex=h.approved ? results.findIndex(r=>
      r.id && h.id ? r.id===h.id : r.quest===h.quest) : -1;
    const r=results[questIndex];
    const row={index,quest:h.quest,attempt:h.attempt??ordinal,leaderId:h.leaderId,
      initialTeam:Array.isArray(h.initialTeam)?[...h.initialTeam]:null,
      changes:teamChanges(h.initialTeam,h.team),
      team:[...h.team],votes:Object.fromEntries(Object.entries(h.votes??{}).filter(([,v])=>typeof v==='boolean')),
      approved:!!h.approved,questIndex,
      mission:r?{team:[...r.team],success:!!r.success,failCount:r.failCount,successCount:r.successCount,score:scores.get(questIndex)}:null};
    row.yes=Object.values(row.votes).filter(Boolean).length;
    row.no=Object.keys(row.votes).length-row.yes;
    ordinal=h.approved?1:ordinal+1;
    return row;
  });
}
const seat=(s,id)=>s.v.players.find(p=>p.id===id)?.seat??'–';
function seats(s,ids,compact=false) {
  if(!ids)return '<span class="rr-muted">'+esc(text(s,'notRecorded'))+'</span>';
  return ids.map(id=>{
    const name=playerName(s,id),n=seat(s,id),player=s.v.players.find(p=>p.id===id);
    return '<span class="rr-seat'+(compact?' compact':'')+'" title="'+esc(name)+'" aria-label="'+esc(name)+'"><b>'+esc(n)+'</b>'+
      (compact?'':'<span>'+esc(player?.name??name)+'</span>')+'</span>';
  }).join('');
}
function status(s,row) {
  if(row.mission)return badge(s.t(row.mission.success?'success':'fail'),row.mission.success?'success':'fail');
  return badge(s.t(row.approved?'approved':'rejected'),row.approved?'passed':'rejected');
}
function field(s,key,label,body) {
  return '<div class="rr-field"><dt>'+esc(text(s,label))+'</dt><dd data-record-field="'+key+'">'+body+'</dd></div>';
}
function changeFields(s,changes) {
  if(!changes||!changes.added.length&&!changes.removed.length)
    return field(s,'changes','changes',esc(text(s,changes?'unchanged':'notRecorded')));
  return (changes.removed.length?field(s,'removed','removed',seats(s,changes.removed)):'')+
    (changes.added.length?field(s,'added','added',seats(s,changes.added)):'');
}

function activeProposal(s) {
  const {v}=s;
  if(!['propose','initialTeam','discussion','freeDiscussion','finalTeam','vote'].includes(v.phase)||!Array.isArray(v.team))return '';
  const opening=['propose','initialTeam'].includes(v.phase);
  const initial=opening?null:v.initialTeam, locked=v.phase==='vote', changes=teamChanges(initial,v.team);
  let fields=field(s,'leader','leader',seats(s,[v.leaderId]));
  if(initial?.length)fields+=field(s,'initial','initial',seats(s,initial));
  if(opening||locked||v.phase==='finalTeam'||v.settings.voiceMode==='free'){
    fields+=field(s,locked?'final':'draft',locked?'final':'currentDraft',v.team.length?seats(s,v.team):'—');
    if(initial?.length)fields+=changeFields(s,changes);
  }
  return '<section class="rr-quest-group rr-active-proposal" data-active-proposal><h3>'+esc(text(s,'inProgress'))+' · '+esc(s.t('questAttempt',{q:v.quest,a:v.attempt||1}))+'</h3><dl>'+fields+'</dl></section>';
}
function voteList(s,row,yes) {
  const values=Object.entries(row.votes).filter(([,value])=>value===yes).sort(([a],[b])=>Number(seat(s,a))-Number(seat(s,b)));
  return '<div class="rr-vote-line '+(yes?'yes':'no')+'"><b>'+icon(yes?'check':'cross',14)+esc(text(s,yes?'yes':'no'))+' <span data-record-field="'+(yes?'yes':'no')+'">'+values.length+'</span></b><div>'+
    (values.length?values.map(([id])=>'<span data-record-seat="'+esc(seat(s,id))+'" data-record-vote="'+(yes?'yes':'no')+'">'+seats(s,[id])+'</span>').join(''):'—')+'</div></div>';
}
function detail(s,row,latest) {
  const m=row.mission,q=s.t('quest',{n:row.quest});
  const open=s.records.has(String(row.index)) || (latest && !s.closedRecords.has(String(row.index)));
  const result=m?'<section class="rr-mission '+(m.success?'success':'fail')+'"><h4>'+icon(m.success?'shield':'swords',16)+esc(text(s,'mission'))+' '+status(s,row)+'</h4><dl>'+
    field(s,'members','members',seats(s,m.team))+
    field(s,'successCount','successful',String(m.successCount))+field(s,'failCount','failCards',String(m.failCount))+
    field(s,'score','score',esc(s.t('score',{g:m.score[0],e:m.score[1]})))+
    '</dl><button class="rt-text-btn" type="button" data-open-mission="'+row.questIndex+'">'+esc(s.t('viewQuestResult'))+'</button></section>':'';
  return '<details class="rr-attempt'+(latest?' latest':'')+'" data-attempt-index="'+row.index+'" data-record="'+row.index+'" '+(open?'open':'')+'>'+
    '<summary data-record-summary="'+row.index+'"><span><strong>'+esc(text(s,'round',{n:row.attempt}))+'</strong> '+(latest?'<small>'+esc(text(s,'latest'))+'</small>':'')+
    '</span>'+badge(s.t(row.approved?'approved':'rejected'),row.approved?'passed':'rejected')+'</summary><div class="rr-detail">'+
    '<dl>'+field(s,'leader','leader',seats(s,[row.leaderId]))+field(s,'initial','initial',seats(s,row.initialTeam))+field(s,'final','final',seats(s,row.team))+changeFields(s,row.changes)+'</dl>'+
    '<h4>'+esc(text(s,'publicBallots'))+'</h4>'+voteList(s,row,true)+voteList(s,row,false)+
    '<button class="rt-text-btn" type="button" data-open-vote="'+row.index+'" aria-label="'+esc(q+' · '+text(s,'round',{n:row.attempt})+' · '+s.t('viewVoteResult'))+'">'+esc(s.t('viewVoteResult'))+'</button>'+result+'</div></details>';
}
function empty(s) {
  return '<div class="rr-empty">'+icon('flag',29)+'<strong>'+esc(text(s,'noVotes'))+'</strong><p>'+esc(text(s,'noVotesHint'))+'</p></div>';
}
function overview(s,rows) {
  if(!rows.length)return empty(s);
  return '<div class="rr-table-wrap"><table class="rr-overview"><thead><tr>'+['quest','leader','team','ballots','failCards','outcome'].map(k=>'<th scope="col">'+esc(text(s,k))+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map((r,i)=>'<tr data-overview-index="'+r.index+'" class="'+(i===rows.length-1?'latest':'')+'"><th scope="row">'+
      '<button type="button" data-ledger-link="'+r.index+'" title="'+esc(text(s,'summary'))+'" aria-label="'+esc(s.t('quest',{n:r.quest})+' · '+text(s,'round',{n:r.attempt}))+'">'+r.quest+'<small>·'+r.attempt+'</small></button></th>'+
      '<td>'+seats(s,[r.leaderId],true)+'</td><td><span class="rr-numbers">'+seats(s,r.team,true)+'</span></td><td aria-label="'+esc(s.t('votesSummary',{y:r.yes,n:r.no}))+'">'+r.yes+' / '+r.no+'</td>'+
      '<td>'+(r.mission?r.mission.failCount:'—')+'</td><td>'+status(s,r)+'</td></tr>').join('')+'</tbody></table></div>';
}
function proposals(s,rows) {
  const live=activeProposal(s);
  if(!rows.length)return live||empty(s);
  // Keep chronology, even if targeting returns to the same quest after intervening proposals.
  const groups=[];
  for(const row of rows) {
    if(groups.at(-1)?.quest!==row.quest)groups.push({quest:row.quest,rows:[]});
    groups.at(-1).rows.push(row);
  }
  return live+groups.map(g=>'<section class="rr-quest-group"><h3>'+esc(s.t('quest',{n:g.quest}))+'</h3>'+g.rows.map(r=>detail(s,r,r.index===rows.length-1)).join('')+'</section>').join('');
}
function recent(s,rows,compact=false) {
  const latest=rows.at(-1);
  if(!latest)return compact?'':'<div class="rr-stage-line">'+icon('clock',15)+esc(s.t(s.v.phase))+'</div>';
  const resolved=rows.findLast(r=>r.mission);
  const name=r=>s.t('quest',{n:r.quest})+' · '+text(s,'round',{n:r.attempt});
  if(compact){
    const r=resolved??latest;
    return '<small>'+esc(s.t('quest',{n:r.quest}))+' · '+esc(s.t(r.mission?(r.mission.success?'success':'fail'):(r.approved?'approved':'rejected')))+'</small>';
  }
  return '<div class="rr-recent" data-records-latest><button type="button" data-ledger-link="'+latest.index+'"><small>'+esc(text(s,'mostRecentVote'))+'</small><b>'+esc(name(latest))+'</b>'+
    badge(s.t(latest.approved?'approved':'rejected'),latest.approved?'passed':'rejected')+'</button>'+
    (resolved?'<button type="button" data-open-mission="'+resolved.questIndex+'"><small>'+esc(text(s,'mostRecentQuest'))+'</small><b>'+esc(s.t('quest',{n:resolved.quest}))+'</b>'+status(s,resolved)+'</button>':'')+'</div>';
}
export function renderRecordPanel(s,chat) {
  const rows=publicAttempts(s.v.history,s.v.results);
  const key=s.tab==='chat'?'chat':s.tab==='proposals'?'proposals':'overview';
  const flags=s.drawer&&s.narrow?' role="dialog" aria-modal="true"':' role="region"';
  const tabStrip=tabs.map(k=>'<button type="button" role="tab" id="records-tab-'+k+'" aria-controls="records-tab-content" aria-selected="'+(key===k)+'" tabindex="'+(key===k?'0':'-1')+'" data-records-tab="'+k+'">'+esc(text(s,k))+'</button>').join('');
  return '<section class="rr-panel" id="records-panel" data-records-panel aria-label="'+esc(text(s,'title'))+'"'+flags+'><header class="rr-heading"><h2>'+icon('book',20)+esc(text(s,'title'))+'</h2><div>'+
    '<button class="rr-note-btn" data-records-notes type="button" aria-label="'+esc(text(s,'notes'))+'" title="'+esc(text(s,'notes'))+'">'+icon('notes',17)+'</button>'+
    '<button class="rr-hide" data-records-collapse type="button" aria-expanded="true" aria-label="'+esc(text(s,'collapse'))+'" title="'+esc(text(s,'collapse'))+'">−</button>'+
    '<button class="rr-close" data-records-close type="button" aria-label="'+esc(text(s,'close'))+'">'+icon('cross',16)+'</button></div></header>'+
    '<div class="rr-tabs" role="tablist" aria-label="'+esc(text(s,'title'))+'">'+tabStrip+'</div>'+recent(s,rows)+
    '<div class="rr-body'+(key==='chat'?' rr-chat-body':'')+'" id="records-tab-content" role="tabpanel" aria-labelledby="records-tab-'+key+'" data-records-scroll data-room-scroll="records-'+key+'">'+
    (key==='overview'?overview(s,rows):key==='proposals'?proposals(s,rows):chat)+'</div></section>';
}
export function recordLauncher(s) {
  const rows=publicAttempts(s.v.history,s.v.results);
  return '<button class="rr-launch" type="button" data-records-open aria-controls="records-panel" aria-expanded="'+s.drawer+'">'+icon('book',20)+'<strong>'+esc(text(s,'title'))+'</strong>'+recent(s,rows,true)+'</button>';
}
export function collapsedRail(s) {
  return '<button class="rr-collapsed" type="button" data-records-collapse aria-controls="records-panel" aria-expanded="false" title="'+esc(text(s,'expand'))+'">'+icon('book',18)+'<span>'+esc(text(s,'title'))+'</span></button>';
}
