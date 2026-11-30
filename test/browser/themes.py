"""Exercise local appearance preferences while five independent human seats discuss a real proposal."""
import argparse
import asyncio
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image, ImageChops, ImageStat
from playwright.async_api import async_playwright, expect

from round_checks import board_geometry, open_room_tool, screenshot
from table import control, enter, perform, set_language

THEMES = ("classic", "templar", "forest", "royal", "arena")
NAMES = ("亚瑟", "桂妮薇尔", "高文", "兰斯洛特", "贝狄威尔")


class Artwork:
    """Wait for the art the browser actually requested. Do not preload or force alternate variants."""
    def __init__(self, page):
        self.pending = set()
        self.failed = []
        self.seen = []
        self.idle = asyncio.Event()
        self.idle.set()
        page.on("request", self.started)
        page.on("requestfinished", self.finished)
        page.on("requestfailed", self.finished)
        page.on("response", self.response)

    def started(self, request):
        path = urlsplit(request.url).path
        if "/art/" in path:
            self.pending.add(request)
            self.seen.append(path)
            self.idle.clear()

    def finished(self, request):
        self.pending.discard(request)
        if not self.pending:
            self.idle.set()

    def response(self, response):
        if "/art/" in urlsplit(response.url).path and response.status >= 400:
            self.failed.append((urlsplit(response.url).path, response.status))

    async def settled(self, page):
        await page.evaluate("""async () => {
          await document.fonts.ready;
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          await Promise.all([...document.images].filter(i=>i.offsetWidth&&i.offsetHeight&&i.currentSrc)
            .map(i=>i.decode().catch(()=>{if(!i.naturalWidth)throw Error('Missing art: '+i.currentSrc)})));
        }""")
        await asyncio.wait_for(self.idle.wait(), timeout=20)
        assert not self.failed, self.failed


async def profile(browser, mobile=False, save_data=False):
    options = {"viewport": {"width": 390, "height": 844} if mobile else {"width": 1440, "height": 900},
               "locale": "en-AU" if mobile else "zh-CN", "reduced_motion": "no-preference"}
    if mobile:
        options.update(is_mobile=True, has_touch=True)
    ctx = await browser.new_context(**options)
    # Controlled capability hints keep automatic selection reproducible on shared CI runners.
    await ctx.add_init_script("""(() => {
      Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});
      Object.defineProperty(navigator,'deviceMemory',{get:()=>8});
      const connection = navigator.connection || new EventTarget();
      if(!navigator.connection)Object.defineProperty(navigator,'connection',{value:connection});
      Object.defineProperty(connection,'saveData',{get:()=>SAVE_DATA});
    })()""".replace("SAVE_DATA", "true" if save_data else "false"))
    return ctx


def panel(page):
    return page.locator("[data-appearance-panel]:visible")


async def room_appearance(page):
    dialog = await open_room_tool(page, "prefs")
    opener = dialog.locator("[data-open-theme-panel]")
    if not await panel(page).is_visible():
        await opener.click()
    await expect(panel(page)).to_be_visible()
    return panel(page)


async def close_prefs(page):
    await control(page, "close").click()
    await expect(page.locator('[data-room-dialog][open]')).to_have_count(0)


def setting(page, key):
    return panel(page).locator(f'[data-appearance-setting="{key}"]')


async def theme(page, name):
    await panel(page).locator(f'[data-theme-choice="{name}"]').click()
    await expect(page.locator("html")).to_have_attribute("data-theme", name)


async def choose(page, key, value):
    await setting(page, key).select_option(value)
    await expect(page.locator("html")).to_have_attribute(f"data-{key}", value)


async def same_game(page, endpoint, membership):
    response = await page.request.get(endpoint + "/" + membership["code"] + "/state",
                                      headers={"Authorization": "Bearer " + membership["token"]})
    assert response.ok, response.status
    state = (await response.json())["state"]
    return (state["code"], state["gameId"], state["phaseId"], state["me"], state["private"]["role"],
            state["leaderId"], tuple(state["team"]), tuple((p["id"], p["seat"]) for p in state["players"]))


async def make_game(browser, url, pages, contexts):
    seats = []
    for i, name in enumerate(NAMES):
        if i >= len(pages):
            ctx = await browser.new_context(viewport={"width": 1200, "height": 800})
            contexts.append(ctx)
            pages.append(await ctx.new_page())
        member, created = await enter(pages[i], url, name, seats[0]["code"] if seats else None)
        if not seats:
            endpoint = created
        seats.append(member)
    await expect(pages[0].locator(".rt-seat.occupied")).to_have_count(5)
    await asyncio.gather(*(perform(p, "ready") for p in pages))
    dealt = await perform(pages[0], "start")
    assert dealt["phase"] == "reveal"
    await asyncio.gather(*(perform(p, "confirm") for p in pages))
    leader = pages[[s["playerId"] for s in seats].index(dealt["leaderId"])]
    members = [s["playerId"] for s in seats[:2]]
    for member in members:
        await perform(leader, "draft", locator=leader.locator(f'button[data-draft-seat="{member}"]'))
    proposed = await perform(leader, "initialTeam")
    assert proposed["phase"] == "discussion" and proposed["initialTeam"] == members
    for p in pages[:2]:
        await expect(p.locator('[data-current-team][data-team-state="initial"]')).to_be_visible()
    return seats, endpoint


