"""Check localized, automatic AI speech at the output of a real Chromium audio device."""
import argparse
import array
import asyncio
import math
import re
import time

from playwright.async_api import async_playwright, expect
from practice import setup, step

# Match the real offline engine request and returned PCM to the audio buffer
# the browser plays. Never record a microphone or replace a synthesis backend.
PROBE = """() => {
  window.qaSpoken=[];
  window.qaHash = async channel => {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',channel.slice().buffer));
    return [...bytes].map(n=>n.toString(16).padStart(2,'0')).join('');
  };
  const Original=window.Worker;
  window.qaRendered=new Map();
  window.Worker=class extends Original {
    constructor(url,opts){
      super(url,opts);
      if(!new URL(url,location.href).pathname.endsWith('/local-tts-worker.js'))return;
      const request=new Map();
      const post=this.postMessage.bind(this);
      this.postMessage=(data,...args)=>{request.set(data.id,{text:data.text,lang:data.lang,voiceIndex:data.voiceIndex});
        return post(data,...args);};
      this.addEventListener('message',e=>{
        const spec=request.get(e.data.id);request.delete(e.data.id);
        if(!spec||!(e.data.wav instanceof ArrayBuffer))return;
        const key=spec.lang+'/'+spec.text;
        qaRendered.set(key,{spec,wav:e.data.wav.slice(0)});
        if(qaRendered.size>5)qaRendered.delete(qaRendered.keys().next().value);
      });
    }
  };
  const start=AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start=function(...args){
    const b=this.buffer;
    if(b&&b.duration>.25){window.qaLatestBuffer={rate:b.sampleRate,hash:qaHash(b.getChannelData(0))};}
    return start.apply(this,args);
  };
  if(window.speechSynthesis){
    const speak=speechSynthesis.speak.bind(speechSynthesis);
    speechSynthesis.speak=u=>{qaSpoken.push({text:u.text,lang:u.lang});return speak(u);};
  }
}"""


class OutputMeter:
    def __init__(self):
        self.levels=[]

    async def start(self):
        self.proc=await asyncio.create_subprocess_exec('parec','--raw','--device=avalon_ci.monitor',
            '--rate=16000','--channels=1','--format=s16le','--latency-msec=40',
            stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
        async def read():
            try:
                while True:
                    block=await self.proc.stdout.readexactly(800)
                    samples=array.array('h',block)
                    self.levels.append(math.sqrt(sum(x*x for x in samples)/len(samples))/32768)
            except asyncio.IncompleteReadError:
                pass
        self.task=asyncio.create_task(read())

    async def close(self):
        if self.proc.returncode is None:self.proc.terminate()
        await self.proc.wait()
        await self.task


async def verify_line(page,lang,seen,meter):
    line=await page.evaluate("""() => {
      const p=document.querySelector('[data-ai-phase=speaking]');
      if (!p || !p.dataset.aiPlaying) return null;
      const v=qaSeatView, id=p.dataset.aiMessage, seat=p.dataset.aiPlaying;
      const m=v.chat.find(m=>m.id===id);
      if(!m||!m.botSpeech)return null;
      const player=v.players.find(p=>p.id===seat);
      return {seat,id,number:player.seat,seed:Math.abs(Number(player.seat)||1),
        backend:p.dataset.aiBackend,subtitle:p.querySelector('[data-ai-subtitle]').textContent,
        bilingual:m.bilingual,gate:v.playback?.messageId, phase:v.phase,
        active:!!document.querySelector('.rt-seat.ai-speech-active[data-seat-id="'+seat+'"]')};
    }""")
    if not line or line['id'] in seen:return None
    seen.add(line['id'])
    assert line['active'] and line['gate']==line['id']
    text=line['subtitle']
    assert text==line['bilingual'][lang] and len(text)>8
    assert re.search(r'[\u4e00-\u9fff]' if lang=='zh' else '[a-zA-Z]{3,}',text)
    start=len(meter.levels)
    if line['backend']=='local':
        verified=await page.evaluate("""async ({text,lang,seed})=>{
          const live=window.qaLatestBuffer;
          if(!live)return false;
          const actual=qaRendered.get(lang+'/'+text);
          if(!actual||actual.spec.voiceIndex!==seed)return false;
          const ctx=new OfflineAudioContext(1,1,live.rate);
          const decoded=await ctx.decodeAudioData(actual.wav.slice(0));
          return (await live.hash)===(await qaHash(decoded.getChannelData(0)));
        }""",{'text':text,'lang':lang,'seed':line['seed']})
        assert verified, 'Started PCM differs from synthesis of the current, localized subtitle'
    else:
        correct=await page.evaluate('({text,lang})=>qaSpoken.some(u=>u.text===text&&u.lang.toLowerCase().startsWith(lang))',
            {'text':text,'lang':lang})
        assert line['backend']=='native' and correct
    await page.wait_for_function('id=>!window.qaSeatView?.playback || qaSeatView.playback.messageId!==id',
        arg=line['id'],timeout=120_000)
    await asyncio.sleep(.15)
    levels=meter.levels[start:]
    active=sum(x>.002 for x in levels)*.025
    peak=max(levels,default=0)
    assert active>=.35 and peak>.005, f'Browser sink produced insufficient speech: active={active:.3f}s, peak_rms={peak:.4f}'
    print(f"PASS {lang} seat {line['number']} in {line['phase']}: localized words, {line['backend']} backend, decoded audio verified, PulseAudio active={active:.2f}s peak_rms={peak:.4f}, playback gate released",flush=True)
    return line['seat']


async def run(url,lang):
    meter=OutputMeter()
    await meter.start()
    try:
        async with async_playwright() as framework:
            browser=await framework.chromium.launch(headless=False,channel='chromium',
                ignore_default_args=['--mute-audio'],args=['--autoplay-policy=no-user-gesture-required'])
            try:
                _,page,attempted=await setup(browser,url,lang,audio=True,probe=PROBE)
                start=time.monotonic();speakers=set();seen=set()
                while time.monotonic()-start<240 and len(speakers)<2:
                    pid=await verify_line(page,lang,seen,meter)
                    if pid:speakers.add(pid)
                    if not pid:await step(page)
                    await asyncio.sleep(.1)
                assert len(speakers)>=2, f'Heard {len(speakers)} distinct bot seats'
                assert not attempted, 'A local AI game attempted a multiplayer API request'
            finally:
                await browser.close()
    finally:
        await meter.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url');parser.add_argument('lang',choices=['en','zh'])
    args=parser.parse_args()
    asyncio.run(run(args.url,args.lang))
