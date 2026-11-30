"""Five isolated browser profiles play one real game against a running test deployment."""

import argparse
import asyncio
import re
import time
from pathlib import Path
from urllib.parse import urlencode, urlsplit, urlunsplit

from playwright.async_api import async_playwright, expect
from v4_board import capture_sizes, own_label, visible_workspace
from round_checks import board_geometry, check_records, lamp, private_card, records_tab, scene_performance, screenshot, open_room_tool


def control(page, action):
    selector=f'[data-room-action="{action}"]:visible'
    return page.locator(f'body:has(dialog[open]) dialog[open] {selector},body:not(:has(dialog[open])) {selector}').first


async def set_language(page, value):
    if await page.locator('.v4-workspace').is_visible():
        personal = await open_room_tool(page, 'prefs')
        await personal.locator('[data-personal-language]').select_option(value)
        await personal.locator('[data-room-action="close"]').click()
        await expect(personal).to_be_hidden()
    else:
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


async def persistent_team(pages,state,members,team_state):
    expected=sorted(p['seat'] for p in state['players'] if p['id'] in members)
    for page in pages:
        panel=page.locator('[data-current-team]')
        await expect(panel).to_be_visible()
        await expect(panel).to_have_attribute('data-team-state',team_state)
        await expect(panel.locator('[data-team-seat]')).to_have_count(len(expected))
        assert await panel.locator('[data-team-seat]').evaluate_all('a=>a.map(e=>+e.dataset.teamSeat)')==expected
        for selector,key in [('.rt-seat.in-team','seatNumber'),('[data-plaque-seat].in-team:has([data-team-shield])','plaqueSeat')]:
            match=page.locator(selector)
            await expect(match).to_have_count(len(expected))
            assert sorted(await match.evaluate_all('(a,k)=>a.map(e=>+e.dataset[k])',key))==expected


