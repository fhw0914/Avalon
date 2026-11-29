// Table conversation is reconstructed from one seat's authorized, bounded transcript.
// Public claims are opinions. Only the game history supplies facts about votes and cards.
const numerals=['','一','二','三','四','五','六','七','八','九','十'];
const words=['','one','two','three','four','five','six','seven','eight','nine','ten'];
const ordinals=['','first','second','third','fourth','fifth'];
const asNumber=value=>{
  const s=value.toLowerCase();
  if(/^\d+$/.test(s))return Number(s);
  return Math.max(numerals.indexOf(s),words.indexOf(s),ordinals.indexOf(s));
};
const normalize=s=>String(s??'').normalize('NFKC').trim();
const publicPhase=new Set(['propose','initialTeam','discussion','freeDiscussion','finalTeam']);
const seatReferences=/(?:\bseat\s*(?:number\s*)?#?\s*|#|\bnumber\s+|\bplayer\s+(?:number\s*)?)(10|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten)\b|(?:^|[^\d])(10|[1-9]|十|[一二三四五六七八九])\s*号(?:位|玩家)?/giu;
function seatMentions(s) {
  return Array.from(s.matchAll(seatReferences),m=>({seat:asNumber(m[1]??m[2]),start:m.index,raw:m[0].trim()}));
}
function questRefs(s){
  const explicit=/(?:\bquest\s*(?:number\s*)?(five|four|three|two|one|[1-5]|IV|III|II|V|I)\b)|(?:\b(first|second|third|fourth|fifth)\s+quest\b)|(?:第\s*([一二三四五1-5])\s*(?:次|项|轮|个)?\s*任务)|(?:任务\s*([一二三四五1-5]))/giu;
  return [...new Set(Array.from(s.matchAll(explicit),m=>{
    const value=(m[1]??m[2]??m[3]??m[4]).toLowerCase();
    return ({i:1,ii:2,iii:3,iv:4,v:5})[value]??asNumber(value);
  }))];
}
const pair=(zh,en)=>({zh,en});
const join=(...parts)=>pair(parts.filter(Boolean).map(x=>x.zh).join(''),parts.filter(Boolean).map(x=>x.en).join(' '));
const visibleChat=(v)=>(v.chat??[]).filter(m=>(!m.channel || m.channel==='room' || m.channel==='public') && m.at >= (v.startedAt??0));
const lineText=m=>normalize(m.bilingual?.en??m.text);
const askPattern=/[?？]|(?:为什[么麼]|为何|怎么|如何|谁|能否|解释|想问|请问|说说|怎样|几张|哪些|你觉得|你认为|能不能)|\b(?:why|how|who|what|which|can you|could you|did you|would you|are you|do you|explain|tell me|walk me through)\b/iu;
const morePattern=/^(?:那|所以|然后|还有|但是|可是|具体|为什|怎么|能再|你说|那再|what about|and |but |so |why|how so|which one|tell me more|could you elaborate|can you explain|what changed)/iu;
const approve=/(?:我(?:会|想|倾向于)?(?:投)?(?:赞成|支持|同意)|\bI(?:’ll| will| would|’d)? (?:vote )?(?:approve|support|back)\b)/iu;
const reject=/(?:我(?:会|想|倾向于)?(?:投)?反对|我不支持|\bI(?:’ll| will| would|’d)? (?:vote )?(?:reject|oppose)\b)/iu;
const stanceOf=text=>reject.test(text)?false:approve.test(text)?true:null;
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function addressee(s,players,mentions){
  // The seat addressed as a vocative (or as "can seat 3 explain …") wins over
  // later mentions. A question about seat 3 is not automatically addressed to 3.
  if(mentions.length){
    const first=mentions[0], prefix=s.slice(0,first.start).trim();
    if(!prefix || /(?:问(?:一下|下)?|请|给|想听|呼叫|hey|hi|ask|calling|can|could|question for|to|@)\s*$/iu.test(prefix))
      return players.find(p=>p.seat===first.seat)?.id??null;
  }
  for(const p of players){
    const expression=new RegExp('^(?:@|hey\\s+|hi\\s+|请问\\s*|问一下\\s*)?'+escape(normalize(p.name))+'(?:[\\s,:，：、?？]|$)','iu');
    if(expression.test(s))return p.id;
  }
  return null;
}
export function parseTableQuestion(v,message,prior=null) {
  const text=normalize(message.text);
  if(!askPattern.test(text) && !(prior && morePattern.test(text)))return null;
  const mentions=seatMentions(text);
  const addressed=addressee(text,v.players,mentions);
  if(addressed!==v.me && !(addressed===null && prior && morePattern.test(text)))return null;
  let topic='clarify';
  if(/(?:赞成|反对|投票|投.*车|\b(?:vote[ds]?|reject(?:ed)?|approv(?:e|ed))\b)/iu.test(text))topic='vote';
  else if(/(?:失败牌|成功牌|双炸|炸车|任务|\b(?:fail(?:ed|s)?|sabotag\w*|quests?|cards?)\b)/iu.test(text))topic='quest';
  else if(/(?:带我|带谁|上车|组队|换|保留|队伍|车型|下车|\b(?:team|swap|drop|keep|roster|choose|pick|include|leave me|put me)\b)/iu.test(text))topic='team';
  else if(/(?:说过|刚才说|之前说|矛盾|改口|观点|\b(?:said|say|claim|contradict|earlier|changed your mind)\b)/iu.test(text))topic='statement';
  else if(/(?:怀疑|信任|可疑|像坏人|\b(?:suspect|trust|suspicious|evil)\b)/iu.test(text))topic='read';
  let reference=questRefs(text);
  if(!reference.length && prior && morePattern.test(text))reference=prior.quests??[];
  if(topic==='clarify' && prior && morePattern.test(text))topic=prior.topic;
  const bodyRefs=mentions.filter((x,i)=>i!==0 || !addressed);
  return {id:message.id,askerId:message.playerId,attemptId:message.attemptId??null,topic,quests:reference,seat:bodyRefs[0]?.seat??prior?.seat??null,
    expectedVote:/(?:反对|投否|不支持|\b(?:reject|against|oppose)\w*)/iu.test(text)?false:
      /(?:赞成|同意|\b(?:approve|support)\w*)/iu.test(text)?true:null,
    earlier:/上一轮|上次|之前|last|previous|earlier/iu.test(text),
    includeMe:/带我|选我|让我上车|(?:take|pick|choose|include|bring|added?) me/iu.test(text),
    followup:!addressed && Boolean(prior),source:text};
}
export function pendingBotQuestion(v) {
  if(!publicPhase.has(v.phase))return null;
  const messages=visibleChat(v).slice(-100);
  const answered=new Set(messages.filter(m=>m.botSpeech && m.playerId===v.me && m.replyTo).map(m=>m.replyTo));
  const latestAnswerByAsker=new Map(), questions=new Map();
  let i=0;
  for(const m of messages){
    if(!m.playerId)continue;
    i++;
    if(m.botSpeech){
      if(m.playerId===v.me && m.replyTo && questions.has(m.replyTo)){
        const orig=questions.get(m.replyTo);
        latestAnswerByAsker.set(orig.askerId,{...orig,atIndex:i});
      }else if(m.replyTo){
        const other=messages.find(q=>q.id===m.replyTo);
        if(other)latestAnswerByAsker.delete(other.playerId);
      }
      continue;
    }
    if(!m.id || m.playerId===v.me)continue;
    const prior=latestAnswerByAsker.get(m.playerId);
    const q=parseTableQuestion(v,m,prior && i-prior.atIndex<=6 ? prior : null);
    if(q)questions.set(m.id,{...q,atIndex:i});
  }
  // Favor the oldest outstanding address. Allow a targeted question to survive
  // the end of a speaking turn, while a discussion from many rounds ago expires.
  return [...questions.values()].find(q=>!answered.has(q.id) && i-q.atIndex<=32)??null;
}
function extractSuggestion(v,msg) {
  const s=lineText(msg);
  const refs=seatMentions(s);
  if(!/(?:换(?:下|上|成|掉|入)?|替换|替下|带上|换我|让我上车|建议带|\b(?:replace|swap|instead of|take me|add me|include me|bring in|take seat|add seat)\b)/iu.test(s))return null;
  const ids=refs.map(x=>v.players.find(p=>p.seat===x.seat)?.id).filter(Boolean);
  if(/\b(?:take me|add me|include me)\b|带我|让我上车/u.test(s.toLowerCase()))return {add:msg.playerId,drop:null,by:msg.playerId};
  if(ids.length>=2) {
    const reverse=/\binstead of\b|\bfor\b.*\bin place of\b|替下|替换掉/u.test(s.toLowerCase()) || /用.*(?:换下|替换|换掉)/u.test(s);
    return {drop:ids[reverse?1:0],add:ids[reverse?0:1],by:msg.playerId};
  }
  if(ids.length===1){
    const dropping=/换下|换掉|\bdrop\b|\breplace\b/u.test(s.toLowerCase());
    return {drop:dropping?ids[0]:null,add:dropping?null:ids[0],by:msg.playerId};
  }
  return null;
}
export function proposalSuggestions(v){
  return visibleChat(v).filter(m=>m.playerId && m.playerId!==v.me && !askPattern.test(lineText(m)) &&
    (v.attemptId && m.attemptId ? m.attemptId===v.attemptId : m.at>=v.phaseSince))
    .slice(-18).map(m=>extractSuggestion(v,m)).filter(Boolean);
}
function seats(v,ids) {
  const ns=ids.map(id=>v.players.find(p=>p.id===id)?.seat).filter(Boolean);
  return pair(ns.map(n=>n+'号').join('、'),(ns.length===1?'seat ':'seats ')+englishSeats.format(ns.map(String)));
}
const englishSeats = new Intl.ListFormat('en',{type:'conjunction'});
const last=(list)=>list[list.length-1];
const sameTeam=(a,b)=>a.length===b.length && a.every(x=>b.includes(x));
function teamChange(v,oldTeam,team){
  const lost=oldTeam.filter(id=>!team.includes(id)), gained=team.filter(id=>!oldTeam.includes(id));
  if(!lost.length&&!gained.length)return pair('两份名单相同。','The two line-ups are identical.');
  const out=seats(v,lost), ins=seats(v,gained);
  if(lost.length && gained.length)return pair('这次'+ins.zh+'上车，'+out.zh+'换下。','This time '+ins.en+' come'+(gained.length===1?'s':'')+' in for '+out.en+'.');
  return lost.length ? pair('这次少了'+out.zh+'。','This team leaves out '+out.en+'.') : pair('这次多了'+ins.zh+'。','This team adds '+ins.en+'.');
}
function questFact(v,q,includeTeam=true){
  const team=seats(v,q.team), f=q.failCount;
  return pair('任务'+q.quest+(includeTeam?'的'+team.zh:'')+(q.success?'成功':'失败')+'，有'+f+'张失败牌。',
    'Quest '+q.quest+(includeTeam?' with '+team.en:'')+' '+(q.success?'succeeded':'failed')+' with '+f+' Fail '+(f===1?'card':'cards')+'.');
}
function visibleQuote(msg){
  function shorten(s){const t=normalize(s);return Array.from(t).slice(0,54).join('')+(Array.from(t).length>54?'…':'');}
  return pair('“'+shorten(msg.bilingual?.zh??msg.text)+'”','“'+shorten(msg.bilingual?.en??msg.text)+'”');
}
function mostRecentStance(v,id,attempt){
  return visibleChat(v).findLast(m=>m.playerId===id && (!attempt || m.attemptId===attempt) &&
    stanceOf(m.bilingual?.en??m.text)!==null);
}
function currentStance(support){return support ? pair('我目前倾向赞成。','I would approve it as it stands.') : pair('我目前倾向反对。','I would reject it as it stands.');}
function answer(v,q,team,support) {
  // A question may wait until a later legal speaking turn. Resolve "last round"
  // relative to the proposal where it was asked, not the later answer time.
  const original=q.attemptId && q.attemptId!==v.attemptId ? v.history.findIndex(h=>h.id===q.attemptId) : -1;
  const available=original>=0 ? v.history.slice(0,original) : v.history;
  if(original>=0 && ['team','vote'].includes(q.topic))team=v.history[original].initialTeam??v.history[original].team;
  const candidates=q.quests.length ? available.filter(h=>q.quests.includes(h.quest)) : available;
  const h=last(candidates);
  const r=q.quests.length ? v.results.find(x=>x.quest===last(q.quests)) : last(v.results);
  const id=(q.seat && v.players.find(p=>p.seat===q.seat)?.id) || (q.topic==='read'?q.askerId:v.me);
  const subject=seats(v,[id]), chosen=seats(v,team);
  const unknown=pair('你指哪一次组队？告诉我任务编号或哪两位队员，我可以对照记录。','Which proposal do you mean? Give me its Quest number or two teammates and I can compare the record.');
  if(q.topic==='vote'){
    if(!h || !Object.hasOwn(h.votes,v.me))return pair('我还没有这次公开投票的记录。当前的投票要等全员交齐才会揭晓。','I don’t have a revealed vote for that proposal. Current ballots are revealed together.');
    const prev=h.votes[v.me], old=seats(v,h.team);
    const actual=prev?'赞成':'反对';
    const correction=q.expectedVote!==null && prev!==q.expectedVote;
    const fact=pair((correction?'你可能记反了：':'')+'任务'+h.quest+'那次，'+old.zh+'在队，我投了'+actual+'。',
      (correction?'I remember that ballot differently. ':'')+'On Quest '+h.quest+', with '+old.en+', I voted '+(prev?'Approve':'Reject')+'.');
    const difference=team.length?teamChange(v,h.team,team):null;
    const rationale=mostRecentStance(v,v.me,h.attemptId??h.id);
    if(difference && !sameTeam(h.team,team))return join(fact,difference,q.includeMe && team.includes(q.askerId)
      ?pair('我可以接受你和不同队友一起再试。','I’m open to testing you with different teammates.') : currentStance(support));
    if(rationale && (h.attemptId || h.id)){
      const quoted=visibleQuote(rationale);
      return join(fact,pair('我当时说的是'+quoted.zh+'。','My comment then was '+quoted.en+'.'));
    }
    if(team.length && sameTeam(h.team,team))return join(fact,difference,currentStance(support));
    return fact;
  }
  if(q.topic==='quest'){
    if(!r || q.quests.some(num=>!v.results.some(x=>x.quest===num)))return pair('你提到的任务还没有公开结果。我只能根据已完成的任务判断。','There is no published result for that Quest yet. I can only work from completed Quests.');
    const first=q.quests.length>=2 ? v.results.find(x=>x.quest===q.quests[0]) : null;
    if(first && first.quest!==r.quest)return join(questFact(v,first,false),questFact(v,r,false),teamChange(v,first.team,r.team));
    return join(questFact(v,r),r.failCount ? pair('结果能约束嫌疑范围，出牌人始终匿名。','That narrows the possibilities, but individual cards remain anonymous.')
      : pair('我会保留队中一部分人继续观察；坏人也能交成功牌。','I’d keep part of that team under observation. Evil can play Success too.'));
  }
  if(q.topic==='team'){
    if(!team.length)return pair('这轮还没有公开名单。你提一个人选，我们可以比较。','There is no public line-up yet. Name someone you would include and we can compare.');
    const why=q.includeMe ? (team.includes(q.askerId)?pair('你在现在的名单里。','You are on the current team.'):
      pair('你不在现在的名单里。','You are not on the current team.')) :pair('目前的名单是'+chosen.zh+'。','The current line-up is '+chosen.en+'.');
    const previous=v.initialTeam?.length && !sameTeam(v.initialTeam,team)?v.initialTeam:h?.team;
    return join(why,previous?teamChange(v,previous,team):pair('还没有上一份已投票的队伍可以比较。','There is no earlier voted proposal to compare.'),currentStance(support));
  }
  if(q.topic==='statement'){
    const record=visibleChat(v).findLast(m=>m.playerId===id && m.id!==q.id && (m.text || m.bilingual) && !askPattern.test(lineText(m)));
    if(!record)return pair('我找不到那位玩家之前公开说过这句话的记录。你指的是哪句？','I can’t find that earlier statement in the visible discussion. Which remark do you mean?');
    const quoted=visibleQuote(record);
    return join(pair(subject.zh+'之前说'+quoted.zh+'。',subject.en+' said '+quoted.en+'.'),currentStance(support));
  }
  if(q.topic==='read'){
    const result=v.results.findLast(x=>x.team.includes(id));
    if(result)return join(questFact(v,result),result.failCount ?pair('我想再看'+subject.zh+'换一组队友的表现。','I’d test '+subject.en+' with different teammates before drawing a conclusion.')
      :pair('这能作为暂时保留'+subject.zh+'的理由，还不能确认身份。','I’d consider keeping '+subject.en+' for now. That result does not settle their loyalty.'));
    return pair(subject.zh+'还没执行过已结算的任务。我不会只凭一句话判定阵营。',
      subject.en+' has not been on a completed Quest. One remark gives me too little to call their loyalty.');
  }
  return unknown;
}
function resultAndEvidence(v,team){
  const results=[...v.results].reverse();
  const concern=results.find(r=>r.failCount && r.team.some(id=>team.includes(id)));
  if(concern){
    const overlap=seats(v,concern.team.filter(id=>team.includes(id)));
    return pair('任务'+concern.quest+'有'+concern.failCount+'张失败牌，这次仍有'+overlap.zh+'在车上。',
      'Quest '+concern.quest+' had '+concern.failCount+' Fail '+(concern.failCount===1?'card':'cards')+' and '+overlap.en+' '+(concern.team.filter(id=>team.includes(id)).length===1?'is':'are')+' on this team again.');
  }
  const earlier=results.find(r=>r.team.some(id=>team.includes(id)));
  if(earlier)return pair('任务'+earlier.quest+'没有失败牌，这次保留了'+seats(v,earlier.team.filter(id=>team.includes(id))).zh+'。',
    'Quest '+earlier.quest+' had no Fail cards. This team keeps '+seats(v,earlier.team.filter(id=>team.includes(id))).en+'.');
  return null;
}
function proposalReason(v,team,final,support,questionReply=null) {
  if(!team.length)return null;
  const chosen=seats(v,team);
  const opening=final ? (v.initialTeam?.length && !sameTeam(v.initialTeam,team) ? teamChange(v,v.initialTeam,team)
    :pair('最终名单保留'+chosen.zh+'。','I’m keeping '+chosen.en+' on the final team.'))
    : pair('我的初始队伍是'+chosen.zh+'。','My opening proposal is '+chosen.en+'.');
  if(questionReply)return join(opening,questionReply);
  const claim=proposalSuggestions(v).findLast(s=>team.includes(s.add) && (!s.drop || !team.includes(s.drop)));
  if(final && claim){const by=seats(v,[claim.by]);return join(opening,pair(by.zh+'建议的调整和这份名单一致。我愿意用任务结果检验它。',
    'That matches the suggestion from '+by.en+'. I’m willing to test it on a Quest.'));}
  const reason=resultAndEvidence(v,team);
  if(reason)return join(opening,reason);
  const previous=last(v.history);
  if(previous && !final)return join(opening,teamChange(v,previous.team,team));
  if(v.results.length)return join(opening,pair('我想用这次的结果和先前几队对照。','I want a result we can compare with the earlier teams.'));
  const free=team.map(id=>v.players.find(p=>p.id===id).seat).join('、');
  return join(opening,final?pair('还没出过任务，我宁愿先拿到一个可检验的结果。','We have no Quest result yet. I’d rather get a result we can test.')
    :pair('还没有任务线索。你们最想把'+free+'当中的谁换下？','We have no Quest evidence yet. Which member would you change first?'));
}
function skeleton(text) {
  return normalize(text).toLowerCase().replace(/[0-9]+/g,'#').replace(/[’']/g,'').match(/[\p{L}#]+/gu)??[];
}
function similarity(a,b){
  const A=new Set(a), B=new Set(b);let n=0;for(const x of A)if(B.has(x))n++;
  return n/(A.size+B.size-n||1);
}
function discussion(v,team,support,o,model,suggestion) {
  const publicLines=visibleChat(v).filter(m=>m.playerId);
  const ownLines=publicLines.filter(m=>m.playerId===v.me);
  const old=publicLines.filter(m=>m.botSpeech).slice(-14).map(m=>skeleton(lineText(m)));
  const own=ownLines.slice(-8).map(m=>skeleton(lineText(m)));
  const candidates=[];
  const add=(priority,text)=>{if(text)candidates.push({priority,text});};
  const critical=v.rejections>=3 || v.results.filter(q=>q.success).length===2 || v.results.filter(q=>!q.success).length===2;
  const evidence=resultAndEvidence(v,team), lastTeam=last(v.history);
  if(suggestion && (evidence || lastTeam)){
    const remove=seats(v,[suggestion.drop]), addSeat=seats(v,[suggestion.add]);
    add(o.personality==='aggressive'?3.65:2.85,join(pair('我建议把'+remove.zh+'换成'+addSeat.zh+'试一次。','Replace '+remove.en+' with '+addSeat.en+' for one trial.'),evidence??currentStance(support)));
  }
  const personality=o.personality;
  const stance=currentStance(support);
  const meOn=team.includes(v.me);
  if(evidence)add(personality==='analytical'?3.2:2.3,join(evidence,stance));
  if(v.rejections>=3)add(3.1,pair('已经连续否决'+v.rejections+'次。要换人，现在最好直接说希望谁上车。','We’ve rejected '+v.rejections+' teams in a row. If you want a change, name the replacement now.'));
  if(lastTeam && team.length){
    const changes=teamChange(v,lastTeam.team,team);
    const mine=lastTeam.votes[v.me];
    if(typeof mine==='boolean')add(personality==='unpredictable'||(mine!==support)?3:1.4,join(pair('我上次投了'+(mine?'赞成':'反对')+'。','I voted '+(mine?'Approve':'Reject')+' last time.'),changes,stance));
  }
  const statements=publicLines.filter(m=>m.playerId!==v.me && !m.botSpeech && !askPattern.test(lineText(m))).slice(-6);
  const claim=statements.findLast(m=>stanceOf(m.text)!==null || extractSuggestion(v,m));
  if(claim){
    const speaker=seats(v,[claim.playerId]), quote=visibleQuote(claim);
    const claimStance=stanceOf(claim.text);
    add(personality==='sociable'?3.7:2.9,join(pair(speaker.zh+'刚才说'+quote.zh+'。',speaker.en+' said '+quote.en+'.'),
      claimStance===null ? (evidence??stance) : claimStance===support
        ?pair('目前这一点我们意见一致。','For this proposal, we see it the same way.')
        :pair('我对这份名单的判断不同。','I read this particular team differently.'),evidence?stance:null));
  }
  const contradiction=v.players.find((p,i)=>p.id!==v.me && model.info[i].contradictions>0);
  if(contradiction && (personality==='aggressive' || personality==='analytical'))add(3.35,pair(contradiction.seat+'号，前面有一次你的公开表态和最后投票不同。是哪处改动影响了你？',
    'Seat '+contradiction.seat+', an earlier vote differed from your stated position. What made you reconsider?'));
  const marked=v.results.findLast(r=>r.failCount && r.team.some(id=>team.includes(id) && id!==v.me));
  if(marked){
    const overlap=marked.team.filter(id=>id!==v.me && team.includes(id));
    const candidate=overlap.reduce((a,b)=>model.evilP[model.index.get(a)]>=model.evilP[model.index.get(b)]?a:b);
    const p=seats(v,[candidate]), fail=marked.failCount;
    add(personality==='aggressive'?3.75:2.1,pair('我想单独测试'+p.zh+'。任务'+marked.quest+'出了'+fail+'张失败牌，换一名队友比猜谁出牌更有用。',
      'I’d test '+p.en+' with different teammates. Quest '+marked.quest+' had '+fail+' Fail '+(fail===1?'card':'cards')+', but we never saw who played them.'));
  }
  if(v.quest===4 && v.players.length>=7)add(1.8,pair('这队要两张失败牌才会失败。我会按这个门槛来考虑。','This team needs two Fail cards to fail. That changes how I weigh its risk.'));
  if(team.length && !v.results.length){
    const leader=seats(v,[v.leaderId]);
    const t=seats(v,team);
    add(personality==='cautious'?2.5:1.7,pair('我等'+leader.zh+'确认最终名单再定。现在'+t.zh+'只是初选。',
      'I’ll wait for '+leader.en+' to confirm. '+t.en+' '+(team.length===1?'is':'are')+' only the initial pick.'));
    add(personality==='aggressive'?2.5:1.5,pair('队长，如果只能从'+t.zh+'中换下一位，你会换谁？我想听这个选择的理由。',
      'Leader, if you had to change one of '+t.en+', who would it be? That choice could tell us something.'));
    add(personality==='sociable'?2.5:1.5,pair('我想先听一位'+(meOn?'没上车':'上车')+'的人谈谈这份名单，大家看到的信息还少。',
      'I’d like to hear someone '+(meOn?'outside':'inside')+' the proposed team. There’s little evidence yet.'));
  }
  if(personality==='quiet' && !critical && !evidence && !claim){
    return null;
  }
  add(1.55,stance);
  add(1.20,pair('我暂时保留判断，想先听下一位。','I’m reserving judgment. I’d like to hear the next seat.'));
  const ownLast=own.at(-1);
  for(const c of candidates){
    const tokens=skeleton(c.text.en);
    let repeat=0;
    for(const h of old)repeat=Math.max(repeat,similarity(tokens,h)*2.3);
    for(const h of own)repeat=Math.max(repeat,similarity(tokens,h)*4.4);
    const opening=ownLast && tokens.slice(0,3).join(' ')===ownLast.slice(0,3).join(' ')?0.9:0;
    c.score=c.priority+o.rng()*.38-repeat-opening;
  }
  candidates.sort((a,b)=>b.score-a.score);
  return candidates[0]?.score>0?candidates[0].text:null;
}
export function tableRemark(v,o,model,{intent,team=v.team,support=true,question=null,suggestion=null}={}) {
  if(!publicPhase.has(v.phase))return null;
  const addressed=question??pendingBotQuestion(v);
  const reply=addressed?answer(v,addressed,team,support):null;
  if(intent==='initial' || intent==='final')return proposalReason(v,team,intent==='final',support,reply);
  return reply??discussion(v,team,support,o,model,suggestion);
}
