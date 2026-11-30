"""Drive the actual local practice UI while network room access is blocked."""
import argparse
import asyncio
import re
import time
from urllib.parse import urlsplit

from playwright.async_api import async_playwright, expect
from table import control, set_language
from round_checks import open_room_tool

# This observes only what the real worker already posts to this seat. It never
# reads the saved engine state, other seats' hands, or the membership token.
OBSERVER = """() => {
  const Original=window.Worker;
  window.Worker=class extends Original {
    constructor(url,options){
      super(url,options);
      if(new URL(url,location.href).pathname.endsWith('/practice-worker.js')){
        this.addEventListener('message',e=>{
          const v=e.data?.response?.state;
          if(v){window.qaSeatView=v;window.qaStages??=new Set();qaStages.add(v.phase);}
        });
      }
    }
  };
}"""


async def setup(browser, url, lang, audio=False, probe=None, interactive=False):
    context = await browser.new_context(viewport={'width':1240,'height':850},locale='en-US')
    script='('+OBSERVER+')();'
    if probe:script+='('+probe+')();'
    await context.add_init_script(script)
    attempted=[]
    async def block(route):
        attempted.append(urlsplit(route.request.url).path.rsplit('/',1)[-1])
        await route.abort()
    await context.route(re.compile(r'/api/'),block)
    page=await context.new_page()
    page.set_default_timeout(30_000)
    await page.goto(url)
    await set_language(page,lang)
    await page.locator('#practice-room').click()
    await page.locator('#entry-form [name=name]').fill('Practice Knight')
    await page.locator('#entry-form button[type=submit]').click()
    await expect(page.locator('.rt-seat.occupied')).to_have_count(5)
    await expect(page.locator('.rt-seat .rt-bot-badge')).to_have_count(4)
    if not audio:
        help_panel=await open_room_tool(page,'help')
        await help_panel.locator('[data-room-action="rules"]').click()
        book=page.locator('#avalon-handbook[open]')
        await book.locator('[data-tab="roles"]').click()
        await expect(book.locator('[role="tabpanel"] [data-role="merlin"]')).to_be_visible()
        await book.locator('[data-close]').click()
        await expect(help_panel).to_be_visible()
        await help_panel.locator('[data-room-action="close"]').click()
    room_settings=await open_room_tool(page,'settings')
    await room_settings.locator('[data-settings-tab="ruleSettings"]').click()
    await page.locator('[data-room-input="revealSeconds"]').fill('2')
    await page.locator('[data-settings-tab="aiPlayers"]').click()
    await page.locator('[data-room-input="botSpeed"]').select_option('fast')
    await page.locator('[data-room-input="botSpeech"]').select_option('interactive' if interactive else 'tts' if audio else 'text')
    await control(page,'saveSettings').click()
    await expect(page.locator('dialog[open]')).to_have_count(0)
    if audio:
        await page.locator('[data-ai-audio="enable"]').click()
        await page.wait_for_function('window.qaSeatView?.private.playbackEnabled')
    await control(page,'ready').click()
    await control(page,'start').click()
    await expect(page.locator('dialog[open] .rt-character')).to_be_visible()
    if not audio:
        before=await page.evaluate('({id:qaSeatView.me,role:qaSeatView.private.role,known:qaSeatView.private.known})')
        await page.reload()
        await expect(page.locator('dialog[open] .rt-character')).to_be_visible()
        after=await page.evaluate('({id:qaSeatView.me,role:qaSeatView.private.role,known:qaSeatView.private.known})')
        assert before==after, 'Local save did not restore this seat and legal information'
    await control(page,'confirm').click()
    return context,page,attempted


async def step(page):
    """Take one legal human action via the rendered controls. Bots use their own scheduler."""
    state=await page.evaluate('window.qaSeatView')
    if not state:return None
    phase=state['phase'];me=state['me']
    if phase=='ended':return phase
    if await page.locator('dialog[open]').count():
        if await control(page,'doStrike').is_visible():await control(page,'doStrike').click()
        elif phase=='assassinate' and state['private']['role']=='assassin' and await control(page,'strike').is_visible():
            await page.locator('dialog[open] [data-room-input="target"]').select_option(state['private']['assassinTargets'][0])
            await control(page,'strike').click()
        return phase
    action=None
    if phase in ('initialTeam','finalTeam') and me==state['leaderId']:
        size=state['questSizes'][state['quest']-1]
        if len(state['team'])<size:
            candidate=next(p['id'] for p in state['players'] if p['id'] not in state['team'])
            button=page.locator(f'button[data-draft-seat="{candidate}"][aria-pressed="false"]')
            if await button.is_visible() and await button.is_enabled():await button.click()
        else: action=phase
    elif phase=='discussion' and state['discussion']['speakerId']==me:action='endVoiceTurn'
    elif phase in ('discussion','freeDiscussion') and not state['discussion']['speakerId'] and me==state['leaderId']:
        action='finishDiscussion'
    elif phase=='vote' and not state['private']['voted']:action='approve'
    elif phase=='mission' and me in state['team'] and not state['private']['submitted']:action='playSuccess'
    elif phase=='assassinate' and state['private']['role']=='assassin':
        await page.locator('[data-room-input="target"]').select_option(state['private']['assassinTargets'][0])
        action='strike'
    if action:
        button=control(page,action)
        if await button.is_visible() and await button.is_enabled():await button.click()
    return phase


async def run(url):
    async with async_playwright() as framework:
        browser=await framework.chromium.launch()
        try:
            _,page,attempted=await setup(browser,url,'zh')
            start=time.monotonic()
            while time.monotonic()-start<420:
                if await step(page)=='ended':break
                await asyncio.sleep(.3)
            await expect(page.locator('dialog[open][data-modal="victory"]')).to_be_visible()
            assert not attempted, 'Practice attempted a multiplayer API request'
            stages=await page.evaluate('[...qaStages]')
            assert set(['initialTeam','discussion','finalTeam','vote','voteReveal','ended']) <= set(stages)
            await control(page,'rematch').click()
            await expect(control(page,'ready')).to_be_visible()
            print(f'PASS local Worker + IndexedDB, full 1+4 game and rematch, zero room API requests; elapsed={time.monotonic()-start:.1f}s, stages={stages}',flush=True)
        finally:
            await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    asyncio.run(run(parser.parse_args().url))
