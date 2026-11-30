"""V7 room tools in real Chromium, with two synthetic members on disposable localhost."""
import argparse
import asyncio
import re
from pathlib import Path
from urllib.parse import urlsplit

from playwright.async_api import async_playwright, expect

from round_checks import open_room_tool, screenshot
from table import control, enter, perform, set_language


def modal(page, name):
    return page.locator(f'dialog[open][data-modal="{name}"]')


async def close_dialog(page):
    await control(page, "close").click()
    await expect(page.locator("[data-room-dialog][open]")).to_have_count(0)


async def fits(page, target):
    result = await target.evaluate("""el => {
      const r = el.getBoundingClientRect();
      const body = el.querySelector('.rt-dialog-body');
      return {x:r.x, y:r.y, right:r.right, bottom:r.bottom,
        width:innerWidth, height:innerHeight, pageWidth:document.documentElement.scrollWidth,
        overflow:body ? body.scrollWidth - body.clientWidth : 0};
    }""")
    assert result["x"] >= -1 and result["right"] <= result["width"] + 1, result
    assert result["y"] >= -1 and result["bottom"] <= result["height"] + 1, result
    assert result["pageWidth"] <= result["width"] + 1 and result["overflow"] <= 2, result


async def toolbar_layout(page, mobile, lang):
    nav = page.locator("[data-shell-tools]")
    await expect(nav).to_be_visible()
    actions = nav.locator("button:visible")
    expected = {"moreTools"} if mobile else {"settings", "prefs", "help"}
    await expect(actions).to_have_count(len(expected))
    data = await actions.evaluate_all("""buttons => buttons.map(button => {
      const r = button.getBoundingClientRect();
      return {action:button.dataset.roomAction,title:button.title,
        label:button.getAttribute('aria-label') || button.textContent.trim(),
        left:r.left,right:r.right,top:r.top,bottom:r.bottom};
    })""")
    assert {i["action"] for i in data} == expected, data
    assert all(i["title"] and i["label"] for i in data), data
    names = {
        "zh": {"settings": "房间设置", "prefs": "个人与音频", "help": "帮助与规则", "moreTools": "更多"},
        "en": {"settings": "Room settings", "prefs": "Personal & audio", "help": "Help & rules", "moreTools": "More"},
    }
    for item in data:
        assert item["label"] == item["title"] == names[lang][item["action"]], item
    for first, second in zip(data, data[1:]):
        assert first["right"] <= second["left"] + 1, data
    await fits(page, nav)


