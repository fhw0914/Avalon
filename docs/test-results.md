# 测试记录 / Verification record

在 Node.js 24.22.3 上运行 `npm test`，27 项通过，0 项失败，0 项跳过。其中 23 项为规则测试，4 项为带真实 SQLite 存储的 API 集成测试。The recorded Node run passed all 27 tests. The five-player integration match used five independent HTTP credentials.

| 实测范围 / Executed coverage | 结果 / Result |
| --- | --- |
| 5、6、7、8、9、10 人的席位、阵营、任务人数、角色视野 / Every supported count, deck, team size and private knowledge | 通过 / Passed |
| 主持人权限、提案、全员准备、角色配置及开局 / Host-only administration, readiness, seat and role constraints | 通过 / Passed |
| 平票、连续五票否决、严格多数、轮换与否决重置 / Tie, five rejections, strict majority, rotating leader and rejection reset | 通过 / Passed |
| 匿名提交、好人不可破坏、队员权限、重复与旧阶段操作 / Anonymous cards, protected actions, stale submissions | 通过 / Passed |
| 7–10 人第 4 项任务分别打出 0、1、2 张失败牌；5–6 人第 4 项任务一张失败牌 / Fourth Quest thresholds, including Targeting | 通过 / Passed |
| 三次失败、刺客刺中和刺错梅林 / Three failures and both assassination outcomes | 通过 / Passed |
| 湖中仙女的私密信息、传递限制、任务顺序和任务 5 的解锁 / Private Lady information, valid transfers and the Quest 5 restriction | 通过 / Passed |
| 五个 HTTP 会话完成完整对局，主持人掉线、原身份重连、同时存在多个房间 / Full five-client HTTP match, reconnect, offline host and independent rooms | 通过 / Passed |
| SQLite 持久化重启、10 人并发提交、版本冲突重试 / Persistent restart and ten-way command races with version retries | 通过 / Passed |

### 浏览器实测 / Browser verification

在托管预览上运行五个分别持有独立座位凭证和存储空间的浏览器游戏界面，共用真实游戏 API 与 SQLite。9 步端到端验收全部通过：桌面和 390 px 手机宽度、建房与两种入房方式、聊天和准备、私密认人、刷新后身份恢复及独立切换语言、三次组队投票与任务出牌、刺杀和所有客户端的终局同步，再开一局。五个界面在同一个 Chromium 进程运行。截图保存在 `public/screenshots/`。所有玩家均为本次验收创建的测试席位。

Five browser clients with independent seat credentials and storage completed a full UI match in the managed preview. Both desktop and 390 px layouts, room-code and invite joining, chat, role reveal, language switching, refresh recovery, voting, quest resolution, assassination and rematch passed. See the [browser test instructions](../test/browser/README.md).

GitHub Actions 的 **Browser acceptance** 已成功运行五个相互隔离的 Chromium 浏览器会话。它在临时数据库上验证桌面、手机视口和中英文切换，使用实际界面走完五人局。正式 GitHub Pages 网址也已验证创建房间和通过独立会话跨来源加入。每次发布后，**Publish Pages and verify live game** 会另外对正式网址执行完整的五人验收。结果与截图以该次运行记录为准。未在五台真实手机上同时测试。

The **Browser acceptance** workflow passed with five independent Chromium profiles against the ephemeral test server. Production Pages room creation and cross-origin joining also passed. **Publish Pages and verify live game** separately runs a full match against each published release and records that run's result and screenshots. [GitHub Actions](https://github.com/fhw0914/Avalon/actions) · [Production site](https://fhw0914.github.io/Avalon/)
