import test from 'node:test';
import assert from 'node:assert/strict';
import {appearanceKey,choices,defaults,effectiveAppearance,normalizeAppearance,presets,updatedAppearance} from '../public/appearance.js';
import {appearanceGroup} from '../public/appearance-settings.js';

test('V7 motion transfers only when the browser has no valid V8 preference',()=>{
  assert.equal(normalizeAppearance(null,{motion:false}).motion,'off');
  assert.equal(normalizeAppearance(null,{motion:true}).motion,'full');
  assert.deepEqual(normalizeAppearance(null,{}),defaults);
  assert.deepEqual(normalizeAppearance([],null),defaults);
  const restored=normalizeAppearance({theme:'royal',surface:'leather',motion:'subtle',quality:'ultra',contrast:'false'},{motion:false});
  assert.deepEqual(restored,{...defaults,theme:'royal',scene:'palace',surface:'leather'});
  assert.deepEqual(normalizeAppearance({theme:'constructor',scene:{},surface:[]},null),defaults);
});

test('a preset sets its two materials, while independent overrides and performance options survive refresh',()=>{
  const initial={...defaults,light:'strong',quality:'standard',effects:false,contrast:true};
  for(const [theme,materials] of Object.entries(presets)){
    const themed=updatedAppearance(initial,'theme',theme);
    assert.deepEqual(themed,{...initial,theme,...materials});
    const scene=updatedAppearance(themed,'scene','night');
    const surface=updatedAppearance(scene,'surface','wine');
    assert.deepEqual(normalizeAppearance(JSON.parse(JSON.stringify(surface))),{...themed,scene:'night',surface:'wine'});
    assert.deepEqual(updatedAppearance(surface,'reset'),defaults);
    assert.equal(themed.surface,materials.surface);
  }
  assert.deepEqual(initial,{...defaults,light:'strong',quality:'standard',effects:false,contrast:true});
  for(const [key,val] of [['theme','toString'],['__proto__',true],['constructor',true],['surface','velvet'],['contrast','yes']]){
    assert.equal(updatedAppearance(initial,key,val),initial);
  }
});

test('automatic quality respects device constraints and adapts without rewriting saved options',()=>{
  const value={...defaults,motion:'full'};
  assert.equal(effectiveAppearance(value).quality,'high');
  for(const device of [{narrow:true},{memory:4},{cores:3}])assert.equal(effectiveAppearance(value,device).quality,'standard');
  for(const device of [{memory:1},{cores:2},{saveData:true}]){
    const effective=effectiveAppearance(value,device);
    assert.deepEqual([effective.quality,effective.motion,effective.effects],['low','off','off']);
  }
  assert.equal(effectiveAppearance({...value,quality:'high'},{narrow:true,memory:2}).quality,'high');
  assert.equal(effectiveAppearance({...value,quality:'high'},{saveData:true}).quality,'low');
  assert.equal(effectiveAppearance(value,{reduceMotion:true}).motion,'off');
  assert.equal(effectiveAppearance({...value,contrast:true,effects:false}).contrast,'high');
  assert.equal(effectiveAppearance({...value,effects:false}).effects,'off');
  assert.deepEqual(value,{...defaults,motion:'full'});
});

test('both languages offer the same five preset previews, all scene and table options, and local controls',()=>{
  for(const [lang,title] of [['zh','外观与主题'],['en','Appearance &amp; themes']]){
    const html=appearanceGroup(lang,true);
    assert.ok(html.replaceAll('&','&amp;').includes(title));
    assert.match(html,/data-personal-group="appearance" open/);
    for(const theme of Object.keys(presets))assert.ok(html.includes('data-theme-choice="'+theme+'"'));
    for(const [key,allowed] of Object.entries(choices)){
      const options=html.match(new RegExp('<select data-appearance-setting="'+key+'">([^]*?)</select>'))?.[1];
      assert.ok(options,key);
      assert.deepEqual(Array.from(options.matchAll(/<option value="(\w+)"/g),match=>match[1]),allowed);
    }
    assert.match(html,/data-appearance-setting="contrast"/);
    assert.match(html,/data-appearance-setting="effects"/);
    assert.match(html,/data-appearance-reset/);
    assert.doesNotMatch(html,/data-room-action|data-personal-voice|data-room-input/);
    assert.equal((html.match(/-thumb\.webp"/g)||[]).length,4);
  }
});

test('DOM updates, persistence and storage events stay usable when storage fails',async()=>{
  const store=new Map([['avalon.play.preferences','{"motion":false}']]);
  const win=new EventTarget(),queries=new Map();
  const dataset={};
  Object.assign(win,{document:{documentElement:{dataset}},navigator:{hardwareConcurrency:8},
    localStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)},
    matchMedia:query=>{const m=new EventTarget();m.matches=false;queries.set(query,m);return m;}});
  const prior=Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.defineProperty(globalThis,'window',{value:win,configurable:true});
  try{
    const local=await import('../public/appearance.js?storage-test');
    assert.equal(dataset.motion,'off');
    local.changeAppearance('theme','forest');
    assert.equal(dataset.theme,'forest');
    assert.deepEqual(JSON.parse(store.get(appearanceKey)),local.appearance());
    const small=queries.get('(max-width: 760px)');
    small.matches=true;small.dispatchEvent(new Event('change'));
    assert.equal(dataset.quality,'standard');
    const imported={...defaults,theme:'royal',...presets.royal};
    store.set(appearanceKey,JSON.stringify(imported));
    win.dispatchEvent(Object.assign(new Event('storage'),{key:appearanceKey}));
    assert.deepEqual(local.appearance(),imported);
    win.localStorage.setItem=()=>{throw Error('storage blocked');};
    local.changeAppearance('surface','leather');
    assert.equal(dataset.surface,'leather');
    win.localStorage.getItem=()=>{throw Error('storage blocked');};
    win.dispatchEvent(Object.assign(new Event('storage'),{key:null}));
    assert.deepEqual(local.appearance(),defaults);
  }finally{
    if(prior)Object.defineProperty(globalThis,'window',prior);else delete globalThis.window;
  }
});
