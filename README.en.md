# Avalon · The Round Table

**[Play on GitHub Pages](https://fhw0914.github.io/Avalon/)** · [Alternate game URL](https://avalon-round-table-online.surprisingharp8.chatgpt.site) · [GitHub repository](https://github.com/fhw0914/Avalon)

The published Pages site has passed live room creation and cross-origin joining. Both entry points share a game backend. Return with the same URL, browser and device to recover your seat.

[简体中文](README.md)

A table has five to ten seats. Play with friends on separate devices or fill open seats with bots. One player creates a room, chooses a line-up and shares its link or code. Each player can switch between English and Simplified Chinese, even during a Quest.

Screens from the working game: [Chinese lobby](public/screenshots/lobby.jpg) · [English mobile lobby](public/screenshots/mobile-lobby.jpg) · [Five seats](public/screenshots/waiting-room.jpg) · [Mobile gameplay](public/screenshots/mobile-game.jpg) · [Final reveal](public/screenshots/endgame.jpg).

## Solo practice and room audio

Create a five-seat room, fill the four open seats with bots, mark yourself ready, and start. For a mixed game, let friends join first, then fill the remaining seats. Normal difficulty is the default. Hosts can set difficulty and personality per bot.

Join room audio to listen, then enable your microphone to talk. Each listener can adjust or mute an individual player. Headphones help when several people speak at once. Hosts can choose open discussion or timed turns with an early-finish button. Quest execution and Lady inspections pause voice. At assassination, only Evil seats can enter their private discussion.

Choose text, text with read-aloud, or interactive bot speech in the lobby. Read-aloud plays new lines on supported browsers. Each listener can mute all bots or individual voices. Interactive mode lets a consenting player dictate, review, and send a public message. Browser dictation may use the browser vendor’s online service. Transcription is off by default.

[Voice setup, bot strategy, fairness and costs](docs/voice-ai.md) · [Simulation summary (CSV)](docs/simulation/by-difficulty.csv)

## Playing

Enter a nickname, take a seat and mark yourself ready. Once the room reaches its configured size, the host starts the game. Check and confirm your private character information. The first Leader proposes a team and everyone votes. Good needs three successful Quests and must survive the Assassin's guess. Evil wins with three failed Quests, five consecutive rejected teams in one round or a successful assassination.

Seats stay reserved during a game. Return using the same browser and its saved site data after a disconnect. If the host enabled takeover before the game, a Normal bot can play for the seat after the grace period. Reconnecting returns control of the same role and preserves all submitted choices. Use the in-game guide for role descriptions, voting thresholds and Quest sizes.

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

## Updating the running site

1. Push frontend, rules and test changes to `main`. **Test and prepare GitHub Pages** runs the Node tests, synchronizes `public/` into the dedicated `gh-pages` branch, and configures the public API origin. It preserves the release branch history and workflows.
2. It explicitly dispatches **Publish Pages and verify live game** on the `gh-pages` ref, which the repository's `github-pages` environment allows. GitHub registers `.github/workflows/publish.yml` on the default branch and runs the version on `gh-pages`. When modifying release behavior, a maintainer updates the workflow on both branches. Ordinary frontend changes need only a push to `main`.
3. After publication, the live check visits the actual Pages URL returned by GitHub, completes a game with five isolated Chromium profiles, rematches, and releases its synthetic seats. Actions records the run and screenshots. To retry the release and verification alone, manually run **Publish Pages and verify live game** with `gh-pages` selected.

## Bootstrapping another repository

1. Add the complete source to `main` and enable Actions. GitHub Free offers Pages for public repositories. The default API is the project's existing public backend. For separate hosting and room ownership, deploy a dedicated Worker using the instructions below and set the `AVALON_API_ORIGIN` repository variable under **Settings → Secrets and variables → Actions → Variables**.
2. Use a maintainer account that can commit workflows to create the dedicated `gh-pages` branch. Its root needs the contents of `public/`, `.nojekyll` and the exact `.github/workflows/publish.yml` from `main`. For a new repository without this branch, run the following commands in a clean `main` checkout.

   ```sh
   git worktree add --orphan -b gh-pages ../avalon-pages
   cp -R public/. ../avalon-pages/
   mkdir -p ../avalon-pages/.github/workflows
   cp .github/workflows/publish.yml ../avalon-pages/.github/workflows/
   touch ../avalon-pages/.nojekyll
   git -C ../avalon-pages add .
   git -C ../avalon-pages commit -m "Initialize Pages release branch"
   git -C ../avalon-pages push -u origin gh-pages
   ```

3. Check **Settings → Pages**. The running project uses the root of `gh-pages` as its publishing branch. If publishing has not been enabled for your new repository, select **Deploy from a branch → gh-pages → /(root) → Save**. When restricting deployments in the `github-pages` environment, allow `gh-pages`. Repository/organization Actions settings and branch rules must permit the workflow to update this dedicated branch and dispatch another workflow.
4. Manually run **Test and prepare GitHub Pages** on `main` once. The subsequent **Publish Pages and verify live game** run returns the deployed URL and browser results. Future pushes to `main` handle release automatically.

## Optional: hosting your own API and database

1. Use a Cloudflare account with permissions to create a Worker and D1 database. Choose dedicated resource names if the examples are already used in your account.

   ```sh
   npx wrangler@4 login
   npx wrangler@4 d1 create avalon-rooms
   ```

2. Copy `wrangler.example.jsonc` to `wrangler.jsonc`, enter the database ID, keep the `DB` binding, and set `ALLOWED_ORIGINS` to your Pages HTTPS origin (e.g. `https://YOUR-GITHUB-NAME.github.io`) without a repository path or trailing slash.

   ```sh
   npx wrangler@4 d1 migrations apply avalon-rooms --remote --config wrangler.jsonc
   npx wrangler@4 deploy --config wrangler.jsonc
   ```

3. Set `AVALON_API_ORIGIN` to the new Worker's public HTTPS origin and rerun the preparation workflow on `main`. This browser-visible URL must not contain credentials. Pages serves static files; the Worker validates commands and D1 holds game state.

## Maintenance

The public UI, translations and art live in `public/`. Rule changes belong in `server/game.mjs`, the tests and both versions of the in-game guide. `server/api.mjs` handles authenticated views and writes. Run `npm test` after each change. For browser coverage, run the Playwright scenario under `test/browser/` against a running test deployment. It creates a real game. The **Browser acceptance** GitHub Actions workflow runs that scenario against an ephemeral database and captures desktop and mobile screenshots.

Apply new, versioned database migrations before deploying compatible Worker code. Push the matching UI after the backend is ready. Diagnose failed deployments using GitHub Actions logs, Cloudflare Worker deployments and D1 usage metrics. See [verification results](docs/test-results.md), [architecture](docs/architecture.md), [free quotas and usage](docs/operations.md), [asset credits](docs/credits.md) and the [MIT license](LICENSE).
