# 阿瓦隆 · 圆桌议会

**[立即进入游戏](https://avalon-round-table-online.surprisingharp8.chatgpt.site)** · [GitHub 仓库](https://github.com/fhw0914/Avalon)

这个仓库的 Pages 工作流已配好可直接使用的联机后端。在仓库设置中选定 GitHub Actions 作为 Pages 来源即可使用默认后端；只有需要自己运营数据库时才需执行下文的 Cloudflare 配置。

[English README](README.en.md)

5–10 位玩家可用各自的手机或电脑加入同一房间。房主选择人数与角色组合，系统负责发牌、组队、计票、任务结算及刺杀。每位玩家可独立切换简体中文和英文。

## 开始一局

1. 一人打开游戏、创建房间并输入昵称。将邀请链接或房间码发给朋友。
2. 房主在等待室确认人数、角色与可选规则。其他人加入后，所有人点击准备，房主开始对局。
3. 私下查看并确认身份。所有人确认后，当前队长提名任务队员，大家讨论并秘密表决。
4. 三次任务成功后由刺客指认梅林。三次任务失败或同一轮五次提案被否决，坏人立即获胜。
5. 同一浏览器刷新后可恢复原座位。进行中的座位会为离线玩家保留，需要本人回来完成投票、出牌等操作。请保留原浏览器的网站数据。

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

## 部署至自己的 GitHub Pages 与 Cloudflare

需要目标 GitHub 仓库的写权限、启用 Pages 的权限，以及可以创建 D1 和 Workers 的 Cloudflare 账号。下面使用新的专用资源，无需配置 Supabase。前端使用原生 ES 模块便于从任意 Pages 子路径加载。Worker 和 D1 集中验证并保存每一局，静态前端可单独更新。

1. 将源码放入一个空的 GitHub 仓库（如 `avalon-online`），默认分支设为 `main`。GitHub Free 的 Pages 使用公开仓库。游戏运行数据和本地登录信息已在 `.gitignore` 中排除。
2. 在源码目录登录 Cloudflare 并创建独立数据库。若当前账号已有同名资源，请在配置与命令中换用新的专用名称。

   ```sh
   npx wrangler@4 login
   npx wrangler@4 d1 create avalon-rooms
   ```

3. 将 `wrangler.example.jsonc` 复制为 `wrangler.jsonc`。写入上一步返回的数据库 ID，保留绑定名 `DB`。将 `ALLOWED_ORIGINS` 设置为 Pages 的 HTTPS 来源，例如 `https://你的用户名.github.io`，不含仓库路径、结尾斜杠。自定义域名使用该域名的 HTTPS 来源。Worker 名称也应在账号内唯一。

   ```sh
   npx wrangler@4 d1 migrations apply avalon-rooms --remote --config wrangler.jsonc
   npx wrangler@4 deploy --config wrangler.jsonc
   ```

4. 在 GitHub 仓库的 **Settings → Secrets and variables → Actions → Variables** 添加 `AVALON_API_ORIGIN`，值为刚部署的 Worker 的 HTTPS 来源，例如 `https://avalon-online-api.YOUR-SUBDOMAIN.workers.dev`。此项是公开网络地址。部署令牌只用于对应平台的授权流程，切勿填入这个变量。
5. 在 **Settings → Pages → Source** 选择 **GitHub Actions**。向 `main` 推送，或在 **Actions → Test and deploy GitHub Pages → Run workflow** 手动运行。工作流运行测试，将 `public/` 与该后端地址一起打包，发布到部署任务返回的网址；通常为 `https://用户名.github.io/avalon-online/`。
6. 用两个独立浏览器打开该 Pages 链接，测试创建、加入、双向聊天，再邀请其余玩家。创建请求应访问配置的 Worker；若返回来源错误，核对最终访问域名及 Worker 的 `ALLOWED_ORIGINS`。若提示缺少数据表，核对远程数据库 ID 与已执行的迁移。

## 结构、测试与维护

- `public/` 为浏览器界面、美术及本地语言资源；`server/game.mjs` 定义游戏状态机和分玩家视图；`server/api.mjs` 负责身份校验和数据库操作；`drizzle/` 保存 SQL 迁移。
- `npm test` 运行 Node 自动化测试。`test/browser/` 提供连接到已有游戏网址的 Playwright 跨会话验收测试。先在测试环境运行；它会实际创建一局游戏。GitHub 上的 **Browser acceptance** 工作流会自动启动临时数据库运行此测试，并生成桌面和手机视口截图。
- 更新规则时，同时更新状态机、两种语言的游戏说明与测试。先运行 `npm test`，有数据库变更时先测试并应用新编号的迁移，再发布兼容旧客户端的 Worker，最后推送前端。使用 Cloudflare 的部署记录、D1 用量和 GitHub Actions 日志排查发布问题。
- 详见[实际测试记录](docs/test-results.md)、[状态机和数据边界](docs/architecture.md)、[免费额度及估算](docs/operations.md)、[素材说明](docs/credits.md)。项目代码使用 [MIT 许可证](LICENSE)。
