# 免费额度与运行成本 / Quotas and operating costs

[V5 当前托管、保护阈值、两种发言模式与真机验证范围 / Current V5 hosting, resource limits, discussion modes and physical-device test scope](V5.md)

以下为 2026-11-29 查阅的官方公开额度。适用于你自己的 GitHub Pages 和 Cloudflare 账号。当前额度以提供商页面为准。These limits apply to a deployment on your own GitHub and Cloudflare accounts; a separate managed hosting provider sets its own terms.

| 服务 / Service | 免费额度 / Free allocation | 影响 / Operational effect |
| --- | --- | --- |
| GitHub Pages | GitHub Free 公开仓库。发布站点 ≤ 1 GB；每月 100 GB 流量软上限。Free public repositories, 1 GB published site, soft limit of 100 GB/month. | 图片和网页使用此带宽。Only public static assets go to Pages. [GitHub limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) · [Availability](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) |
| Workers Free | 每账号每天 100,000 请求，每次调用 CPU 时间 10 ms。100,000 requests per account per day and 10 ms CPU time per invocation. | 房间查询和操作都占用请求额度。The same account's other Workers share the daily allocation. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| D1 on Workers Free | 全账号每天读 500 万行、写 10 万行，共 5 GB 存储。5 million rows read/day, 100,000 rows written/day, 5 GB total. | 索引维护也可能计入写入量。超过免费每日配额会出现数据库错误，可在额度重置后重试。Track usage in D1 Metrics; exhausting a daily free limit can interrupt active rooms. [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [D1 FAQ](https://developers.cloudflare.com/d1/reference/faq/) |

## 估算一场游戏 / Estimating a game

在线房间优先在 WSS 连接内读取座位状态和交换语音信令。同行提交操作后，服务器发送房间版本提示。前端另有定时校准，以处理跨 Worker 实例更新及计时器。WSS 失败时复用 HTTPS 状态和信令接口，并退避重连。房间修改始终通过带请求 ID 的 HTTPS 操作提交。

Estimate logical state reads as **connected players × duration ÷ mean refresh interval**, plus reads prompted by revisions. WebSocket application frames, HTTP fallback requests, and D1 reads and writes have different billing measures. Count them separately in the deployment dashboard. Background tabs, room activity, signaling leases, reconnects and heartbeat writes affect actual usage.

部署命令不会切换 Cloudflare 计划。使用已有付费账号或自行开通付费计划时，超出包含量的请求、CPU、读写与存储可能收费。A paid plan or an existing paid account can incur usage charges under the provider's current terms. No paid plan is required by the repository workflow. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

## 发布维护 / Maintenance

- 更新前运行规则和集成测试。在测试部署使用独立浏览器验收创建、加入、投票、掉线恢复和终局。Run the browser scenario against your staging deployment before a release.
- 生产库增加新编号迁移。先核对数据库 ID 与绑定，保留恢复点，再运行远程迁移。Keep versioned migrations and verify the target database before applying changes.
- 更换后端域名时，同时更新 GitHub 仓库变量、Worker 允许来源并重新发布 Pages。Retain the database binding to keep existing rooms; switching databases starts a separate set of rooms.
- 浏览器只需公开的后端 HTTPS 来源。Never place deployment credentials in `public/`, GitHub Pages variables meant for the browser, screenshots or chat logs.

## Source downloads / 源码下载

The Sites deployment serves the matching project source at `/download/avalon-online.zip` with an attachment header. Save the same archive locally with `node scripts/release.mjs`. It prints the output path and needs only Node.js. Each build embeds a fresh snapshot.

在游戏站点打开 `/download/avalon-online.zip` 即可下载对应版本的完整源码。本地运行 `node scripts/release.mjs` 会生成相同的压缩包。压缩包按白名单收录代码、迁移、原画、测试和部署说明。

### 复现本地语音和下载包 / Reproducing a release

使用 Node.js 24，在全新目录解压源码后运行以下命令。`npm ci` 使用包锁中的公开 npm 地址和 SHA-512 校验值，安装精确版本 `@spelling-creator/spellophone@0.2.1`。构建首次需要下载依赖，发布后的朗读使用站点提供的本地引擎和词典。系统语音只使用浏览器明确标记为本地的语音。用户选择的浏览器语音识别可能使用浏览器供应商的网络服务。

```sh
npm ci
node scripts/build-practice.mjs --check
node scripts/prepare-speech.mjs
npm test
npm run build
node scripts/release.mjs
```

The download includes the lockfile, engine preparation and game source, documentation, tests, and distributed screenshots. Generated files in `public/speech-engine/` and `node_modules/` are omitted from the source ZIP. Preparing speech copies the pinned browser/WASM files and the two language dictionaries and generates `speech-engine/LICENSE.txt` and `speech-engine/SOURCE.txt` alongside them. The latter identifies the exact upstream archives, patches, release workflow and source-build commands. The npm provenance statement identifies Spellophone commit `6d51a872d54a773e4969d7130fdaed665b2d6d18`. Its eSpeak NG source pin is version 1.52.0, commit `4870adfa25b1a32b4361592f1be8a40337c58d6c`. [Spellophone source archive](https://github.com/Spelling-Creator/spellophone/archive/6d51a872d54a773e4969d7130fdaed665b2d6d18.tar.gz) · [eSpeak NG source archive](https://github.com/espeak-ng/espeak-ng/archive/4870adfa25b1a32b4361592f1be8a40337c58d6c.tar.gz) · [Release workflow](https://github.com/Spelling-Creator/spellophone/blob/6d51a872d54a773e4969d7130fdaed665b2d6d18/.github/workflows/release.yml) · [npm provenance](https://registry.npmjs.org/-/npm/v1/attestations/@spelling-creator%2fspellophone@0.2.1)

## 语音与人机成本 / Voice and bot costs

公共部署默认使用浏览器 WebRTC 点对点音频和 STUN 地址发现。WebSocket 与 HTTPS 承载房间状态和信令，音频不经过这两个端点。全桌自由通话最多需要 45 对连接，顺序发言时最多是 1 位发言者对 9 位听众。无法接通的设备仍可按当前轮次打字。

Use an existing TURN server for networks that block direct ICE. Only for an independently verified unmetered relay, set `TURN_COST_MODE=unmetered`, `TURN_URLS` and the backend secret `TURN_SHARED_SECRET` to issue short-lived credentials. A relay consumes bandwidth. An SFU can centrally restrict media forwarding and reduce each speaker’s upstream traffic, and requires ongoing hosting, monitoring and egress. This project has not provisioned a paid relay, SFU or speech service. The relay acceptance workflow can run temporary coturn on a CI runner. Its results concern the test network. See the current evidence for any real-device or cross-network results. [Voice deployment](voice-ai.md) · [Test results](test-results.md)
