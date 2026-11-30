"""Four independent audio devices across desktop/mobile browser engines, two modes."""
import argparse
import asyncio
import json
import os
from pathlib import Path
import tempfile
from playwright.async_api import async_playwright,expect,Error
from cross_voice import participant
from speaker_output import SpeakerMonitor,expect_playback,FREQUENCIES,pactl
from table import control
from voice_ai import (BROWSER_FLAGS,setup_client,voice_btn,write_tone,await_phase,
                      start_game,reveal,release_test_room)


async def device(pw,idx,monitor,folder):
    env={**os.environ,'PULSE_SINK':monitor.sink}
    if idx in (0,2):
        wav=Path(folder)/f'input-{idx}.wav'
        write_tone(wav,FREQUENCIES[idx],.40)
        return await pw.chromium.launch(channel='chromium',headless=False,env=env,
            ignore_default_args=['--mute-audio'],args=[*BROWSER_FLAGS,'--use-fake-ui-for-media-stream',
            '--disable-features=WebRtcHideLocalIpsWithMdns','--use-file-for-fake-audio-capture='+str(wav)])
    if idx==1:return await pw.webkit.launch(env=env,headless=False)
    # The four-party lab uses one private LAN. Advertising a numeric host
    # candidate lets WebKit contact Firefox without public NAT hairpinning
    # when the runner cannot resolve the two ports' mDNS names.
    return await pw.firefox.launch(env=env,headless=False,firefox_user_prefs={
        'media.peerconnection.ice.loopback':True,
        'media.peerconnection.ice.obfuscate_host_addresses':False,'media.autoplay.default':0,
        'media.autoplay.block-webaudio':False})


async def press(client,button):
    await client.page.bring_to_front()
    target=voice_btn(client,button)
    await expect(target).to_be_enabled()
    await target.focus()
    await target.press('Enter')


async def arm(client):
    await press(client,'joinMic')
    await expect(voice_btn(client,'mic')).to_have_attribute('aria-pressed','true',timeout=20000)
    await press(client,'settings')
    await client.page.locator('[data-voice-auto-resume]').check()
    await client.page.locator('[data-voice-dialog] [data-voice-action="close"]').click()


async def authorized(clients):
    for client in clients:
        await expect(client.page.locator('.voice-panel')).to_have_attribute('data-can-send','true')
        panel=client.page.locator('.voice-panel')
        auto=await panel.evaluate("p=>p.dataset.autoResume==='true'&&p.dataset.micIntent==='true'")
        if not auto and await voice_btn(client,'mic').get_attribute('aria-pressed')!='true':
            await press(client,'mic')
        await expect(voice_btn(client,'mic')).to_have_attribute('aria-pressed','true',timeout=20000)


async def submit(group,state,stage,ids):
    leader=next(p for p in group if p.pid==state['leaderId'])
    return await leader.act(stage,state,quest=state['quest'],team=ids)


