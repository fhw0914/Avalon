// Input boundary: every decision starts with the same projected view delivered to this seat.
// No room, persistence handles, other bots' beliefs, audio, or ballots enter this module.
const EVIL = new Set(['assassin','morgana','mordred','oberon','minion']);
const levels = {
  easy:   {memory:1, vote:0.04, speech:0.75, noise:0.48, worldSearch:false},
  normal: {memory:5, vote:0.38, speech:0.33, noise:0.22, worldSearch:false},
  hard:   {memory:5, vote:0.70, speech:0.42, noise:0.105, worldSearch:false},
  expert: {memory:5, vote:0.86, speech:0.46, noise:0.075, worldSearch:true},
};
const temperaments = {
  analytical:   {caution:0.02, social:0.7, noise:0.9, bold:0},
  aggressive:   {caution:-0.08, social:0.9, noise:1, bold:0.16},
  cautious:     {caution:0.11, social:0.78, noise:0.75, bold:-0.11},
  sociable:     {caution:-0.035, social:1.45, noise:1, bold:-0.035},
  unpredictable:{caution:0, social:1.1, noise:1.85, bold:0.06},
};
function profile(o = {}) {
  const difficulty = Object.hasOwn(levels, o.difficulty) ? o.difficulty : 'normal';
  const personality = Object.hasOwn(temperaments, o.personality) ? o.personality : 'analytical';
  return {difficulty, personality, ...levels[difficulty], ...temperaments[personality],
    jitter:levels[difficulty].noise * temperaments[personality].noise, rng:o.rng ?? Math.random};
}
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(v, hi));
const count = new Uint8Array(1024);
for (let i=1;i<count.length;i++) count[i] = count[i>>1] + (i & 1);
const maskOf = (ids, positions) => ids.reduce((m, id) => m | (positions.has(id) ? 1 << positions.get(id) : 0), 0);
const sigmoid = x => 1 / (1 + Math.exp(-x));
const choose = (list, rng) => list[Math.min(list.length-1, Math.floor(rng()*list.length))];
const sum = list => list.reduce((a,b) => a+b,0);
function binomial(n,k,p) {
  if (n < k) return 0;
  let ways = 1;
  for (let i=1;i<=k;i++) ways *= (n+1-i)/i;
  return ways * p**k * (1-p)**(n-k);
}
// Three plausible patterns of Evil play. The shared mixture correlates individual
// actions, unlike treating each teammate's action as an independent fixed risk.
function sabotagePolicies(urgent) {
  return urgent ? [[0.4,0.15],[0.74,0.4],[0.93,0.45]] : [[0.28,0.3],[0.57,0.45],[0.82,0.25]];
}
function outcomeChance(red, threshold, policies) {
  return sum(policies.map(([p,w]) => w * (1-(1-p)**red - (threshold===2 && red ? red*p*(1-p)**(red-1) : 0))));
}

