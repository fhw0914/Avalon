import {createEspeak,encodeWav} from './speech-engine/dist/browser.js';

const base=new URL('./speech-engine/',import.meta.url);
const variants=['m1','f2','m3','f3','m4','f4'];
const clamp=(n,low,high)=>Math.min(high,Math.max(low,n));
let engine;
self.onmessage=async({data:{id,text,lang,rate,pitch,voiceIndex}})=>{
  try{
    if(!engine){
      engine=createEspeak({dataUrl:new URL('espeak-ng-data/',base),wasmUrl:new URL('wasm/espeak-ng.wasm',base).href,
        languages:['en','cmn']}).catch(err=>{engine=null;throw err;});
    }
    const synth=await engine;
    const language=lang==='en'?'en-us':'cmn';
    const index=Math.abs(Math.floor(Number(voiceIndex)||0))%variants.length;
    const options={voice:language+'+'+variants[index],rate:Math.round(165*clamp(Number(rate)||1,.65,1.5)),
      pitch:Math.round(clamp(50*(Number(pitch)||1),22,82)),range:42+index*3};
    const result=synth.synthesize(text,options);
    if(!result.samples.length)throw Error('Empty audio');
    const wav=encodeWav(result.samples,result.sampleRate);
    self.postMessage({id,wav:wav.buffer},[wav.buffer]);
  }catch{self.postMessage({id,error:true});}
};
