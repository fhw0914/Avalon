import {freeWindowEnd} from './quota-client.js';
const $=id=>document.getElementById(id);
const pairs={
watch:['开启本页额度提醒','Monitor quota in this tab'],watchOff:['关闭额度提醒','Stop monitoring'],alert:['阿瓦隆免费额度提醒','Avalon free quota alert'],
 repoRefresh:['查询本仓库的公开用量记录','Check public repository activity'],runs:['本月工作流运行次数','Workflow runs this UTC month'],artifacts:['当前可见的 Actions 制品数','Visible Actions artifacts'],bytes:['本页未过期制品合计（最多 100 项）','Unexpired artifact bytes on this page (up to 100)'],repoWarning:['此统计不包含其他仓库、账单金额或 Pages 的实际带宽。','Billing totals, other repositories and actual Pages bandwidth are unavailable here.'],
 title:['网站资源管理','Site resources'], key:['所有者访问密钥','Owner access key'],signIn:['打开管理后台','Open dashboard'],
 overview:['联机状态','Multiplayer status'],refresh:['刷新用量','Refresh usage'],logout:['退出','Sign out'],controls:['保护设置','Protection settings'],
 limits:['免费资源','Free resources'],limitsNote:['项目按操作预留资源。预留量可能高于实际使用量。外部账户没有接入账单数据。','This project reserves capacity per operation. Reservations may exceed actual use. External account billing is unavailable.'],
 pauseCreate:['暂停新建房间','Pause new rooms'],pauseOnline:['暂停在线联机','Pause multiplayer'],pauseRelay:['暂停语音中继','Pause voice relay'],disableOptional:['关闭高成本功能','Disable optional services'],
 save:['保存设置','Save settings'],external:['外部账户与费用','External accounts and costs'],externalNote:['开启提醒后，每五分钟检查一次；离开页面时暂停。GitHub 账单及跨项目用量需由账户所有者核实。','Monitoring checks every five minutes while this page is visible. The owner can verify shared usage and GitHub billing separately.'],actions:['查看 GitHub Actions 运行记录','View GitHub Actions runs'],
 resource:['资源','Resource'],used:['已用 / 预留','Used / reserved'],limit:['项目上限','Project limit'],remaining:['剩余','Remaining'],source:['数据来源','Source'],reset:['重置时间','Reset'],
 onlinePlayers:['在线真人','Players online'],activeRooms:['活跃房间','Active rooms'],gamesToday:['今日开局（UTC）','Games today (UTC)'],workerRequests:['服务请求','Worker requests'],readRows:['数据库读取行','DB rows read'],writeRows:['数据库写入行','DB rows written'],storageBytes:['数据库存储','DB storage'],durableObjectRequests:['Durable Objects 请求','Durable Objects requests'],durableObjectCompute:['Durable Objects 计算','Durable Objects compute'],relayBytes:['语音中继流量','Voice relay traffic'],sfu:['SFU 服务','SFU service'],aiCalls:['外部 AI 调用','External AI calls'],githubPages:['GitHub Pages','GitHub Pages'],githubActions:['GitHub Actions','GitHub Actions'],disabled:['未启用','Disabled'],reserved:['项目预留','App reservation'],'measured+reserved':['实测加预留','Measured + reserved'],'operator-unmetered':['自托管、不按量收费','Unmetered operator relay'],'external-unavailable':['账户数据不可见','External account unavailable'],
 'external-account-usage':['其他项目共享账户的用量及支付设置无法从本页核实。','Other projects’ usage and the account’s payment settings cannot be verified here.'],'sites-after-free-window':['托管免费期结束后，保留的数据库和外部访问仍可能产生费用。','Retained database storage and incoming traffic may incur costs after the hosting free window.'],
 warn:['提醒 %','Warn %'],restrict:['停止建房 %','Close creation %'],optional:['关闭可选服务 %','Pause optional services %'],admit:['停止入场 %','Close admissions %'],maxRooms:['最大并发房间数','Maximum concurrent rooms'],
 normal:['正常开放','Open'],warning:['额度预警','Quota warning'],restricted:['暂停新建房间','New rooms paused'],'optional-off':['可选服务已关闭','Optional services paused'],'admission-closed':['暂停新玩家及开局','Admissions and starts paused'],stopped:['在线联机已暂停','Multiplayer paused'],local:['本地测试环境','Local environment'],'verified-free':['运营者确认的硬限制免费环境','Operator-attested hard-free hosting'],'sites-free-window':['托管限时免费','Temporary free hosting'],'sites-window-ended':['托管免费期保护已生效','Hosting cutoff active'],unverified:['免费保障待核实','Free hosting unverified'],cutoff:['联机截止','Online cutoff'],unknown:['未知','Unknown'],none:['—','—'],denied:['访问失败，请检查密钥或连接。','Access failed. Check the key and connection.'],failed:['操作失败。请检查阈值和连接后重试。','Operation failed. Check the threshold values and connection.'],saved:['设置已保存。','Settings saved.'],pauseReason:['管理员主动暂停','Paused by the owner']
};
let lang='zh';try{lang=localStorage.getItem('avalon.language')==='en'?'en':'zh';}catch{}
let watching=false,watchTimer,lastAlert='';
function planWatch(){
 clearTimeout(watchTimer);
 if(watching&&data&&data.stage!=='stopped'&&!document.hidden) watchTimer=setTimeout(()=>load(),300000);
}
function checkAlert(){
 if(!data)return;
 if(watching&&data.stage!=='normal'&&data.stage!==lastAlert){
   if('Notification' in window&&Notification.permission==='granted'){
     try{new Notification(tr('alert'),{body:tr(data.stage),tag:'avalon-quota'});}catch{/* Some browsers only permit alerts in this page. */}
   }
 }
 lastAlert=data.stage;planWatch();
}
let token='',data=null,busy=false;
const tr=k=>pairs[k]?.[lang==='en'?1:0]??k,number=n=>n===null||n===undefined?tr('unknown'):n.toLocaleString(lang==='en'?'en':'zh-CN');
const date=ms=>ms?new Date(ms).toLocaleString(lang==='en'?'en':'zh-CN',{timeZone:'UTC',timeZoneName:'short'}):tr('none');
const controls={pauseCreate:'pause-create',pauseOnline:'pause-online',pauseRelay:'pause-relay',disableOptional:'disable-optional'};
const bounds={maxRooms:128,warn:70,restrict:85,optional:90,admit:95};
function elem(tag,value){const x=document.createElement(tag);x.textContent=value;return x;}
function render(){
 $('repo-result').textContent='';document.documentElement.lang=lang==='en'?'en':'zh-CN';document.title='Avalon · '+tr('title');$('language').textContent=lang==='en'?'简体中文':'English';
 document.querySelectorAll('[data-label]').forEach(el=>el.textContent=tr(el.dataset.label));
 $('owner-login').hidden=!!data;$('quota-dashboard').hidden=!data;if(!data)return;
 const {activity,resources,policy}=data;
 $('stage').dataset.quotaStage=data.stage;$('stage').textContent=tr(data.stage)+(policy.pauseOnline?' · '+tr('pauseReason'):'');
 $('mode').textContent=tr(data.mode)+(data.freeWindowEndsAt?' · '+tr('cutoff')+' '+date(data.freeWindowEndsAt):'');
 $('watch-usage').textContent=tr(watching?'watchOff':'watch');$('watch-usage').setAttribute('aria-pressed',String(watching));
 $('activity').replaceChildren(...Object.entries(activity).map(([k,v])=>{const div=elem('div',tr(k));div.prepend(elem('b',number(v)));return div;}));
 $('columns').replaceChildren(...['resource','used','limit','remaining','source','reset'].map(k=>elem('th',tr(k))));
 $('usage').replaceChildren(...resources.map(row=>{const el=elem('tr','');const fmt=n=>row.key==='storageBytes'&&Number.isFinite(n)?(n/1048576).toLocaleString(lang,{maximumFractionDigits:2})+' MiB':number(n);el.append(...[tr(row.key),fmt(row.used),fmt(row.limit),fmt(row.remaining),tr(row.source),date(row.resetAt)].map(v=>elem('td',v)));return el;}));
 $('risks').textContent=data.possiblePaidServices.map(tr).join(' ');
 for(const [key,id] of Object.entries(controls))$(id).checked=policy[key];
 $('numbers').replaceChildren(...Object.entries(bounds).map(([k,max])=>{const label=elem('label',tr(k));const input=document.createElement('input');Object.assign(input,{type:'number',id:'setting-'+k,min:1,max,step:1,required:true,value:k==='maxRooms'?policy[k]:policy.thresholds[k]});label.append(input);return label;}));
}
const origin=new URL(window.AVALON_API||location.origin);
async function load(patch){
 if(busy)return;busy=true;$('feedback').textContent='';
 try{
   if(origin.hostname==='avalon-round-table-online.surprisingharp8.chatgpt.site'&&Date.now()>=freeWindowEnd)throw Error('sites-window-ended');
   const headers={Authorization:'Bearer '+token};if(patch)headers['Content-Type']='application/json';
   const res=await fetch(new URL('/api/admin/resources',origin),{method:patch?'PATCH':'GET',headers,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000),body:patch?JSON.stringify(patch):undefined});
   if(!res.ok)throw Error(res.status===403||res.status===401?'denied':'failed');
   data=await res.json();$('owner-token').value='';render();if(patch)$('feedback').textContent=tr('saved');
 }catch(e){if(e.message==='denied'||!data){token='';data=null;render();}$('feedback').textContent=tr(pairs[e.message]?e.message:'failed');}
 finally{busy=false;checkAlert();}
}
$('owner-login').onsubmit=e=>{e.preventDefault();token=$('owner-token').value;load();};
$('refresh-usage').onclick=()=>load();
$('policy').onsubmit=e=>{e.preventDefault();const patch={thresholds:{},maxRooms:Number($('setting-maxRooms').value)};for(const [k,id] of Object.entries(controls))patch[k]=$(id).checked;for(const k of ['warn','restrict','optional','admit'])patch.thresholds[k]=Number($('setting-'+k).value);load(patch);};
$('logout').onclick=()=>{watching=false;clearTimeout(watchTimer);token='';data=null;$('owner-token').value='';$('feedback').textContent='';render();};
$('language').onclick=()=>{lang=lang==='en'?'zh':'en';try{localStorage.setItem('avalon.language',lang);}catch{}render();};render();

