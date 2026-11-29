"""Five isolated browser profiles play one real game against a running test deployment."""

import argparse
import asyncio
import re
from pathlib import Path
from urllib.parse import urlencode, urlsplit, urlunsplit

from playwright.async_api import async_playwright, expect


def control(page, action):
    return page.locator(f'[data-room-action="{action}"]:visible').first


async def set_language(page, value):
    await page.locator('#language').click()
    await page.locator(f'#language-menu [data-lang="{value}"]').click()
    await page.wait_for_function("lang => document.documentElement.lang.startsWith(lang)", arg=value)


async def enter(page, url, name, code=None, invite=False):
    target = url
    if invite:
        parsed = urlsplit(url)
        target = urlunsplit(parsed._replace(query=urlencode({'room': code})))
    await page.goto(target)
    if not invite:
        await page.locator('#join-room' if code else '#create-room').click()
    form = page.locator('#entry-form')
    await form.locator('input[name=name]').fill(name)
    if code:
        field = form.locator('input[name=code]')
        if await field.is_editable():
            await field.fill(code)
    endpoint = f'/api/rooms/{code}/join' if code else '/api/rooms'
    async with page.expect_response(
        lambda response: response.request.method == 'POST' and urlsplit(response.url).path == endpoint
    ) as event:
        await form.locator('button[type=submit]').click()
    response = await event.value
    view = await response.json()
    assert response.ok, f'Entry failed with HTTP {response.status}: {view.get("error")}'
    return view, response.url


async def perform(page, client_action, wire_type=None, locator=None):
    def matches(response):
        if response.request.method != 'POST' or not urlsplit(response.url).path.endswith('/action'):
            return False
        return response.request.post_data_json.get('action', {}).get('type') == (wire_type or client_action)

    async with page.expect_response(matches) as event:
        await (locator if locator is not None else control(page, client_action)).click()
    response = await event.value
    packet = await response.json()
    assert response.ok, f'{client_action}: HTTP {response.status} {packet.get("error")}'
    return packet['state']


async def capture(page, directory, name):
    if directory:
        directory.mkdir(exist_ok=True, parents=True)
        await page.screenshot(path=directory / f'{name}.png', full_page=True)


async def run(url, screenshots, executable=None):
    expect.set_options(timeout=30_000)
    async with async_playwright() as framework:
        browser = await framework.chromium.launch(executable_path=executable)
        try:
            profiles = []
            pages = []
            for idx in range(5):
                mobile = idx == 1
                ctx = await browser.new_context(
                    viewport={'width': 393, 'height': 852} if mobile else {'width': 1440, 'height': 1000},
                    locale='en-AU' if mobile else 'zh-CN',
                    is_mobile=mobile, has_touch=mobile,
                )
                profiles.append(ctx)
                page = await ctx.new_page()
                page.set_default_timeout(35_000)
                page.on('dialog', lambda dialog: asyncio.create_task(dialog.accept()))
                pages.append(page)

            await pages[0].goto(url)
            await set_language(pages[0], 'zh')
            await capture(pages[0], screenshots, 'home-desktop-zh')
            await pages[1].goto(url)
            await set_language(pages[1], 'en')
            await capture(pages[1], screenshots, 'home-mobile-en')

            host, _ = await enter(pages[0], url, 'QA Arthur')
            code = host['code']
            sessions = [host]
            for index, name in enumerate(['QA Gwen', 'QA Gawain', 'QA Elaine', 'QA Tristan'], 1):
                membership, _ = await enter(pages[index], url, name, code, invite=index > 1)
                sessions.append(membership)
            views = {seat['playerId']: page for seat, page in zip(sessions, pages)}
            await expect(pages[0].locator('[data-seat-id]')).to_have_count(5)
            await capture(pages[0], screenshots, 'waiting-room')

            await asyncio.gather(*(perform(page, 'ready') for page in pages))
            await perform(pages[0], 'start')
            roles = {}
            state = None
            for seat, page in zip(sessions, pages):
                await control(page, 'showCard').click()
                state = await perform(page, 'confirm')
                roles[seat['playerId']] = state['private']['role']
            assert state['phase'] == 'propose'

            # Refresh one browser after a simulated disconnection; confirm its seat and role.
            await pages[1].bring_to_front()
            await profiles[1].set_offline(True)
            await expect(pages[1].locator('#net-state .reconnect')).to_be_visible()
            await profiles[1].set_offline(False)
            await pages[1].reload()
            mobile_id = sessions[1]['playerId']
            await expect(pages[1].locator('.rt-seat.own')).to_have_attribute('data-seat-id', mobile_id)
            await control(pages[1], 'showCard').click()
            card = pages[1].locator('dialog[open] .rt-character img')
            await expect(card).to_have_attribute('src', re.compile(r'role-' + roles[mobile_id] + r'\.webp$'))
            await control(pages[1], 'close').click()
            await set_language(pages[1], 'zh')
            await set_language(pages[1], 'en')
            assert await pages[0].locator('html').get_attribute('lang') != await pages[1].locator('html').get_attribute('lang')
            assert await pages[1].evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
            await capture(pages[1], screenshots, 'table-mobile-en')

            for quest in range(1, 4):
                leader = views[state['leaderId']]
                members = list(views)[:state['questSizes'][quest - 1]]
                for member in members:
                    seat_button = leader.locator(f'button[data-seat-id="{member}"]')
                    await perform(leader, 'draft', locator=seat_button)
                state = await perform(leader, 'propose')
                assert state['phase'] == 'vote'
                await asyncio.gather(*(perform(page, 'approve', 'vote') for page in pages))
                for member in members:
                    state = await perform(views[member], 'playSuccess', 'mission')
                assert state['results'][-1]['success'] and state['results'][-1]['failCount'] == 0
            assert state['phase'] == 'assassinate'

            assassin = views[next(pid for pid, role in roles.items() if role == 'assassin')]
            target = next(pid for pid, role in roles.items() if role == 'merlin')
            await assassin.locator('[data-room-input="target"]').select_option(target)
            await control(assassin, 'strike').click()
            state = await perform(assassin, 'doStrike', 'assassinate')
            assert state['winner'] == 'evil' and state['ending'] == 'merlinFound'
            assert state['revealed'] == roles
            await expect(pages[0].locator('.rt-victory')).to_be_visible()
            await capture(pages[0], screenshots, 'final-reveal')
            state = await perform(pages[0], 'rematch')
            assert state['phase'] == 'lobby' and state['revealed'] is None
            # Only these five synthetic seats exist in this room. The last lobby
            # departure removes the room from the database.
            for page in reversed(pages):
                await expect(control(page, 'ready')).to_be_visible()
                await control(page, 'leave').click()
                await perform(page, 'doLeave', 'leave')
            print('PASS: five browser profiles; desktop/mobile; invite/code; language; reload; concurrent votes; three Quests; assassination; rematch.')
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', help='Full URL of a running test deployment, including the repository path.')
    parser.add_argument('--screenshots', type=Path)
    parser.add_argument('--chromium', help='Optional path to an installed Chromium executable.')
    args = parser.parse_args()
    asyncio.run(run(args.url, args.screenshots, args.chromium))
