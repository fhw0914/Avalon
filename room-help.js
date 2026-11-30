import {roleCatalog} from './guide.js';
import {btn,esc,icon} from './room-format.js';

const phaseTips = {
  lobby:['点空座位入席，准备好后点「准备」。全员就绪时，由房主开局。','Choose an empty seat, then select Ready. The host starts once every seat is ready.'],
  reveal:['打开自己的身份牌，记住能认出的玩家，再确认身份。其他人看不到你的牌。','Open your own role card, note whom you recognize, then confirm. Other players cannot see your card.'],
  initialTeam:['队长点圆桌座位选择队员，可以选自己。确认初始车型后开始讨论。','The Leader selects seats on the table and may include themselves. Confirming the initial team opens discussion.'],
  propose:['队长在圆桌上选择队员。轮到投票时，所有玩家都要对同一支队伍表决。','The Leader chooses seats on the table. When the vote opens, everyone votes on that team.'],
  turn:['从队长的下一席顺时针发言。当前发言者点「结束发言」交给下一位，最后由队长总结。','Speak clockwise, starting after the Leader. The current speaker selects End turn to pass the floor. The Leader sums up last.'],
  open:['大家可以同时讨论初始车型。队长可调整队员，确认最终队伍后开始投票。','Everyone may discuss the initial team together. The Leader can change its members and confirm the final team for a vote.'],
  finalTeam:['队长可以点圆桌座位调整车型。确认后，全员将对锁定的最终队伍投票。','The Leader may change the selected seats. Confirming the final team locks the roster and opens the vote.'],
  vote:['先看圆桌中央的最终车型，再秘密投赞成或反对。每人一票，平票时队伍被否决。','Check the final team at the centre of the table, then privately approve or reject it. Each player has one vote. A tie rejects the team.'],
  voteReveal:['所有人的组队票已公开。通过后由入选队员执行任务。若否决，顺时针更换队长。连续第五次否决时坏人直接获胜。','Everyone’s team ballot is now public. An approved team goes on the Quest. After a rejection, leadership passes clockwise unless it was the fifth rejection.'],
  mission:['只有入选队员提交任务牌。好人必须出成功，坏人可以出成功或失败。','Only the selected players submit Quest cards. Good must play Success. Evil can play either Success or Fail.'],
  missionReveal:['查看成功牌和失败牌的总数。每张牌的提交者保密，历史任务结果可在对局记录中复查。','Read the totals for Success and Fail. Individual cards stay anonymous. Past Quest results remain in the game record.'],
  lady:['湖中仙女持有者选择一名符合条件的玩家，私下查看其阵营，再将仙女交给该玩家。','The holder chooses an eligible player, privately learns their loyalty, and passes the Lady of the Lake to them.'],
  assassinate:['三项任务成功后，坏人讨论，刺客指认一名好人。猜中梅林，坏人获胜。','After three successful Quests, Evil discusses and the Assassin chooses one Good player. Identifying Merlin wins the game for Evil.'],
  ended:['打开对局记录，复盘每次提名、投票和任务结果。需要留存记录时，可在房间关闭前下载。','Open the game record to review team proposals, ballots and Quest results. Download a copy before the room closes if you want to keep it.'],
};

