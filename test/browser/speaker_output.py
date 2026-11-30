"""Read actual Linux audio-device monitor PCM, independently of browser/RTC internals."""
import array
import asyncio
from collections import deque
import math
import time

RATE=16000
BLOCK=3200
FREQUENCIES=(360,495,685,965)
WINDOW=[.5-.5*math.cos(2*math.pi*i/(BLOCK-1)) for i in range(BLOCK)]
FILTERS=[([w*math.cos(2*math.pi*f*i/RATE) for i,w in enumerate(WINDOW)],
          [w*math.sin(2*math.pi*f*i/RATE) for i,w in enumerate(WINDOW)]) for f in FREQUENCIES]


async def pactl(*args):
    process=await asyncio.create_subprocess_exec('pactl',*args,stdout=asyncio.subprocess.PIPE)
    output,_=await process.communicate()
    if process.returncode:raise RuntimeError('PulseAudio control failed: '+args[0])
    return output.decode().strip()


class SpeakerMonitor:
    def __init__(self,index):
        self.index=index
        self.sink=f'avalon_device_{index}'
        self.history=deque(maxlen=12)

    async def start(self):
        self.module=await pactl('load-module','module-null-sink','sink_name='+self.sink,
                                'rate=48000','channels=2')
        self.process=await asyncio.create_subprocess_exec('parec','--raw','--device='+self.sink+'.monitor',
            '--rate='+str(RATE),'--channels=1','--format=s16le','--latency-msec=40',
            stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
        self.reader=asyncio.create_task(self._read())

    async def _read(self):
        try:
            while True:
                data=await self.process.stdout.readexactly(2*BLOCK)
                samples=array.array('h',data)
                amps=[math.hypot(math.sumprod(samples,c),math.sumprod(samples,s))*4/(BLOCK*32768)
                      for c,s in FILTERS]
                self.history.append((time.monotonic(),amps))
        except asyncio.IncompleteReadError:
            return

    async def close(self):
        if self.process.returncode is None:self.process.terminate()
        await self.process.wait()
        await self.reader
        await pactl('unload-module',self.module)


async def expect_playback(monitors, senders, label, muted=(),seconds=45):
    """Independent sink per listener. Require repeated output of every allowed sender."""
    since=time.monotonic()
    deadline=since+seconds
    last={}
    while time.monotonic()<deadline:
        success=True
        for mon in monitors:
            expected=set(senders)-{mon.index} if mon.index not in muted else set()
            windows=[row for at,row in mon.history if at>=since][-6:]
            if len(windows)<5:
                success=False
                continue
            levels=[sorted(row[j] for row in windows)[len(windows)//2] for j in range(len(FREQUENCIES))]
            last[mon.index]=[round(v,5) for v in levels]
            # Frequencies at the local microphone must never be present on its
            # own speaker output. A muted renderer must drop all remote sources.
            # Three simultaneously mixed tones can have small codec products.
            # Keep the forbidden floor at least 28 dB below real, allowed signals
            # and require clear, repeated wanted output at each exact frequency.
            permitted=max((levels[j] for j in expected),default=0)
            if any(levels[j]<.012 for j in expected) or any(
                levels[j]>max(.0015,permitted*.035) for j in range(len(levels)) if j not in expected):
                success=False
        if success:
            print(f'OS PLAYBACK {label}: listener→amplitude at {FREQUENCIES} Hz: {last}',flush=True)
            return
        await asyncio.sleep(.15)
    raise AssertionError(f'OS output failed: {label}, allowed={list(senders)}, muted={list(muted)}; per-sink {last}')
