# Avalon · The Round Table

**[Play online](https://avalon-round-table-online.surprisingharp8.chatgpt.site)** · [GitHub repository](https://github.com/fhw0914/Avalon)

The Pages workflow defaults to the hosted game API. Select GitHub Actions as the Pages source to use it. To operate your own database, follow the optional Cloudflare setup below and override AVALON_API_ORIGIN.

[简体中文](README.md)

Five to ten people play on separate phones or computers. One player creates a room, chooses a line-up and shares its link or code. Each player can switch between English and Simplified Chinese, even during a Quest.

Screens from the working game: [Chinese lobby](public/screenshots/lobby.jpg) · [English mobile lobby](public/screenshots/mobile-lobby.jpg) · [Five seats](public/screenshots/waiting-room.jpg) · [Mobile gameplay](public/screenshots/mobile-game.jpg) · [Final reveal](public/screenshots/endgame.jpg).

## Playing

Enter a nickname, take a seat and mark yourself ready. Once the room reaches its configured size, the host starts the game. Check and confirm your private character information. The first Leader proposes a team and everyone votes. Good needs three successful Quests and must survive the Assassin's guess. Evil wins with three failed Quests, five consecutive rejected teams in one round or a successful assassination.

Seats stay reserved during a game. Return using the same browser and its saved site data after a disconnect. A player whose input is required must reconnect to continue. Use the in-game guide for role descriptions, voting thresholds and Quest sizes.

| Area | Included |
| --- | --- |
| Rooms | Independent room codes, invite links, nicknames, seating, readiness, presence, lobby settings and removal, browser-session recovery |
| Rules | Eight classic roles, basic/recommended/custom line-ups, private information, strict-majority voting, two Fail cards on Quest 4 for 7–10 players |
| Play | Rotating Leader, team proposals, simultaneous vote disclosure, anonymous Quest totals, assassination, final reveal and rematches |
| Variants | Lady of the Lake and Targeting. When used together, the Lady acts after the second, third and fourth completed Quests if play continues |
| Table tools | Room chat, system notices, public proposal and vote history, private deduction markers and the bilingual rulebook |
| Scope | Crossover Plot cards are an unimplemented expansion. Nicknames and player-written chat are shown as entered |

## Local development

Use Node.js 24. From the project directory run:

```sh
npm test
npm start
```

Open `http://localhost:8787`. The local server uses Node's bundled SQLite, storing data in `.data/avalon.sqlite`. To change the port use `node server/local.mjs --port 9090`. Devices on the same LAN can use the host computer's IP and port when its firewall permits incoming connections. Static-only hosting needs a separately configured API.

## Deploying with GitHub Pages and Cloudflare

You need a writable GitHub repository with permission to enable Pages and a Cloudflare account with permission to create a Worker and D1 database. The browser app uses native ES modules and relative asset URLs. The game authority runs in a separate Worker and uses D1's persistent SQLite storage.

1. Add the source to a fresh GitHub repository such as `avalon-online` with `main` as its default branch. GitHub Free provides Pages for public repositories.
2. From the repository directory, sign in and create a dedicated database. Choose fresh names for the database and Worker if either name is already in use.

   ```sh
   npx wrangler@4 login
   npx wrangler@4 d1 create avalon-rooms
   ```

3. Copy `wrangler.example.jsonc` to `wrangler.jsonc`. Enter the returned database ID, keep the binding name `DB`, and set `ALLOWED_ORIGINS` to the exact Pages HTTPS origin, e.g. `https://YOUR-GITHUB-NAME.github.io`, without a repository path or trailing slash. Use your actual origin if using a custom domain. Set a unique Worker name in the same config.

   ```sh
   npx wrangler@4 d1 migrations apply avalon-rooms --remote --config wrangler.jsonc
   npx wrangler@4 deploy --config wrangler.jsonc
   ```

4. In the repository's **Settings → Secrets and variables → Actions → Variables**, set `AVALON_API_ORIGIN` to the deployed Worker's public HTTPS origin, e.g. `https://avalon-online-api.YOUR-SUBDOMAIN.workers.dev`. This value is a browser-visible URL. Keep API tokens and database credentials out of the front end.
5. Select **Settings → Pages → Source → GitHub Actions**. Push to `main` or manually run **Actions → Test and deploy GitHub Pages**. The workflow runs tests and publishes the contents of `public/` with the API origin. The deploy job returns your URL, usually `https://YOUR-GITHUB-NAME.github.io/avalon-online/`.
6. Open the published URL in two independent browsers and verify room creation, joining and chat, then invite the remaining players. An origin error indicates a mismatch between the site's origin and the Worker's allowlist. A missing-table error points to a missing migration or incorrect database binding.

## Maintenance

The public UI, translations and art live in `public/`. Rule changes belong in `server/game.mjs`, the tests and both versions of the in-game guide. `server/api.mjs` handles authenticated views and writes. Run `npm test` after each change. For browser coverage, run the Playwright scenario under `test/browser/` against a running test deployment. It creates a real game. The **Browser acceptance** GitHub Actions workflow runs that scenario against an ephemeral database and captures desktop and mobile screenshots.

Apply new, versioned database migrations before deploying compatible Worker code. Push the matching UI after the backend is ready. Diagnose failed deployments using GitHub Actions logs, Cloudflare Worker deployments and D1 usage metrics. See [verification results](docs/test-results.md), [architecture](docs/architecture.md), [free quotas and usage](docs/operations.md), [asset credits](docs/credits.md) and the [MIT license](LICENSE).
