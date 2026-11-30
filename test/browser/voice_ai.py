"""Mixed bot games and real WebRTC media on separate synthetic Chromium clients."""
import argparse
import asyncio
import json
import math
import os
import struct
import tempfile
import wave
import time
import uuid
from pathlib import Path
from urllib.parse import urlsplit

from playwright.async_api import async_playwright, expect
from round_checks import records_tab, close_drawer
from table import control, enter, perform

HERE = Path(__file__).resolve().parent
LEVELS = ['easy', 'normal', 'hard', 'expert']


class Client:
    def __init__(self, page, ctx, index, session, api):
        self.page, self.ctx, self.index = page, ctx, index
        self.api=api.rstrip('/')
        self.pid, self.code = session['playerId'], session['code']
        self.auth = {'Authorization': 'Bearer ' + session['token']}

    async def state(self):
        response = await self.ctx.request.get(f'{self.api}/api/rooms/{self.code}/state', headers=self.auth, max_retries=1)
        assert response.ok, f'State request returned {response.status}'
        return (await response.json())['state']

    async def act(self, kind, view=None, **data):
        if view:
            data['phaseId'] = view['phaseId']
        # A keep-alive socket can reset after the server committed a move.
        # Playwright retries that transport error once using the same payload.
        packet_to_send={'requestId':uuid.uuid4().hex, 'action':{'type':kind, **data}}
        response = await self.ctx.request.post(f'{self.api}/api/rooms/{self.code}/action',
            headers=self.auth, data=packet_to_send, max_retries=1)
        packet = await response.json()
        assert response.ok, f'{kind} returned HTTP {response.status} {packet.get("error")}'
        return packet['state']


async def eventual(name, predicate, timeout=65, interval=.6):
    deadline=time.monotonic()+timeout
    last=None
    while time.monotonic()<deadline:
        last=await predicate()
        if last: return last
        await asyncio.sleep(interval)
    raise AssertionError(f'Timed out: {name}')


async def setup_client(browser, url, idx, code=None, denied=False, frequency=None):
    native=isinstance(browser,NativeDevices)
    probe_mode=('native-only' if native and browser.native_only else 'transport') if native else 'normal'
    if native:
        browser=await browser.browser_for(idx)
    ctx=await browser.new_context(base_url=url, permissions=[] if denied else ['microphone'],
        viewport={'width':393 if idx==1 else 1230,'height':860}, is_mobile=idx==1, has_touch=idx==1)
    if denied:
        parsed=urlsplit(url)
        await ctx.grant_permissions([],origin=parsed.scheme+'://'+parsed.netloc)
    probe=(HERE/'voice-probe.js').read_text().replace('__QA_MODE__',json.dumps(probe_mode)).replace('__QA_FREQUENCY__',str(360+135*idx))
    await ctx.add_init_script(probe)
    page=await ctx.new_page()
    page.set_default_timeout(45_000)
    membership,_=await enter(page,url,f'Test Seat {idx+1}',code)
    api=await page.evaluate('window.AVALON_API || location.origin')
    return Client(page,ctx,idx,membership,api)


def voice_btn(client, button):
    return client.page.locator(f'[data-voice-action="{button}"]:visible').first


async def room(browser,url,n,humans,**settings):
    host=await setup_client(browser,url,0)
    await host.act('settings',settings={'capacity':n,**settings})
    guests=await asyncio.gather(*(setup_client(browser,url,i,host.code) for i in range(1,humans)))
    return [host,*guests]


async def release_test_room(clients):
    """Remove only the synthetic seats created by this successful test."""
    host=clients[0]
    state=await host.state()
    if state['phase']=='ended':state=await host.act('rematch',state)
    if state['phase']!='lobby':
        raise AssertionError(f"Expected a finished or waiting test room, got {state['phase']}")
    if state['settings'].get('botCount',0):
        await host.act('settings',settings={'botCount':0})
    for client in reversed(clients):
        await client.act('leave')
    print('Released synthetic seats and test room.',flush=True)


async def start_game(clients):
    await asyncio.gather(*(p.act('ready',ready=True) for p in clients))
    host=clients[0]
    return await host.act('start',await host.state())