async def preferences(page, lang, directory):
    dialog = await open_room_tool(page, "prefs")
    await expect(dialog.locator("[data-personal-language]")).to_have_value(lang)
    await expect(dialog.locator("[data-personal-group=voice]")).to_be_visible()
    await expect(dialog.locator("[data-personal-voice=settings]")).to_be_visible()
    await expect(dialog.locator("[data-personal-mic-device]")).to_be_visible()
    await expect(dialog.locator("[data-personal-speaker-device]:visible,[data-personal-system-output]:visible").first).to_be_visible()
    volume = dialog.locator("[data-personal-volume]")
    old_volume = int(await volume.input_value())
    step = "ArrowLeft" if old_volume else "ArrowRight"
    await volume.press(step)
    await expect(volume).to_have_value(str(old_volume - 1 if old_volume else 1))
    motion = dialog.locator("[data-room-input=motion]")
    before = await motion.is_checked()
    await motion.click()
    await close_dialog(page)
    dialog = await open_room_tool(page, "prefs")
    await expect(motion).to_be_checked(checked=not before)
    await expect(volume).to_have_value(str(old_volume - 1 if old_volume else 1))
    await volume.press("ArrowRight" if old_volume else "ArrowLeft")
    await expect(volume).to_have_value(str(old_volume))
    await motion.click()
    # Changing visual preferences in the same dialog must leave the audio
    # controls and explicit microphone consent alone.
    gallery = dialog.locator('[data-personal-group=appearance]')
    await gallery.locator('summary').click()
    await gallery.locator('[data-theme-choice=forest]').click()
    await expect(page.locator('html')).to_have_attribute('data-theme','forest')
    await expect(volume).to_have_value(str(old_volume))
    assert await page.evaluate("window.qaMicRequests") == 0
    await gallery.locator('[data-theme-choice=classic]').click()
    await expect(page.locator('html')).to_have_attribute('data-theme','classic')
    await gallery.locator('summary').click()
    # The language control must update the same open dialog and retain focusable controls.
    other = "en" if lang == "zh" else "zh"
    await dialog.locator("[data-personal-language]").select_option(other)
    await expect(page.locator("html")).to_have_attribute("lang", re.compile("^" + other))
    await dialog.locator("[data-personal-language]").select_option(lang)
    await expect(page.locator("html")).to_have_attribute("lang", re.compile("^" + lang))
    assert await page.evaluate("window.qaMicRequests") == 0
    await fits(page, dialog)
    await screenshot(page, directory, "v7-personal-audio-" + lang)
    fullscreen = dialog.locator("[data-room-action=fullscreen]")
    if await page.evaluate("document.fullscreenEnabled"):
        await fullscreen.click()
        await page.wait_for_function("!!document.fullscreenElement")
        await fullscreen.click()
        await page.wait_for_function("!document.fullscreenElement")
    await close_dialog(page)


async def room_settings(host, guest, room, lang, directory):
    host_name = next(p["name"] for p in room["state"]["players"] if p["id"] == room["playerId"])
    dialog = await open_room_tool(host, "settings")
    await expect(dialog.locator(".v7-room-facts")).to_contain_text(host_name)
    await expect(dialog.locator("[data-room-action=invite]")).to_be_enabled()
    await expect(dialog.locator("[data-room-action=roster]")).to_be_enabled()
    await expect(dialog.locator("[data-settings-tab=management]")).to_be_visible()
    await dialog.locator("[data-settings-tab=ruleSettings]").click()
    await expect(dialog.locator("[data-room-input=capacity]")).to_be_enabled()
    await fits(host, dialog)
    await screenshot(host, directory, "v7-room-settings-" + lang)
    await dialog.locator("[data-settings-tab=voiceRoom]").click()
    await dialog.locator("[data-room-input=voiceMode]").select_option("free")
    saved = await perform(host, "saveSettings", "settings")
    assert saved["settings"]["voiceMode"] == "free"
    await expect(guest.locator('[data-discussion-mode="free"]')).to_be_visible()

    info = await open_room_tool(guest, "settings")
    await expect(info.locator(".v7-room-facts")).to_contain_text(host_name)
    await expect(info.locator("[data-settings-tab=management]")).to_have_count(0)
    await expect(info.locator("[data-room-action=saveSettings]:enabled")).to_have_count(0)
    await expect(info.locator("[data-room-action=leave]")).to_be_enabled()
    await info.locator("[data-room-action=roster]").click()
    await expect(modal(guest, "roster")).to_be_visible()
    await control(guest, "backMenu").click()
    await expect(info).to_be_visible()
    await close_dialog(guest)


