# 阿瓦隆 · 圆桌议会

**[进入阿瓦隆 · GitHub Pages](https://fhw0914.github.io/Avalon/)** · [备用游戏入口](https://avalon-round-table-online.surprisingharp8.chatgpt.site) · [GitHub 仓库](https://github.com/fhw0914/Avalon)

两个入口共用联机后端。恢复联机座位或本机练习存档时，请使用原来的网址、浏览器与设备。

[English README](README.en.md)

每桌 5–10 个座位，可以全是真人，也可以由人机补足。房主选择人数与角色组合，系统负责发牌、组队、计票、任务结算及刺杀。每位玩家可独立切换简体中文和英文。

## 选择游戏方式

| 首页入口 | 适合的玩法 |
| --- | --- |
| **单人练习** | 输入昵称、选 5–10 人桌，空位自动补 AI，准备后开局。规则和策略在本机浏览器运行，IndexedDB 保存进度。刷新后可点“继续单人练习”。 |
| **创建房间** | 与朋友分设备玩。把六位房间码或邀请链接发给朋友，等真人入座后，可添加 AI 补足人数。 |
| **加入房间** | 输入房间码或打开邀请链接，以自己的昵称入座。每位玩家独立选择界面语言。 |

人机默认普通难度。房主可逐席设置难度及性格，包括缺少新线索时会选择跳过发言的沉默型。单人练习存档只存在当前浏览器，清除网站数据会删除存档。多人房间的身份、投票和结算由服务端验证。

## 开始一局

1. 在大厅点击空椅即可入座，点击 AI 可直接换座。点真人昵称发起私密换座请求，对方同意后才交换。发起者可撤回，45 秒未处理自动失效。房主可安排 AI、调整人数或提议随机排座，所有真人同意后才执行。满员且全员准备后开局，座号随即锁定。
2. 打开**秘密身份确认**，查看角色、目标及自己的开局线索并确认。之后点本人昵称旁的角色标签即可查看详情，包括依法可见的队友、候选人或湖中仙女查验结果。
3. 队长点击圆桌上的座位选人并公开**初始队伍**。顺时针发言从队长下一席开始，每个座位发言一次，由队长最后总结。八人局若 4 号带队，则依次为 5、6、7、8、1、2、3，最后回到 4。真人点击**结束我的发言**交棒。默认不限时，房主可在大厅设置每人 5–300 秒。
4. 队长可调整名单并**确认最终队伍**。所有人秘密投票，全员交齐后一起翻牌。结果面板默认停留 8 秒，显示每人的票与下一阶段。关闭自己的面板只影响本机显示。严格过半赞成才通过，平票视为否决。否决后换队长重新提名，同一轮连续五次否决，坏人获胜。
5. 任务结果面板只公布队伍、成功与失败牌总数、失败门槛和比分。7–10 人局第四项任务需两张失败牌。三次任务成功进入刺杀，刺中梅林则坏人胜；三次任务失败则坏人直接获胜。

**本桌的定制开局规则。** 刺客、莫甘娜、莫德雷德和普通爪牙可在自己的身份详情中看到非奥伯伦坏人队友的具体角色，例如“3 号 Elian · 莫甘娜”。经典实体规则仅要求这些队友互认。奥伯伦和其他坏人开局互不认识。梅林看得见除莫德雷德外所有坏人的阵营，包括奥伯伦。派西维尔看到相同标记的梅林候选人，没有莫甘娜时直接认出梅林。普通忠臣没有额外开局线索。真人和 AI 使用相同的认人规则。

**看圆桌与记录。** 桌边的座号与昵称一一对应，座位高亮区分队长、任务成员和当前获准发言者。声音活动另有指示。顶部显示进度，底部栏提供当前操作、麦克风、扬声器和设置。桌面右侧的记录栏独立滚动，手机上点“对局记录”打开抽屉。按任务和提名次数查看队长、初选与最终名单、公开表决和匿名任务牌数。仙女标记的传递公开，查验结果仅查验者可见。

联机对局中掉线仍保留原座位。房主可提前开启掉线托管；本人返回后取回原角色和控制权，已经提交的决定继续有效。

[中文大厅](public/screenshots/lobby.jpg) · [英文手机大厅](public/screenshots/mobile-lobby.jpg) · [五人圆桌](public/screenshots/waiting-room.jpg) · [手机组队](public/screenshots/mobile-game.jpg) · [终局](public/screenshots/endgame.jpg)

## 听 AI 发言、提问或与朋友通话

- 房主选“文字与朗读”或“互动语音”后，每台设备点一次**开启 AI 声音**，用**试听**检查输出。之后按顺序自动朗读与字幕一致的普通话或英语，可暂停、跳过、重听、逐席调整音量和静音。游戏优先使用设备上的相应语言声音；缺少可用声音时，下载随游戏提供的语音引擎和字典，在设备上合成。
- 试着输入“三号，你为什么上次反对，现在又带我？”AI 在获准发言时核对已揭晓的票、两次名单和公开说法后回答。互动语音模式中，支持语音识别的浏览器可经本人同意，将**自己的麦克风**输入变成可编辑的草稿。确认发送后，AI 才会看到文字。识别可能需要联网并将音频发送给浏览器厂商；麦克风权限和浏览器支持程度因设备而异，随时可以改用文字。游戏不录音。
- 在底部语音栏加入，可只听、开麦或调整音量。大厅与终局复盘开放全桌交流。正式组队时只有队长或轮到的发言者能发送语音和文字，其余人收听。身份确认、组队投票、任务出牌、两种结果揭晓和仙女查验期间静音。刺杀时仅坏人可在专属频道交谈。好人看不到私聊的参与名单、声音活动和内容。
- 麦克风由本人开启。选中“轮到我时自动恢复开麦”后，先前已授权的麦克风可在获准时恢复，手动静音会优先保留。无法接通语音时仍可按发言顺序打字。房间状态和语音信令优先使用 WebSocket，音频通过 WebRTC 传输。公共部署使用 STUN 辅助直连，运营者可配置已有 TURN 中继。
- 本机练习加载资源后，游戏决策和存档均在设备上进行。内置人机与普通话、英语的本机朗读不产生按次 AI 或 TTS 费用。联机房间的服务器、数据库、资源下载与可选 TURN 中继仍受各自配额和网络条件影响。

[问答实例、推理与识别边界](docs/dialogue.md) · [语音、策略与成本](docs/voice-ai.md) · [模拟结果与复现](docs/simulation/README.md)

## 本地运行

使用 Node.js 24 或更高版本。在项目根目录安装锁定依赖并运行以下命令。游戏服务器使用 Node 内置 SQLite，无需数据库账号。

```sh
npm ci
npm test
npm start
```

`npm start` 会准备本机普通话与英语语音资源。在浏览器打开 `http://localhost:8787`。同一网络的其他设备可以使用运行服务器的电脑的局域网 IP 和端口（若系统防火墙允许）。跨设备使用麦克风时请通过 HTTPS 访问。如需更换端口，可运行 `node server/local.mjs --port 9090`。本地房间数据保存在 `.data/avalon.sqlite`。只运行静态文件服务器无法处理联机操作。

## 功能

| 部分 | 实现 |
| --- | --- |
| 房间 | 独立房间号与邀请、昵称入座、准备/在线状态、开局前调整设置及移除成员、原设备重连 |
| 角色与规则 | 八种角色、基础/推荐/自定义阵容、逐人可见的身份信息、7–10 人局第四项任务的双失败门槛 |
| 游戏主持 | 队长轮换、组队、严格多数表决、匿名任务统计、刺杀、终局翻牌与重新开局 |
| 可选玩法 | 湖中仙女、自由任务顺序。组合使用时，完成第 2、3、4 次任务后触发仙女，前提是游戏继续 |
| 游戏辅助 | 房间聊天、系统消息、公开投票记录、私人标记以及双语规则查询 |
| 语言 | 界面、规则与系统事件按本机语言显示。昵称和聊天保留玩家输入的原文 |
| 扩展范围 | 经典阵容与胜负规则、本桌定制坏人认人、上述两个可选变体。跨游戏的剧情牌扩展未实现 |

## 运行中的仓库如何发布

1. 在 `main` 修改前端和测试并推送。**Test and prepare GitHub Pages** 运行规则与 API 测试，再将 `public/` 同步至专用发布分支 `gh-pages`，写入 API 来源。已有工作流和 Git 历史保留。
2. 工作流在 `gh-pages` 上显式触发 **Publish Pages and verify live game**，以满足 `github-pages` 环境的分支限制。GitHub 在默认分支登记该工作流，并执行 `gh-pages` 上的版本。若修改发布逻辑，维护者应同步更新两个分支中的工作流。普通前端更新只需提交到 `main`。
3. 发布完成后工作流访问 GitHub 返回的正式 Pages 网址，使用五个独立 Chromium 会话创建一局测试房，完成刺杀、再开一局并退出所有测试席位。**Actions** 中可以查看运行记录和截图。若仅需重跑部署或线上验收，手动运行 **Publish Pages and verify live game**，分支选择 `gh-pages`。

## 在新仓库启用 Pages

1. 上传完整源码至 `main`，启用 Actions。GitHub Free 可在公开仓库使用 Pages。默认使用本项目已上线的后端；如需要独立运营房间数据，先按下节部署自己的 Worker，然后在 **Settings → Secrets and variables → Actions → Variables** 设置公开的 `AVALON_API_ORIGIN`。
2. 以具有工作流写入权限的维护者身份，建立专用 `gh-pages` 分支。首次提交包含 `public/` 中的网页文件（置于该分支根目录）、`.nojekyll`，以及从 `main` 复制的 `.github/workflows/publish.yml`。可使用下列命令从干净的 `main` 检出目录初始化新的发布分支；仅用于目标仓库尚无该分支的情况。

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

3. 在 **Settings → Pages** 检查发布来源已启用。此项目使用 `gh-pages` 的根目录作为发布分支。若新仓库尚未启用，请选 **Deploy from a branch → gh-pages → /(root) → Save**。当 `github-pages` 环境限制可发布分支时，允许 `gh-pages`。仓库/组织的 Actions 与分支规则应允许工作流写入该专用分支并触发另一个工作流。
4. 在 **Actions → Test and prepare GitHub Pages → Run workflow** 选择 `main`。随后打开 **Publish Pages and verify live game** 的结果查看正式网址和线上验收。以后每次推送 `main` 都会自动更新。

## 可选：使用自己的数据库和 API

1. 在源码目录登录有权限的 Cloudflare 账号并创建本项目专用数据库。如同名资源已存在，使用新名称。

   ```sh
   npx wrangler@4 login
   npx wrangler@4 d1 create avalon-rooms
   ```

2. 将 `wrangler.example.jsonc` 复制为 `wrangler.jsonc`，写入返回的数据库 ID，保留绑定名 `DB`。将 `ALLOWED_ORIGINS` 设为前端的 HTTPS 来源（例如 `https://你的用户名.github.io`）。域名后不加仓库路径或斜杠。

   ```sh
   npx wrangler@4 d1 migrations apply avalon-rooms --remote --config wrangler.jsonc
   npx wrangler@4 deploy --config wrangler.jsonc
   ```

3. 将部署返回的 Worker HTTPS 来源填写为 GitHub 仓库变量 `AVALON_API_ORIGIN`，重新运行 `main` 的准备工作流。该变量是公开地址，不应包含部署令牌或数据库凭证。静态页面由 Pages 分发，服务端授权、身份和房间状态保存在 Worker 与 D1。

## 结构、测试与维护

- `public/` 为浏览器界面、美术及本地语言资源；`server/game.mjs` 定义游戏状态机和分玩家视图；`server/api.mjs` 负责身份校验和数据库操作；`drizzle/` 保存 SQL 迁移。
- `npm test` 运行 Node 自动化测试。`test/browser/` 提供连接到已有游戏网址的 Playwright 跨会话验收测试。先在测试环境运行；它会实际创建一局游戏。GitHub 上的 **Browser acceptance** 工作流会自动启动临时数据库运行此测试，并生成桌面和手机视口截图。
- 更新规则时，同时更新状态机、两种语言的游戏说明与测试。先运行 `npm test`，有数据库变更时先测试并应用新编号的迁移，再发布兼容旧客户端的 Worker，最后推送前端。使用 Cloudflare 的部署记录、D1 用量和 GitHub Actions 日志排查发布问题。
- 详见[实际测试记录](docs/test-results.md)、[状态机和数据边界](docs/architecture.md)、[免费额度及估算](docs/operations.md)、[素材说明](docs/credits.md)。项目自编代码使用 [MIT 许可证](LICENSE)，随附的 Spellophone 与 eSpeak NG 语音组件适用各自的开源许可证。
