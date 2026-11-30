# 测试记录 / Verification record

## V5 跨设备语音与费用保护 / Cross-device audio and quota controls

本版从每个独立浏览器的系统音频输出端采样，逐个检查其余座位的专属音调，同时验证阶段切换、个别静音、断线重连和禁止跨房传输。示波器有波形、麦克风获准、轨道解码或 ICE 已连接都不会单独判为通过。使用桌面和手机视口的 Linux 浏览器仍不能验证实体 iPhone、Android、Mac、Windows 或运营商 NAT。

Acceptance samples independent operating-system speaker sinks, compares each remote seat’s known frequency and checks forbidden or muted sources. Physical handsets, carrier networks and hardware speakers require a separate listening trial. [V5 测试代码 / Checks](../test/browser/audible_voice.py) · [修复记录与运行 / Pull request and runs](https://github.com/fhw0914/Avalon/pull/6) · [截图与费用说明 / Screenshots and cost audit](V5.md)

## V4.1 选座、单屏圆桌与真人语音 / Seating, the game screen and live audio

- 服务端测试覆盖两名玩家同时选择同一空位、并发同意与撤回、申请超时、只向当事人显示请求、全员同意后洗牌，以及开局后的座位锁定。Real SQLite tests race competing seat operations and verify the result and its visibility.
- 四档 AI、5–10 人的 1,152 局模拟独立运行两遍。每遍全部结束，非法操作 0 次，公开 AI 发言 49,079 条。逐局非计时指标两遍一致。[模拟数据 / Simulation](simulation/README.md)
- 浏览器验收按座位读取实际收到的音频，用各席独有的声音区分双向传输、轮流发言、实际静音和跨房隔离。包含十个 Chromium 席位和跨引擎测试。TURN 专项用两个独立客户端强制使用临时 coturn 中继，核对选中的 ICE 路径和两端解码后的音频。A CI relay test is separate from the public site's infrastructure. The WebKit mobile viewport uses a test audio device. Physical iPhones, carrier networks and home routers require separate on-device verification. [实际音频 / Audio tests](../test/browser/voice_ai.py) · [跨浏览器 / Browser engines](../test/browser/cross_voice.py) · [中继 / Relay test](../test/browser/turn_relay.py)
- 桌面截图覆盖 1366×768、1440×900、1920×1080。另有手机圆桌、选座、换座确认、本人身份、发言交接、底栏和语音设置的真实界面。The screenshots capture synthetic players in ordinary game sessions. [V4 截图 / Screenshots](https://github.com/fhw0914/Avalon/tree/qa/round-table-v4-evidence/screenshots)

## V3.0 圆桌与角色互认 / Round table and recognition

角色互认回归覆盖 5–10 席、八种身份、四档 AI 难度、接管和重连。测试分别检查每个席位实际收到的私密字段，并交换观察者无权区分的角色，核对公开视图、AI 推断和发言。普通坏人能认出其他可见队友的具体角色；奥伯伦双向隔离。记录测试检查公开组队票、匿名任务牌总数和私密的湖中仙女查验结果。[身份测试 / Recognition tests](../test/recognition.test.mjs)

两次独立运行的 1,152 局策略模拟得到相同的逐局非耗时指标。所有对局正常结束，共记录 38,820 条公开 AI 发言，非法操作为零。[逐局结果 / Simulation data](simulation/README.md)

圆桌和大厅共用两张背景图。一次冷启动浏览器测量中，1440 像素桌面下载 217,310 字节的场景图，393 像素手机视口下载 59,848 字节，各两次请求。手机使用 Chromium 的四倍 CPU 降速模拟。观测覆盖页面绘制、实际图像响应、可交互控件和降低动态效果设置，未使用实体低端手机。[测量方法 / Measurement](../test/browser/round_checks.py)

浏览器验收使用分别登录的真人测试席位与本机练习席位。每张截图都来自一个合成玩家的实际界面。桌面、手机、组队明细、任务历史、舞台光效与私密互认的验收截图按版本保留。[V3 截图 / V3 screenshots](https://github.com/fhw0914/Avalon/tree/qa/round-table-v3-evidence/screenshots) · [浏览器验收 / Browser acceptance](../test/browser/table.py)

## V2.1 圆桌、私密线索与语音 / Table, private clues and speech

五个相互独立的浏览器席位完成了身份确认、否决后重新组队、三次任务、刺杀和再开一局。测试直接比较每席的服务器响应与界面标记，检查队友、梅林线索和派西维尔候选人只出现在获准看到的人面前。手机宽度、刷新、语言切换和暂时隐藏线索也纳入检查。[五人对局实测 / Five-client browser run](https://github.com/fhw0914/Avalon/actions/runs/46256793884)

单人加四名人机的浏览器练习局在拦截全部房间 API 的情况下，用 103.3 秒完成对局并返回大厅。测试在身份分配后刷新浏览器，确认座位、角色和已知信息可以恢复。联网一人加四名人机、六人加四名人机也分别完成了对局。这里的真人席位由浏览器脚本操作。[单机实测 / Offline practice](https://github.com/fhw0914/Avalon/actions/runs/46256793749/job/141327110076) · [混合十人桌 / Mixed ten-seat game](https://github.com/fhw0914/Avalon/actions/runs/46256793749/job/141327110035)

规则验证遍历 5–10 人局的每个队长位置，覆盖全部 45 种发言顺序。机内回归覆盖八种身份和旧局重连。1,152 局固定种子的策略模拟全部结束，记录 38,835 条公开发言，非法操作为零。浏览器的实际音频输出与文字策略分别验证。识音测试使用合成声音与测试适配器，实体手机的麦克风、扬声器和浏览器供应商的识音质量需要在相应设备上体验。[对话实测 / Dialogue cases](dialogue.md) · [逐局数据 / Simulation results](simulation/README.md) · [语音验证代码 / Audio verification](../test/browser/narration.py)

The screenshot set uses synthetic players and records each screen from a single player's authorized view. The public table never receives a complete role list until the game ends. [圆桌与揭晓截图 / Screenshots](https://github.com/fhw0914/Avalon/tree/qa/immersive-v2-evidence/screenshots)

## 以往版本 / Earlier releases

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
