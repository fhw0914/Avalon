import {appearance,changeAppearance,choices,presets} from './appearance.js';
import {esc,icon} from './room-format.js';

const phrases={
  title:['外观与主题','Appearance & themes'],open:['外观','Appearance'],theme:['界面主题','Interface theme'],
  classic:['经典圆桌议事厅','Classic Round Table'],templar:['圣殿骑士','Knights Templar'],
  forestTheme:['阿瓦隆秘林','Avalon Forest'],royal:['皇家宫廷','Royal Court'],arena:['深色竞技场','Dark Arena'],
  classicNote:['深橡木与烛金','Dark oak & candlelight'],templarNote:['象牙石与深红','Ivory stone & crimson'],
  forestNote:['月光与古木','Moonlight & old wood'],royalNote:['深蓝与鎏金','Royal blue & gilt'],
  arenaNote:['简洁深色与黄铜','Dark slate & brass'],
  materials:['场景与桌面','Scene & table'],scene:['背景场景','Background scene'],surface:['桌面材质','Table surface'],
  hall:['古堡议事厅','Castle hall'],temple:['骑士圣殿','Knights’ sanctuary'],forest:['森林秘境','Forest sanctuary'],
  palace:['王廷庆典厅','Palace hall'],night:['夜色城堡','Castle at night'],plainScene:['纯色背景','Plain backdrop'],
  oak:['深色橡木','Dark oak'],mahogany:['红木','Mahogany'],stone:['灰色石材','Cut stone'],leather:['深色皮革','Dark leather'],
  blue:['皇家蓝桌布','Royal blue cloth'],wine:['酒红桌布','Wine cloth'],gilt:['金边宫廷桌布','Gilt court cloth'],plain:['朴素桌面','Plain tabletop'],
  display:['显示与性能','Display & performance'],quality:['画质','Graphics quality'],auto:['自动','Automatic'],high:['高','High'],
  standard:['标准','Standard'],low:['低性能模式','Low performance'],effects:['环境光效','Ambient effects'],light:['光影强度','Lighting'],
  soft:['柔和','Soft'],normal:['标准','Balanced'],strong:['明亮','Bright'],motion:['动画强度','Motion intensity'],
  off:['关闭','Off'],subtle:['轻微','Subtle'],full:['完整','Full'],contrast:['高对比度','High contrast'],
  reset:['恢复默认外观','Restore default appearance'],close:['关闭','Close'],
};
const word=(lang,key)=>phrases[key][lang==='en'?1:0];
const themeName=(lang,theme)=>word(lang,theme==='forest'?'forestTheme':theme);

function select(lang,key){
  const options=choices[key].map(value=>{
    const label=key==='scene'&&value==='plain'?'plainScene':value;
    return '<option value="'+value+'">'+esc(word(lang,label))+'</option>';
  }).join('');
  return '<label class="ap-field"><span>'+word(lang,key)+'</span><select data-appearance-setting="'+key+'">'+options+'</select></label>';
}
function toggle(lang,key){
  return '<label class="ap-toggle"><input type="checkbox" data-appearance-setting="'+key+'"><span>'+word(lang,key)+'</span></label>';
}
function themeButton(lang,name){
  const p=presets[name],title=themeName(lang,name);
  // The thumbnails have their own tiny files; opening an appearance gallery
  // never requests the full scene for any unselected preset.
  const art=p.scene==='plain'?'':'<img alt="" loading="lazy" decoding="async" src="./art/themes/'+p.scene+'-thumb.webp">';
  return '<button type="button" class="ap-choice" data-theme-choice="'+name+'" aria-pressed="false"><span class="ap-thumb" data-ap-thumb="'+name+'">'+art+
    '<i aria-hidden="true"></i></span><span class="ap-name">'+esc(title)+'</span><small>'+esc(word(lang,name+'Note'))+'</small></button>';
}
function panel(lang){
  return '<div data-appearance-panel class="ap-panel">'+
    '<fieldset class="ap-section"><legend>'+word(lang,'theme')+'</legend><div class="ap-choices">'+Object.keys(presets).map(theme=>themeButton(lang,theme)).join('')+'</div></fieldset>'+
    '<fieldset class="ap-section"><legend>'+word(lang,'materials')+'</legend><div class="ap-fields">'+select(lang,'scene')+select(lang,'surface')+'</div></fieldset>'+
    '<fieldset class="ap-section"><legend>'+word(lang,'display')+'</legend><div class="ap-fields">'+select(lang,'quality')+select(lang,'light')+select(lang,'motion')+
    toggle(lang,'effects')+toggle(lang,'contrast')+'</div></fieldset><button class="rt-btn rt-secondary ap-reset" type="button" data-appearance-reset>'+word(lang,'reset')+'</button></div>';
}
export function appearanceGroup(lang,open=false){
  return '<details class="personal-group ap-group" data-personal-group="appearance"'+(open?' open':'')+
    '><summary data-open-theme-panel>'+icon('shield',17)+'<span>'+word(lang,'title')+'</span><small data-appearance-summary></small></summary>'+
    panel(lang)+'</details>';
}
const bound=new WeakSet();
function sync(root,lang){
  const state=appearance();
  const summary=root.querySelector('[data-appearance-summary]');
  if(summary)summary.textContent=themeName(lang,state.theme);
  for(const button of root.querySelectorAll('[data-theme-choice]'))button.setAttribute('aria-pressed',String(state.theme===button.dataset.themeChoice));
  for(const el of root.querySelectorAll('[data-appearance-setting]')){
    const val=state[el.dataset.appearanceSetting];
    if(el.type==='checkbox')el.checked=val;else el.value=val;
  }
}
export function mountAppearance(root,lang,onToggle){
  if(!root)return;
  if(!bound.has(root)){
    bound.add(root);
    root.addEventListener('click',e=>{
      const pick=e.target.closest('[data-theme-choice]');
      if(pick)changeAppearance('theme',pick.dataset.themeChoice);
      else if(e.target.closest('[data-appearance-reset]'))changeAppearance('reset');
    });
    root.addEventListener('change',e=>{
      const el=e.target.closest('[data-appearance-setting]');
      if(el)changeAppearance(el.dataset.appearanceSetting,el.type==='checkbox'?el.checked:el.value);
    });
    if(onToggle)root.addEventListener('toggle',()=>onToggle(root.open));
  }
  sync(root,lang);
}

let homeDialog;
export function openAppearance(lang){
  if(!homeDialog){
    homeDialog=document.createElement('dialog');homeDialog.id='appearance-dialog';homeDialog.className='rt-dialog ap-dialog';
    homeDialog.setAttribute('aria-labelledby','home-appearance-title');document.body.append(homeDialog);
    homeDialog.addEventListener('click',e=>{
      if(e.target.closest('[data-close-appearance]'))homeDialog.close();
      else if(e.target===homeDialog){
        const b=homeDialog.getBoundingClientRect();
        if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)homeDialog.close();
      }
    });
    window.addEventListener('avalon:appearance',()=>{if(homeDialog.open)sync(homeDialog,homeDialog.lang);});
  }
  homeDialog.lang=lang;
  homeDialog.innerHTML='<header><h2 id="home-appearance-title">'+word(lang,'title')+'</h2><button type="button" class="rt-icon-btn" data-close-appearance aria-label="'+word(lang,'close')+'">'+icon('cross',18)+'</button></header>'+
    '<div class="rt-dialog-body">'+panel(lang)+'</div>';
  mountAppearance(homeDialog,lang);
  if(!homeDialog.open)homeDialog.showModal();
}
