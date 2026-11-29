# 阿瓦隆 · 圆桌议会

**[进入阿瓦隆 · GitHub Pages](https://fhw0914.github.io/Avalon/)** · [备用游戏入口](https://avalon-round-table-online.surprisingharp8.chatgpt.site) · [GitHub 仓库](https://github.com/fhw0914/Avalon)

Pages 已上线并通过在线创建房间、跨来源加入房间的实测。两个网址共用同一游戏后端。恢复原有座位时请使用原来的网址、浏览器与设备。

[English README](README.en.md)

每桌 5–10 个座位，可以全是真人，也可以由人机补足。房主选择人数与角色组合，系统负责发牌、组队、计票、任务结算及刺杀。每位玩家可独立切换简体中文和英文。

## 一个人也能开局

创建 5 人房，在等待室补满 4 名人机，将自己的座位设为准备后开始。普通难度适合第一局。朋友也能先凭链接加入，再由房主补齐空位。房主可以分别调整各人机的难度与性格。

## 和同桌说话

在房间的语音面板加入语音，然后选择是否开启麦克风。可以只听，也可以调节或静音某一位玩家。推荐戴耳机。自由发言适合朋友局；顺序模式有发言人、倒计时和提前结束按钮。组队投票默认暂停，任务执行与湖中仙女查验期间也会暂停。进入刺杀环节后，坏人座位才能加入专属讨论。

房主选择朗读模式后，支持语音合成的设备会读出新发言。每位玩家可在个人设置中关闭全部朗读或静音某个人机。互动模式下，可以自愿口述、核对文字并发送公开发言。浏览器的语音识别可能使用厂商的在线服务。游戏默认关闭转录，文字玩法随时可用。

[语音连接、策略、公平性与成本](docs/voice-ai.md) · [模拟统计（CSV）](docs/simulation/by-difficulty.csv)

## 开始一局

1. 一人打开游戏、创建房间并输入昵称。将邀请链接或房间码发给朋友。
2. 房主在等待室确认人数、角色与可选规则。其他人加入后，所有人点击准备，房主开始对局。
3. 私下查看并确认身份。所有人确认后，当前队长提名任务队员，大家讨论并秘密表决。
4. 三次任务成功后由刺客指认梅林。三次任务失败或同一轮五次提案被否决，坏人立即获胜。
5. 同一浏览器刷新后可恢复原座位。房主可在开局前开启掉线托管，超时后由普通难度人机代打。本人返回时取回同一座位，已提交的决定继续有效。请保留原浏览器的网站数据。

实机界面截图： [中文大厅](public/screenshots/lobby.jpg) · [英文手机大厅](public/screenshots/mobile-lobby.jpg) · [五人圆桌](public/screenshots/waiting-room.jpg) · [手机组队](public/screenshots/mobile-game.jpg) · [终局](public/screenshots/endgame.jpg)。

## 本地运行

使用 Node.js 24。在项目根目录运行以下命令。游戏服务器使用 Node 内置 SQLite，无需数据库账号。

```sh
npm test
npm start
```

在浏览器打开 `http://localhost:8787`。同一网络的其他设备可以使用运行服务器的电脑的局域网 IP 和端口（若系统防火墙允许）。如需更换端口，可运行 `node server/local.mjs --port 9090`。本地房间数据保存在 `.data/avalon.sqlite`。只运行静态文件服务器无法处理联机操作。

## 功能

| 部分 | 实现 |
| --- | --- |
| 房间 | 独立房间号与邀请、昵称入座、准备/在线状态、开局前调整设置及移除成员、原设备重连 |
| 角色与规则 | 八种角色、基础/推荐/自定义阵容、逐人可见的身份信息、7–10 人局第四项任务的双失败门槛 |
| 游戏主持 | 队长轮换、组队、严格多数表决、匿名任务统计、刺杀、终局翻牌与重新开局 |
| 可选玩法 | 湖中仙女、自由任务顺序。组合使用时，完成第 2、3、4 次任务后触发仙女，前提是游戏继续 |
| 游戏辅助 | 房间聊天、系统消息、公开投票记录、私人标记以及双语规则查询 |
| 语言 | 界面、规则与系统事件按本机语言显示。昵称和聊天保留玩家输入的原文 |
| 扩展范围 | 当前支持经典版与上述两个变体。跨游戏的剧情牌扩展未实现 |

## 运行中的仓库如何发布

1. 在 `main` 修改前端和测试并推送。**Test and prepare GitHub Pages** 运行规则与 API 测试，再将 `public/` 同步至专用发布分支 `gh-pages`，写入 API 来源。已有工作流和 Git 历史保留。
2. 工作流在 `gh-pages` 上显式触发 **Publish Pages and verify live game**，以满足 `github-pages` 环境的分支限制。GitHub 在默认分支登记该工作流，并执行 `gh-pages` 上的版本。若修改发布逻辑，维护者应同步更新两个分支中的工作流。普通前端更新只需提交到 `main`。
3. 发布完成后工作流访问 GitHub 返回的正式 Pages 网址，使用五个独立 Chromium 会话创建一局测试房，完成刺杀、再开一局并退出所有测试席位。**Actions** 中可以查看运行记录和截图。若仅需重跑部署或线上验收，手动运行 **Publish Pages and verify live game**，分支选择 `gh-pages`。

## 在新仓库启用 Pages

1. 上传完整源码至 `main`，启用 Actions。GitHub Free 可在公开仓库使用 Pages。默认使用本项目已上线的后端；如需要独立运营房间数据，先按下节部署自己的 Worker，然后在 **Settings → Secrets and variables → Actions → Variables** 设置公开的 `AVALON_API_ORIGIN`。
2. 以具有工作流写入权限的维护者身份，建立专用 `gh-pages` 分支。首次提交包含 `public/` 中的网页文件（置于该分支根目录）、`.nojekyll`，以及从 `main` 复制的 `.github/workflows/publish.yml`。可使用下列命令从干净的 `main` 检出目录初始化新的发布分支；仅用于目标仓库尚无该分支的情况。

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
- 详见[实际测试记录](docs/test-results.md)、[状态机和数据边界](docs/architecture.md)、[免费额度及估算](docs/operations.md)、[素材说明](docs/credits.md)。项目代码使用 [MIT 许可证](LICENSE)。