async def run(url, screenshots, executable=None,mode='sequential'):
    expect.set_options(timeout=30_000)
    performance_errors=[]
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
                # This isolated client models a browser/network that blocks WebSocket.
                # It must finish the same live game using authenticated HTTP polling.
                if idx==2:
                    await ctx.add_init_script("Object.defineProperty(window,'WebSocket',{value:undefined,configurable:true})")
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

            host, create_url = await enter(pages[0], url, 'QA Arthur')
            code = host['code']
            sessions = [host]
            for index, name in enumerate(['QA Gwen', 'QA Gawain', 'QA Elaine', 'QA Tristan'], 1):
                if index == 1:
                    await expect(pages[0].locator('.rt-seat.empty')).to_have_count(4)
                membership, _ = await enter(pages[index], url, name, code, invite=index > 1)
                sessions.append(membership)
            views = {seat['playerId']: page for seat, page in zip(sessions, pages)}
            async def state_for(index=0):
                response = await profiles[index].request.get(create_url.rstrip('/') + '/' + code + '/state',
                    headers={'Authorization': 'Bearer ' + sessions[index]['token']})
                assert response.ok, f'State HTTP {response.status}'
                return (await response.json())['state']
            async def phase(expected):
                deadline = time.monotonic() + 45
                while time.monotonic() < deadline:
                    state = await state_for()
                    if state['phase'] == expected:
                        return state
                    await asyncio.sleep(.35)
                raise AssertionError(f'Expected {expected}, got {state["phase"]}')
            await expect(pages[0].locator('.rt-seat.occupied')).to_have_count(5)
            numbers = await pages[0].locator('.rt-seat-number').all_text_contents()
            assert numbers == ['1','2','3','4','5']
            for i in (0,1):
                try:
                    await scene_performance(pages[i],i==1)
                except Exception as failure:
                    performance_errors.append(failure)
                    print(f'Independent scene measurement failed: {type(failure).__name__}: {failure}',flush=True)
            await board_geometry(pages[0],5)
            await board_geometry(pages[1],5)
            await screenshot(pages[0],screenshots,'v4-hall-desktop')
            await screenshot(pages[0],screenshots,'v3-table-plaques',pages[0].locator('.rt-table-panel'))
            await screenshot(pages[1],screenshots,'v3-table-mobile',pages[1].locator('.rt-table-panel'))
            lobby_lamp=await lamp(pages[0])
            assert lobby_lamp
            await records_tab(pages[0],'chat')
            messages=['The table is ready.','I can send again.']
            for message in messages:
                await pages[0].locator('[data-room-input="chat"]').fill(message)
                await perform(pages[0],'send','chat')
                await asyncio.sleep(.5)
            await expect(pages[0].locator('.rt-chat-line p').last).to_have_text(messages[-1])
            await records_tab(pages[0],'overview')
            room_settings = await open_room_tool(pages[0], 'settings')
            await expect(room_settings.locator('[data-room-action="invite"]')).to_be_enabled()
            await room_settings.locator('[data-settings-tab="voiceRoom"]').click()
            await expect(control(pages[0],'saveSettings')).to_be_enabled()
            await expect(pages[0].locator('[data-room-input="voiceEnabled"]')).to_be_checked()
            voice_mode=pages[0].locator('select[data-room-input=voiceMode]')
            await voice_mode.select_option(mode)
            await screenshot(pages[0],screenshots,'v5-mode-'+mode,pages[0].locator('dialog[open]'))
            await perform(pages[0],'saveSettings','settings')
            for page in pages:await expect(page.locator(f'[data-discussion-mode="{mode}"]')).to_be_visible()

            await asyncio.gather(*(perform(page, 'ready') for page in pages))
            await perform(pages[0], 'start')
            own = await asyncio.gather(*(state_for(i) for i in range(5)))
            roles = {v['me']:v['private']['role'] for v in own}
            evil = {'minion','assassin','morgana','mordred','oberon'}
            captured_private = False
            for page, state in zip(pages, own):
                assert state['phase'] == 'reveal'
                await private_card(page,state,roles)
                role=state['private']['role']
                seats=state['private']['known']
                if role in evil and seats and page != pages[1] and not captured_private:
                    await capture(page, screenshots, 'v2-private-recognition')
                    captured_private = True
                await perform(page,'confirm')
            assert captured_private
            state = await phase('initialTeam')

            captured_clues = False
            for page, v in zip(pages,own):
                await expect(page.locator('.rt-shell')).to_have_attribute('data-room-phase','initialTeam')
                await own_label(page,v)
                clues = page.locator('[data-private-clues]')
                expected = [str(p['seat']) for p in v['players'] if p['id'] in v['private']['known']]
                if expected:
                    await expect(clues).to_be_visible()
                await expect(page.locator('[data-clue-seat]')).to_have_count(len(expected))
                assert await page.locator('[data-clue-seat]').evaluate_all(
                    'els=>els.map(e=>e.dataset.clueSeat)') == expected
                marks = await page.locator('.rt-seat:has([data-private-seat-mark])').evaluate_all(
                    'els=>els.map(e=>e.dataset.seatNumber)')
                assert marks == expected
                if v['private']['faction']=='evil' and expected and page != pages[1] and not captured_clues:
                    await capture(page,screenshots,'v2-private-table-clues')
                    await set_language(page,'en')
                    assert await clues.locator('[data-clue-seat]').evaluate_all('els=>els.map(e=>e.dataset.clueSeat)')==expected
                    await capture(page,screenshots,'v2-private-table-clues-en')
                    await set_language(page,'zh')
                    if screenshots:
                        await page.set_viewport_size({'width':390,'height':844})
                        await clues.scroll_into_view_if_needed()
                        assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
                        await page.screenshot(path=screenshots/'v2-private-table-clues-mobile-zh.png')
                        await page.set_viewport_size({'width':1440,'height':1000})

                    captured_clues = True
                    await control(page,'toggleClues').click()
                    await expect(page.locator('[data-clue-seat]')).to_have_count(0)
                    await control(page,'toggleClues').click()
                    await expect(page.locator('[data-clue-seat]')).to_have_count(len(expected))
            assert captured_clues
            await capture_sizes(pages[0],screenshots)
            await visible_workspace(pages[1])
            await screenshot(pages[1],screenshots,'v4-screen-mobile')
            await screenshot(pages[0],screenshots,'v4-own-role',pages[0].locator('.rt-seat.own'))
            await screenshot(pages[0],screenshots,'v4-voice-bar',pages[0].locator('.v4-dock'))

            await profiles[1].set_offline(True)
            await expect(pages[1].locator('#net-state .reconnect')).to_be_visible(timeout=45000)
            await profiles[1].set_offline(False)
            await pages[1].reload()
            mobile_id = sessions[1]['playerId']
            await expect(pages[1].locator('.rt-seat.own')).to_have_attribute('data-seat-id', mobile_id)
            await control(pages[1], 'showCard').click()
            await expect(pages[1].locator('dialog[open] .rt-character img')).to_have_attribute(
                'src', re.compile(r'role-' + roles[mobile_id] + r'\.webp$'))
            await control(pages[1], 'close').click()
            await set_language(pages[1],'zh')
            await set_language(pages[1],'en')
            assert await pages[1].evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
            await capture(pages[1], screenshots, 'table-mobile-en')

            positional = [p['id'] for p in state['players']]
            previous_leader = None
            saboteur=next(pid for pid,role in roles.items() if role in evil)
            for attempt, quest in enumerate([1,1,2,3,4]):
                state = await phase('initialTeam')
                assert state['quest'] == quest
                lead = state['leaderId']
                if previous_leader:
                    assert lead == positional[(positional.index(previous_leader)+1)%5]
                previous_leader = lead
                leader = views[lead]
                members = positional[:state['questSizes'][quest-1]]
                if attempt==1 and saboteur not in members:
                    members=members[:-1]+[saboteur]
                for pid in members:
                    await perform(leader,'draft',locator=leader.locator(f'button[data-draft-seat="{pid}"]'))
                state = await perform(leader,'initialTeam')
                assert state['phase'] == 'discussion'
                submitted=list(members)
                if not attempt:
                    await persistent_team(pages,state,members,'initial')
                    await screenshot(pages[0],screenshots,'v5-'+mode+'-initial-team')
                    await screenshot(pages[1],screenshots,'v5-'+mode+'-mobile-team')
                if mode=='free':
                    for page in pages:
                        await expect(page.locator('[data-current-speaker],[data-speaker-time],[data-room-action=endVoiceTurn]')).to_have_count(0)
                    await expect(control(leader,'finalTeam')).to_be_enabled()
                else:
                    offset = positional.index(lead)+1
                    order = positional[offset:] + positional[:offset]
                    assert state['discussion']['order'] == order and order[-1] == lead
                    for page in pages:
                        current=page.locator('.rt-seat.turn-current[data-current-speaker]')
                        await expect(current).to_have_attribute('data-current-speaker',order[0])
                        await expect(page.locator('.rt-seat-plaque.turn-current')).to_have_count(1)
                        await expect(page.locator('[data-speech-order],[data-turn-seat],[data-next-speaker]')).to_have_count(0)
                    if attempt == 0:
                        await screenshot(views[order[0]],screenshots,'v4-speaking-order')
                    for pid in order[:-1]:
                        assert state['discussion']['speakerId'] == pid
                        actor=views[pid]
                        await expect(actor.locator('.rt-seat.turn-current')).to_have_attribute('data-seat-id',pid)
                        await expect(actor.locator('[data-room-action="endVoiceTurn"]:visible')).to_have_count(1)
                        state = await perform(actor,'endVoiceTurn')
                    assert state['phase'] == 'finalTeam'
                if attempt == 0:
                    await screenshot(leader,screenshots,'v4-final-team')
                    for pid in [members[-1], positional[-1]]:
                        await perform(leader,'draft',locator=leader.locator(f'button[data-draft-seat="{pid}"]'))
                    members = members[:-1]+[positional[-1]]
                state = await perform(leader,'finalTeam')
                assert state['phase'] == 'vote' and set(state['team']) == set(members)
                if not attempt:
                    await persistent_team(pages,state,members,'final')
                    await screenshot(pages[0],screenshots,'v5-'+mode+'-final-ballot')
                decisions=[i<2 if not attempt else i!=attempt%5 for i in range(5)]
                ballots=['approve' if decision else 'reject' for decision in decisions]
                before = len(state['history'])
                partial = await perform(pages[0],ballots[0],'vote')
                assert len(partial['history']) == before and partial['phase']=='vote'
                assert not partial.get('reveal') and not partial.get('votes')
                await asyncio.gather(*(perform(page,b,'vote') for page,b in zip(pages[1:],ballots[1:])))
                state = await phase('voteReveal')
                vote = state['history'][-1]
                assert vote['approved'] == bool(attempt)
                assert set(vote['initialTeam'])==set(submitted) and set(vote['team'])==set(members)
                assert vote['votes']=={seat['playerId']:yes for seat,yes in zip(sessions,decisions)}
                for page in pages:
                    await expect(page.locator('dialog[open] [data-vote-seat]')).to_have_count(5)
                if not attempt:
                    await pages[0].wait_for_timeout(550)
                    await capture(pages[0], screenshots, 'v2-vote-reveal')
                    await control(pages[0],'close').click()
                    await expect(pages[1].locator('dialog[open] [data-vote-seat]')).to_have_count(5)
                    continue
                await phase('mission')
                for pid in members:
                    state = await perform(views[pid],'playFail' if attempt==1 and pid==saboteur else 'playSuccess','mission')
                assert state['phase'] == 'missionReveal'
                result = state['results'][-1]
                failed = int(attempt==1)
                assert result['success']==(not failed) and result['failCount']==failed and 'cards' not in result
                await expect(pages[0].locator('.rt-shell')).to_have_attribute('data-quest-result','failure' if failed else 'success')
                await expect(pages[0].locator('dialog[open] [data-vote-seat]')).to_have_count(0)
            state = await phase('assassinate')
            await expect(pages[0].locator('.rt-shell')).to_have_attribute('data-room-phase','assassinate')
            assert (await lamp(pages[0]))!=lobby_lamp
            regular=[page for i,page in enumerate(pages) if i!=1]
            await asyncio.gather(*(expect(page.locator('.rt-shell')).to_have_attribute('data-room-phase','assassinate') for page in regular))
            assert len(set(await asyncio.gather(*(lamp(page) for page in regular))))==1, 'Identical public phases must have identical lighting'
            await pages[0].evaluate('window.scrollTo({top:0,behavior:"instant"})')
            await screenshot(pages[0],screenshots,'v3-phase-lighting')
            for page in pages:
                showdown=page.locator('dialog[open][data-modal="showdown"]')
                if await showdown.is_visible():await control(page,'close').click()
            await check_records(pages[0],pages[1],state,screenshots)

            assassin = views[next(pid for pid, role in roles.items() if role == 'assassin')]
            target = next(pid for pid, role in roles.items() if role == 'merlin')
            await control(assassin,'viewShowdown').click()
            await assassin.locator('[data-room-input="target"]').select_option(target)
            await control(assassin, 'strike').click()
            state = await perform(assassin, 'doStrike', 'assassinate')
            assert state['winner'] == 'evil' and state['ending'] == 'merlinFound'
            assert state['revealed'] == roles
            await expect(pages[0].locator('dialog[open][data-modal="victory"]')).to_be_visible()
            await expect(pages[0].locator('.rt-shell')).to_have_attribute('data-winning-side','evil')
            await capture(pages[0], screenshots, 'final-reveal')
            state = await perform(pages[0], 'rematch')
            assert state['phase'] == 'lobby' and state['revealed'] is None
            # Returning all synthetic seats to the hall leaves the room eligible for expiry.
            for page in reversed(pages):
                await expect(control(page, 'ready')).to_be_visible()
                await open_room_tool(page, 'settings')
                await control(page, 'leave').click()
                await perform(page, 'doLeave', 'leave')
            print('PASS: V4 single-screen board and dock, independently scrolling desktop rail, mobile records drawer, correct public ballots and anonymous quest records, hall lighting; five browser profiles; desktop/mobile; invite/code; language; reload; private recognition; clockwise speech with seat changes; rejection/reproposal; five vote reveals; four anonymous Quest reveals (three successes and one sabotage); assassination; rematch.')
        finally:
            await browser.close()
    if performance_errors:raise ExceptionGroup('Scene measurement',performance_errors)


async def complete_suite(url,screenshots,executable,scope):
    from geometry_roles import run as full_table
    failures=[]
    async def free(url,photos,executable):await run(url,photos,executable,'free')
    suites={'all':(run,full_table,free),'five':(run,),'geometry':(full_table,),'free':(free,)}
    for suite in suites[scope]:
        try:
            await suite(url,screenshots,executable)
        except Exception as failure:
            failures.append(failure)
            print(f'Independent suite failed: {suite.__module__}.{suite.__name__}: {type(failure).__name__}: {failure}',flush=True)
    if failures:raise ExceptionGroup('Browser acceptance',failures)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', help='Full URL of a running test deployment, including the repository path.')
    parser.add_argument('--screenshots', type=Path)
    parser.add_argument('--chromium', help='Optional path to an installed Chromium executable.')
    parser.add_argument('--suite', choices=['all','five','geometry','free'], default='all')
    args = parser.parse_args()
    asyncio.run(complete_suite(args.url,args.screenshots,args.chromium,args.suite))
