# Avalon · The Round Table

**[Play on GitHub Pages](https://fhw0914.github.io/Avalon/)** · [Alternate game URL](https://avalon-round-table-online.surprisingharp8.chatgpt.site) · [GitHub repository](https://github.com/fhw0914/Avalon)

Both entry points share the multiplayer backend. Return to the same URL in the same browser on the same device to recover your online seat or local practice save.

[简体中文](README.md) · [V5 bilingual guide, voice evidence and provider cost audit](docs/V5.md)

A table has five to ten seats. Play with friends on separate devices or fill open seats with bots. One player creates a room, chooses a line-up and shares its link or code. Each player can switch between English and Simplified Chinese, even during a Quest.

[Verification records and screenshots by release](docs/test-results.md)

[V8 visual themes, table materials and screenshots](docs/V8.md) · [V7 table menus and screenshots](docs/V7.md) · [V6 room controls, expiry rules and screenshots](docs/V6.md)

## Choose a table

| Home screen action | How to play |
| --- | --- |
| **Solo practice** | Enter a nickname, choose 5–10 seats, and ready up. Bots fill the other seats. The browser runs the game and saves it in IndexedDB. After refreshing, use **Resume solo practice**. |
| **Create room** | Play across devices. Share the six-digit code or invite link with friends. Once the humans have joined, the host can fill empty seats with bots. |
| **Join room** | Enter a room code or follow an invitation and take a seat with your own nickname. Each player chooses their own display language. |

Normal is the default bot difficulty. The host can choose individual profiles, including a quiet personality that passes when it has little to add. Clearing the browser’s site data removes its local practice save. Multiplayer roles, ballots and outcomes are validated by the game server.

## Playing a round

1. Click an empty chair to move, or click a bot to trade places. To exchange with a human, request a swap and wait for their approval. You can withdraw your request. It expires after 45 seconds. The host can place bots, resize the table or propose a shuffle. A shuffle needs every human’s consent. The host starts once the table is full and everyone is ready. Seat numbers then lock.
2. Read your card, objective and permitted clues in **Private identity confirmation**. Confirm your role. During play, select the role badge beside your own nickname to review known allies, possible Merlins and any Lady inspections.
3. The Leader selects seats on the table and publishes an **initial team**. The host chooses the in-game discussion mode under **Room settings → Room voice** before the deal. Everyone sees the choice beside the room code. In the default turn-based mode, players speak clockwise from the Leader’s neighbor. At an eight-seat table led by seat 4, seats 5, 6, 7, 8, 1, 2 and 3 speak before seat 4 summarizes. Select **End my turn** to pass the floor. Turns are untimed by default. The host may set a 5–300 second turn limit before play. In Open discussion everyone can talk during selection and discussion. The Leader edits the team and selects **End discussion & confirm team**.
4. The Leader can change the line-up before **confirming the final team**. Everyone votes in secret on that locked team. The votes flip together and the reveal panel stays for eight seconds by default. Closing your own panel affects only your screen. A strict majority approves the proposal. A tie rejects it. Rejection passes leadership. Five consecutive rejections give Evil an immediate win.
5. The Quest reveal gives the participants, anonymous card totals, failure threshold and score. With 7–10 players, Quest IV needs two Fail cards. Three successes send play to assassination. Correctly identifying Merlin or failing three Quests wins for Evil.

**This table’s opening house rule.** The Assassin, Morgana, Mordred and ordinary Minions privately learn the exact characters of their other non-Oberon Evil allies. An Assassin might see “Seat 3 · Elian · Morgana” in the details opened from their role badge. The classic tabletop rule requires only mutual recognition. Oberon and the other Evil players cannot recognize one another at the opening. Merlin sees each Evil seat’s loyalty, including Oberon and excluding Mordred. Percival sees equally marked candidates, or Merlin alone if Morgana is absent. Ordinary Loyal Servants receive no additional clues. Humans and bots use the same rules.

**Reading the board.** Match each numbered plaque to the adjacent nickname. Highlights identify the Leader, Quest team and current speaker. The center shows the live seat numbers and count as the team is selected, revised and locked for voting. Gold shields mark nominees. Proposal details identify players added and removed. A separate sound indicator shows actual audio activity. The top bar shows progress and the bottom toolbar holds the current action and audio controls. The desktop record scrolls independently beside the table. On a phone, open its drawer. Each completed proposal records the Leader, initial and final teams, revealed ballots and tally. Quest results show anonymous card totals. Everyone can see the Lady’s token change hands. Only the examiner receives the inspected loyalty.

Online seats stay reserved during a game. If enabled before the game, a Normal caretaker can take over after a disconnect. Returning to the same browser and origin restores control of the same role and preserves submitted decisions.

## Hear the bots, ask a question, or talk with friends

- Select **Text and speech** or **Interactive voice** in room settings. On each listening device, press **Enable AI voices** once and use **Test audio**. New turns are spoken in order with matching English or Mandarin subtitles. Pause, skip, replay, or adjust and mute individual seats. The client uses an on-device voice for the selected language when available. Otherwise it loads a bundled speech engine and dictionary and synthesizes audio on the device.
- Try typing “Seat three, why did you reject my team last round and now include me?” The bot can check the actual public ballot and compare team lists when it next has a legal turn. In Interactive voice, a compatible browser can transcribe your own microphone after you consent. Review and send the draft to share the text. Recognition may require connectivity and may pass audio to the browser vendor. If permission or recognition is unavailable, type the question. The game does not record audio.
- Join from the bottom toolbar to listen, turn on your mic or adjust individual volumes. Everyone can talk in the lobby and postgame review. In turn-based play, only the proposing Leader, current speaker or summarizing Leader can speak or post. Open discussion lets the whole table speak and type during nominations and discussion. Identity confirmation, team voting, Quest cards, both result reveals and Lady inspections are silent. During assassination only Evil can use the private channel. Good players cannot see who joined that channel, who is speaking in it or what was said.
- You control your microphone. **Automatically resume my mic** enables a previously authorized microphone on an eligible turn. A manual mute takes priority. If live audio is unavailable, type on your turn. State and signaling use WebSocket when available and fall back to the authenticated HTTPS endpoints on disconnect. WebRTC carries the audio. The public deployment uses STUN-assisted direct connections. Voice settings include mic and speaker tests, diagnostics and reconnect. TURN and SFU are off by default.
- After resources load, solo gameplay and saves run on the device. Built-in bot decisions and English/Mandarin speech synthesis incur no per-turn AI or TTS charges. Multiplayer Worker calls, database use, asset downloads and optional TURN relay traffic remain subject to their providers’ quotas and network conditions.

[Question examples and interpretation limits](docs/dialogue.md) · [Voice, strategy and costs](docs/voice-ai.md) · [Simulation and reproduction](docs/simulation/README.md)

| Area | Included |
| --- | --- |
| Rooms | Independent room codes, invite links, nicknames, seating, readiness, presence, lobby settings and removal, browser-session recovery |
| Rules | Eight classic roles, basic/recommended/custom line-ups, private information, strict-majority voting, two Fail cards on Quest 4 for 7–10 players |
| Play | Rotating Leader, team proposals, simultaneous vote disclosure, anonymous Quest totals, assassination, final reveal and rematches |
| Variants | Lady of the Lake and Targeting. When used together, the Lady acts after the second, third and fourth completed Quests if play continues |
| Table tools | Room chat, system notices, public proposal and vote history, private deduction markers and the bilingual rulebook |
| Scope | Crossover Plot cards are an unimplemented expansion. Nicknames and player-written chat are shown as entered |

## Local development

Use Node.js 24 or later. Install the locked dependencies from the project directory before running the game.

```sh
npm ci
npm test
npm start
```

`npm start` prepares the English and Mandarin speech assets automatically. Open `http://localhost:8787`. The local server uses Node's bundled SQLite, storing data in `.data/avalon.sqlite`. To change the port use `node server/local.mjs --port 9090`. Devices on the same LAN can use the host computer's IP and port when its firewall permits incoming connections. Use HTTPS for microphone access from another device. Static-only hosting needs a separately configured API.

## Updating the running site

1. Push frontend, rules and test changes to `main`. **Test and prepare GitHub Pages** runs the Node tests, synchronizes `public/` into the dedicated `gh-pages` branch, and configures the public API origin. It preserves the release branch history and workflows.
2. It explicitly dispatches **Publish Pages and verify live game** on the `gh-pages` ref, which the repository's `github-pages` environment allows. GitHub registers `.github/workflows/publish.yml` on the default branch and runs the version on `gh-pages`. When modifying release behavior, a maintainer updates the workflow on both branches. Ordinary frontend changes need only a push to `main`.
3. After publication, the live check visits the actual Pages URL returned by GitHub, completes a game with five isolated Chromium profiles, rematches, and releases its synthetic seats. Actions records the run and screenshots. To retry the release and verification alone, manually run **Publish Pages and verify live game** with `gh-pages` selected.

## Bootstrapping another repository

1. Add the complete source to `main` and enable Actions. GitHub Free offers Pages for public repositories. The default API is the project's existing public backend. For separate hosting and room ownership, deploy a dedicated Worker using the instructions below and set the `AVALON_API_ORIGIN` repository variable under **Settings → Secrets and variables → Actions → Variables**.
2. Use a maintainer account that can commit workflows to create the dedicated `gh-pages` branch. Its root needs the contents of `public/`, `.nojekyll` and the exact `.github/workflows/publish.yml` from `main`. For a new repository without this branch, run the following commands in a clean `main` checkout.

   ```sh
   npm ci
   node scripts/prepare-speech.mjs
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

3. Only after the owner verifies the Workers Free plan, shared D1 usage and hard spending protections, set `FREE_QUOTA_MODE=verified-free` on the backend. Unverified remote deployments deny online play. Set `AVALON_API_ORIGIN` to the new Worker's public HTTPS origin and rerun the preparation workflow on `main`. This browser-visible URL must not contain credentials. Pages serves static files; the Worker validates commands and D1 holds game state.

## Maintenance

The public UI, translations and art live in `public/`. Rule changes belong in `server/game.mjs`, the tests and both versions of the in-game guide. `server/api.mjs` handles authenticated views and writes. Run `npm test` after each change. For browser coverage, run the Playwright scenario under `test/browser/` against a running test deployment. It creates a real game. The **Browser acceptance** GitHub Actions workflow runs that scenario against an ephemeral database and captures desktop and mobile screenshots.

Apply new, versioned database migrations before deploying compatible Worker code. Push the matching UI after the backend is ready. Diagnose failed deployments using GitHub Actions logs, Cloudflare Worker deployments and D1 usage metrics. See [verification results](docs/test-results.md), [architecture](docs/architecture.md), [free quotas and usage](docs/operations.md), [asset credits](docs/credits.md) and the [MIT license](LICENSE) for the original project code. The bundled Spellophone and eSpeak NG speech components carry their own open-source licenses.
