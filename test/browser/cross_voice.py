"""Cross-engine WebRTC media, with two simultaneously active rooms and unique inputs."""
import argparse
import asyncio
import json
from playwright.async_api import async_playwright,expect
from voice_ai import Client,HERE,enter,voice_btn,release_test_room,tones_match,read_tones,BROWSER_FLAGS


async def participant(browser,url,index,code=None,phone=False):
    context=await browser.new_context(viewport={'width':390 if phone else 1366,'height':844 if phone else 768},
        has_touch=phone,locale='en-US')
    js=(HERE/'voice-probe.js').read_text().replace('__QA_MODE__',json.dumps('cross-engine')).replace('__QA_FREQUENCY__',str(360+135*index))
    await context.add_init_script(js)
    page=await context.new_page()
    page.set_default_timeout(35_000)
    member,_=await enter(page,url,f'Engine seat {index+1}',code)
    api=await page.evaluate('window.AVALON_API || location.origin')
    return Client(page,context,index,member,api)


async def run(url,engine):
    async with async_playwright() as pw:
        chrome=await pw.chromium.launch(channel='chromium',headless=False,args=BROWSER_FLAGS)
        if engine=='firefox':
            other=await pw.firefox.launch(headless=False,firefox_user_prefs={
                'media.peerconnection.ice.loopback':True,'media.autoplay.default':0,
                'media.autoplay.block-webaudio':False})
        else:
            other=await pw.webkit.launch()
        try:
            check=await other.new_page()
            await check.goto(url)
            supported=await check.evaluate("typeof RTCPeerConnection==='function' && typeof RTCRtpSender==='function' && !!navigator.mediaDevices")
            await check.close()
            if not supported:
                if engine!='webkit':raise AssertionError('Firefox WebRTC unavailable')
                print('WebKit port lacks WebRTC. No WebKit RTP result. The Chromium–Firefox test independently requires actual send/receive.',flush=True)
                return
            a,b=await asyncio.gather(participant(chrome,url,0),participant(chrome,url,2))
            c,d=await asyncio.gather(participant(other,url,1,a.code,True),participant(other,url,3,b.code,True))
            assert a.code!=b.code
            # Firefox throttles animation-frame actionability checks in a background
            # tab. Focus each independent live UI for its standard keyboard gesture.
            for p in (a,c,b,d):
                await p.page.bring_to_front()
                join=voice_btn(p,'joinMic')
                await expect(join).to_be_enabled()
                await join.focus()
                await join.press('Enter')
                await expect(voice_btn(p,'mic')).to_have_attribute('aria-pressed','true')
            rooms=((a,c),(b,d))
            await asyncio.gather(*(tones_match(room,{p.pid for p in room},105) for room in rooms))
            for _ in range(4):
                for room in rooms:
                    for member,received in zip(room,await read_tones(room)):
                        peer=next(p for p in room if p!=member)
                        assert set(received)=={peer.pid},'An audio source crossed rooms'
                        assert abs(received[peer.pid]-(360+135*peer.index))<=45
                        stats=await member.page.evaluate('() => __qaAudio.stats()')
                        assert stats['receivers']==1 and stats['packets']>0 and stats['minDecodedRms']>.0003,stats
                await asyncio.sleep(.25)
            await asyncio.gather(*(release_test_room(room) for room in rooms))
            print(f'PASS Chromium and {engine} (phone viewport) in two independent rooms: bidirectional decoded input-tone matches on four paths, positive RTP and RMS, no cross-room audio. Generated mono input; browser capture/device hardware tested separately.',flush=True)
        finally:
            await other.close()
            await chrome.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url');parser.add_argument('engine',choices=['firefox','webkit'])
    args=parser.parse_args()
    asyncio.run(run(args.url,args.engine))
