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
    tile=client.page.locator(f'[data-lobby-seat="{number}"]')
    if await tile.get_attribute('data-seat-occupant'):
        await tile.click()
        return await perform(client.page,'manageSwap','takeSeat')
    return await perform(client.page,'takeSeat',locator=tile)


async def same_seat_race(first, second):
    """Both real room clients select the same displayed empty seat at the same instant."""
    initial=await first.state()
    before=seats(initial)
    target=next(n for n in range(1,initial['settings']['capacity']+1) if n not in before.values())
    members=(first,second)
    actions=[]
    for client in members:
        await expect(client.page.locator(f'[data-lobby-seat="{target}"]')).to_have_attribute('data-seat-occupant','')
        def observe(response):
            if response.request.method=='POST' and response.url.endswith('/action'):
                if response.request.post_data_json['action']['type']=='takeSeat':actions.append(response)
        client.page.on('response',observe)
    now=await first.page.evaluate('Date.now()')
    async def click(p):
        return await p.page.evaluate("""([seat,at]) => new Promise(resolve=>{
          const el=document.querySelector('[data-lobby-seat="'+seat+'"]');
          setTimeout(()=>{el.click();resolve();},Math.max(0,at-Date.now()));
        })""",[target,now+600])
    await asyncio.gather(*(click(p) for p in members))
    deadline=asyncio.get_running_loop().time()+8
    while len(actions)<2 and asyncio.get_running_loop().time()<deadline:
        await asyncio.sleep(.05)
    assert sum(r.ok for r in actions)==1,[r.status for r in actions]
    after=seats(await first.state())
    assert target in after.values() and set(before)==set(after)
    assert len(set(after.values()))==len(after)
    assert sum(after[id]!=n for id,n in before.items())==1
    for client in members:
        # The losing tab either received SEAT_CHANGED or already saw the occupancy.
        # A dialog proposing a human swap must never move either seat by itself.
        modal=client.page.locator('dialog[open]:is([data-modal="askSeatSwap"],[data-modal="managePlayer"])')
        if await modal.is_visible():await modal.locator('[data-room-action="close"]').first.click()
    print('PASS two independent clients raced for one empty seat, one seat changed.',flush=True)


async def requests(group,directory):
    """Two genuine members negotiate. Uninvolved players see no private request."""
    from table import perform,control
    host,guest,watch=group[:3]
    before=seats(await host.state())
    target=before[guest.pid]
    async def create():
        await host.page.locator(f'[data-lobby-seat="{target}"]').click()
        await control(host.page,'manageSwap').click()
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
