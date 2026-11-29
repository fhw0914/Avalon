"""Check localized, automatic AI speech at the output of a real Chromium audio device."""
import argparse
import array
import asyncio
import math
import re
import time

from playwright.async_api import async_playwright, expect
from practice import setup, step
from round_checks import records_tab, close_drawer
from table import control
from acoustic_question import ADAPTER, decode_question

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
    assert text==line['bilingual'][lang], 'Subtitle differs from the current authorized bot line'
    assert len(text.strip())>=2, 'Empty bot utterance'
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
    question = '3号，你为什么上一轮反对我的车？' if lang=='zh' else 'Seat 3, why did you reject my team?'
    decoded = decode_question() if lang=='en' else ''
    async def ask(page):
        await records_tab(page,'chat')
        if lang=='en':
            await page.evaluate('text=>window.qaDecoded=text',decoded)
            assert await page.evaluate('qaRecognitionStarts')==0
            await control(page,'dictate').click()
            assert await page.evaluate('qaRecognitionStarts')==0
            await control(page,'startDictation').click()
            await control(page,'finishDictation').click()
            review=page.locator('[data-room-input="transcript"]')
            await expect(review).to_have_value(decoded)
            assert not await page.evaluate('q=>qaSeatView.chat.some(m=>m.playerId===qaSeatView.me&&m.text===q)',question)
            await review.fill(question)
            await control(page,'postDictation').click()
        else:
            await page.locator('[data-room-input="chat"]').fill(question)
            await control(page,'send').click()
        await page.wait_for_function('q=>qaSeatView.chat.some(m=>m.playerId===qaSeatView.me&&m.text===q.normalize("NFKC"))',arg=question)
    meter=OutputMeter()
    await meter.start()
    try:
        async with async_playwright() as framework:
            browser=await framework.chromium.launch(headless=False,channel='chromium',
                ignore_default_args=['--mute-audio'],args=['--autoplay-policy=no-user-gesture-required'])
            try:
                probe='() => {('+PROBE+')();'+('('+ADAPTER+')();' if lang=='en' else '')+'}'
                _,page,attempted=await setup(browser,url,lang,audio=True,probe=probe,interactive=lang=='en')
                start=time.monotonic();speakers=set();seen=set()
                reply_heard=False;asked=False
                while time.monotonic()-start<270 and (len(speakers)<2 or not reply_heard):
                    pid=await verify_line(page,lang,seen,meter)
                    if pid:
                        speakers.add(pid)
                        reply_heard=await page.evaluate("""({question,seen})=>{
                          const q=qaSeatView.chat.find(m=>m.playerId===qaSeatView.me&&m.text===question.normalize("NFKC"));
                          const target=qaSeatView.players.find(p=>p.seat===3);
                          return !!q&&qaSeatView.chat.some(m=>m.replyTo===q.id&&m.playerId===target.id&&seen.includes(m.id));
                        }""",{'question':question,'seen':list(seen)})
                    if not pid:
                        can_ask=await page.evaluate('''() => {
                          const v=qaSeatView;
                          return ['initialTeam','discussion','finalTeam','freeDiscussion'].includes(v.phase) &&
                            v.voice.canSend && !v.playback && !document.querySelector('dialog[open]');
                        }''')
                        if can_ask and not asked:
                            await ask(page)
                            asked=True
                        await step(page)
                    await asyncio.sleep(.1)
                assert len(speakers)>=2, f'Heard {len(speakers)} distinct bot seats'
                assert reply_heard,'The addressed player did not audibly answer the verified question'
                if lang=='en':
                    print('PASS synthetic English audio decoded by offline PocketSphinx; consent, review, addressed AI and audible real reply. Browser speech-recognition events were delivered by the test adapter.',flush=True)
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
