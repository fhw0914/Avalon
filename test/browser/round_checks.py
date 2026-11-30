"""Public board, authenticated identity and records assertions shared by real-browser suites."""
import asyncio
import base64
import re
import time
from urllib.parse import urlsplit

from playwright.async_api import expect

EVIL={'assassin','morgana','mordred','minion','oberon'}


async def open_room_tool(page, name):
    toolbar = page.locator('[data-shell-tools]')
    await expect(toolbar).to_be_visible()
    more = toolbar.locator('[data-room-action="moreTools"]')
    if await more.is_visible():
        await more.click()
        launcher = page.locator('dialog[open][data-modal="moreTools"]')
    else:
        launcher = toolbar
    await launcher.locator(f'[data-room-action="{name}"]').click()
    dialog = page.locator(f'dialog[open][data-modal="{name}"]')
    await expect(dialog).to_be_visible()
    return dialog


async def records_tab(page,tab):
    opener=page.locator('[data-records-open]')
    control=page.locator(f'[data-records-tab="{tab}"]')
    if not await control.is_visible():
        if await opener.is_visible():
            await opener.click()
        else:
            await page.locator('[data-records-collapse]:visible').click()
    await control.click()
    return page.locator('[data-records-panel]')


async def close_drawer(page):
    close=page.locator('[data-records-panel] [data-records-close]:visible')
    if await close.count():await close.click()


async def private_card(page,state,roles):
    people=state['players']
    me=state['me'];role=roles[me]
    visible=EVIL-{'mordred'} if role=='merlin' else {'merlin','morgana'} if role=='percival' else EVIL-{'oberon'} if role in EVIL-{'oberon'} else set()
    known={pid for pid,r in roles.items() if pid!=me and r in visible}
    exact={pid:roles[pid] for pid in known} if role in EVIL-{'oberon'} else {}
    assert state['private']['role']==role and set(state['private']['known'])==known
    assert state['private']['knownRoles']==exact
    assert state['revealed'] is None
    assert all(not {'role','faction','known','knownRoles','token'}.intersection(p) for p in people)
    modal=page.locator('dialog[open][data-modal="role"]')
    await expect(modal).to_be_visible()
    rows=modal.locator('[data-known-seat]')
    await expect(rows).to_have_count(len(known))
    assert await rows.evaluate_all('els=>els.map(e=>Number(e.dataset.knownSeat))')==[p['seat'] for p in people if p['id'] in known]
    labels=modal.locator('[data-known-role]')
    await expect(labels).to_have_count(len(exact))
    for pid,other in exact.items():
        ally=next(p for p in people if p['id']==pid)
        row=modal.locator(f'[data-known-seat="{ally["seat"]}"]')
        await expect(row).to_contain_text(ally['name'])
        label=row.locator('[data-known-role]')
        await expect(label).to_have_attribute('data-known-role',other)
        await expect(label).to_be_visible()
    if role=='percival' and len(known)==2:
        equal=await rows.evaluate_all("""rows=>rows.every(e=>e.className===rows[0].className &&
          e.querySelector('small')?.textContent===rows[0].querySelector('small')?.textContent &&
          getComputedStyle(e).color===getComputedStyle(rows[0]).color)""")
        assert equal,'Percival candidates differ in presentation'
    return exact


