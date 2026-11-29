"""Check the real UI in Playwright WebKit with an iPhone profile and no microphone hardware."""

import argparse
import asyncio
import os
from pathlib import Path

from playwright.async_api import async_playwright, expect

from round_checks import records_tab, close_drawer
from table import control, enter, perform, set_language


async def assert_fits(page):
    width, content = await page.evaluate(
        "([innerWidth, document.documentElement.scrollWidth])"
    )
    assert width <= 430 and content <= width + 1, f"Viewport {width}px, document {content}px"


async def check_listening(page):
    join = page.locator('[data-voice-action="join"]')
    panel = page.locator('.voice-panel')
    notice = panel.locator('.av-voice-notice')
    secure, rtc = await page.evaluate(
        "([window.isSecureContext, typeof window.RTCPeerConnection === 'function'])"
    )
    assert secure, "Use HTTPS or the loopback server for this check."
    if not rtc:
        await expect(join).to_be_disabled()
        await expect(notice).to_contain_text("does not support WebRTC")
        await set_language(page, "zh")
        await expect(notice).to_contain_text("不支持 WebRTC")
        await set_language(page, "en")
        return "The installed WebKit port lacked WebRTC. Its bilingual fallback and continued gameplay passed. Listen-only admission was not verified."

    # Retain native WebRTC, networking, audio playback, and AudioContext.
    # Only microphone capture is set to a known missing-device error.
    await page.evaluate("""() => {
      window.__captureAttempts = 0;
      if (!navigator.mediaDevices) return;
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        configurable: true, value: async () => {
          window.__captureAttempts += 1;
          throw new DOMException('No input hardware in this test', 'NotFoundError');
        }
      });
    }""")
    async with page.expect_response(
        lambda r: r.request.method == 'POST' and r.url.endswith('/voice')
    ) as voice_response:
        await join.click()
    admitted = await voice_response.value
    assert admitted.ok, f"Listen-only admission returned HTTP {admitted.status}"
    await expect(panel).to_have_attribute('data-joined', 'true')
    assert await page.evaluate("window.__captureAttempts") == 0, "Listen-only asked for microphone access"
    mic = panel.locator('[data-voice-action="mic"]')
    await expect(mic).to_be_enabled()
    await mic.click()
    await expect(notice).to_have_text(
        'No microphone found. Check your device and try again.'
        if await page.evaluate("Boolean(navigator.mediaDevices)")
        else 'Microphone input is unavailable in this browser. Listening is available.'
    )
    await expect(mic).to_have_attribute('aria-pressed', 'false')
    await expect(panel).to_have_attribute('data-joined', 'true')
    speaker = panel.locator('[data-voice-action="speaker"]')
    await speaker.click()
    await expect(speaker).to_have_attribute('aria-pressed', 'true')
    await speaker.click()
    await expect(speaker).to_have_attribute('aria-pressed', 'false')
    await set_language(page, "zh")
    await expect(mic).to_have_text('打开麦克风')
    await expect(notice).to_contain_text('麦克风')
    await expect(panel).to_have_attribute('data-joined', 'true')
    await set_language(page, "en")
    return "Authenticated listen-only admission, no microphone request on join, missing-input feedback, continued listening, and speaker mute/unmute passed."


async def run(url):
    async with async_playwright() as framework:
        browser = await framework.webkit.launch()
        try:
            profile = dict(framework.devices["iPhone 13"])
            profile.pop("default_browser_type", None)
            context = await browser.new_context(**profile, locale="en-AU")
            page = await context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_default_timeout(25_000)
            await page.goto(url)
            await expect(page.locator('#create-room')).to_be_visible()
            await assert_fits(page)
            await set_language(page, "en")
            await expect(page.locator('#create-room')).to_have_text('Create room', ignore_case=True)
            session, _ = await enter(page, url, 'WebKit Guest')
            await expect(page.locator('.rt-code')).to_contain_text(session['code'])
            await assert_fits(page)

            voice_result = await check_listening(page)
            await records_tab(page,'chat')
            await page.locator('[data-room-input="chat"]').fill('My microphone is unavailable.')
            await perform(page, 'send', 'chat')
            await expect(page.locator('.rt-chat-line p').last).to_have_text('My microphone is unavailable.')
            await close_drawer(page)
            lobby = await perform(page, 'fillBots', 'settings')
            assert sum(p['isBot'] for p in lobby['players']) == 4
            await expect(page.locator('.rt-seat .rt-bot-badge')).to_have_count(4)
            await assert_fits(page)
            await control(page, 'settings').click()
            await page.locator('[data-settings-tab="aiPlayers"]').click()
            await page.locator('[data-room-input="botDifficulty"]').select_option('hard')
            saved = await perform(page, 'saveSettings', 'settings')
            assert all(p['difficulty'] == 'hard' for p in saved['players'] if p['isBot'])
            await set_language(page, 'zh')
            await expect(control(page, 'ready')).to_have_text('准备就绪')
            await perform(page, 'ready')
            dealt = await perform(page, 'start')
            assert dealt['phase'] == 'reveal' and dealt['private']['role']
            await expect(page.locator('dialog[open] .rt-knowledge')).to_be_visible()
            await expect(page.locator('.rt-character')).to_be_visible()
            await page.locator('dialog[open] [data-room-action="language"]').click()
            await expect(page.locator('html')).to_have_attribute('lang','en')
            await expect(control(page, 'confirm')).to_have_text('Confirm my role')
            confirmed = await perform(page, 'confirm')
            assert confirmed['private']['role'] == dealt['private']['role']
            await assert_fits(page)
            assert not errors, f"Uncaught page error: {errors[0]}" if errors else ''
            return voice_result
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    result = asyncio.run(run(parser.parse_args().url))
    report = ("Playwright WebKit, emulated iPhone 13: bilingual lobby and room, mobile width, "
              "one human and four AI, AI difficulty settings and character confirmation passed. " + result +
              " No physical iPhone, received audio, speech recognition or speech synthesis was tested.")
    print(report, flush=True)
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with Path(summary).open('a', encoding='utf-8') as handle:
            handle.write(report + '\n')