def fingerprint(data):
    return Image.open(BytesIO(data)).convert("RGB").resize((96, 96))


async def assert_game_legibility(page):
    await board_geometry(page, 5)
    await expect(page.locator('[data-current-team] [data-team-seat]')).to_have_count(2)
    await expect(page.locator(".rt-seat.in-team")).to_have_count(2)
    await expect(page.locator(".rt-seat.turn-current[data-current-speaker]")).to_be_visible()
    await expect(page.locator(".rt-seat.room-host")).to_be_visible()
    await expect(page.locator(".rt-plaque-crown")).to_be_visible()
    await expect(page.locator(".rt-seat .rt-seat-name")).to_have_count(5)
    await expect(page.locator("[data-current-phase]")).to_be_visible()


async def test_main(browser, url, directory):
    contexts = [await profile(browser), await profile(browser, mobile=True)]
    pages = []
    errors = []
    try:
        host, phone = [await ctx.new_page() for ctx in contexts]
        pages.extend([host, phone])
        for page in pages:
            page.on("pageerror", lambda exc: errors.append(str(exc)))
        host_art, phone_art = Artwork(host), Artwork(phone)
        await host.goto(url)
        await expect(host.locator("html")).to_have_attribute("data-theme", "classic")
        await expect(host.locator("#create-room")).to_be_visible()
        await host_art.settled(host)
        await screenshot(host, directory, "v8-home")
        await phone.goto(url)
        await set_language(phone, "en")
        await expect(phone.locator("html")).to_have_attribute("data-quality", "standard")
        seats, endpoint = await make_game(browser, url, pages, contexts)
        before = await same_game(host, endpoint, seats[0])
        before_phone = await same_game(phone, endpoint, seats[1])
        writes = []
        def observe(req):
            if urlsplit(req.url).path.startswith("/api/") and req.method not in ("GET", "HEAD", "OPTIONS"):
                writes.append((req.method, urlsplit(req.url).path))
        for p in pages[:2]:
            p.on("request", observe)
        seen = {}
        assets = set()
        for chosen in THEMES:
            await room_appearance(host)
            await theme(host, chosen)
            pair = await host.locator("html").evaluate("e=>[e.dataset.scene,e.dataset.surface]")
            assets.add(tuple(pair))
            await close_prefs(host)
            await host_art.settled(host)
            if pair[0] != "plain":
                assert any(path.endswith("/themes/" + pair[0] + ".webp") for path in host_art.seen), host_art.seen
            await assert_game_legibility(host)
            await screenshot(host, directory, "v8-board-" + chosen)
            seen[chosen] = fingerprint(await host.locator(".rt-round-board").screenshot(animations="disabled"))
            await expect(phone.locator("html")).to_have_attribute("data-theme", "classic")
        assert len(assets) == 5, assets
        for i, first in enumerate(THEMES):
            for second in THEMES[i+1:]:
                diff = ImageStat.Stat(ImageChops.difference(seen[first], seen[second])).mean
                assert sum(diff) > 5, f"Board pixels look indistinguishable: {first}/{second} ({diff})"

        await room_appearance(host)
        await theme(host, "forest")
        await panel(host).locator('[data-theme-choice="classic"]').scroll_into_view_if_needed()
        await host_art.settled(host)
        await screenshot(host, directory, "v8-appearance")
        await choose(host, "scene", "night")
        await choose(host, "surface", "stone")
        # Read resolved CSS on the live game, underneath the appearance dialog.
        table = host.locator(".rt-table-panel")
        speaker = host.locator(".rt-seat.turn-current")
        await choose(host, "light", "strong")
        bright = await table.evaluate("el=>getComputedStyle(el).backgroundImage")
        await choose(host, "light", "soft")
        dim = await table.evaluate("el=>getComputedStyle(el).backgroundImage")
        assert bright != dim and "linear-gradient" in dim, (bright, dim)
        await choose(host, "motion", "full")
        await expect(speaker).not_to_have_css("animation-name", "none")
        await choose(host, "motion", "subtle")
        await expect(speaker).to_have_css("animation-name", "none")
        ambient = "el=>Number(getComputedStyle(el).getPropertyValue('--v8-ambient'))"
        assert await table.evaluate(ambient) > 0
        await setting(host, "effects").uncheck()
        await expect(host.locator("html")).to_have_attribute("data-effects", "off")
        assert await table.evaluate(ambient) == 0
        await expect(host.locator(".rt-table-disc")).to_have_css("filter", "none")
        await setting(host, "effects").check()
        await setting(host, "surface").scroll_into_view_if_needed()
        await host_art.settled(host)
        await screenshot(host, directory, "v8-materials")
        await setting(host, "contrast").check()
        await expect(host.locator("html")).to_have_attribute("data-contrast", "high")
        await close_prefs(host)
        await host.reload()
        await expect(host.locator("[data-current-team]")).to_be_visible()
        for key, expected in [("theme", "forest"), ("scene", "night"), ("surface", "stone"),
                              ("light", "soft"), ("contrast", "high")]:
            await expect(host.locator("html")).to_have_attribute("data-" + key, expected)
        await room_appearance(phone)
        await theme(phone, "royal")
        await close_prefs(phone)
        await phone_art.settled(phone)
        await assert_game_legibility(phone)
        await expect(phone.locator("html")).to_have_attribute("lang", "en")
        assert any(path.endswith("/themes/palace-small.webp") for path in phone_art.seen), phone_art.seen
        assert not any(path.endswith("/themes/palace.webp") for path in phone_art.seen), phone_art.seen
        await screenshot(phone, directory, "v8-mobile")
        await expect(host.locator("html")).to_have_attribute("data-theme", "forest")

        await room_appearance(host)
        await choose(host, "quality", "low")
        await close_prefs(host)
        await host_art.settled(host)
        for key, expected in [("motion", "off"), ("effects", "off")]:
            await expect(host.locator("html")).to_have_attribute("data-" + key, expected)
        simplified = await host.evaluate("getComputedStyle(document.querySelector('.rt-table-panel')).getPropertyValue('--v8-scene-image')")
        assert "url(" not in simplified.lower(), simplified
        await assert_game_legibility(host)
        await screenshot(host, directory, "v8-low")
        await room_appearance(host)
        await panel(host).locator("[data-appearance-reset]").click()
        for key, expected in [("theme", "classic"), ("scene", "hall"), ("surface", "oak")]:
            await expect(host.locator("html")).to_have_attribute("data-" + key, expected)
        await close_prefs(host)
        assert await same_game(host, endpoint, seats[0]) == before
        assert await same_game(phone, endpoint, seats[1]) == before_phone
        assert not writes, writes
        assert not errors, errors
        print("PASS Chromium five presets visibly changed the same live board; five fixed seats, role, "
              "captain, proposal and turn survived overrides and reload. Independent 390px English guest, "
              "1440px Chinese host; no theme-triggered room POSTs; low-quality image suppressed.", flush=True)
    finally:
        await asyncio.gather(*(ctx.close() for ctx in contexts))


