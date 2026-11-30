const labels={
  title:['对局记录','Match records'],overview:['任务总览','Overview'],proposals:['组队与投票','Proposals'],chat:['聊天与发言','Chat & speech'],
  collapse:['收起记录栏','Collapse records'],expand:['展开记录栏','Expand records'],resize:['调整记录栏宽度','Resize records panel'],
  notes:['私人笔记','Private notes'],close:['关闭记录','Close records'],latest:['最近一次','Latest'],noVotes:['等待首次组队投票','Awaiting the first team vote'],
  noVotesHint:['全员完成投票后，这里会显示队伍、公开票型和任务结果。','Teams, public ballots and quest results appear here once everyone has voted.'],
  quest:['任务','Quest'],attempt:['提案','Attempt'],leader:['队长','Leader'],team:['队伍','Team'],ballots:['票数','Votes'],failCards:['失败牌','Fails'],outcome:['结果','Result'],
  yes:['赞成','For'],no:['反对','Against'],pending:['待执行','Pending'],count:['提案次数','Proposals'],notRecorded:['未记录','Not recorded'],
  initial:['初始队伍','Initial team'],final:['最终队伍','Final team'],members:['执行成员','Quest members'],mission:['任务结算','Quest result'],score:['任务比分','Quest score'],
  inProgress:['进行中','In progress'],currentDraft:['当前提名','Current selection'],changes:['队员调整','Lineup changes'],unchanged:['队员未变','Same players'],
  removed:['换下','Removed'],added:['换上','Added'],
  summary:['查看本次提案','View proposal'],phase:['当前阶段','Current phase'],mostRecentQuest:['最近任务','Last quest'],mostRecentVote:['最近投票','Last vote'],
  publicBallots:['公开组队票','Public team votes'],successful:['成功牌','Success cards'],lastQuest:['最近任务结果','Latest quest result'],
  questIndicator:['任务进度','Quest progress'],seat:['号','Seat'],round:['第{n}次','Attempt {n}']
};
export function recordsText(lang,key,vars={}) {
  const line=labels[key]?.[lang==='en'?1:0]??key;
  return line.replace(/\{(\w+)\}/g,(_,name)=>String(vars[name]??''));
}