async def board_geometry(page,capacity):
    board=page.locator('.rt-round-board')
    await expect(board.locator('[data-plaque-seat]')).to_have_count(capacity)
    await expect(board.locator('.rt-seat[data-seat-number]')).to_have_count(capacity)
    result=await board.evaluate("""(board,capacity)=>{
      const error=[],box=e=>e.getBoundingClientRect(),cx=r=>(r.left+r.right)/2,cy=r=>(r.top+r.bottom)/2;
      const surface=box(board),objects=[],angles=[];
      for(let n=1;n<=capacity;n++){
        const number=board.querySelector('[data-plaque-seat="'+n+'"]');
        const name=board.querySelector('.rt-seat[data-seat-number="'+n+'"]');
        const a=box(number),b=box(name);
        const x=cx(a)-cx(surface),y=cy(a)-cy(surface);
        const u=cx(b)-cx(surface),v=cy(b)-cy(surface);
        if(number.textContent.trim()!==String(n) || name.contains(number)) error.push('label '+n);
        if(a.width<=0||b.width<=0||a.height<=0||b.height<=0)error.push('hidden '+n);
        if(Math.hypot(x,y)+2>=Math.hypot(u,v))error.push('radius '+n);
        const angle=Math.atan2(y,x),theta=Math.atan2(v,u);
        if(Math.cos(angle-theta)<.87)error.push('misaligned '+n);
        if(name.querySelector('.rt-avatar,.rt-seat-number,.rt-human-badge,.rt-seat-mic,.rt-online,[data-seat-mic]'))error.push('old badges '+n);
        for(const [k,r] of [['number',a],['name',b]]){
          if(r.left<surface.left-2||r.right>surface.right+2||r.top<surface.top-2||r.bottom>surface.bottom+2)error.push('outside '+k+n);
          objects.push([k+n,r]);
        }
        angles.push(angle);
      }
      for(let i=0;i<angles.length;i++){
        const delta=(angles[(i+1)%capacity]-angles[i]+2*Math.PI)%(2*Math.PI);
        if(delta<.06||delta>Math.PI)error.push('clockwise '+(i+1));
      }
      for(let i=0;i<objects.length;i++)for(let j=i+1;j<objects.length;j++){
        const [n,a]=objects[i],[m,b]=objects[j];
        if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
           Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)error.push(n+' intersects '+m);
      }
      const scrollWidth=document.documentElement.scrollWidth;
      const offenders=[...document.body.querySelectorAll('*')].map(e=>{
        const r=e.getBoundingClientRect();
        if(r.width<1 || r.right<=innerWidth+1 || r.left>=scrollWidth)return null;
        return {tag:e.tagName,cls:String(e.className).slice(0,90),x:Math.round(r.left),right:Math.round(r.right),w:Math.round(r.width)};
      }).filter(Boolean).sort((a,b)=>b.right-a.right).slice(0,14);
      return {error,width:innerWidth,scrollWidth,overflow:scrollWidth-innerWidth,offenders};
    }""",capacity)
    assert not result['error'],f'{capacity} seats at {result["width"]}px: {result["error"]}'
    assert result['overflow']<=1, f'{capacity} seats: {result}'


async def screenshot(page,directory,name,locator=None):
    if directory:
        directory.mkdir(parents=True,exist_ok=True)
        if locator:await locator.screenshot(path=directory/(name+'.png'),animations='disabled')
        else:await page.screenshot(path=directory/(name+'.png'),animations='disabled')


