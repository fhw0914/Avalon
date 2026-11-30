// Appearance belongs to the browser, independently of any room or seat.
export const appearanceKey='avalon.appearance.v1';
const legacyKey='avalon.play.preferences';
export const presets=Object.freeze({
  classic:{scene:'hall',surface:'oak'},
  templar:{scene:'temple',surface:'stone'},
  forest:{scene:'forest',surface:'mahogany'},
  royal:{scene:'palace',surface:'gilt'},
  arena:{scene:'plain',surface:'plain'},
});
export const choices=Object.freeze({
  scene:['hall','temple','forest','palace','night','plain'],
  surface:['oak','mahogany','stone','leather','blue','wine','gilt','plain'],
  quality:['auto','high','standard','low'],
  light:['soft','normal','strong'],
  motion:['off','subtle','full'],
});
export const defaults=Object.freeze({theme:'classic',...presets.classic,quality:'auto',
  light:'normal',motion:'subtle',effects:true,contrast:false});

export function normalizeAppearance(saved,legacy) {
  const hasSaved=saved && typeof saved==='object' && !Array.isArray(saved);
  const theme=hasSaved && Object.hasOwn(presets,saved.theme)?saved.theme:defaults.theme;
  const value={...defaults,theme,...presets[theme]};
  if(!hasSaved){
    if(typeof legacy?.motion==='boolean')value.motion=legacy.motion?'full':'off';
    return value;
  }
  for(const [key,allowed] of Object.entries(choices)){
    if(allowed.includes(saved[key]))value[key]=saved[key];
  }
  for(const key of ['effects','contrast']){
    if(typeof saved[key]==='boolean')value[key]=saved[key];
  }
  return value;
}

export function updatedAppearance(previous,key,setting){
  if(key==='reset')return {...defaults};
  if(key==='theme')return Object.hasOwn(presets,setting)?{...previous,theme:setting,...presets[setting]}:previous;
  if(key==='effects'||key==='contrast')return typeof setting==='boolean'?{...previous,[key]:setting}:previous;
  return Object.hasOwn(choices,key)&&choices[key].includes(setting)?{...previous,[key]:setting}:previous;
}

export function effectiveAppearance(value,device={}){
  const constrained=(n,limit)=>Number.isFinite(n)&&n>0&&n<=limit;
  let quality=value.quality;
  if(device.saveData)quality='low';
  else if(quality==='auto'){
    if(constrained(device.memory,2)||constrained(device.cores,2))quality='low';
    else if(device.narrow||constrained(device.memory,4)||constrained(device.cores,4))quality='standard';
    else quality='high';
  }
  return {...value,quality,contrast:value.contrast?'high':'normal',
    motion:quality==='low'||device.reduceMotion?'off':value.motion,
    effects:value.effects&&quality!=='low'?'on':'off'};
}

const win=globalThis.window;
const media=query=>win?.matchMedia?.(query);
const small=media('(max-width: 760px)'), reduced=media('(prefers-reduced-motion: reduce)'), data=media('(prefers-reduced-data: reduce)');
function readStored(key){
  try{return JSON.parse(win.localStorage.getItem(key));}catch{return null;}
}
let preference=normalizeAppearance(readStored(appearanceKey),readStored(legacyKey));
export const appearance=()=>({...preference});
function apply(){
  if(!win?.document)return;
  const root=win.document.documentElement,nav=win.navigator;
  const effective=effectiveAppearance(preference,{narrow:!!small?.matches,reduceMotion:!!reduced?.matches,
    saveData:!!data?.matches||!!nav.connection?.saveData,memory:nav.deviceMemory,cores:nav.hardwareConcurrency});
  for(const [key,value] of Object.entries(effective))root.dataset[key]=value;
  win.dispatchEvent(new CustomEvent('avalon:appearance',{detail:appearance()}));
}
export function changeAppearance(key,setting){
  const next=updatedAppearance(preference,key,setting);
  if(next===preference)return;
  preference=next;
  try{win.localStorage.setItem(appearanceKey,JSON.stringify(next));}catch{/* Keep this tab usable without local storage. */}
  apply();
}
if(win?.document){
  apply();
  for(const query of [small,reduced,data]){
    if(query?.addEventListener)query.addEventListener('change',apply);
    else query?.addListener?.(apply);
  }
  win.navigator.connection?.addEventListener?.('change',apply);
  win.addEventListener('storage',event=>{
    if(event.key!==appearanceKey && event.key!==null)return;
    preference=normalizeAppearance(readStored(appearanceKey),readStored(legacyKey));
    apply();
  });
}
