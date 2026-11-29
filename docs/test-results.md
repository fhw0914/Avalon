# 测试记录 / Verification record

## 实时语音与人机升级 / Voice and bots

Node.js 24 的 61 项规则、策略、Web Speech 客户端和 SQLite 集成测试全部通过。另将独立生产 Worker 加载到使用 SQLite 的测试宿主，验证了单人加四位人机的建房、凭证授权的语音入口、麦克风权限策略和源码下载。两份旧版房间数据分别保留了旧大厅以及投票中的身份、已投选票和历史聊天。

| 项目 / Scope | 验证 / Evidence |
| --- | --- |
| 人数与规则 / Seats | 5–10 人全部 45 种至少有一名真人的人数组合；6 局混合引擎测试走到终局。All supported human/bot seat splits, plus six complete mixed engine games. |
| 身份与并发 / Privacy and concurrency | 逐座可见信息、八角色盲区、匿名任务、刺杀频道、掉线托管、重连以及并发写入均有回归测试。Seat views, sealed choices, allowed channels, takeovers and competing requests use the real game validator. |
| 难度 / Strategy | 同一批 288 个开局在四个难度各跑一遍，共 1,152 个终局。非法操作 0 次。[定义、结果与复现 / Definitions, results and reproduction](simulation/README.md) |
| 媒体 / Media | 信令单测检查十人之间的 90 个单向收件路径。浏览器工作流另外用可识别的音频检查每条媒体路径、顺序发言、静音、刷新与刺杀权限。Signaling alone does not establish receipt of audio. |
| 人机语音 / Bot speech | 通过注入的浏览器语音接口验证中英朗读的范围、静音、口述许可、草稿核对以及换阶段时丢弃待处理内容。In-device OS speech voices and vendor recognition services require separate equipment and language support. |

两组混合浏览器对局在快速模式下完成了刺杀与终局。1 名模拟真人 + 4 名人机耗时 23.91 秒，6 名模拟真人 + 4 名人机耗时 16.23 秒。真人位由测试脚本立即操作，实际聚会的讨论时长由玩家决定。iPhone 13 配置的 WebKit 验证了触控布局、独立语言切换、无麦克风时的只听与文字操作。[对应运行 / Recorded run](https://github.com/fhw0914/Avalon/actions/runs/46249414501)

独立 Chromium 进程使用 48 kHz 单声道测试麦克风。已验证音频经过顺序发言交接、恢复自由发言、任务与查验静音、刺杀专属频道及终局重新开放。十人测试分别读取每个接收座位的 RTP 包数、解码后波形和对端特有的音调；某些浏览器没有提供累计音频能量统计。[阶段验证 / Phase verification](https://github.com/fhw0914/Avalon/actions/runs/46249627599)

十人语音实测使用十个独立 Chromium 进程和十个不同音调的原生单声道 WAV 测试输入。每个座位收到其余九人的音调，90 条单向路径都测得 RTP 包和解码后的有效波形。关麦与恢复、扬声器静音、单人音量、单人静音、手机视口刷新后重连也已通过。测试运行在云端，未覆盖十部实体手机或跨运营商 NAT。[十席逐路音频实测 / Per-peer media run](https://github.com/fhw0914/Avalon/actions/runs/46249852599/job/141305383019)

[浏览器运行记录 / Browser runs](https://github.com/fhw0914/Avalon/actions/workflows/voice-ai.yml) · [复现测试 / Test code](../test/browser/voice_ai.py)

## 首版基线 / Original release checks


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