const labels={
  teamSize:['任务人数','Quest team sizes'],
  round:['任务','Quest'],
  required:['队员','Players'],
  failTwo:['7 至 10 人局的第四项任务需要两张失败牌才会失败，其他任务一张即失败。','Quest IV needs two Fail cards at tables of 7–10 players. All other Quests fail on one Fail.'],
  failOne:['本局的每项任务只需一张失败牌就会失败。','At this table one Fail card is enough to fail any Quest.'],
  victory:['阵营与胜负','Loyalties and victory'],
  goodWin:['完成三项任务，并在刺杀阶段保护梅林。','Complete three Quests and keep Merlin safe from assassination.'],
  evilWin:['令三项任务失败、让五次连续组队被否决，或在刺杀阶段找出梅林。','Fail three Quests, reject five consecutive teams, or identify Merlin in the final assassination.'],
  roles:['本局角色速查','Characters at this table'],
  controls:['如何使用圆桌','Using the table'],
  badges:['皇冠标记本轮队长，盾牌标记任务队员。圆桌中央显示当前车型。','The crown marks the current Leader. Shields mark Quest members. The centre of the table shows the current proposal.'],
  record:['点自己的身份标签可以复查身份和线索。打开「对局记录」可以比较公开队伍、投票和结果。','Select your own role badge to review your card and clues. Open the game record to compare public teams, ballots and results.'],
  mic:['底部语音栏控制自己的麦克风。投票、出任务和确认身份时，房间自动暂停语音。','Use the voice bar at the bottom for your microphone. Room voice pauses during team votes, Quest cards and identity confirmation.'],
  book:['完整规则手册','Full rulebook'],
};

function section(id,title,body) {
  return '<details class="room-help-section" data-help-section="'+id+'"><summary>'+esc(title)+'</summary>'+body+'</details>';
}

export function helpPanel(s) {
  const {v,t}=s;
  const en=s.ctx.lang==='en', lang=en?'en':'zh', at=en?1:0;
  const label=key=>labels[key][at];
  const deck=v.deck??[], sizes=v.questSizes??[], capacity=v.settings.capacity;
  const phase=['discussion','freeDiscussion'].includes(v.phase)
    ? (v.settings.voiceMode==='free'||v.phase==='freeDiscussion'?'open':'turn') : v.phase;
  const minimum=Math.floor(capacity/2)+1;
  const majority=en ? 'At this '+capacity+'-player table, a team needs '+minimum+' approvals.' : '本局共 '+capacity+' 席，组队至少需要 '+minimum+' 票赞成。';
  const roles=['good','evil'].map(side=>{
    const cards=roleCatalog.filter(card=>card.side===side&&deck.includes(card.id));
    if(!cards.length)return '';
    return '<h3>'+esc(t(side))+'</h3><dl>'+cards.map(card=>{
      const count=deck.filter(id=>id===card.id).length;
      return '<dt>'+esc(card.name[lang])+(count>1?' ×'+count:'')+'</dt><dd>'+esc(card.summary[lang])+'</dd>';
    }).join('')+'</dl>';
  }).join('');
  const table='<table><caption>'+esc(label('teamSize'))+'</caption><thead><tr><th scope="col">'+esc(label('round'))+'</th>'+
    sizes.map((_,i)=>'<th scope="col">'+(i+1)+'</th>').join('')+'</tr></thead><tbody><tr><th scope="row">'+esc(label('required'))+
    '</th>'+sizes.map(n=>'<td>'+esc(n)+'</td>').join('')+'</tr></tbody></table>';
  const tip=phaseTips[phase];
  return '<div class="room-help" data-room-help>'+
    (tip?'<section class="room-help-now" data-help-phase="'+esc(v.phase)+'"><h3>'+icon('flag',16)+esc(t(v.phase))+'</h3><p>'+esc(tip[at])+'</p></section>':'')+
    table+'<p class="room-help-threshold">'+esc(majority)+' '+esc(label(capacity>=7?'failTwo':'failOne'))+'</p>'+
    section('victory',label('victory'),'<dl><dt>'+esc(t('good'))+'</dt><dd>'+esc(label('goodWin'))+'</dd><dt>'+
      esc(t('evil'))+'</dt><dd>'+esc(label('evilWin'))+'</dd></dl>')+
    section('roles',label('roles'),roles)+
    section('controls',label('controls'),'<ul>'+['badges','record','mic'].map(key=>'<li>'+esc(label(key))+'</li>').join('')+'</ul>')+
    btn('rules',label('book'),'book')+'</div>';
}