$('repo-usage').onclick=async()=>{
 if(!data)return;
 const button=$('repo-usage');button.disabled=true;
 try{
  const day=new Date().toISOString().slice(0,10),first=day.slice(0,8)+'01';
  const endpoint='https://api.github.com/repos/fhw0914/Avalon/actions/';
  const read=async path=>{const res=await fetch(endpoint+path,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});if(!res.ok)throw Error();return res.json();};
  const [runs,artifacts]=await Promise.all([read('runs?per_page=1&created='+first+'..'+day),read('artifacts?per_page=100')]);
  if(data)$('repo-result').textContent=[tr('runs')+' '+number(runs.total_count),tr('artifacts')+' '+number(artifacts.total_count),tr('bytes')+' '+number(artifacts.artifacts.filter(a=>!a.expired).reduce((sum,a)=>sum+a.size_in_bytes,0)),tr('repoWarning')].join(' · ');
 }catch{if(data)$('repo-result').textContent=tr('failed');}finally{button.disabled=false;}
};

$('watch-usage').onclick=()=>{
 watching=!watching;lastAlert='';render();if(watching&&'Notification' in window&&Notification.permission==='default'){
   Notification.requestPermission().then(checkAlert).catch(checkAlert);
 }else checkAlert();
};
document.addEventListener('visibilitychange',planWatch);
