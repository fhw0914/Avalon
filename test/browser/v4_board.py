"""V4 seating consent, private role labels and the reachable playing surface."""
import asyncio
from playwright.async_api import expect
from round_checks import screenshot

DESKTOP_SIZES=((1366,768),(1440,900),(1920,1080))


async def visible_workspace(page):
    """Read layout before Playwright scrolls any element into view."""
    result=await page.evaluate("""() => {
      const failures=[], check=(label, el)=>{
        if(!el){failures.push(label+' missing');return;}
        const r=el.getBoundingClientRect();
        if(r.width<1||r.height<1||r.left< -1||r.top< -1||
           r.right>innerWidth+1||r.bottom>innerHeight+1)
          failures.push(label+' '+[r.left,r.top,r.right,r.bottom].map(Math.round).join(','));
      };
      check('round table',document.querySelector('.rt-round-board'));
      check('action and voice dock',document.querySelector('.v4-dock'));
      check('phase actions',document.querySelector('[data-phase-actions]'));
      check('voice controls',document.querySelector('.voice-panel'));
      if(innerWidth>=1100)check('records',document.querySelector('[data-records-panel]'));
      for(const el of document.querySelectorAll('[data-phase-actions] button,.voice-panel button')){
        if(el.offsetWidth&&el.offsetHeight)check(el.dataset.roomAction||el.dataset.voiceAction,el);
      }
      const root=document.scrollingElement;
      return {viewport:[innerWidth,innerHeight],page:[root.scrollWidth,root.scrollHeight],failures};
    }""")
    assert not result['failures'],result
    w,h=result['viewport']
    assert result['page'][0]<=w+1,result
    if w>=1100:assert result['page'][1]<=h+2,result
    return result


async def capture_sizes(page, directory):
    initial=page.viewport_size
    for width,height in DESKTOP_SIZES:
        await page.set_viewport_size({'width':width,'height':height})
        await page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
        await page.wait_for_timeout(180)
        result=await visible_workspace(page)
        print(f'PASS active tabletop and controls at {width}×{height}, document={result["page"]}',flush=True)
        await screenshot(page,directory,f'v4-screen-{width}x{height}')
    await page.set_viewport_size(initial)


async def own_label(page, state):
    labels=page.locator('[data-own-role]')
    own=page.locator(f'.rt-seat[data-seat-id="{state["me"]}"] [data-own-role]')
    await expect(labels).to_have_count(1)
    await expect(own).to_be_visible()
    await expect(own).to_have_attribute('data-own-role',state['private']['role'])
    await expect(own).to_have_attribute('data-room-action','showCard')
    assert await own.inner_text()


def seats(state):
    return {p['id']:p['seat'] for p in state['players']}


async def take_seat(client,number):
    from table import perform
    return await perform(client.page,'takeSeat',locator=client.page.locator(f'[data-lobby-seat="{number}"]'))


async def requests(group,directory):
    """Two genuine members negotiate. Uninvolved players see no private request."""
    from table import perform,control
    host,guest,watch=group[:3]
    before=seats(await host.state())
    target=before[guest.pid]
    async def create():
        await host.page.locator(f'[data-lobby-seat="{target}"]').click()
        await perform(host.page,'requestSeatSwap')
        await expect(guest.page.locator('[data-seat-request="swap"]:visible').first).to_be_visible()
        assert (await watch.state())['private']['seatRequest'] is None
        assert seats(await guest.state())==before
    await create()
    await screenshot(guest.page,directory,'v4-seat-request')
    await perform(guest.page,'declineSeatRequest','respondSeatRequest')
    await expect(guest.page.locator('[data-seat-request]')).to_have_count(0)
    assert seats(await guest.state())==before
    await create()
    await perform(host.page,'cancelSeatRequest')
    await expect(guest.page.locator('[data-seat-request]')).to_have_count(0)
    await create()
    after=await perform(guest.page,'acceptSeatRequest','respondSeatRequest')
    expected={**before,host.pid:target,guest.pid:before[host.pid]}
    assert seats(after)==expected
    for p in group:
        await expect(p.page.locator(f'.rt-seat[data-seat-id="{guest.pid}"]')).to_have_attribute('data-seat-number',str(expected[guest.pid]))
    await screenshot(host.page,directory,'v4-seat-assigned')
    await control(host.page,'shuffleSeats').click()
    await perform(host.page,'confirmShuffle','shuffleSeats')
    for p in group[1:-1]:
        await perform(p.page,'acceptSeatRequest','respondSeatRequest')
        assert seats(await host.state())==expected,'A human seat moved before unanimous consent'
    await perform(group[-1].page,'acceptSeatRequest','respondSeatRequest')
    new=await host.state()
    assert new['private']['seatRequest'] is None and set(seats(new).values())==set(expected.values())
    print('PASS private swap request, refusal, cancellation, acceptance, synchronized seats, unanimous shuffle.',flush=True)