async def reveal(clients):
    views=await asyncio.gather(*(p.state() for p in clients))
    roles={p.pid:v['private']['role'] for p,v in zip(clients,views)}
    await asyncio.gather(*(perform(p.page,'confirm') for p in clients))
    return roles


async def approve(clients):
    views=await asyncio.gather(*(p.state() for p in clients))
    await asyncio.gather(*(p.act('vote',v,approve=True) for p,v in zip(clients,views)))


async def all_success(clients):
    v=await clients[0].state()
    await asyncio.gather(*(p.act('mission',v,success=True) for p in clients if p.pid in v['team']))


async def await_phase(client, phases):
    phases = {phases} if isinstance(phases, str) else set(phases)
    async def poll():
        state = await client.state()
        return state if state['phase'] in phases else None
    return await eventual('phase ' + '/'.join(sorted(phases)), poll)

async def submit_team(clients, stage):
    v=await clients[0].state()
    leader=next(p for p in clients if p.pid==v['leaderId'])
    team=[p.pid for p in clients[:v['questSizes'][v['quest']-1]]]
    assert v['phase']==stage
    return await leader.act(stage,v,quest=v['quest'],team=team)


async def join_voice(p):
    await expect(p.page.locator('.voice-panel')).to_be_visible()
    if await p.page.locator('.voice-panel').get_attribute('data-joined')!='true':
        await voice_btn(p,'join').click()
    await voice_btn(p,'mic').click()
    try:
        await expect(voice_btn(p,'mic')).to_have_attribute('aria-pressed','true',timeout=12_000)
    except AssertionError:
        raise AssertionError('Microphone startup: '+str(await p.page.evaluate('() => __qaAudio.stats()'))) from None


async def read_tones(clients):
    return await asyncio.gather(*(p.page.evaluate('() => __qaAudio.probe()') for p in clients))


async def tones_match(clients, active, timeout=90):
    active=set(active)
    last={}
    async def check():
        alltones=await read_tones(clients)
        mismatches={}
        for p,tones in zip(clients,alltones):
            for remote in clients:
                if remote==p:continue
                actual=tones.get(remote.pid,0)
                target=360+remote.index*135
                if remote.pid in active:
                    if abs(actual-target)>45:mismatches[(p.index,remote.index)]=actual
                elif actual and abs(actual-target)<=45:mismatches[(p.index,remote.index)]=actual
        last.clear();last.update(mismatches)
        return not mismatches
    try: await eventual('identifiable remote audio tones',check,timeout)
    except AssertionError:
        summary=await asyncio.gather(*(p.page.evaluate('() => __qaAudio.stats()') for p in clients))
        raise AssertionError(f'Received tone mismatch, first offending seat pairs {list(last.items())[:12]}, RTP={summary}') from None