async def check_records(page,mobile,state,directory):
    panel=await records_tab(page,'overview')
    table=page.locator('.rt-table-panel')
    await table.scroll_into_view_if_needed()
    rect=await table.bounding_box();rail=await panel.bounding_box()
    ratio=rail['width']/(rail['width']+rect['width'])
    assert rect['x']+rect['width']<=rail['x']+2 and .27<=ratio<=.39, 'Desktop table and sidebar must be side by side at default width'
    assert max(rect['y'],rail['y'])<min(rect['y']+rect['height'],rail['y']+rail['height'],page.viewport_size['height'])
    await expect(panel.locator('[data-overview-index]')).to_have_count(len(state['history']))
    await screenshot(page,directory,'v3-history-overview',panel)
    await panel.locator('[data-overview-index="0"] [data-ledger-link]').click()
    await expect(panel.locator('[data-attempt-index="0"] [data-record-vote]')).to_have_count(len(state['players']))
    by_id={p['id']:p for p in state['players']}
    for i,h in enumerate(state['history']):
        await records_tab(page,'overview')
        await panel.locator(f'[data-overview-index="{i}"] [data-ledger-link]').click()
        row=panel.locator(f'[data-attempt-index="{i}"]')
        votes=row.locator('[data-record-seat][data-record-vote]')
        await expect(votes).to_have_count(len(by_id))
        actual=await votes.evaluate_all('els=>Object.fromEntries(els.map(e=>[e.dataset.recordSeat,e.dataset.recordVote]))')
        assert actual=={str(by_id[k]['seat']):('yes' if v else 'no') for k,v in h['votes'].items()}
        for key,value in [('yes',sum(h['votes'].values())),('no',len(by_id)-sum(h['votes'].values()))]:
            await expect(row.locator(f'[data-record-field="{key}"]')).to_contain_text(str(value))
        for key,ids in [('initial',h['initialTeam']),('final',h['team'])]:
            field=row.locator(f'[data-record-field="{key}"]')
            for pid in ids:await expect(field).to_contain_text(str(by_id[pid]['seat']))
        await expect(row.locator('[data-record-field="leader"]')).to_contain_text(by_id[h['leaderId']]['name'])
        initial=set(h['initialTeam']);final=set(h['team'])
        if initial!=final:
            for key,ids in [('added',final-initial),('removed',initial-final)]:
                field=row.locator(f'[data-record-field="{key}"]')
                for pid in ids:await expect(field).to_contain_text(str(by_id[pid]['seat']))
        else:
            await expect(row.locator('[data-record-field="changes"]')).to_be_visible()
        if h['approved']:
            result=next(r for r in state['results'] if r['quest']==h['quest'])
            for key in ('successCount','failCount'):
                await expect(row.locator(f'[data-record-field="{key}"]')).to_contain_text(str(result[key]))
            settled=state['results'][:state['results'].index(result)+1]
            wins=sum(r['success'] for r in settled)
            score=await row.locator('[data-record-field="score"]').inner_text()
            assert list(map(int,re.findall(r'\d+',score)))==[wins,len(settled)-wins]
            assert 'cards' not in result and 'submittedBy' not in result
    await screenshot(page,directory,'v3-history-detail',panel)
    scrolling=panel.locator('[data-records-scroll]')
    scroll=await scrolling.evaluate("""el=>{
      const top=window.scrollY;
      const overflow=getComputedStyle(el).overflowY;
      el.scrollTo({top:el.scrollHeight,behavior:'instant'});
      const bottom=el.scrollTop;
      el.scrollTo({top:0,behavior:'instant'});
      const rect=e=>{const r=e?.getBoundingClientRect();return r?[Math.round(r.top),Math.round(r.bottom)]:null};
      return {overflow,top,after:window.scrollY,bottom,content:el.scrollHeight,visible:el.clientHeight,
        open:el.querySelectorAll('details[open]').length,viewport:innerHeight,
        body:rect(el),rail:rect(el.closest('[data-records-panel]')),aside:rect(el.closest('aside')),table:rect(document.querySelector('.rt-table-panel'))};
    }""")
    assert scroll['overflow'] in ('scroll','auto') and scroll['bottom']>0 and scroll['after']==scroll['top'],scroll
    assert scroll['rail'][1]<=scroll['viewport']+2,scroll
    expanded=await panel.locator('[data-attempt-index][open]').evaluate_all('els=>els.map(e=>e.dataset.attemptIndex)')
    for index in expanded:
        await panel.locator(f'[data-attempt-index="{index}"] summary').click()
    await expect(panel.locator('[data-attempt-index][open]')).to_have_count(0)
    await records_tab(page,'overview')
    await records_tab(page,'proposals')
    await expect(panel.locator('[data-attempt-index][open]')).to_have_count(0)
    handle=page.locator('[data-records-resize]')
    await expect(handle).to_be_visible()
    initial=(await panel.bounding_box())['width']
    await handle.focus()
    await handle.press('ArrowLeft')
    await page.wait_for_function('w=>Math.abs(document.querySelector("[data-records-panel]").getBoundingClientRect().width-w)>1',arg=initial)
    toggle=page.locator('[data-records-collapse]:visible')
    await toggle.click();await expect(handle).to_be_hidden()
    await toggle.click();await expect(handle).to_be_visible()
    await mobile.locator('[data-records-open]').click()
    await expect(mobile.locator('[data-records-panel] [data-records-close]')).to_be_visible()
    await mobile.locator('[data-records-tab="overview"]').click()
    await expect(mobile.locator('[data-overview-index]')).to_have_count(len(state['history']))
    await screenshot(mobile,directory,'v3-history-mobile')
    await close_drawer(mobile)
    await expect(mobile.locator('[data-records-panel] [data-records-close]')).to_be_hidden()

