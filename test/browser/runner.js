const id = key => document.getElementById(key);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const names = ['Arthur', 'Gwen', 'Gawain', 'Elaine', 'Tristan'];
const qaRun = crypto.randomUUID();
const frames = [];
const action = name => '[data-room-action="' + name + '"]';
const doc = frame => frame.contentDocument;
const $ = (frame, selector) => doc(frame)?.querySelector(selector);
const gameURL = (index, code) => {
  const url = new URL('/__test/player', location.href);
  url.searchParams.set('qaRun', qaRun);
  url.searchParams.set('qaSeat', String(index + 1));
  if (code) url.searchParams.set('room', code);
  return url;
};
for (const [i,name] of names.entries()) {
  const frame=document.createElement('iframe');
  frame.src=gameURL(i);
  frame.title=name + (i===1?' phone':' desktop');
  frame.className=i===0?'selected':i===1?'phone':'';
  frames.push(frame);
  id('frames').append(frame);
}
id('seat').onchange = () => frames.forEach((f,i)=>f.classList.toggle('selected',i===Number(id('seat').value)));
id('hide-log').onclick = () => { id('log').hidden=!id('log').hidden;id('hide-log').textContent=id('log').hidden?'Show results':'Hide results'; };
function line(label, state='progress') {
  const li=document.createElement('li');li.textContent=label;li.className=state;id('log').append(li);return li;
}
async function wait(check, problem) {
  const until=Date.now()+35000;
  while (Date.now()<until) {
    const result=check();
    if (result) return result;
    await delay(65);
  }
  throw Error(problem);
}
async function click(frame, selector) {
  const el=await wait(()=>{
    const node=$(frame,selector);
    return node && !node.disabled && node.getClientRects().length && node;
  },frame.title+' did not expose an enabled '+selector);
  el.click();
}
async function input(frame,selector,value) {
  const el=await wait(()=>$(frame,selector),frame.title+' is missing '+selector);
  el.value=value;
  for(const event of ['input','change']) el.dispatchEvent(new frame.contentWindow.Event(event,{bubbles:true}));
}
async function lang(frame,code) {
  await click(frame,'#language');await click(frame,'[data-lang="'+code+'"]');
  await wait(()=>doc(frame).documentElement.lang.startsWith(code),frame.title+' language was not applied.');
}
async function step(title,fn) {
  const item=line('Running · '+title);
  try { await fn();item.className='pass';item.textContent='PASS · '+title; }
  catch(e){ item.className='fail';item.textContent='FAIL · '+title+' — '+e.message;throw e; }
}
async function checkpoint() {
  if (!id('pause').checked)return;
  id('continue').hidden=false;
  await new Promise(resolve=>{id('continue').onclick=resolve;});
  id('continue').hidden=true;id('continue').onclick=null;
}
async function submitName(i, code) {
  const f=frames[i];
  if(i<2) await click(f,i?'#join-room':'#create-room');
  else f.src=gameURL(i,code);
  await input(f,'#entry-form [name=name]',names[i]);
  if (code) {
    const field=await wait(()=>$(f,'#entry-form [name=code]'),'Missing invitation field');
    if(i>=2&&field.value!==code)throw Error('Invitation did not prefill the room.');
    await input(f,'#entry-form [name=code]',code);
  }
  await click(f,'#entry-form button[type=submit]');
  return wait(()=>$(f,'.rt-seat.own')?.dataset.seatId,f.title+' could not take its seat.');
}
async function run() {
  const host=frames[0],mobile=frames[1],seats=[],roles=[];
  let code;
  await step('Desktop and 390 px phone render the game hall', async()=>{
    await Promise.all(frames.map(f=>wait(()=>$(f,'#create-room'),'Game hall did not load')));
    await lang(mobile,'en');
    if(mobile.clientWidth!==390||doc(mobile).documentElement.scrollWidth>390)throw Error('Mobile layout exceeds 390 px.');
  });
  await checkpoint();
  await step('Create, join by number and invite, and verify five distinct seats',async()=>{
    seats[0]=await submitName(0);
    code=$(host,'.rt-code').textContent.trim();
    if(!/^\d{6}$/.test(code))throw Error('Invalid room code.');
    seats.push(...await Promise.all([1,2,3,4].map(i=>submitName(i,code))));
    if(new Set(seats).size!==5)throw Error('The clients did not receive distinct credentials/seats.');
    await Promise.all(frames.map(f=>wait(()=>doc(f).querySelectorAll('.rt-seat.occupied').length===5,'Roster did not synchronize')));
  });
  await checkpoint();
  await step('Send a message, ready up, start and privately confirm all five role cards',async()=>{
    await input(host,'[data-room-input=chat]','The Round Table is ready.');
    await click(host,action('send'));
    await wait(()=>doc(mobile).body.textContent.includes('The Round Table is ready.'),'Room chat did not synchronize.');
    await Promise.all(frames.map(f=>click(f,action('ready'))));
    await click(host,action('start'));
    await Promise.all(frames.map(async(f,i)=>{
      await click(f,action('showCard'));
      const art=await wait(()=>$(f,'.rt-character img'),'Missing role artwork');
      roles[i]=art.src.match(/role-([a-z]+)\.webp$/)?.[1];
      if(!roles[i])throw Error('Missing role card.');
      await click(f,action('confirm'));
    }));
    await wait(()=>frames.some(f=>$(f,action('propose'))),'Did not advance to team building.');
  });
  await step('Refresh a player, preserve its seat/role, and switch languages in game',async()=>{
    const prev=doc(mobile);
    mobile.contentWindow.location.reload();
    await wait(()=>doc(mobile)!==prev && $(mobile,'.rt-seat.own')?.dataset.seatId===seats[1],'Seat was lost after refresh.');
    await click(mobile,action('showCard'));
    await wait(()=>$(mobile,'.rt-character img')?.src.endsWith('role-'+roles[1]+'.webp'),'Role changed after refresh.');
    await click(mobile,'dialog[open] '+action('close'));
    await lang(mobile,'zh');await lang(mobile,'en');
    if(!doc(host).documentElement.lang.startsWith('zh') || doc(mobile).documentElement.scrollWidth>390)throw Error('Language or phone layout did not remain independent.');
  });
  await checkpoint();
  for(const [i,size] of [2,3,2].entries()) {
    await step('Quest '+(i+1)+': leader drafts, all five vote, members play Success',async()=>{
      // A previous vote can still be visible in a polling frame. The quest marker
      // and interactive seat buttons identify the current leader and proposal.
      const leader=await wait(()=>frames.find(f=>$(f,action('propose')) &&
        doc(f).querySelectorAll('.rt-q.success').length===i && $(f,'button[data-seat-id]')), 'No current leader appeared.');
      for(const pid of seats.slice(0,size)) {
        const pick='button[data-seat-id="'+pid+'"]';
        await click(leader,pick);
        await wait(()=>$(leader,pick)?.getAttribute('aria-pressed')==='true','Selected team did not synchronize.');
      }
      await click(leader,action('propose'));
      await Promise.all(frames.map(f=>click(f,action('approve'))));
      await Promise.all(frames.slice(0,size).map(f=>click(f,action('playSuccess'))));
      await wait(()=>doc(host).querySelectorAll('.rt-q.success').length===i+1,'Quest score did not update.');
    });
  }
  await step('Assassin identifies Merlin and all five clients receive the same ending',async()=>{
    const killer=frames[roles.indexOf('assassin')],merlin=roles.indexOf('merlin');
    await input(killer,'[data-room-input=target]',seats[merlin]);
    await click(killer,action('strike'));await click(killer,action('doStrike'));
    await Promise.all(frames.map(f=>wait(()=>$(f,'.rt-victory.evil'),'A client did not reach the Evil victory screen.')));
  });
  await checkpoint();
  await step('Rematch returns the full table to the waiting room',async()=>{
    await click(host,action('rematch'));
    await Promise.all(frames.map(f=>wait(()=>$(f,action('ready')),'Rematch was not synchronized.')));
  });
  line('All browser acceptance checks passed.','pass');
}
id('start').onclick=async()=>{
  id('start').disabled=true;
  try {await run();}catch{line('Stopped at the failed check. Reload this runner for a fresh game.','fail');}
};
