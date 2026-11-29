"""Exercise every board capacity and the recommended ten-seat deck with isolated real players."""
import asyncio
from playwright.async_api import async_playwright, expect

from round_checks import board_geometry, private_card, screenshot
from table import control, perform, set_language
from voice_ai import setup_client, start_game, await_phase, release_test_room


async def run(url,directory=None,executable=None):
    async with async_playwright() as framework:
        browser=await framework.chromium.launch(executable_path=executable)
        try:
            host=await setup_client(browser,url,0)
            page=host.page
            layout_errors=[]
            for n in range(5,11):
                await host.act('settings',settings={'capacity':n,'botCount':n-1})
                await expect(page.locator('.rt-seat.occupied')).to_have_count(n)
                for width,height in [(1440,1000),(1100,900),(390,844),(320,700)]:
                    await page.set_viewport_size({'width':width,'height':height})
                    try:
                        await board_geometry(page,n)
                    except AssertionError as failure:
                        layout_errors.append(failure)
                        print(f'FAIL geometry n={n} requested={width}x{height}: {failure}',flush=True)
                        await screenshot(page,directory,f'diagnostic-layout-{n}-{width}')

                if n==10:
                    await page.set_viewport_size({'width':390,'height':844})
                    await screenshot(page,directory,'v3-ten-mobile',page.locator('.rt-table-panel'))
            await page.set_viewport_size({'width':1440,'height':1000})
            await host.act('settings',settings={'botCount':0,'preset':'recommended','voiceMode':'free','revealSeconds':2})
            others=await asyncio.gather(*(setup_client(browser,url,i,host.code) for i in range(1,10)))
            group=[host,*others]
            await perform(page,'shuffleSeats')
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
                if p==chosen:await screenshot(p.page,directory,'v3-private-card',p.page.locator('dialog[open]'))
            await asyncio.gather(*(perform(p.page,'confirm') for p in group))
            await expect(chosen.page.locator('.rt-shell')).to_have_attribute('data-room-phase','initialTeam')
            own=await chosen.state()
            mapped=own['private']['knownRoles']
            banner=chosen.page.locator('[data-private-clues]')
            await expect(banner.locator('[data-known-role]')).to_have_count(len(mapped))
            for ally,r in mapped.items():
                chip=banner.locator(f'[data-clue-seat="{order[ally]}"]')
                await expect(chip.locator('[data-known-role]')).to_have_attribute('data-known-role',r)
            await chosen.page.set_viewport_size({'width':1440,'height':1000})
            await chosen.page.evaluate('scrollTo(0,0)')
            await screenshot(chosen.page,directory,'v3-private-board')
            ally=next(iter(mapped))
            await chosen.page.locator(f'[data-private-seat="{ally}"]').click()
            await expect(chosen.page.locator(f'dialog[open] [data-known-player="{ally}"] [data-known-role]')).to_have_attribute('data-known-role',mapped[ally])
            await control(chosen.page,'close').click()
            await chosen.page.reload()
            await expect(chosen.page.locator('[data-private-clues] [data-known-role]')).to_have_count(len(mapped))
            assert (await chosen.state())['private']['knownRoles']==mapped
            # Close this synthetic room through normal authenticated game actions.
            # Free-discussion mode lets a real leader release the floor immediately.
            for i in range(5):
                v=await await_phase(host,'initialTeam')
                lead=next(p for p in group if p.pid==v['leaderId'])
                team=[p['id'] for p in v['players'][:v['questSizes'][v['quest']-1]]]
                v=await lead.act('initialTeam',v,quest=v['quest'],team=team)
                v=await lead.act('finishDiscussion',v)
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