async def saver(browser, url):
    ctx = await profile(browser, save_data=True)
    try:
        page = await ctx.new_page()
        art = Artwork(page)
        await page.goto(url)
        await expect(page.locator("html")).to_have_attribute("data-quality", "low")
        await page.locator("[data-open-appearance]").click()
        await theme(page, "royal")
        await setting(page, "quality").select_option("high")
        await expect(page.locator("html")).to_have_attribute("data-quality", "low")
        await art.settled(page)
        wanted = [path for path in art.seen if "/art/themes/" in path and "-thumb" not in path]
        assert not wanted, f"Scene textures downloaded despite Save-Data: {wanted}"
        print("PASS simulated Save-Data caps explicit high and suppresses full theme images.", flush=True)
    finally:
        await ctx.close()


async def smoke(browser, engine, url):
    is_phone = engine == "webkit"
    ctx = await profile(browser, mobile=is_phone)
    try:
        page = await ctx.new_page()
        art = Artwork(page)
        await page.goto(url)
        await page.locator("[data-open-appearance]").click()
        await theme(page, "templar")
        await page.reload()
        await expect(page.locator("html")).to_have_attribute("data-theme", "templar")
        member, _ = await enter(page, url, "Court Herald")
        await expect(page.locator(".rt-code")).to_contain_text(member["code"])
        await room_appearance(page)
        await theme(page, "forest")
        await close_prefs(page)
        await art.settled(page)
        await board_geometry(page, 5)
        await expect(page.locator("html")).to_have_attribute("data-scene", "forest")
        print(f"PASS {engine} {'390px touch' if is_phone else '1440px desktop'}: local preference "
              "survived reload and applied to a real room without overflowing the board.", flush=True)
    finally:
        await ctx.close()


async def main(url, directory, engine):
    assert urlsplit(url).hostname in {"127.0.0.1", "localhost", "::1"}
    expect.set_options(timeout=15_000)
    async with async_playwright() as pw:
        browser = await getattr(pw, engine).launch()
        try:
            if engine == "chromium":
                await test_main(browser, url, directory)
                await saver(browser, url)
            else:
                await smoke(browser, engine, url)
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--screenshots", type=Path)
    parser.add_argument("--engine", choices=["chromium", "firefox", "webkit"], required=True)
    args = parser.parse_args()
    asyncio.run(main(args.url, args.screenshots, args.engine))