async def mixed(browser,url,n,h):
    players=await room(browser,url,n,h,botSpeed='fast',botDifficulty='normal',voiceEnabled=False,takeover=False,botSpeech='text',revealSeconds=2,voiceTurnSeconds=10)
    host=players[0]
    # Exercise actual host UI to fill the remaining seats and start with all humans ready.
    await perform(host.page,'fillBots')
    v=await host.state()
    human_ids={p.pid for p in players}
    assert len(v['players'])==n
    assert len(set(x['id'] for x in v['players'])-human_ids)==n-h
    if n==10:
        for width in (1100,390):
            await host.page.set_viewport_size({'width':width,'height':860})
            await expect(host.page.locator('.rt-seat.occupied')).to_have_count(10)
            overlapping=await host.page.locator('.rt-seat.occupied').evaluate_all("""nodes=>{
              const seats=nodes.map(n=>[n.dataset.seatNumber,n.getBoundingClientRect()]);
              return seats.flatMap(([id,a],i)=>seats.slice(i+1).filter(([,b])=>
                Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
                Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1).map(([j])=>[id,j]));
            }""")
            assert not overlapping,f'Overlapping {width}px seat cards: {overlapping}'
        await host.page.set_viewport_size({'width':1230,'height':860})
    match_start=time.monotonic()
    await start_game(players)
    phases=set(); chatter=False
    deadline=time.monotonic()+480
    while time.monotonic()<deadline:
        views=await asyncio.gather(*(p.state() for p in players))
        phase=views[0]['phase'];phases.add(phase)
        for msg in views[0].get('chat',[]):
            if msg.get('playerId') and msg['playerId'] not in human_ids:
                chatter=True
        if phase=='ended':
            assert len(views[0]['revealed'])==n
            assert chatter, 'No bot discussion message'
            assert {'reveal','initialTeam','discussion','finalTeam','vote','voteReveal'}<=phases
            elapsed=time.monotonic()-match_start
            await release_test_room(players)
            print(f'PASS mixed {h}+{n-h}: winner={views[0]["winner"]}, ending={views[0]["ending"]}, phases={sorted(phases)}, elapsed_s={elapsed:.2f}',flush=True)
            return
        for p,state in zip(players,views):
            phase=state['phase'];mine=state['private']
            me=next(x for x in state['players'] if x['id']==p.pid)
            # Another authenticated player can advance the phase in parallel.
            try:
                if phase=='reveal' and not me['confirmed']: await p.act('confirm',state)
                elif phase in ('initialTeam','finalTeam') and p.pid==state['leaderId']:
                    q=state['quest'];size=state['questSizes'][q-1]
                    team=[player['id'] for player in state['players']][:size]
                    await p.act(phase,state,quest=q,team=team)
                elif phase=='discussion' and state['discussion']['speakerId']==p.pid:
                    await p.act('endVoiceTurn',state,epoch=state['voice']['epoch'])
                elif phase in ('discussion','freeDiscussion') and not state['discussion']['speakerId'] and p.pid==state['leaderId']:
                    await p.act('finishDiscussion',state)
                elif phase=='vote' and not mine['voted']:await p.act('vote',state,approve=True)
                elif phase=='mission' and p.pid in state['team'] and not mine['submitted']:await p.act('mission',state,success=True)
                elif phase=='lady' and state['ladyId']==p.pid:
                    target=next(x['id'] for x in state['players'] if x['id']!=p.pid and x['id'] not in state['ladyUsed'])
                    await p.act('inspect',state,target=target)
                elif phase=='assassinate' and mine['role']=='assassin':await p.act('assassinate',state,target=mine['assassinTargets'][0])
            except AssertionError as err:
                if not ('STALE_PHASE' in str(err) or 'WRONG_PHASE' in str(err)):raise
        await asyncio.sleep(.19)
    raise AssertionError(f'Mixed game stalled in {phase}: observed {sorted(phases)}')


async def ten_voice(browser,url):
    clients=await room(browser,url,10,10,voiceEnabled=True,voiceMode='free',voiceDuringVote=False)
    await asyncio.gather(*(join_voice(p) for p in clients))
    all_ids={p.pid for p in clients}
    await tones_match(clients,all_ids,180)
    metrics=await asyncio.gather(*(p.page.evaluate('() => __qaAudio.stats()') for p in clients))
    assert all(m['receivers']>=9 and m['packets']>0 and m['decodedAudible']==9 and m['minDecodedRms']>.0003 for m in metrics),metrics
    await expect(clients[0].page.locator('[data-seat-id="'+clients[1].pid+'"].voice-speaking')).to_be_visible()
    print('PASS ten human profiles, 90 directed incoming tones matched; RTP:',json.dumps(metrics),flush=True)
    host,gwen=clients[:2]
    # Check that the audible input truly disappears when the sender mutes.
    await voice_btn(gwen,'mic').click()
    await tones_match(clients,all_ids-{gwen.pid})
    await voice_btn(gwen,'mic').click()
    await tones_match(clients,all_ids)
    speaker_audio=host.page.locator(f'audio[data-voice-audio="{gwen.pid}"]')
    await voice_btn(host,'speaker').click()
    await listener_gain(host,gwen,0)
    await voice_btn(host,'speaker').click()
    await listener_gain(host,gwen,1)
    await voice_btn(host,'settings').click()
    slider=host.page.locator(f'[data-voice-volume="{gwen.pid}"]')
    await slider.evaluate("""el => {el.value=Number(el.max)*.4;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}""")
    await listener_gain(host,gwen,.4)
    peer_mute=host.page.locator(f'[data-voice-mute="{gwen.pid}"]')
    await peer_mute.click()
    await listener_gain(host,gwen,0)
    await peer_mute.click()
    assert await gwen.page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    # Reload a mobile-width participant and verify actual bidirectional media resumes.
    await gwen.page.reload()
    await join_voice(gwen)
    await tones_match(clients,all_ids,120)
    await release_test_room(clients)
    print('PASS microphone mute/restore, speaker, listener gain/mute and mobile refresh/reconnection',flush=True)

