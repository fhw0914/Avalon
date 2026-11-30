# 跨浏览器验收 / Browser acceptance test

使用 Python 3.10+ 在独立测试机上安装 Playwright，先运行本地项目或打开可供测试的部署。此脚本打开五个相互隔离的 Chromium 浏览器会话，通过实际页面创建房间、加入、认人、投票、执行任务并完成刺杀。它对本次创建的测试房间执行真实操作，并可输出截图。

Use Python 3.10+ on a test machine. Start the local app or provide an existing staging URL. The script opens five isolated Chromium profiles and creates a real game through the UI. One profile uses a phone viewport. For private hosting the supplied URL must be accessible to fresh profiles; public staging and localhost need no host login.

```sh
python -m pip install "playwright>=1.50,<2"
python -m playwright install chromium
python test/browser/table.py http://localhost:8787/ --screenshots test-results
```

Use the complete GitHub Pages project URL for a hosted run. Screenshots contain only synthetic test-player names and are saved locally. The Node integration tests separately cover denied actions, visibility, simultaneous writes, database recovery and independent rooms.

The repository's **Browser acceptance** GitHub Actions workflow provisions Chromium on a fresh Linux runner, starts an ephemeral local game with an in-memory database and runs this script on pushes to `main`, pull requests or manual dispatch. The workflow uploads synthetic screenshots for seven days. Its result appears in Actions after the repository is connected and the workflow actually runs. Alternatively pass `--chromium /path/to/chromium` when a compatible browser is already installed.

## Managed-browser fallback

Run `npm run dev` and open `http://localhost:8787/__test/runner` (use the actual loopback port assigned by your dev host). Click **Run full game**. The runner mounts five copies of the actual UI, each with a separate storage namespace and its own seat from the real API. It uses a 390 px phone viewport for one seat. **Pause for screenshots** adds checkpoints at the hall, full waiting room, midgame and final reveal. This checks rendered multi-client behavior inside one browser; the Playwright workflow additionally uses five independent browser profiles.

The harness and storage shim are served only on loopback hostnames by the explicitly enabled local development server. They are outside `public/`, GitHub Pages and both production Workers. The test reads role information only through each participant's rendered card.

## iPhone WebKit

The `mobile-webkit` job uses Playwright WebKit and its iPhone 13 touch profile. It checks the bilingual lobby and room, phone layout, four AI seats, difficulty settings, private role confirmation, and the ability to type while microphone capture is unavailable. On WebRTC-capable builds it joins a real local room as a listener, verifies that joining makes zero capture requests, then exercises the missing-device response and speaker controls. If the WebKit build lacks WebRTC, the job checks its bilingual fallback and names that limitation in the run summary. The test uses no physical iPhone, incoming audio or speech services.

```sh
python -m playwright install --with-deps webkit
python test/browser/mobile_webkit.py http://localhost:8787/
```

## V4 圆桌与实时语音 / V4 board and voice

`table.py --suite five` 运行五个独立会话，其中一个通过 HTTP 回退，全程操作组队、顺序发言、秘密投票、任务及刺杀。桌面截图使用 1366×768、1440×900、1920×1080 三个视口，手机使用 393×852。`--suite geometry` 涵盖 5–10 人、自由入座、AI 换座、真人换座同意及拒绝、全员同意的排座，以及不同身份可见的信息。在证据分支上只保存合成测试玩家的 PNG，主分支与玩家对局均独立。

The board and voice workflows run on the V4 feature branch. The five-seat game includes a browser with WebSocket disabled to exercise HTTP fallback. The geometry suite checks 5–10 seats, owner-only role labels, legal role knowledge, consensual seating and locked in-game seats. Approved screenshots from the feature runs are stored under `screenshots/v4-*.png` on `qa/round-table-v4-evidence`.

The audio workflow measures decoded waveforms and sender frequencies through real peer connections. Its ten-client job supplies per-process native mono WAV microphones. The cross-engine jobs supply distinct generated mono input streams to Chromium and Firefox or WebKit and require bidirectional media in two simultaneous rooms. The separate TURN job verifies relay-only ICE. An emulated touch viewport and the Linux WebKit port cover browser behavior. Physical iOS/Android devices, a physical microphone and speaker, audio route switching and a mobile carrier connection require hardware verification.

语音测试读取远端真实解码后的波形、RTP 包计数及不同发送者的频率。跨浏览器用例在两间同时发声的房间核对实际收发与隔离，另有仅限 TURN 中继的测试。手机触控视口、Linux WebKit 和虚拟音频输入不能代替实体 iPhone、Android、蓝牙音频路由或蜂窝网络实测。

## V5 扬声器、车型及额度 / Output, teams and quotas

桌面 Chromium、手机尺寸的 WebKit 与 Chromium、桌面 Firefox 各自使用独立进程、独立虚拟扬声器。验收在 Linux PulseAudio 的每个输出设备采样已播放的 PCM，通过四种可识别的频率检查每个接收者实际听到的发送者，以及静音、重连、顺序发言和自由公聊的区别。独立的 TURN 用例使用临时本地中继，并验证入选 ICE 链路的两端均为 relay。这些自动化不能代替实体设备、移动蜂窝、外部 Wi-Fi 或蓝牙音频路由测试。

四端直连用例在同一个临时测试局域网运行。Chromium 和 Firefox 的临时配置允许公布测试机的局域网候选地址，让 WebKit 可以直接连接；日志仅记录候选类型。普通玩家无需修改浏览器设置。

The four browser processes share a private test LAN. Its disposable Chromium and Firefox profiles advertise numeric host candidates so WebKit can reach a peer directly if the runner does not resolve multicast DNS names. The test records candidate types, checks the final audio on every directed path and rejects relay candidates. Carrier NAT, public Wi-Fi and physical-device behavior are separate checks.

| Test | Evidence |
| --- | --- |
| `audible_voice.py` | Isolated PulseAudio speakers in Chromium, Firefox and WebKit. Distinct input frequencies, per-listener output spectrum, consent, muted output, reload, network recovery and both game modes. On failure it also reports each native WebRTC link’s RTP, codec and decoded input. |
| `turn_relay.py` | Two separate final sound outputs, signed ephemeral coturn credentials and explicit relay-only selected candidate pairs. |
| `table.py --suite free` and `--suite five` | Full independent games in both modes. The central team, highlighted seat/number, initial vs locked team and recorded changes are checked against authenticated projections in both desktop and phone layouts. |
| `quota_ui.py` | Local-only operator fixture with an ephemeral secret. Manual pause, offline practice, re-opened remote game and private dashboard screenshots. |
| `quota_numeric.py` | Public user with no owner token. Disposable SQLite reservations at 70%, 85%, 90%, 95% and the public hard ceiling. Concurrent admission, suppressed background requests and automatic midnight recovery use controlled clocks. |

The complete suites run against isolated Actions services. The production Pages deployment runs one two-seat audible duplex smoke. V5 screenshots from successful feature tests are allowlisted and saved to `qa/v5-evidence`. No provider billing credentials are used for the test fixtures.