async def scene_performance(original,phone):
    """Cold room reload, real image bytes and synthetic CPU slowdown on Chromium."""
    context=await original.context.browser.new_context(
        storage_state=await original.context.storage_state(),viewport=original.viewport_size,
        is_mobile=phone,has_touch=phone,reduced_motion='reduce' if phone else 'no-preference')
    # Exercise the automatic wide/narrow resolution choice independently of
    # CPU counts assigned by a particular CI runner. Native reduced-motion and
    # viewport media queries and real image transfers are left intact.
    await context.add_init_script("""(() => {
      Object.defineProperty(navigator, 'hardwareConcurrency', {get:()=>8});
      Object.defineProperty(navigator, 'deviceMemory', {get:()=>8});
    })()""")
    page=await context.new_page()
    cdp=await context.new_cdp_session(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled',{'cacheDisabled':True})
    await cdp.send('Emulation.setCPUThrottlingRate',{'rate':4 if phone else 1})
    responses={}
    def requested(event):
        path=urlsplit(event['request']['url']).path
        if '/art/' not in path:
            return
        relative=path.split('/art/',1)[1]
        if relative.startswith('themes/') or re.fullmatch(r'(hero|hall|table)(-small)?\.webp',relative):
            responses[event['requestId']]={'name':relative,'status':None,'bytes':0}
    def response(event):
        item=responses.get(event['requestId'])
        if item is not None:
            headers={k.lower():v for k,v in event['response']['headers'].items()}
            length=headers.get('content-length','')
            item.update(status=event['response']['status'],bytes=int(length) if str(length).isdigit() else 0)
    def finished(event):
        if event['requestId'] in responses:responses[event['requestId']]['wire']=event['encodedDataLength']
    cdp.on('Network.requestWillBeSent',requested)
    cdp.on('Network.responseReceived',response)
    cdp.on('Network.loadingFinished',finished)
    try:
        await page.goto(original.url)
        await page.bring_to_front()
        board=page.locator('.rt-round-board')
        await expect(board).to_be_visible()
        await board.scroll_into_view_if_needed()
        stop=time.monotonic()+12
        while sum('wire' in v for v in responses.values())<2 and time.monotonic()<stop:
            await asyncio.sleep(.15)
        data=await page.evaluate(r"""() => {
          const root=document.documentElement, board=document.querySelector('.rt-table-disc');
          return {quality:root.dataset.quality,theme:root.dataset.theme,motion:root.dataset.motion,
            cssHall:getComputedStyle(document.querySelector('.rt-table-panel')).backgroundImage,
            cssTable:getComputedStyle(board).backgroundImage,tableWidth:board.getBoundingClientRect().width,
            firstContentfulPaint:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime||0),
            readyMs:Math.round(performance.now()),
            reduced:matchMedia('(prefers-reduced-motion:reduce)').matches};
        }""")
        for request_id,item in responses.items():
            if not item['bytes'] and 'wire' in item:
                body=await cdp.send('Network.getResponseBody',{'requestId':request_id})
                item['bytes']=len(base64.b64decode(body['body'])) if body['base64Encoded'] else len(body['body'].encode())
        data['network']=list(responses.values())
        suffix='-small.webp' if phone else '.webp'
        hall='themes/hall'+suffix
        grain='table'+suffix
        assert data['theme']=='classic' and data['quality']==('standard' if phone else 'high'),data
        assert '/art/'+hall in data['cssHall'] and '/art/'+grain in data['cssTable'],data
        assert {e['name'] for e in data['network']}=={hall,grain},data
        assert len(data['network'])==2 and all(e['status']==200 and e['bytes']>0 and e.get('wire',0)>0 for e in data['network']),data
        if phone:
            assert data['reduced'] and data['motion']=='off'
            assert await page.locator('.rt-shell').evaluate("e=>getComputedStyle(e,'::before').animationName==='none'")
        else:
            await open_room_tool(page, 'prefs')
            motion=page.locator('dialog[open] [data-room-input="motion"]')
            await motion.uncheck()
            assert await page.locator('.rt-shell').evaluate("e=>e.classList.contains('rt-no-motion')&&getComputedStyle(e,'::before').animationName==='none'")
            await motion.check()
            await page.locator('dialog[open] [data-room-action="close"]').first.click()
        print(f'CSS scene actual cold response, viewport {page.viewport_size}, CPU {4 if phone else 1}x: {data}',flush=True)
    finally:
        await cdp.send('Emulation.setCPUThrottlingRate',{'rate':1})
        await cdp.send('Network.setCacheDisabled',{'cacheDisabled':False})
        await cdp.detach()
        await context.close()


async def lamp(page):
    return await page.locator('.v4-top').evaluate("e=>getComputedStyle(e).boxShadow")