async def listener_gain(listener, remote, expected):
    await listener.page.wait_for_function(
        """([id,val]) => {const gain=__qaAudio.gainFor(id); return gain!==null && Math.abs(gain-val)<0.015;}""",
        arg=[remote.pid,expected], timeout=25_000)


async def enable_live(clients, phase, current=None):
    for person in clients:
        await expect(person.page.locator('.rt-shell')).to_have_attribute('data-room-phase',phase)
        if current:
            await expect(person.page.locator(f'[data-seat-id="{current}"].voice-current-turn')).to_be_attached()
        mic=voice_btn(person,'mic')
        await expect(mic).to_be_enabled(timeout=45_000)
        auto=await person.page.locator('.voice-panel').evaluate(
            "p=>p.dataset.autoResume==='true'&&p.dataset.micIntent==='true'")
        if not auto and await mic.get_attribute('aria-pressed')!='true':
            await mic.click()
        # With stored consent and live intent, the pending capture is already
        # starting on this epoch. A second mic gesture would cancel it.
        await expect(mic).to_have_attribute('aria-pressed','true',timeout=25_000)


async def check_owner(clients, phase, pid, automatic=False):
    owner=next(p for p in clients if p.pid==pid)
    for client in clients:
        await expect(client.page.locator('.rt-shell')).to_have_attribute('data-room-phase',phase)
        await expect(client.page.locator('.voice-panel')).to_have_attribute('data-can-send',str(client==owner).lower())
        if client!=owner:
            assert (await client.page.evaluate('() => __qaAudio.stats()'))['sendEnabled']==0
    if automatic:
        # The client has explicitly enabled auto-resume while an OS-authorized
        # capture was running. A fresh turn should reopen capture without a click.
        await expect(voice_btn(owner,'mic')).to_have_attribute('aria-pressed','true',timeout=25_000)
    else:
        await enable_live([owner],phase)
    await tones_match(clients,{pid})
    print(f'PASS {phase}, only seat {owner.index+1} sent an identifiable tone to all four listeners.',flush=True)


async def quiet(clients,phase):
    await wait_channels(clients,'off')
    for client in clients:
        await expect(client.page.locator('.rt-shell')).to_have_attribute('data-room-phase',phase)
    await tones_match(clients,set())
    for _ in range(3):
        metrics=await asyncio.gather(*(p.page.evaluate('() => __qaAudio.stats()') for p in clients))
        assert all(m['sendEnabled']==0 and m['decodedAudible']==0 for m in metrics),metrics
        await asyncio.sleep(.15)
        await read_tones(clients)
    print(f'PASS {phase}, all five monitors silent and no enabled sender tracks.',flush=True)


async def clear_second_game(clients):
    await reveal(clients)
    for _ in range(5):
        await await_phase(clients[0],'initialTeam')
        state=await submit_team(clients,'initialTeam')
        for pid in state['discussion']['order'][:-1]:
            person=next(p for p in clients if p.pid==pid)
            state=await person.act('endVoiceTurn',state,epoch=state['voice']['epoch'])
        state=await submit_team(clients,'finalTeam')
        await asyncio.gather(*(p.act('vote',state,approve=False) for p in clients))
    await await_phase(clients[0],'ended')
    await release_test_room(clients)


