"""Public user experience at numeric reservation thresholds in disposable SQLite."""
import argparse
import asyncio
from datetime import datetime,timedelta,timezone
import os
from pathlib import Path
import sqlite3
import time
from urllib.parse import urlsplit
from playwright.async_api import async_playwright,expect
from round_checks import screenshot
from table import enter


async def run(url,directory):
    assert urlsplit(url).hostname in ('127.0.0.1','localhost')
    assert 'OWNER_ADMIN_TOKEN' not in os.environ,'No owner credential belongs in this public test'
    testroot=Path(os.environ['RUNNER_TEMP']).resolve()
    db=Path(os.environ['AVALON_DB']).resolve();clock=Path(os.environ['AVALON_QA_CLOCK']).resolve()
    assert db.is_relative_to(testroot) and clock.is_relative_to(testroot)
    start=datetime.now(timezone.utc).replace(hour=23,minute=45,second=0,microsecond=0)
    midnight=(start+timedelta(days=1)).replace(hour=0,minute=0)
    def set_time(at):
        temp=clock.with_suffix('.tmp')
        temp.write_text(str(int(at.timestamp()*1000-time.time()*1000)))
        temp.replace(clock)
    def fixture(used):
        with sqlite3.connect(db,timeout=8) as connection:
            assert connection.execute('SELECT COUNT(*) FROM avalon_quota').fetchone()[0]==1
            connection.execute('UPDATE avalon_quota SET day=?,worker_requests=? WHERE id=1',
                               (int(start.timestamp()//86400),used))
    set_time(start)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch()
        async def public():
            ctx=await browser.new_context(locale='en-US',timezone_id='UTC',viewport={'width':1040,'height':800})
            await ctx.add_init_script("Object.defineProperty(window,'WebSocket',{value:undefined})")
            page=await ctx.new_page()
            await page.clock.install(time=start)
            return page
        async def rejected(page,code,expected):
            await page.goto(url)
            await page.locator('#join-room' if code else '#create-room').click()
            await page.locator('#entry-form [name=name]').fill('Public Budget Guest')
            if code:await page.locator('#entry-form [name=code]').fill(code)
            suffix='/api/rooms/'+code+'/join' if code else '/api/rooms'
            async with page.expect_response(lambda r:r.request.method=='POST' and urlsplit(r.url).path==suffix) as event:
                await page.locator('#entry-form button[type=submit]').click()
            response=await event.value
            data=await response.json()
            assert not response.ok and data['error']==expected,(response.status,data)
            assert data['resetAt']==int(midnight.timestamp()*1000),data
            if await page.locator('#entry-form').is_visible():
                await page.locator('#entry-dialog .xbutton,.entry-inner .xbutton').first.click()
            await expect(page.locator('[data-quota-notice]')).to_be_visible()
            return data
        try:
            fixture(700)
            host=await public()
            member,endpoint=await enter(host,url,'Public Weeknight')
            assert member['quota']['stage']=='warning' and member['quota']['resetAt']==int(midnight.timestamp()*1000)
            code=member['code']
            await host.context.close()
            fixture(850)
            blocked=await public()
            await rejected(blocked,None,'QUOTA_CREATE')
            await screenshot(blocked,directory,'v5-quota-new-rooms')
            allowed=await public()
            guest,_=await enter(allowed,url,'Existing Room Guest',code)
            fixture(900)
            async with allowed.expect_response(lambda r:r.request.method=='POST' and urlsplit(r.url).path.endswith('/voice')) as event:
                await allowed.locator('[data-voice-action=join]:visible').click()
            response=await event.value
            assert (await response.json())['error']=='QUOTA_OPTIONAL'
            await expect(allowed.locator('[data-quota-notice]')).to_be_visible()
            await allowed.context.close()
            fixture(950)
            limited=await public()
            await rejected(limited,code,'QUOTA_ADMISSION')
            await limited.context.close()
            fixture(977)
            api=await pw.request.new_context()
            results=await asyncio.gather(*(api.get(endpoint+'/'+code+'/state',
                headers={'Authorization':'Bearer '+guest['token']}) for _ in range(8)))
            successful=sum(r.ok for r in results)
            assert 1<=successful<=3,[r.status for r in results]
            for r in results:
                if not r.ok:assert (await r.json())['error']=='QUOTA_STOPPED'
            with sqlite3.connect(db) as connection:
                assert connection.execute('SELECT worker_requests FROM avalon_quota').fetchone()[0]<=980
            stopped=await public()
            await rejected(stopped,None,'QUOTA_STOPPED')
            await screenshot(stopped,directory,'v5-quota-numeric-stop')
            observed=[]
            stopped.on('request',lambda r:observed.append(r.url) if '/api/' in r.url else None)
            await stopped.clock.fast_forward(7000)
            assert not observed,'Public client retried while stopped'
            set_time(midnight+timedelta(minutes=1))
            await stopped.clock.fast_forward(16*60*1000)
            await expect(stopped.locator('[data-quota-notice]')).not_to_be_visible()
            assert not observed,'Midnight triggered an unsolicited game request'
            await expect(stopped.locator('#create-room')).to_be_enabled()
            await stopped.locator('#create-room').click()
            await stopped.locator('#entry-form [name=name]').fill('After Midnight')
            async with stopped.expect_response(lambda r:r.request.method=='POST' and urlsplit(r.url).path=='/api/rooms') as event:
                await stopped.locator('#entry-form button[type=submit]').click()
            response=await event.value
            assert response.status==201
            await expect(stopped.locator('.rt-round-board')).to_be_visible()
            print(f'PASS public-only: normal play at 70%, create restricted at 85%, optional voice off at 90%, new admission stopped at 95%; {successful}/8 requests admitted within remaining reserve; dated stop notice, no background retry, same-tab new room after real guard UTC rollover in controlled clocks.',flush=True)
            await api.dispose()
        finally:
            await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url');parser.add_argument('--screenshots',type=Path)
    args=parser.parse_args()
    asyncio.run(run(args.url,args.screenshots))
