"""Exercise every board capacity and the recommended ten-seat deck with isolated real players."""
import asyncio
from playwright.async_api import async_playwright, expect

from round_checks import board_geometry, private_card, screenshot
from table import control, perform, set_language
from v4_board import take_seat, requests, seats, own_label, same_seat_race
from voice_ai import setup_client, start_game, await_phase, release_test_room


async def run(url,directory=None,executable=None):
    async with async_playwright() as framework:
        browser=await framework.chromium.launch(executable_path=executable)
        try:
            host=await setup_client(browser,url,0)
            page=host.page
            layout_errors=[]
            initial=await host.state()
            empty=next(i for i in range(1,6) if i not in seats(initial).values())
            moved=await take_seat(host,empty)
            assert seats(moved)[host.pid]==empty
            await host.act('settings',settings={'botCount':1})
            bot=next(p for p in (await host.state())['players'] if p['isBot'])
            await expect(page.locator(f'[data-lobby-seat="{bot["seat"]}"]')).to_have_attribute('data-seat-occupant',bot['id'])
            moved=await take_seat(host,bot['seat'])
            assert seats(moved)[host.pid]==bot['seat'] and seats(moved)[bot['id']]==empty
            await screenshot(page,directory,'v4-free-seat')
            await control(page,'arrangeSeats').click()
            destinations=page.locator('[data-room-input="seatNumber"]')
            assert str(seats(moved)[host.pid]) not in await destinations.locator('option').evaluate_all('opts=>opts.map(o=>o.value)')
            new=next(i for i in range(1,6) if i not in seats(moved).values())
            await destinations.select_option(str(new))
            moved=await perform(page,'moveSeat')
            assert seats(moved)[bot['id']]==new
            await host.act('settings',settings={'botCount':0})
            for n in range(5,11):
                await host.act('settings',settings={'capacity':n,'botCount':n-1})
                await expect(page.locator('.rt-seat.occupied')).to_have_count(n)
                for width,height in [(1920,1080),(1440,900),(1366,768),(1100,900),(390,844),(320,700)]:
                    await page.set_viewport_size({'width':width,'height':height})
                    try:
                        await board_geometry(page,n)
                    except AssertionError as failure:
                        layout_errors.append(failure)
                        print(f'FAIL geometry n={n} requested={width}x{height}: {failure}',flush=True)
                        await screenshot(page,directory,f'diagnostic-layout-{n}-{width}')

                if n==10:
                    await page.set_viewport_size({'width':390,'height':844})
                    await screenshot(page,directory,'v4-ten-mobile',page.locator('.rt-table-panel'))
            await page.set_viewport_size({'width':1440,'height':1000})
            await host.act('settings',settings={'botCount':0,'preset':'recommended','revealSeconds':2})
            guest=await setup_client(browser,url,1,host.code)
            await same_seat_race(host,guest)
            others=await asyncio.gather(*(setup_client(browser,url,i,host.code) for i in range(2,10)))
            group=[host,guest,*others]
            await requests(group,directory)
            before=await host.state()
            order={p['id']:p['seat'] for p in before['players']}
            await start_game(group)
            projections=await asyncio.gather(*(p.state() for p in group))
            roles={v['me']:v['private']['role'] for v in projections}
            assert {'assassin','morgana','mordred','oberon','merlin','percival','loyal'}<=set(roles.values())
            chosen=next(p for p in group if p.index!=1 and roles[p.pid] in ('assassin','morgana','mordred'))
            await set_language_inside_card(chosen.page,'zh')
            for p,v in zip(group,projections):
                await private_card(p.page,v,roles)
                assert {pl['id']:pl['seat'] for pl in v['players']}==order
                if p==chosen:await screenshot(p.page,directory,'v4-private-card',p.page.locator('dialog[open]'))
            await asyncio.gather(*(perform(p.page,'confirm') for p in group))
            await expect(chosen.page.locator('.rt-shell')).to_have_attribute('data-room-phase','initialTeam')
            await expect(chosen.page.locator('[data-lobby-seat]')).to_have_count(0)
            for client,view in zip(group,projections):
                await own_label(client.page,view)
            own=await chosen.state()
            mapped=own['private']['knownRoles']
            banner=chosen.page.locator('[data-private-clues]')
            await expect(banner.locator('[data-known-role]')).to_have_count(len(mapped))
            for ally,r in mapped.items():
                chip=banner.locator(f'[data-clue-seat="{order[ally]}"]')
                await expect(chip.locator('[data-known-role]')).to_have_attribute('data-known-role',r)
            await chosen.page.set_viewport_size({'width':1440,'height':1000})
            await chosen.page.evaluate('scrollTo(0,0)')
            await screenshot(chosen.page,directory,'v4-private-board')
            ally=next(iter(mapped))
            await chosen.page.locator(f'[data-private-seat="{ally}"]').click()
            await expect(chosen.page.locator(f'dialog[open] [data-known-player="{ally}"] [data-known-role]')).to_have_attribute('data-known-role',mapped[ally])
            await control(chosen.page,'close').click()
            await chosen.page.reload()
            await expect(chosen.page.locator('[data-private-clues] [data-known-role]')).to_have_count(len(mapped))
            assert (await chosen.state())['private']['knownRoles']==mapped
            # Close this synthetic room through normal authenticated game actions.
            for i in range(5):
                v=await await_phase(host,'initialTeam')
                lead=next(p for p in group if p.pid==v['leaderId'])
                team=[p['id'] for p in v['players'][:v['questSizes'][v['quest']-1]]]
                v=await lead.act('initialTeam',v,quest=v['quest'],team=team)
                for pid in v['discussion']['order'][:-1]:
                    speaker=next(p for p in group if p.pid==pid)
                    assert v['discussion']['speakerId']==pid
                    v=await speaker.act('endVoiceTurn',v,epoch=v['voice']['epoch'])
                v=await lead.act('finalTeam',v,quest=v['quest'],team=team)
                await asyncio.gather(*(p.act('vote',v,approve=False) for p in group))
            await await_phase(host,'ended')
            await release_test_room(group)
            print('PASS ten authenticated special-role projections, shuffle, own private readback and refresh, five rejected attempts, cleanup.',flush=True)
            if layout_errors:raise ExceptionGroup('Responsive board measurements',layout_errors)
            print('PASS all 5–10 table layouts at 320, 390, 1100 and 1440 px, all names and numbers disjoint and clockwise; ten independent exact-role views, shuffle, refresh, marker, five rejected proposals and synthetic-room cleanup.',flush=True)
        finally:
            await browser.close()


async def set_language_inside_card(page,lang):
    await expect(page.locator('dialog[open][data-modal="role"]')).to_be_visible()
    if not (await page.locator('html').get_attribute('lang')).startswith(lang):
        await page.locator('dialog[open] [data-room-action="language"]').click()
    await page.wait_for_function('lang=>document.documentElement.lang.startsWith(lang)',arg=lang)