async def phase_voice(browser,url):
    clients=await room(browser,url,5,5,lady=True,voiceEnabled=True,voiceTurnSeconds=0,revealSeconds=5)
    all_ids={p.pid for p in clients}
    await asyncio.gather(*(join_voice(p) for p in clients))
    await tones_match(clients,all_ids)
    scenes=os.environ.get('AVALON_QA_SCENES')
    directory=Path(scenes) if scenes else None
    from round_checks import screenshot
    await screenshot(clients[0].page,directory,'v4-lobby-voice-live')
    for client in clients:
        await voice_btn(client,'settings').click()
        auto=client.page.locator('[data-voice-auto-resume]')
        await expect(auto).not_to_be_checked()
        await auto.check()
        await client.page.locator('[data-voice-dialog] [data-voice-action="close"]').click()
    manual_mute=None
    await start_game(clients)
    await quiet(clients,'reveal')
    roles=await reveal(clients)
    previous_leader=None
    for i in range(4):
        v=await await_phase(clients[0],'initialTeam')
        lead=v['leaderId']
        if previous_leader:
            by_seat=[p['id'] for p in v['players']]
            assert lead==by_seat[(by_seat.index(previous_leader)+1)%len(by_seat)]
        previous_leader=lead
        if i<2:
            await check_owner(clients,'initialTeam',lead,automatic=lead!=manual_mute)
        v=await submit_team(clients,'initialTeam')
        order=v['discussion']['order']
        assert order[-1]==lead
        for turn,pid in enumerate(order[:-1]):
            assert v['phase']=='discussion' and v['discussion']['speakerId']==pid
            person=next(p for p in clients if p.pid==pid)
            if i==0 or (i==1 and turn==0):
                await check_owner(clients,'discussion',pid,automatic=pid!=manual_mute)
                if i==0 and turn==0:
                    await screenshot(person.page,directory,'v4-speaker-voice-live')
                    await voice_btn(person,'mic').click()
                    await expect(person.page.locator('.voice-panel')).to_have_attribute('data-mic-intent','false')
                    await tones_match(clients,set())
                    manual_mute=pid
            v=await person.act('endVoiceTurn',v,epoch=v['voice']['epoch'])
        assert v['phase']=='finalTeam'
        if i==0:await check_owner(clients,'finalTeam',lead,automatic=lead!=manual_mute)
        v=await submit_team(clients,'finalTeam')
        if i<2:await quiet(clients,'vote')
        await asyncio.gather(*(p.act('vote',v,approve=i>0) for p in clients))
        if not i:continue
        await await_phase(clients[0],'mission')
        if i==1:await quiet(clients,'mission')
        await all_success(clients)
        v=await await_phase(clients[0],{'initialTeam','lady','assassinate'})
        if v['phase']=='lady':
            await quiet(clients,'lady')
            holder=next(p for p in clients if p.pid==v['ladyId'])
            target=next(p.pid for p in clients if p!=holder and p.pid not in v['ladyUsed'])
            await holder.act('inspect',v,target=target)
    evils=[p for p in clients if roles[p.pid] in ('assassin','minion','morgana','mordred','oberon')]
    goods=[p for p in clients if p not in evils]
    await wait_channels(evils,'evil')
    await wait_channels(goods,'off')
    for p in evils:
        dialog=p.page.locator('dialog[open][data-modal="showdown"]')
        await expect(dialog).to_be_visible()
        await dialog.locator('[data-room-action="close"]').first.click()
    await enable_live(evils,'assassinate')
    await tones_match(evils,{p.pid for p in evils})
    for _ in range(3):
        for tones in await read_tones(goods):
            assert not any(t>0 for t in tones.values()),'An unauthorized listener decoded audio'
        await asyncio.sleep(.3)
    killer=next(p for p in clients if roles[p.pid]=='assassin')
    await killer.act('assassinate',await killer.state(),target=next(p.pid for p in goods if roles[p.pid]=='merlin'))
    await wait_channels(clients,'public')
    for p in clients:
        modal=p.page.locator('dialog[open][data-modal="victory"]')
        await expect(modal).to_be_visible()
        await modal.locator('[data-room-action="close"]').first.click()
    await enable_live(clients,'ended')
    await tones_match(clients,all_ids)
    await clients[0].act('rematch',await clients[0].state())
    await enable_live(clients,'lobby')
    await tones_match(clients,all_ids)
    await start_game(clients)
    await quiet(clients,'reveal')
    await clear_second_game(clients)
    print('PASS authenticated lobby, leader proposal and summary, clockwise handoffs, rejection rotation, secret phases, evil-only, public ending, rematch, second identity silence.',flush=True)


async def wait_channels(clients,channel):
    for p in clients:
        async def selected(client=p):
            state=await client.state()
            return state['voice']['channel']==channel
        await eventual('authoritative voice channel '+channel,selected)
    # Let the UI receive the updated epoch before drawing conclusions about silent streams.
    if channel=='off':
        for p in clients:
            await expect(p.page.locator('.voice-panel')).to_have_attribute('data-can-send','false')


