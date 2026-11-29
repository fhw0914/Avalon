# 免费额度与运行成本 / Quotas and operating costs

以下为 2026-11-29 查阅的官方公开额度。适用于你自己的 GitHub Pages 和 Cloudflare 账号。当前额度以提供商页面为准。These limits apply to a deployment on your own GitHub and Cloudflare accounts; a separate managed hosting provider sets its own terms.

| 服务 / Service | 免费额度 / Free allocation | 影响 / Operational effect |
| --- | --- | --- |
| GitHub Pages | GitHub Free 公开仓库。发布站点 ≤ 1 GB；每月 100 GB 流量软上限。Free public repositories, 1 GB published site, soft limit of 100 GB/month. | 图片和网页使用此带宽。Only public static assets go to Pages. [GitHub limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) · [Availability](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) |
| Workers Free | 每账号每天 100,000 请求，每次调用 CPU 时间 10 ms。100,000 requests per account per day and 10 ms CPU time per invocation. | 房间查询和操作都占用请求额度。The same account's other Workers share the daily allocation. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| D1 on Workers Free | 全账号每天读 500 万行、写 10 万行，共 5 GB 存储。5 million rows read/day, 100,000 rows written/day, 5 GB total. | 索引维护也可能计入写入量。超过免费每日配额会出现数据库错误，可在额度重置后重试。Track usage in D1 Metrics; exhausting a daily free limit can interrupt active rooms. [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [D1 FAQ](https://developers.cloudflare.com/d1/reference/faq/) |

## 估算一场游戏 / Estimating a game

后台读请求数约等于 **在线玩家数 × 游戏秒数 ÷ 平均轮询间隔（秒）**。例如，8 名玩家在线 45 分钟，若平均每 2 秒轮询一次，单是读取状态就约有 10,800 次请求；还要计入操作、重试、预检和其他房间。实际客户端轮询间隔、后台标签页及网络时延会影响结果。大约每 12 秒更新一次在线心跳，也会产生数据库写入。请根据实际请求和读写行数估算可用场次。

Approximate state reads as **connected players × duration in seconds ÷ average polling interval in seconds**. Eight players for 45 minutes at an average two-second interval generate about 10,800 reads, before actions, retries, preflights or other rooms. Heartbeats also cause writes. Check actual Worker and D1 metrics after a representative session before planning a larger event.

部署命令不会切换 Cloudflare 计划。使用已有付费账号或自行开通付费计划时，超出包含量的请求、CPU、读写与存储可能收费。A paid plan or an existing paid account can incur usage charges under the provider's current terms. No paid plan is required by the repository workflow. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

## 发布维护 / Maintenance

- 更新前运行规则和集成测试。在测试部署使用独立浏览器验收创建、加入、投票、掉线恢复和终局。Run the browser scenario against your staging deployment before a release.
- 生产库增加新编号迁移。先核对数据库 ID 与绑定，保留恢复点，再运行远程迁移。Keep versioned migrations and verify the target database before applying changes.
- 更换后端域名时，同时更新 GitHub 仓库变量、Worker 允许来源并重新发布 Pages。Retain the database binding to keep existing rooms; switching databases starts a separate set of rooms.
- 浏览器只需公开的后端 HTTPS 来源。Never place deployment credentials in `public/`, GitHub Pages variables meant for the browser, screenshots or chat logs.

## Source downloads / 源码下载

The Sites deployment serves the matching project source at `/download/avalon-online.zip` with an attachment header. Save the same archive locally with `node scripts/release.mjs`. It prints the output path and needs only Node.js. Each build embeds a fresh snapshot.

在游戏站点打开 `/download/avalon-online.zip` 即可下载对应版本的完整源码。本地运行 `node scripts/release.mjs` 会生成相同的压缩包。压缩包按白名单收录代码、迁移、原画、测试和部署说明。

## 语音与人机成本 / Voice and bot costs

全员加入语音后，信令轮询与临时数据库读写会增加托管用量，十人的连接数也会高于小桌。真人语音在浏览器之间传输，AI 策略在游戏后端计算，朗读在听者设备上发起。没有购买媒体服务或大语言模型订阅。使用托管商的语音识别时，以浏览器提供商条款为准。

Signaling adds polling, registration and message traffic to the hosting account. No paid media service, relay or LLM subscription was enabled. Direct audio uses players' connections. Optional self-hosted relays incur their operator's usual hosting and data charges. [Voice topology and optional TURN environment variables](voice-ai.md)
