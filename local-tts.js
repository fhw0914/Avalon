// The speech worker only receives the subtitle being played on this device.
let worker;
let nextId=0;
const pending=new Map();
function stopWorker(){
  worker?.terminate();worker=null;
  for(const item of pending.values()){clearTimeout(item.timer);item.reject(Error('SPEECH_UNAVAILABLE'));}
  pending.clear();
}
export function synthesizeSpeech(text,lang,options={}){
  if(typeof text!=='string'||!text.trim()||text.length>1600)return Promise.reject(Error('SPEECH_TEXT'));
  if(!worker){
    worker=new Worker(new URL('./local-tts-worker.js',import.meta.url),{type:'module'});
    worker.onerror=worker.onmessageerror=stopWorker;
    worker.onmessage=({data})=>{
      const item=pending.get(data.id);
      if(!item)return;
      clearTimeout(item.timer);pending.delete(data.id);
      if(data.wav instanceof ArrayBuffer)item.resolve(data.wav);
      else item.reject(Error('SPEECH_UNAVAILABLE'));
    };
  }
  return new Promise((resolve,reject)=>{
    const id=++nextId;
    const timer=setTimeout(stopWorker,30_000);
    pending.set(id,{resolve,reject,timer});
    try{worker.postMessage({id,text,lang:lang?.startsWith('en')?'en':'zh',
      voiceIndex:options.voiceIndex??0,rate:options.rate??1,pitch:options.pitch??1});}
    catch{stopWorker();}
  });
}