async def help_panel(host, guest, lang, directory):
    dialog = await open_room_tool(host, "help")
    await expect(dialog.locator('[data-help-phase="lobby"]')).to_be_visible()
    await expect(dialog.locator("[data-help-section=roles] summary")).to_be_visible()
    await fits(host, dialog)
    await screenshot(host, directory, "v7-rules-help-" + lang)
    await dialog.locator("[data-help-section=roles] summary").click()
    await expect(dialog.locator("[data-help-section=roles]")).to_have_attribute("open", "")
    await control(host, "rules").click()
    handbook = host.locator("#avalon-handbook[open]")
    await expect(handbook).to_be_visible()
    await handbook.locator("[data-close]").first.click()
    await expect(handbook).to_have_count(0)
    if await dialog.is_visible():
        await close_dialog(host)

    await guest.locator("[data-shell-tools] [data-room-action=moreTools]").click()
    drawer = modal(guest, "moreTools")
    await expect(drawer).to_be_visible()
    for key in ["settings", "prefs", "help"]:
        await expect(drawer.locator(f'[data-room-action="{key}"]')).to_be_enabled()
    await fits(guest, drawer)
    await screenshot(guest, directory, "v7-mobile-menu-" + lang)
    await drawer.locator("[data-room-action=help]").click()
    await expect(modal(guest, "help")).to_be_visible()
    await control(guest, "backMenu").click()
    await expect(drawer).to_be_visible()
    await close_dialog(guest)


async def exercise(browser, url, lang, directory):
    desktop = await browser.new_context(viewport={"width": 1440, "height": 900})
    phone = await browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pages = []
    errors = []
    try:
        for profile in (desktop, phone):
            await profile.add_init_script("""(() => {
              window.qaMicRequests=0;
              if(navigator.mediaDevices?.getUserMedia) {
                const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
                navigator.mediaDevices.getUserMedia=(...args)=>{window.qaMicRequests++;return capture(...args)};
              }
            })()""")
            page = await profile.new_page()
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            await page.goto(url)
            await set_language(page, lang)
            pages.append(page)
        host, guest = pages
        room, _ = await enter(host, url, "亚瑟" if lang == "zh" else "Arthur")
        await enter(guest, url, "桂妮薇尔" if lang == "zh" else "Guinevere", room["code"])
        await expect(host.locator(".rt-seat.occupied")).to_have_count(2)
        bots = await perform(host, "fillBots")
        assert sum(p["isBot"] for p in bots["players"]) == 3
        await expect(host.locator(".rt-seat.occupied")).to_have_count(5)
        for page, mobile in ((host, False), (guest, True)):
            await toolbar_layout(page, mobile, lang)
            await page.evaluate("async () => {await document.fonts.ready}")
        await screenshot(host, directory, "v7-toolbar-" + lang)
        await room_settings(host, guest, room, lang, directory)
        await preferences(host, lang, directory)
        await help_panel(host, guest, lang, directory)

        await asyncio.gather(perform(host, "ready"), perform(guest, "ready"))
        state = await perform(host, "start")
        assert state["phase"] == "reveal"
        await asyncio.gather(perform(host, "confirm"), perform(guest, "confirm"))
        for page, mobile in ((host, False), (guest, True)):
            info = await open_room_tool(page, "settings")
            await expect(info.locator(".v7-room-facts")).to_be_visible()
            await expect(info.locator("[data-room-lock]")).to_be_visible()
            await expect(info.locator("[data-room-input=capacity]:enabled,[data-room-input=voiceMode]:enabled")).to_have_count(0)
            await expect(info.locator("[data-room-action=saveSettings]:enabled")).to_have_count(0)
            if mobile:
                await expect(info.locator("[data-settings-tab=management]")).to_have_count(0)
            else:
                await expect(info.locator("[data-settings-tab=management]")).to_be_visible()
            await fits(page, info)
            await page.keyboard.press("Escape")
            await expect(info).to_have_count(0)
            assert await page.evaluate("window.qaMicRequests") == 0
        assert not errors, errors
        print(f"PASS {lang}: real host/guest, desktop/mobile tool count and fit, room permissions, "
              "audio preferences without capture, rules, navigation, fullscreen and playing-stage lock.", flush=True)
    finally:
        await desktop.close()
        await phone.close()


async def run(url, directory):
    assert urlsplit(url).hostname in {"localhost", "127.0.0.1", "::1"}
    expect.set_options(timeout=10_000)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        try:
            for lang in ("zh", "en"):
                await exercise(browser, url, lang, directory)
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    asyncio.run(run(args.url, args.screenshots))