async def run(url,mode,directory):
    async with async_playwright() as pw:
        with tempfile.TemporaryDirectory() as tmp:
            monitors=[];browsers=[];seats=[]
            try:
                count=2 if mode=='live' else 4
                for i in range(count):
                    m=SpeakerMonitor(i);await m.start();monitors.append(m)
                    browsers.append(await device(pw,i,m,tmp))
                for i,browser in enumerate(browsers):
                    seats.append(await participant(browser,url,i,seats[0].code if seats else None,phone=i in (1,2),
                                            probe_mode='native-only' if i in (0,2) else 'output-synthetic',frequency=FREQUENCIES[i]))
                if mode=='live':
                    try:
                        await asyncio.gather(*(arm(p) for p in seats))
                        await expect_playback(monitors,{0,1},'live Pages Chromium and WebKit final device audio both ways',seconds=45)
                    finally:
                        await release_test_room(seats)
                    return
                host=seats[0];group=[*seats,await setup_client(browsers[0],url,4,host.code)]
                await host.act('settings',settings={'voiceMode':mode,'voiceEnabled':True,
                    'voiceTurnSeconds':0,'revealSeconds':2,'botCount':0})
                for p in seats:await arm(p)
                all_senders=set(range(4))
                async def media_context():
                    for p in seats:
                        state=await p.state()
                        print('Media state',p.index, {k:state['voice'].get(k) for k in ('mode','canSend','canReceive','endsAt','channel')},
                              'phase='+state['phase'], 'leader='+str(next((q.index for q in group if q.pid==state['leaderId']),None)),
                              'client='+json.dumps(await p.page.evaluate('() => __qaAudio.lifecycle()')),flush=True)
                async def heard(senders,label,muted=(),seconds=40):
                    for p in seats:
                        if p.index not in senders:continue
                        # A port that cannot report an existing capture grant
                        # legitimately requires another deliberate mic gesture.
                        # Chromium's OS-granted devices must resume unaided.
                        permission=await p.page.evaluate("async()=>{try{return (await navigator.permissions.query({name:'microphone'})).state}catch{return 'unavailable'}}")
                        panel=p.page.locator('.voice-panel')
                        await expect(panel).to_have_attribute('data-can-send','true',timeout=15000)
                        if permission!='granted':
                            await p.page.wait_for_timeout(400)
                            if await panel.get_attribute('data-mic-switch')=='off':
                                await press(p,'mic')
                                print(f'Seat {p.index+1} confirmed microphone for {label}; permission API = {permission}.',flush=True)
                        try:
                            await expect(voice_btn(p,'mic')).to_have_attribute('aria-pressed','true',timeout=10000)
                        except AssertionError:
                            await media_context()
                            raise
                    try:
                        await expect_playback(monitors,senders,label,muted,seconds)
                    except AssertionError:
                        await media_context()
                        await asyncio.gather(*(p.page.evaluate('() => __qaAudio.probe()') for p in seats))
                        await asyncio.sleep(.6)
                        readings=[]
                        for p in seats:
                            data=await p.page.evaluate('async () => ({paths:await __qaAudio.mediaPaths(),decoded:await __qaAudio.probe()})')
                            readings.append({other.index:{**data['paths'].get(other.pid,{}),
                                'decodedToneHz':data['decoded'].get(other.pid)} for other in seats if other!=p})
                        sinks=json.loads(await pactl('-f','json','list','sink-inputs'))
                        outputs=[{'sink':s.get('sink'),'mute':s.get('mute'),'corked':s.get('corked'),
                                  'application':s.get('properties',{}).get('application.name')} for s in sinks]
                        print('PulseAudio output streams:',json.dumps(outputs),flush=True)
                        print('Output-path diagnostics (no addresses or credentials):',json.dumps(readings),flush=True)
                        raise
                    if mode=='sequential' and len(senders)==1:
                        sender=seats[next(iter(senders))]
                        routes=await asyncio.gather(*(p.page.evaluate('id => __qaAudio.playbackRoute(id)',sender.pid)
                                                   for p in seats if p!=sender))
                        assert any('running' in p['states'] for p in routes),routes
                        for p in routes:
                            expected='webaudio' if 'running' in p['states'] else 'native'
                            assert p['route']==expected,(label,expected,p)
                await heard(all_senders,'lobby: 12 directional speaker paths across two phone and two desktop viewports')
                peer_types=[]
                for p in seats:
                    paths=await p.page.evaluate('() => __qaAudio.mediaPaths()')
                    peer_types.append({q.index:paths[q.pid]['selected'] for q in seats if q!=p})
                print('Direct LAN: selected candidate types by listener and remote seat (no addresses):',json.dumps(peer_types),flush=True)
                assert all('relay' not in pair for listener in peer_types for pair in listener.values()),peer_types
                if mode=='free':
                    states=await seats[0].page.evaluate('() => __qaAudio.suspendReceiverContexts()')
                    assert states and all(s=='suspended' for s in states),states
                    await seats[0].page.wait_for_function("() => {const el=[...document.querySelectorAll('audio[data-voice-audio]')];return el.length===3&&el.every(a=>a.dataset.outputRoute==='native'&&!a.muted);}",timeout=10000)
                    await expect_playback([monitors[0]],all_senders,'native speaker remains audible with renderer metering AudioContext suspended')
                    # Native sound is already audible. The ordinary unmute
                    # gesture also resumes optional meters without reopening a mic.
                    await press(seats[0],'speaker')
                    await press(seats[0],'speaker')
                await press(seats[1],'speaker')
                await heard(all_senders,'phone speaker muted, independent desktops still audible',muted=[1])
                await press(seats[1],'speaker')
                await heard(all_senders,'phone speaker restored')
                # Recreate a real mobile app session and its native media elements.
                await seats[2].page.reload()
                await expect(seats[2].page.locator('.rt-shell')).to_be_visible()
                if not await seats[2].page.locator('.voice-panel[data-joined=true]').count():
                    join=voice_btn(seats[2],'joinMic')
                    if await join.is_visible():await press(seats[2],'joinMic')
                await authorized([seats[2]])
                await heard(all_senders,'mobile tab reload and recovered playout')
                await seats[0].ctx.set_offline(True)
                await expect(seats[0].page.locator('#net-state .reconnect')).to_be_visible(timeout=45000)
                await heard(all_senders-{0},'disconnected desktop silent while three other devices continue',muted=[0],seconds=30)
                await seats[0].ctx.set_offline(False)
                await expect(seats[0].page.locator('#net-state .reconnect')).not_to_be_visible(timeout=45000)
                await authorized([seats[0]])
                await heard(all_senders,'desktop offline and online recovery',seconds=60)
                await press(seats[1],'settings')
                diagnostics=seats[1].page.locator('[data-voice-diagnostics]')
                if not await diagnostics.get_attribute('open') and not await voice_btn(seats[1],'diagnose').is_visible():
                    await diagnostics.locator('summary').click()
                await press(seats[1],'diagnose')
                await expect(seats[1].page.locator('[data-voice-diagnostics] [data-voice-peer]').first).to_be_visible()
                if directory and mode=='free':
                    directory.mkdir(parents=True,exist_ok=True)
                    await seats[1].page.locator('[data-voice-dialog]').screenshot(path=directory/'v5-voice-diagnostics.png')
                await seats[1].page.locator('[data-voice-dialog] [data-voice-action="close"]').click()
                await start_game(group)
                await heard(set(),'identity confirmation is silent')
                await reveal(group)
                for attempt in range(5):
                    state=await await_phase(host,'initialTeam')
                    team=[p['id'] for p in state['players'][:state['questSizes'][state['quest']-1]]]
                    leader_index=next(p.index for p in group if p.pid==state['leaderId'])
                    if not attempt or mode=='sequential':
                        wanted=all_senders if mode=='free' else ({leader_index}&all_senders)
                        await heard(wanted,f'{mode} initial proposal led by device {leader_index}')
                    state=await submit(group,state,'initialTeam',team)
                    if mode=='sequential':
                        for idx,pid in enumerate(state['discussion']['order'][:-1]):
                            current=next(p for p in group if p.pid==pid)
                            if not attempt:
                                await heard({current.index}&all_senders,'strict speaker '+str(current.index+1))
                            state=await current.act('endVoiceTurn',state,epoch=state['voice']['epoch'])
                        if not attempt:
                            await heard({leader_index}&all_senders,'strict final leader summary')
                    elif not attempt:
                        await heard(all_senders,'free discussion: simultaneous senders are audible at each speaker')
                    state=await submit(group,state,'finalTeam',team)
                    if not attempt:await heard(set(),'secret ballot is silent')
                    await asyncio.gather(*(p.act('vote',state,approve=False) for p in group))
                await await_phase(host,'ended')
                for p in seats:
                    dlg=p.page.locator('dialog[open][data-modal=victory]')
                    await expect(dlg).to_be_visible()
                    await dlg.locator('[data-room-action=close]').first.click()
                await heard(all_senders,'public debrief')
                assert len(seats)==4 and len(group)==5
                await release_test_room(group)
                print('PASS actual final OS output in '+mode+' mode. Linux, two emulated phone viewports and two desktops; separate physical-device checks remain.',flush=True)
            finally:
                await asyncio.gather(*(b.close() for b in browsers),return_exceptions=True)
                await asyncio.gather(*(m.close() for m in monitors),return_exceptions=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url');parser.add_argument('mode',choices=['free','sequential','live'])
    parser.add_argument('--screenshots',type=Path)
    args=parser.parse_args()
    asyncio.run(run(args.url,args.mode,args.screenshots))