const against = /(?:我(?:会|想|倾向于)?(?:投)?反对|我不支持|(?:I(?:’ll| will)? (?:vote )?reject|I (?:oppose|object to|would reject))\b)/iu;
const inFavor = /(?:我(?:会|想|倾向于)?(?:投)?(?:赞成|支持|同意)|(?:I(?:’ll| will)? (?:vote )?approve|I (?:support|back|would approve))\b)/iu;
const suspicious = /(?:可疑|怀疑|不信任|不太相信|不放心|像坏人|distrust|suspect|suspicious|don.t trust|do not trust|looks? evil)/iu;
const trusting = /(?:信任|值得信赖|我相信|比较可信|信得过|trust|reliable|seems? good|confiden(?:t|ce) in)/iu;
function publicSignals(v, index) {
  const ids = v.players.map(p=>p.id);
  const n = ids.length;
  const histories = v.history ?? [];
  const info = ids.map(()=>({positive:0,negative:0,contradictions:0,matched:0,votesFor:0,votesAgainst:0,quests:0,merlinClaim:false,evilSuggestions:0}));
  for (const row of histories) for (const [id,approve] of Object.entries(row.votes)) {
    if (index.has(id)) info[index.get(id)][approve?'votesFor':'votesAgainst']++;
  }
  for (const quest of v.results) for (const id of quest.team) info[index.get(id)].quests++;
  const claims = new Map();
  let completed = 0;
  const messages = (v.chat ?? []).filter(m => (!m.channel || m.channel==='public' || m.channel==='room') && m.at >= (v.startedAt ?? 0));
  const settlements = messages.filter(m=>m.event==='teamApproved' || m.event==='teamRejected').length;
  let historyOffset = Math.max(0, histories.length-settlements);
  let challenged = null;
  for (const m of messages) {
    if (m.event === 'teamApproved' || m.event === 'teamRejected') {
      const result = histories[historyOffset + completed++];
      if (result) for (const [id,claim] of claims) {
        if (Object.hasOwn(result.votes, id)) {
          const speaker = info[index.get(id)];
          if (claim !== result.votes[id]) speaker.contradictions++;
          else speaker.matched++;
        }
      }
      claims.clear();
      continue;
    }
    const speaker = index.get(m.playerId);
    if (speaker === undefined) continue;
    const text = String(m.bilingual?.en ?? m.text ?? '').slice(0,500);
    if (/(?:我是梅林|我就是梅林|I(?: am|’m|'m) Merlin)/iu.test(text)) info[speaker].merlinClaim=true;
    const intent = against.test(text) ? false : inFavor.test(text) ? true : null;
    if (intent !== null) claims.set(m.playerId,intent);
    const isNegative = suspicious.test(text);
    if (!isNegative && !trusting.test(text)) continue;
    const reliability = 1 / (1+info[speaker].contradictions*.65);
    // Treat a name/seat reference as hearsay, never a factual identity observation.
    for (const [i,p] of v.players.entries()) {
      if (i===speaker) continue;
      const lower = text.toLocaleLowerCase();
      const named = lower.includes(p.name.toLocaleLowerCase()) ||
        new RegExp('(?:seat\\s*#?'+p.seat+'(?!\\d)|(?:^|[^\\d])'+p.seat+'\\s*号)', 'i').test(text);
      if (!named) continue;
      info[i][isNegative?'negative':'positive'] += reliability;
      if (p.id===v.me && isNegative) challenged = m.playerId;
    }
  }
  // Final Evil discussion is a legal, per-seat input only during assassination.
  // Recommendations from teammates are opinions with modest weight, not revelations.
  if(v.phase==='assassinate' && v.private.faction==='evil') {
    for(const msg of (v.chat ?? []).filter(m=>m.channel==='evil' && m.playerId!==v.me).slice(-8)){
      const text=String(msg.bilingual?.en ?? msg.text ?? '').slice(0,500);
      const candidate=/(?:lean toward seat|keep seat|suspect seat|merlin is seat)\s*(10|[1-9])\b/i.exec(text)
        ?? /(?:倾向于|我怀疑|梅林是|把)\s*(10|[1-9])\s*号/u.exec(text);
      const i=candidate && v.players.findIndex(p=>p.seat===Number(candidate[1]));
      if(candidate && i>=0) info[i].evilSuggestions++;
    }
  }
  return {info, challenged};
}

// Ordinary and Hard agents compress evidence into a player's capped, noisy log odds.
// Experts retain complete feasible faction masks and condition role weights in each.
function inference(v,o) {
  const ids = v.players.map(p=>p.id), n=ids.length, end=1<<n;
  const index = new Map(ids.map((id,i)=>[id,i]));
  const self=index.get(v.me), mine=1<<self, role=v.private.role;
  const red=EVIL.has(role), redCount=v.deck.filter(r=>EVIL.has(r)).length;
  const hasMordred=v.deck.includes('mordred'), hasOberon=v.deck.includes('oberon'), hasMorgana=v.deck.includes('morgana');
  const known=maskOf(v.private.known,index);
  let mustEvil = red ? mine : 0, mustGood = red ? 0 : mine;
  if (role==='merlin' || (red && role!=='oberon')) mustEvil |= known;
  for(const result of v.private.inspections){
    if (result.faction==='evil') mustEvil |= 1<<index.get(result.target); else mustGood |= 1<<index.get(result.target);
  }
  if (role==='assassin' && v.phase==='assassinate') mustGood |= maskOf(v.private.assassinTargets,index);
  const {info,challenged}=publicSignals(v,index);
  const quests = v.results.slice(-o.memory).map(q=>({...q, mask:maskOf(q.team,index)}));
  const polls = v.history.slice(o.difficulty==='easy' ? -1 : -18).map(h=>({
    team:maskOf(h.team,index), leader:index.get(h.leaderId), yes:maskOf(Object.keys(h.votes).filter(id=>h.votes[id]),index),
  }));
  const heat = info.map(x=>clamp(x.negative-x.positive,-3,3)*0.16*o.speech*o.social
    +clamp(x.contradictions-.2*x.matched,-1,3)*.23*o.vote);
  const worlds=[];
  const evilP=Array(n).fill(0), merlinP=Array(n).fill(0), morganaP=Array(n).fill(0);
  const crude = [...heat];
  for (const q of quests) {
    // A single failed card spread over a large team is weaker evidence per member.
    const delta = (q.failCount ? 1.8*q.failCount/q.team.length : -.4) * (o.difficulty==='easy'?1.4:1);
    for(const id of q.team) crude[index.get(id)]+=delta;
  }
  for (const poll of polls) {
    const avg=sum(crude.filter((_,i)=>poll.team & (1<<i)))/count[poll.team];
    for(let i=0;i<n;i++) crude[i]+=clamp(avg,-.6,.9)*((poll.yes & (1<<i)) ? 0.1 : -.1)*o.vote;
  }
  const resultLikelihood=quests.map((q,k)=>{
    const decisive = k>=3;
    const policies=sabotagePolicies(decisive);
    return Array.from({length:redCount+1},(_,reds)=>sum(policies.map(([p,w])=>w*binomial(reds,q.failCount,p))));
  });
  for(let mask=0;mask<end;mask++) {
    if(count[mask]!==redCount || (mask & mustEvil)!==mustEvil || (mask & mustGood)) continue;
    const unknownEvil=mask & ~(known|mine);
    if(role==='merlin' && count[unknownEvil]!==Number(hasMordred)) continue;
    if(red && role!=='oberon' && count[unknownEvil]!==Number(hasOberon)) continue;
    if(role==='percival' && (count[known & mask]!==Number(hasMorgana) || count[known & ~mask]!==1)) continue;
    const hiddenSpecial = role==='merlin' || (red && role!=='oberon') ? unknownEvil : 0;
    let logWeight=0, feasible=true;
    for(const [j,q] of quests.entries()){
      const reds=count[mask&q.mask];
      if(reds<q.failCount){feasible=false;break;}
      if(o.worldSearch) logWeight+=Math.log(resultLikelihood[j][reds]);
    }
    if(!feasible) continue;
    const perceptive=Array(n).fill(0);
    for(const poll of polls){
      const dirty=count[mask&poll.team], danger=dirty/count[poll.team];
      for(let i=0;i<n;i++){
        const bit=1<<i, yes=!!(poll.yes&bit), seated=!!(poll.team&bit), evil=!!(mask&bit);
        const attentive=(yes ? 1 : -1) * (0.40-danger) - (seated && yes ? 0.06 : 0);
        perceptive[i]+=attentive+(poll.leader===i ? (0.4-danger)*.7 : 0);
        if(o.worldSearch){
          // Downweight voting relative to card counts; bluffing, self-selection and bandwagons matter.
          const expected=clamp(.54+(seated?.17:0)+(poll.leader===i?.09:0)+(evil?(dirty?.055:-.075):-.035*dirty),.18,.88);
          logWeight+=0.38*Math.log(yes ? expected : 1-expected);
        }
      }
    }
    const merlin=Array(n).fill(0), morgana=Array(n).fill(0);
    for(let i=0;i<n;i++){
      const bit=1<<i, evil=!!(mask&bit);
      if(evil) logWeight+=o.worldSearch ? heat[i] : crude[i]*(o.difficulty==='easy'?.8:1.15);
      if(!evil && (role==='merlin'?i===self:i!==self) && (role!=='percival' || (known&bit))){
        // Claims can be bluffs. Novices give a self-claim more credit than experts.
        const claim=info[i].merlinClaim ? (o.difficulty==='easy' ? .85 : o.difficulty==='normal' ? .20 : -.10) : 0;
        merlin[i]=Math.exp(clamp(perceptive[i]*o.vote*1.55 + claim + Math.min(2,info[i].evilSuggestions)*o.speech*.45 + (info[i].positive*.06-info[i].contradictions*.12)*o.speech, -3,3));
      }
      if(hasMorgana && evil && !(hiddenSpecial&bit) &&
          (role==='morgana'?i===self:i!==self) && (role!=='percival' || (known&bit))){
        morgana[i]=Math.exp(clamp(perceptive[i]*o.vote*.65+info[i].positive*.08*o.speech,-2,2));
      }
    }
    const mTotal=sum(merlin), fTotal=sum(morgana);
    if(!mTotal || (hasMorgana&&!fTotal)) continue;
    // Marginalize exchangeable loyal servants/minions and unobserved specials. Their
    // multiplicities are constant across the surviving assignments at a fixed deck.
    if(o.worldSearch) logWeight+=Math.log(mTotal)+(hasMorgana ? Math.log(fTotal) : 0);
    worlds.push({mask,logWeight,merlin,morgana,mTotal,fTotal});
  }
  if(!worlds.length) throw new Error('No plausible roles match this seat’s legal observations');
  const biggest=Math.max(...worlds.map(w=>w.logWeight));
  let mass=0;
  for(const w of worlds){w.p=Math.exp(w.logWeight-biggest);mass+=w.p;}
  for(const w of worlds){
    w.p/=mass;
    for(let i=0;i<n;i++){
      if(w.mask&(1<<i)) evilP[i]+=w.p;
      merlinP[i]+=w.p*w.merlin[i]/w.mTotal;
      if(w.fTotal) morganaP[i]+=w.p*w.morgana[i]/w.fTotal;
    }
  }
  // Estimate how much the current player's *public* voting/proposal pattern resembles
  // a discerning guide. Do not estimate exposure using true hidden-card assignments.
  const publicReads = polls.reduce((a,r) => {
    const quest=quests.find(q=>q.mask===r.team);
    return quest ? a + (((r.yes&mine)!==0)===quest.success ? .10 : -.06) + (r.leader===self && quest.success ? .06 : 0) : a;
  },0);
  const exposure=clamp(.18+publicReads+clamp(info[self].positive,0,3)*.05);
  return {ids,index,n,self,role,red,worlds,evilP,merlinP,morganaP,info,challenged,exposure};
}

function riskEvaluator(v,m,o) {
  const urgent=v.results.filter(q=>q.success).length>=2 || v.results.filter(q=>!q.success).length>=2;
  const scenarios=sabotagePolicies(urgent);
  const riskByThreshold=[null,...[1,2].map(k=>Array.from({length:6},(_,red)=>outcomeChance(red,k,scenarios)))];
  return (mask,quest) => {
    const threshold=v.players.length>=7 && quest===4 ? 2 : 1;
    if(o.worldSearch) {
      let value=0;
      for(const w of m.worlds) value+=w.p*riskByThreshold[threshold][count[w.mask&mask]];
      return value;
    }
    // Approximate predictive card count for the lighter agents.
    const p=urgent?.73:.57;
    let p0=1,p1=0;
    for(let i=0;i<m.n;i++) if(mask&(1<<i)) {
      const fail=m.evilP[i]*p;
      p1=p1*(1-fail)+p0*fail; p0*=1-fail;
    }
    return clamp(1-p0-(threshold===2?p1:0));
  };
}
export function assessBot(view,options={}) {
  if(!view.private?.role || view.phase==='ended') return null;
  const o=profile(options), m=inference(view,o), risk=riskEvaluator(view,m,o);
  const players=Object.fromEntries(m.ids.map((id,i)=>[id,{
    good:clamp(1-m.evilP[i]),evil:clamp(m.evilP[i]),merlin:clamp(m.merlinP[i]),morgana:clamp(m.morganaP[i]),
    trust:clamp(1-m.evilP[i]+clamp(m.info[i].matched-m.info[i].contradictions,-3,3)*.012),
    votesFor:m.info[i].votesFor,votesAgainst:m.info[i].votesAgainst,quests:m.info[i].quests,
    contradictions:m.info[i].contradictions,consistentStatements:m.info[i].matched,
  }]));
  return {players,teamRisk:risk(maskOf(view.team,m.index),view.quest),exposure:m.exposure,possibleFactions:m.worlds.length};
}

function questValue(v,m,o,risk,mask,quest) {
  const size=count[mask], onTeam=!!(mask&(1<<m.self));
  const wins=v.results.filter(q=>q.success).length;
  const fails=v.results.length-wins;
  const danger=risk(mask,quest);
  const urgency=wins===2 || fails===2;
  const swing=(wins===2 ? .22 : 0)+(fails===2 ? .36 : 0);
  let score=(m.red ? danger : 1-danger)*(1+swing);
  const obvious=v.results.reduce((a,q)=> {
    const matching=count[mask & maskOf(q.team,m.index)]/size;
    return a + (q.failCount ? matching*q.failCount/q.team.length : -.1*matching);
  },0);
  const likelyGood = [];
  for(let i=0;i<m.n;i++) if(mask&(1<<i)) likelyGood.push(i);
  // Role-specific team incentives are secondary to the chance to win a decisive Quest.
  const cover=urgency?.3:1;
  switch(m.role) {
    case 'merlin': score+=(onTeam ? .05 : 0) - cover*m.exposure*.11*Math.max(0,obvious<0?-obvious:0);break;
    case 'percival': score+=cover*.1*sum(likelyGood.map(i=>m.merlinP[i]-m.morganaP[i]));break;
    case 'loyal': score+=onTeam?.09:0;break;
    case 'assassin': score+=cover*.06*sum(likelyGood.filter(i=>i!==m.self).map(i=>m.merlinP[i]))-.085*cover*obvious;break;
    case 'morgana': score+=cover*(onTeam?.12:0)-.25*cover*obvious;break;
    case 'mordred': score+=onTeam?.20:0;score-=cover*.10*obvious;break;
    case 'oberon': score+=onTeam?.21:0;break;
    case 'minion': score+=onTeam?.10:0;score-=cover*.09*obvious;break;
  }
  if(o.worldSearch) {
    // One-step response tree: the table either accepts this team (outcome model
    // above), or rejects and passes to the next Leader. A publicly controversial
    // proposal can be worse than a slightly less favourable but electable team.
    const next=(m.index.get(v.leaderId)+1)%m.n;
    const support=sigmoid(1.15+.26*v.rejections-.88*obvious
      +.08*sum(likelyGood.map(i=>clamp(m.info[i].positive-m.info[i].negative,-2,2))));
    const ifRejected=v.rejections>=4 ? Number(m.red)*(1+swing)
      : (.43+.19*(m.red ? m.evilP[next] : 1-m.evilP[next]))*(1+swing);
    score=score*support+(1-support)*ifRejected;
  }
  return score;
}
function bestTeam(v,m,o,risk) {
  let best=null, bestScore=-Infinity;
  // Evaluate every eligible team on every eligible Quest. At 10 seats there
  // are at most 252 teams for a given size. Cache the expensive risk by threshold.
  const byThreshold=[new Map(),new Map()];
  const cachedRisk=(mask,quest)=>{
    const cache=byThreshold[Number(quest===4 && m.n>=7)];
    if(!cache.has(mask)) cache.set(mask,risk(mask,quest));
    return cache.get(mask);
  };
  for(const quest of v.eligibleQuests) {
    const size=v.questSizes[quest-1];
    for(let mask=1;mask<(1<<m.n);mask++){
      if(count[mask]!==size) continue;
      // Easy and Normal leaders usually include themselves in early proposals.
      if(o.difficulty==='easy' && !(mask&(1<<m.self))) continue;
      const score=questValue(v,m,o,cachedRisk,mask,quest)+o.rng()*o.jitter;
      if(score>bestScore){
        bestScore=score;
        best={quest,team:m.ids.filter((_,i)=>mask&(1<<i))};
      }
    }
  }
  return best;
}
function voteScore(v,m,o,risk) {
  if(v.rejections===4) return m.red?0:1;
  const mask=maskOf(v.team,m.index), bad=risk(mask,v.quest);
  const onTeam=v.team.includes(v.me), early=v.results.length===0;
  const unlikely=Math.min(.15,m.info[m.index.get(v.leaderId)].contradictions*.045);
  // Compare the current proposal with what a team of this size normally risks.
  const threshold=v.quest===4 && m.n>=7?2:1;
  const baseline=outcomeChance(Math.round(v.team.length * v.deck.filter(x=>EVIL.has(x)).length / m.n),threshold,sabotagePolicies(false));
  const standard=clamp(.14+.78*baseline+.10*v.rejections+(early?.025:0),.32,.87) - o.caution;
  let support=m.red ? .49+(bad-standard)*.70 : .5+(standard-bad)*.98;
  support+=onTeam?.09:0;
  support+=v.leaderId===v.me?.23:0;
  support-=unlikely*o.vote;
  if(m.red && ['morgana','assassin'].includes(m.role) && v.results.length<2) support+=.10;
  if(m.role==='percival') support+=.055*sum(v.team.map(id=>m.merlinP[m.index.get(id)]-m.morganaP[m.index.get(id)]));
  return clamp(support);
}
function missionCard(v,m,o) {
  if(!m.red) return true;
  const wins=v.results.filter(q=>q.success).length, fails=v.results.length-wins;
  const double=v.quest===4 && m.n>=7;
  const others=v.team.filter(id=>id!==v.me);
  const otherRed=sum(others.map(id=>m.evilP[m.index.get(id)]));
  const slot=v.players[m.self].seat;
  // A public seat-order convention can reduce conspicuous double fails. It is
  // only a guess; independent bots neither coordinate secretly nor see choices.
  const priorAllies=others.filter(id=>m.evilP[m.index.get(id)]>.998 && v.players[m.index.get(id)].seat<slot).length;
  if(o.difficulty==='easy') return o.rng()>.90;
  let sabotage={assassin:.54,morgana:.40,mordred:.64,oberon:.77,minion:.67}[m.role]+o.bold;
  if(double) sabotage += otherRed>.55 ? .22 : -.32;
  if(!double && priorAllies>0) sabotage-=o.difficulty==='normal'?.16:.34;
  if(wins===2 || fails===2) sabotage=Math.max(sabotage,.94-(double && otherRed<.10?.28:0));
  else if(v.results.length===0 && ['assassin','morgana','mordred'].includes(m.role)) sabotage-=.1;
  return o.rng()>clamp(sabotage,.10,.98);
}
function bestTarget(candidates,metric,o){
  let best=null,bestScore=-Infinity;
  for(const id of candidates) {
    const s=metric(id)+o.rng()*o.jitter;
    if(s>bestScore){bestScore=s;best=id;}
  }
  return best;
}
export function decideBot(v,options={},rng) {
  const o=profile(rng ? {...options,rng} : options);
  const me=v.players.find(p=>p.id===v.me);
  if(!me || !v.private) return null;
  const action=(type,fields={})=>({type,...fields,phaseId:v.phaseId});
  switch(v.phase){
    case 'lobby': return me.ready ? null : {type:'ready',ready:true};
    case 'reveal': return me.confirmed ? null : action('confirm');
    case 'propose': if(v.leaderId!==v.me || v.voice?.speakerId) return null;break;
    case 'vote': if(v.private.voted) return null;break;
    case 'mission':
      if(v.private.submitted || !v.team.includes(v.me)) return null;
      if(v.private.faction==='good') return action('mission',{success:true});
      break;
    case 'lady': if(v.ladyId!==v.me) return null;break;
    case 'assassinate': if(v.private.role!=='assassin') return null;break;
    default: return null;
  }
  const m=inference(v,o), risk=riskEvaluator(v,m,o);
  switch(v.phase){
    case 'propose': return action('propose',bestTeam(v,m,o,risk));
    case 'vote': {
      const score=voteScore(v,m,o,risk);
      return action('vote',{approve:score+(o.rng()-.5)*o.jitter*1.5>=.5});
    }
    case 'mission':return action('mission',{success:missionCard(v,m,o)});
    case 'lady':{
      const candidates=m.ids.filter(id=>id!==v.me && !v.ladyUsed.includes(id));
      const target=bestTarget(candidates,id=>{
        const i=m.index.get(id), p=m.evilP[i], uncertainty=4*p*(1-p);
        return m.red ? .55*p + .32*uncertainty : uncertainty+.10*(1-p);
      },o);
      return target ? action('inspect',{target}) : null;
    }
    case 'assassinate': {
      const candidates=v.private.assassinTargets;
      const target=bestTarget(candidates,id=>m.merlinP[m.index.get(id)]*2,o);
      return target ? action('assassinate',{target}) : null;
    }
  }
  return null;
}

const line=(zh,en)=>({zh,en});
const pickLine=(choices,used,rng)=>{
  const fresh=choices.filter(c=>!used.has(c.en));
  return choose(fresh.length?fresh:choices,rng);
};
export function botSpeech(v,options={},rng) {
  if(!v.private?.role || !['propose','assassinate'].includes(v.phase)) return null;
  if(v.phase==='assassinate' && (v.private.faction!=='evil' || options.channel!=='evil')) return null;
  if(v.phase==='propose' && options.channel==='evil') return null;
  const o=profile(rng ? {...options,rng} : options);
  const m=inference(v,o);
  // Use seat numbers (stable, bilingual and safe in text-to-speech). Build claims
  // using public evidence and uncertain language rather than announcing private sight.
  const seat=id=>v.players[m.index.get(id)].seat;
  const used=new Set(v.chat.filter(x=>x.playerId===v.me && x.botSpeech).slice(-6).map(x=>x.bilingual?.en));
  if(v.phase==='assassinate'){
    const candidates=v.private.assassinTargets?.length ? v.private.assassinTargets : m.ids.filter(id=>id!==v.me && m.evilP[m.index.get(id)]<.995);
    if(!candidates.length) return null;
    const target=bestTarget(candidates,id=>m.merlinP[m.index.get(id)],o), n=seat(target);
    return pickLine([
      line('我倾向于 '+n+' 号；回头看一下他们在哪几次组队时明确表了态。','I lean toward seat '+n+'. Check which proposals they took a clear position on.'),
      line('把 '+n+' 号也放进候选吧。如果我是梅林，我也会尽量让自己的理由听起来自然。','Keep seat '+n+' in the running. Merlin would want their reasoning to sound ordinary.'),
    ],used,o.rng);
  }
  const last=v.results.at(-1);
  const leader=v.leaderId===v.me;
  const candidates=m.ids.filter(id=>id!==v.me);
  const other=bestTarget(candidates,id=>{
    const i=m.index.get(id);
    if(!m.red) return m.evilP[i]+m.info[i].negative*.025;
    // Evil looks for a plausible public scapegoat instead of accusing a known ally.
    return (1-m.evilP[i])*.5 + sum(v.results.filter(q=>q.team.includes(id)).map(q=>q.failCount/q.team.length))*.5;
  },o);
  const n=seat(other);
  const phrases=[];
  if(m.challenged && m.challenged !== v.me && o.rng()<.72){
    const past=v.history.at(-1)?.votes[v.me];
    if(typeof past==='boolean'){
      phrases.push(past
        ? line('关于我上次的赞成票：我当时愿意试这队，结果要和其他几轮一起看。','About my last approval: I was willing to test that team. Judge it beside the other Quests.')
        : line('我上次投反对，是想看看换一名队员后大家怎么表态。','I rejected the last proposal because I wanted to see how votes changed with a different member.'));
    }
    phrases.push(line('可以质疑我。说说具体是哪支队伍，我们一起对照投票记录。','That’s a fair question. Which team concerns you? Let’s compare it with the votes.'));
    if(o.rng()<.55) return pickLine(phrases,used,o.rng);
  }
  if(v.team.length){
    const support=voteScore(v,m,o,riskEvaluator(v,m,o))>=.5;
    phrases.push(support
      ? line('我支持现在这份名单。要是队伍有调整，我会再看一次。','I support this team as it stands. If the line-up changes, I’ll reconsider.')
      : line('我倾向于反对现在这份名单。能解释下为什么这样组吗？','I would reject this team as it stands. Can the Leader explain the choices?'));
  }
  if(last && last.failCount){
    const s=last.failCount, q=last.quest;
    if(last.success) phrases.push(line('任务 '+q+' 虽然成功了，但出现了 '+s+' 张失败牌。别把整队都当成好人。','Quest '+q+' succeeded, but it contained '+s+' Fail card. I would not clear that whole team.'));
    else phrases.push(line('任务 '+q+' 有 '+s+' 张失败牌。下次只换一名队员，比整队换掉更好比较。','Quest '+q+' drew '+s+' Fail '+(s===1?'card':'cards')+'. Swapping one player would make the next result easier to compare.'));
    if(o.personality==='aggressive') phrases.push(line('我对 '+n+' 号有疑问。你怎么看上次失败的队伍？','I’m suspicious of seat '+n+'. What did you make of the last failed team?'));
  } else if(last){
    phrases.push(line('上次全是成功牌，我愿意保留一部分队员，但不会因此给整队担保。','The last Quest had no Fail cards. I’d keep part of that team, without clearing everyone.'));
  }
  if(v.rejections>=3) phrases.push(line('已经连续否决 '+v.rejections+' 次了。投反对前，先说说下一队要怎么组。','We have '+v.rejections+' consecutive rejections. Before rejecting again, tell us what team you would send.'));
  if(v.quest===4 && m.n>=7) phrases.push(line('这是第四项任务，要两张失败牌才会失败。别和普通任务用同一标准。','This is Quest four. It takes two Fail cards, so I’m weighing this team differently.'));
  // Styles overlap across roles so no line of dialogue certifies its speaker's card.
  const approaches = {
    merlin: o.difficulty==='easy' ? line('我想换掉 '+n+' 号试一轮。','I’d give someone else seat '+n+'’s place this round.')
      : line('先听一下候选队员的理由，再看名单。我不想只凭直觉拍板。','Let’s hear the proposed members’ reasoning before we settle the list. A hunch alone is thin evidence.'),
    percival: line('这个判断我也可以负责。别因为某个人猜得准，就一直追问他的身份。','I’ll stand behind that read too. One good call is no reason to press someone about their role.'),
    morgana: line('我有个判断：先观察 '+n+' 号在不同队伍之间的票。我想等下一轮再下结论。','My read is to watch seat '+n+'’s votes across different teams. I’ll hold the conclusion for another round.'),
    oberon: line('我还没理清谁和谁站在一起。先把这队和上一支队伍逐个比较吧。','I haven’t sorted out the alliances yet. Let’s compare these teams one member at a time.'),
    mordred: line('让我的组队和投票接受同样的检验吧。大家可以在下一轮回来对照。','Hold my proposals and votes to the same standard. We can come back to them next round.'),
    assassin: line('我想听 '+n+' 号讲讲选人的依据，特别是你会留下谁。','Seat '+n+', talk me through your team choices. Who would you keep?'),
    minion: line('我觉得先比较赞成票更有用。光看谁上了车，还不能确定是谁出牌。','I’d start with the approval votes. The roster alone doesn’t tell us who played which card.'),
    loyal: line('我目前主要看公开信息。队长，你最想测试的是哪一名队员？','I’m weighing the public record. Leader, which player would this proposal tell us most about?'),
  };
  phrases.push(approaches[m.role], choose(Object.values(approaches),o.rng));
  if(!last){
    phrases.push(leader ? line('第一轮线索很少。我想让这支队伍先给大家一个比较的起点。','We have little to go on yet. I want this team to give us a starting point for comparison.')
      : line('第一轮先记住队长的选择。下一队如果有人换下来，我想听听原因。','I’m noting the first Leader’s choices. If someone rotates off next time, I’d like to hear why.'));
  }
  if(o.personality==='cautious') phrases.push(line('还有不确定的地方。我想先听一位没表态的玩家再投。','I’m still unsure. I’d like to hear someone who hasn’t weighed in before voting.'));
  if(o.personality==='sociable') phrases.push(line(n+' 号，你最愿意和谁一起出任务？我想听不同的组队意见。','Seat '+n+', who would you most like to take on a Quest? I’d like another team suggestion.'));
  if(o.personality==='analytical' && v.history.length) {
    const h=v.history.at(-1), yes=Object.values(h.votes).filter(Boolean).length;
    phrases.push(line('上次提议有 '+yes+' 票赞成。把名单和投票一起看，才能比较这次有哪些变化。','The last proposal received '+yes+' approvals. Compare both the line-up and the votes to see what changed.'));
  }
  return pickLine(phrases,used,o.rng);
}