async def denied_game(browser,url):
    host=await setup_client(browser,url,0,denied=True)
    await voice_btn(host,'join').click()
    await voice_btn(host,'mic').click()
    assert await host.page.evaluate("navigator.permissions.query({name:'microphone'}).then(v=>v.state)")=='denied'
    # Local permission failure must leave the in-room game and normal chat usable.
    await expect(voice_btn(host,'mic')).to_have_attribute('aria-pressed','false')
    await records_tab(host.page,'chat')
    await host.page.locator('[data-room-input="chat"]').fill('Typing with my microphone disabled.')
    await perform(host.page,'send','chat')
    await perform(host.page,'ready')
    assert any(m.get('text')=='Typing with my microphone disabled.' for m in (await host.state())['chat'])
    await release_test_room([host])
    print('PASS microphone denial preserves chat and readiness',flush=True)


def write_tone(path,frequency,level=1.0):
    rate=48000
    samples=bytearray()
    for i in range(rate*2):
        t=i/rate
        envelope=.23+.62*(.5-.5*math.cos(2*math.pi*3*t))
        sample=.65*math.sin(2*math.pi*frequency*t) + .08*math.sin(4*math.pi*frequency*t)
        samples.extend(struct.pack('<h',round(envelope*sample*32767*level)))
    with wave.open(str(path),'wb') as wav:
        wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(rate);wav.writeframes(samples)


BROWSER_FLAGS=['--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']


class NativeDevices:
    """Chromium fake WAV microphones are per-process. Give every human a dedicated native capture device."""
    def __init__(self,chromium,temp,native_only=False,output_sinks=None):
        self.chromium=chromium;self.temp=Path(temp);self.browsers=[];self.native_only=native_only;self.output_sinks=output_sinks
    async def browser_for(self,index):
        path=self.temp/f'seat-{index}.wav'
        write_tone(path,360+135*index)
        media={'env':{**os.environ,'PULSE_SINK':self.output_sinks[index]},'ignore_default_args':['--mute-audio']} if self.output_sinks else {}
        browser=await self.chromium.launch(channel='chromium',headless=not bool(os.getenv('DISPLAY')),**media,args=[*BROWSER_FLAGS,'--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+str(path)])
        self.browsers.append(browser)
        return browser
    async def close(self):
        await asyncio.gather(*(browser.close() for browser in self.browsers))


async def native_capture(browser,url):
    host=await setup_client(browser,url,0)
    await voice_btn(host,'join').click()
    await voice_btn(host,'mic').click()
    try: await expect(voice_btn(host,'mic')).to_have_attribute('aria-pressed','true',timeout=12_000)
    except AssertionError:
        stats=await host.page.evaluate('() => __qaAudio.stats()')
        msg='NATIVE_CAPTURE_UNAVAILABLE: '+str(stats['capture'])
        print(msg,flush=True)
        if os.environ.get('GITHUB_STEP_SUMMARY'):
            with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as output:output.write('### Native microphone capability\n'+msg+'\n')
        if not any(item[0]=='capture-error' for item in stats['capture']):raise
        await release_test_room([host])
        return
    stats=await host.page.evaluate('() => __qaAudio.stats()')
    assert stats['captureMode']=='native-wav'
    await release_test_room([host])
    print('PASS native Chromium OS audio capture with a mono WAV device:',stats['capture'],flush=True)


async def run(mode,url):
    async with async_playwright() as pw:
        with tempfile.TemporaryDirectory() as fixtures:
            br=(NativeDevices(pw.chromium,fixtures,mode=='native-capture') if mode.startswith('voice-') or mode=='native-capture'
                else await pw.chromium.launch(args=BROWSER_FLAGS))
            try:
                if mode=='mixed-five':await mixed(br,url,5,1)
                elif mode=='mixed-ten':await mixed(br,url,10,6)
                elif mode=='voice-ten':await ten_voice(br,url)
                elif mode=='voice-phases':await phase_voice(br,url)
                elif mode=='permission':await denied_game(br,url)
                elif mode=='native-capture':await native_capture(br,url)
            finally:await br.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['mixed-five','mixed-ten','voice-ten','voice-phases','permission','native-capture'])
    parser.add_argument('url')
    args=parser.parse_args()
    asyncio.run(run(args.mode,args.url))
