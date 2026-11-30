"""Check an already-open room at the verified hosting cutoff, entirely on localhost."""
import argparse
import asyncio
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from playwright.async_api import async_playwright, expect


async def run(local_origin, chromium):
    domain = "https://avalon-round-table-online.surprisingharp8.chatgpt.site"
    end = datetime(2027, 1, 30, tzinfo=timezone.utc)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=chromium)
        try:
            page = await browser.new_page()
            seen, errors = [], []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            await page.add_init_script("""
                window.WebSocket = undefined;
                window.quotaStops = [];
                window.addEventListener('avalon:quota-stop', e => window.quotaStops.push({
                    resetAt: e.detail.resetAt, roomMounted: !!document.getElementById('room-root')
                }));
            """)

            async def local_route(route):
                request = route.request
                url = urlsplit(request.url)
                assert url.hostname == urlsplit(domain).hostname, request.url
                if url.path.startswith("/api/"):
                    seen.append(url.path)
                headers = {k: v for k, v in request.headers.items() if k in ["authorization", "content-type"]}
                target = local_origin.rstrip("/") + url.path + ("?" + url.query if url.query else "")
                response = await page.request.fetch(target, method=request.method, headers=headers, data=request.post_data)
                await route.fulfill(status=response.status, body=await response.body(),
                                    content_type=response.headers.get("content-type", "application/octet-stream"))

            await page.route("**/*", local_route)
            await page.clock.install(time=end - timedelta(seconds=30))
            await page.goto(domain)
            await page.locator("#create-room").click()
            await page.locator("#entry-form input[name=name]").fill("Budget Knight")
            await page.locator("#entry-form button[type=submit]").click()
            await expect(page.locator("#room-root")).to_be_visible()
            assert seen and seen[0] == "/api/rooms"
            await page.clock.fast_forward(32_000)
            await expect(page.locator(".restore-panel")).to_be_visible()
            await expect(page.locator("#quota-notice")).to_be_visible()
            stops = await page.evaluate("window.quotaStops")
            assert stops == [{"resetAt": None, "roomMounted": True}], stops
            count = len(seen)
            await page.evaluate("""() => {
              window.dispatchEvent(new Event('online'));
              document.dispatchEvent(new Event('visibilitychange'));
              window.dispatchEvent(new StorageEvent('storage', {key:'avalon.quota.' + location.host}));
            }""")
            await page.clock.fast_forward(7_200_000)
            assert len(seen) == count, (seen, count)
            assert not errors, errors
            print("Active room stopped at the funding cutoff; no further API requests during two simulated hours.")
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("local_origin")
    parser.add_argument("--chromium")
    args = parser.parse_args()
    if urlsplit(args.local_origin).hostname not in {"localhost", "127.0.0.1", "::1"}:
        parser.error("The cutoff test requires a localhost fixture.")
    asyncio.run(run(args.local_origin, args.chromium))
