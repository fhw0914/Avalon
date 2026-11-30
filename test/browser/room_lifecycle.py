"""Exercise V6 host controls and room expiry with synthetic players on a local server."""
import argparse
import asyncio
from datetime import datetime, timezone
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.async_api import async_playwright, expect

from round_checks import screenshot
from table import control, enter, perform, set_language


async def run(url, directory):
    assert urlsplit(url).hostname in {"localhost", "127.0.0.1", "::1"}
    clock = Path(os.environ["AVALON_QA_CLOCK"]).resolve()
    assert clock.is_relative_to(Path(os.environ["RUNNER_TEMP"]).resolve())
    assert clock.read_text().strip() == "0"

    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        try:
            host = await browser.new_page(viewport={"width": 1440, "height": 900}, locale="zh-CN")
            guest = await browser.new_page(viewport={"width": 1440, "height": 900}, locale="zh-CN")
            errors = []
            for page in [host, guest]:
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                await page.goto(url)
                await set_language(page, "zh")
            creator, endpoint = await enter(host, url, "亚瑟")
            joiner, _ = await enter(guest, url, "桂妮薇尔", creator["code"])
            state_url = endpoint + "/" + creator["code"] + "/state"
            guest_seat = host.locator('[data-lobby-seat][data-seat-occupant="' + joiner["playerId"] + '"]')
            await guest_seat.click()
            menu = host.locator('dialog[open][data-modal="managePlayer"]')
            await expect(menu).to_contain_text("桂妮薇尔")
            await expect(control(host, "offerHost")).to_be_enabled()
            await expect(control(host, "banPlayer")).to_be_visible()
            await screenshot(host, directory, "v6-host-management")

            await control(host, "removePlayer").click()
            confirmation = host.locator('dialog[open][data-modal="kick"]')
            await expect(confirmation).to_contain_text("桂妮薇尔")
            await expect(control(host, "doKick")).to_be_enabled()
            await screenshot(host, directory, "v6-kick-confirmation")
            await control(host, "close").click()
            await expect(guest_seat).to_be_visible()
            await guest_seat.click()
            pending = await perform(host, "offerHost", "requestHostTransfer")
            assert pending["hostId"] == creator["playerId"]
            transferred = await perform(guest, "acceptHost", "respondHostTransfer")
            assert transferred["hostId"] == joiner["playerId"]
            await guest.locator('[data-lobby-seat][data-seat-occupant="' + creator["playerId"] + '"]').click()
            await control(guest, "banPlayer").click()
            kicked = await perform(guest, "doKick", "kick")
            assert all(p["id"] != creator["playerId"] for p in kicked["players"])
            assert any(b["name"] == "亚瑟" for b in kicked["private"]["bans"])
            await expect(host.locator("#room-root")).to_have_count(0, timeout=15_000)
            await expect(host.locator("#arrival-notice")).to_contain_text("你已被房主移出该房间。")
            revoked = await host.request.get(state_url, headers={"Authorization": "Bearer " + creator["token"]})
            assert (await revoked.json()).get("error") == "REMOVED"
            await host.close()

            # Advance the isolated server clock incrementally. Ordinary authenticated state
            # reads represent a connected player and may renew presence, never idle activity.
            activity_at = kicked["lifecycle"]["lastActivityAt"]
            original_deadline = kicked["lifecycle"]["expiresAt"]
            for minute in [8, 16, 24, 27]:
                millis = minute * 60_000
                path = clock.with_suffix(".tmp")
                path.write_text(str(millis))
                path.replace(clock)
                response = await guest.request.get(state_url, headers={"Authorization": "Bearer " + joiner["token"]})
                assert response.ok, (minute, response.status)
                life = (await response.json())["state"]["lifecycle"]
                assert life["lastActivityAt"] == activity_at and life["expiresAt"] == original_deadline
            assert life["reason"] == "idle" and life["canExtend"]
            await guest.clock.set_fixed_time(datetime.fromtimestamp((activity_at + millis) / 1000, timezone.utc))
            await guest.reload()
            warning = guest.locator('[data-life-warning="idle"]')
            await expect(warning).to_be_visible()
            await expect(control(guest, "keepRoom")).to_be_enabled()
            await screenshot(guest, directory, "v6-expiry-warning")
            kept = await perform(guest, "keepRoom")
            assert kept["lifecycle"]["lastActivityAt"] > activity_at
            assert kept["lifecycle"]["expiresAt"] > original_deadline
            await expect(warning).to_have_count(0)
            assert not errors, errors
            print("PASS host menu, two-step removal, cancel, accepted transfer, ban and session "
                  "revocation; real idle warning after 27 simulated minutes; explicit extension.", flush=True)
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    asyncio.run(run(args.url, args.screenshots))
