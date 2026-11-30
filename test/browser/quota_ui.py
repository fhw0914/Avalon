"""Exercise the operator and public UI only on an explicitly local test service."""
import argparse
import asyncio
import os
from pathlib import Path
from urllib.parse import urljoin,urlsplit
from playwright.async_api import async_playwright,expect
from round_checks import screenshot
from table import set_language


async def run(url,directory):
    parsed=urlsplit(url)
    assert parsed.scheme=='http' and parsed.hostname in ('localhost','127.0.0.1','::1')
    token=os.environ['OWNER_ADMIN_TOKEN']
    assert len(token)>=32
    async with async_playwright() as pw:
        browser=await pw.chromium.launch()
        try:
            admin=await browser.new_page(viewport={'width':1440,'height':900})
            user=await browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
            path=urljoin(url,'api/admin/resources')
            denied=await user.request.get(path)
            assert denied.status in (401,403,404)
            await admin.goto(urljoin(url,'admin.html'))
            await admin.locator('#owner-token').fill(token)
            await admin.locator('#owner-login button[type=submit]').click()
            await expect(admin.locator('#quota-dashboard')).to_be_visible()
            await screenshot(admin,directory,'v5-quota-admin')
            await admin.locator('#pause-online').check()
            await admin.locator('#save-policy').click()
            await expect(admin.locator('[data-quota-stage]')).to_have_attribute('data-quota-stage','stopped')
            await screenshot(admin,directory,'v5-quota-stopped')
            requests=[]
            def watch(req):
                if urlsplit(req.url).path.startswith('/api/'):requests.append((req.method,urlsplit(req.url).path))
            user.on('request',watch)
            await user.goto(url)
            await user.locator('#create-room').click()
            await user.locator('#entry-form [name=name]').fill('Quota Tester')
            await user.locator('#entry-form button[type=submit]').click()
            notice=user.locator('[data-quota-notice]')
            await expect(notice).to_be_visible()
            await screenshot(user,directory,'v5-quota-public')
            request_count=len(requests)
            await user.wait_for_timeout(3500)
            assert len(requests)==request_count,'Suspended landing continued making resource requests'
            await user.goto(url)
            await user.locator('#practice-room').click()
            await user.locator('#entry-form [name=name]').fill('Practice Knight')
            requests.clear()
            await user.locator('#entry-form button[type=submit]').click()
            await expect(user.locator('.rt-seat.occupied')).to_have_count(5)
            await user.locator('[data-room-action=ready]').click()
            await user.locator('[data-room-action=start]').click()
            await expect(user.locator('dialog[open][data-modal=role]')).to_be_visible()
            assert not requests,'Practice unexpectedly consumed remote room resources'
            await admin.locator('#pause-online').uncheck()
            await admin.locator('#save-policy').click()
            await expect(admin.locator('[data-quota-stage]')).to_have_attribute('data-quota-stage','normal')
            resumed=await browser.new_page()
            from table import enter
            member,created=await enter(resumed,url,'Resumed Test')
            leave=await resumed.request.post(created+'/'+member['code']+'/action',headers={'Authorization':'Bearer '+member['token']},
                data={'requestId':'quota-test-release','action':{'type':'leave'}})
            assert leave.ok
            print('PASS genuine temporary pause on a local operator fixture; anonymous administration denied, online entry stopped; no retry loop; fully local five-seat practice dealt cards; online play resumed after policy reset.',flush=True)
        finally:
            await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url');parser.add_argument('--screenshots',type=Path)
    args=parser.parse_args()
    asyncio.run(run(args.url,args.screenshots))
