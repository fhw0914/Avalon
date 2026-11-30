# 圆桌语音与人机 / Voice and bots

[V5 当前托管、保护阈值、两种发言模式与真机验证范围 / Current V5 hosting, resource limits, discussion modes and physical-device test scope](V5.md)

## 怎么开桌 / At the table

| 人数 / Seats | 房主操作 / Setup |
| --- | --- |
| 1 真人 + 4 AI | 选五人桌，补满空位，自己准备并开局。Create a five-seat table, fill it, ready up and start. |
| 3 真人 + 4 AI | 选七人桌，让两位朋友加入，再补四位人机。Seat all three humans before filling the table. |
| 6 真人 + 4 AI | 选十人桌，让五位朋友加入，再补四位人机。Use a ten-seat room with six people and four bots. |
| 全真人 / All human | 保持人机数为零。Leave the bot count at zero. |

人机座位有标记并自动准备。统一难度适合快速开局，逐席设置适合混合难度。掉线托管默认关闭，可以预设等待 15–600 秒。返回原网页、使用原浏览器并保留网站数据，即可取回原来的座位。等待期间与托管期间均保留身份、查验和已提交的决定。

Bot seats are labeled and ready automatically. The host can use one difficulty across the table or change individual seats. Optional disconnect takeover uses a Normal bot after the configured grace period. Resume from the same origin and browser with the saved seat token. Accepted choices survive the handover.

**单人练习** 在此浏览器的独立 Worker 中运行，存档放在本机 IndexedDB。打开练习时要先加载网页和引擎文件，之后开始、投票、任务、AI 决策和存档均在设备内完成。刷新仍可恢复同一座位及身份，清除网站数据会删除该设备的练习存档。练习不创建可邀请的房间；与朋友同玩请用“创建房间”。

The solo worker uses the same game transitions, per-seat views and bot strategy as online play. Its save is local to the current browser profile and website origin. The local device owner can inspect their solo save with developer tools. In multiplayer, the authoritative state stays server-side and only a player's filtered view reaches their device. The game downloads the English and Mandarin speech-engine assets from the game site when needed. The subtitle stays on the listener’s device. Browser-provided dictation can require a separate network connection to the recognition provider after the player consents.

## 语音与文字权限 / Voice and text permissions

| 阶段 / Phase | 发言及收听 / Who can speak and listen |
| --- | --- |
| 等待大厅、终局复盘 / Lobby, postgame review | 全体真人可自由开麦、收听或打字。Everyone may talk or type. Voice requires joining the room audio. |
| 初始组队 / Initial team | 队长选人、解释队伍。Only the Leader can speak or post. The other seats listen. |
| 顺序发言 / Clockwise discussion | 从队长下一席开始，仅当前座位可发言或发文字。One speaker at a time, clockwise from the Leader’s neighbor. The others retain receive access. |
| 队长总结与最终组队 / Summary and final team | 队长最后总结并确认队伍。The Leader may change the team before locking it for the vote. |
| 秘密认人、投票、任务出牌、两次揭晓、仙女查验 / Identity, vote, Quest cards, vote and Quest reveals, Lady | 暂停发送和接收实时音频，暂停新发言。Both media directions and new discussion messages close. Past public records stay readable. |
| 刺杀 / Assassination | 包括奥伯伦在内的坏人可私下交谈，由刺客提交目标。Only Evil can join the private channel. Good receives none of its membership, activity, messages or bot speech. |

正式发言默认不限时。允许计时时，每席可设 5–300 秒。当前真人点“结束我的发言”可提前交棒。掉线且未被 AI 接管的发言者有 60 秒重连宽限。若一位在线真人长期没有交棒，房主可在该轮开始五分钟后跳过。组队否决后的下一次提名会按新队长重新排顺序。关闭房间真人语音后，合法轮次仍可打字，AI 使用同一发言顺序。

Turns are untimed unless the host sets a limit. The active speaker can finish early. After a disconnected speaker’s 60-second grace expires, play can pass to the next seat. For an unresponsive online speaker, the host may skip after five minutes. A pending bot line waits for enrolled listeners to finish or skip, with bounded recovery for disconnections or a stalled device. A newly rejected team starts a fresh speaking order at the next proposal.

在底部语音栏加入后可以只听。开启麦克风须本人授权。设置中可选输入设备、测试麦克风与扬声器、调节队友音量，或开启“轮到我时自动恢复开麦”。只有已授权、此前打开过且仍有意开麦的玩家才会自动恢复，主动静音会保留。轮次高亮表示发言权，声音光效来自本机采集或获准收听的音频电平。

Use the bottom toolbar to join, listen, mute the microphone or speakers, and open settings. Automatic microphone return is opt-in and requires a previous grant and an unmuted intention. The board’s speaker highlight identifies the seat with permission. Its separate sound pulse measures actual audio. If the network or device cannot carry audio, type on your turn. The private role badge next to your nickname opens permitted role information and inspections.

每位听者在本机点“开启 AI 声音”，可试听、暂停、跳过、重听或按席调整音量。游戏优先选用设备上的本地语音，在缺少相应语言时使用随站点提供的引擎合成。字幕和朗读使用同一条发言。真人通话默认不录音、不存储、不转写。自愿使用“互动语音”口述时，只识别本人的麦克风，浏览器供应商可能需要联网。玩家先核对草稿，再在自己获准公开发言的时段发送。

Enable AI voices on each listening device. English or Mandarin lines use matching local voices or the bundled synthesis engine. Listeners can test output, adjust volume, pause, skip or replay. Optional dictation requires explicit consent and a supported browser. Only a reviewed draft that the player sends becomes chat. Ordinary live voice has no recording, storage or transcription. [Browser speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)

## 难度与推理 / How difficulty works

| 难度 / Level | 会如何行动 / What changes |
| --- | --- |
| 简单 / Easy | 更看重最近的任务与表态，选择的不确定性较大。Short memory and greater variation in picks. |
| 普通 / Normal | 结合任务、队伍与投票作判断，兼顾角色目标。Balances quest history, teams and votes with role priorities. |
| 困难 / Hard | 综合多轮线索，更认真地权衡谁一起上车、谁支持哪支队伍。Uses more evidence across rounds and weighs combinations more consistently. |
| 专家 / Expert | 枚举人数允许的阵营分配，估算公开结果在不同出牌策略下出现的概率，比较候选队伍。Scores plausible faction assignments and weighs the risk of candidate teams under alternative sabotage patterns. |

性格可以随机分配或手动设置。理性、激进、谨慎、社交、沉默、善变影响发言和决策，并与阵营独立。V3 的定制认人规则同时适用于真人与 AI。刺客、莫甘娜、莫德雷德和普通爪牙可以知道其他非奥伯伦坏人队友的具体角色。奥伯伦与其他坏人不能互认。梅林只看见除莫德雷德外坏人的阵营，包括奥伯伦。派西维尔看到相同标记的候选人；无莫甘娜时只看到梅林。普通忠臣没有额外开局信息。真实的仙女查验只供本次查验者使用。

Under the V3 house rule, eligible Evil bots receive the exact character of each mutually recognized ally. Oberon is excluded in both directions. Merlin receives Evil loyalty only, Percival receives equally marked candidates, and an ordinary Loyal Servant receives no additional opening clues. The strategy gets the same seat-specific projection as its human counterpart, independently of difficulty. Online decisions run on the server, and solo decisions run on the player’s device. The game needs no LLM key. Its bilingual interpreter can compare a statement or a question with public ballots, proposals and Quest totals. Indirect references and irony may require clarification. [Question examples](dialogue.md)


## 网络、隐私及部署 / Transport, privacy and deployment

联机客户端优先使用同房间的已认证 WebSocket。服务器发送版本变化提示，各座位读取自己的状态与发言权限。语音信令也通过同一连接交换，只能投递给当前获准的收件者。WebSocket 失败时，客户端使用原有 HTTPS 接口读取同一份状态和信令，并在后台重连。开局、换座、投票、交牌等游戏操作仍由带请求 ID 的 HTTP 写入提交。

WebSocket is the primary online transport for state reads and addressed signaling. Authentication uses the seat token in the first frame. A revision hint prompts each listener to request its individual projection. Periodic reads also drive deadlines and cover peers on different Worker instances. The existing HTTPS endpoints remain available during reconnection. Neither transport carries microphone audio.

每次阶段或发言人变化都会更新语音授权标识。服务端复核房间、座位、频道、发送与接收权限，按收件人筛选连接对象及 SDP/ICE。顺序发言时仅开放发言者到听众的音频方向。正常客户端会拆除旧连接，在接收端静音且移除旧音轨。好人看不到刺杀频道的名单、活动或 AI 发言，授权坏人仍可讨论。跨房间成员不能获得这些信令。

The service checks the room revision and current epoch before returning peer identities or signals. During turn-based formal discussion it enforces one-way SDP, and the official client independently checks each remote sender before playing a track. On a phase change the official client closes obsolete connections. Two modified clients that collude can keep an earlier direct connection or communicate outside the app. An authorized listener can also repeat or record what they heard on another device.

| 路径 / Path | 运维边界 / Operating characteristics |
| --- | --- |
| 直接 ICE + STUN / Direct ICE with STUN | 当前公共部署使用 Cloudflare STUN 帮助发现可达地址，音频点对点传输。Opposing NATs, firewalls or restricted cellular networks can still prevent a route. |
| 现有 TURN 中继 / Existing TURN relay | 后端可为已有中继签发短期凭证。A reachable relay can carry encrypted WebRTC packets when direct ICE fails. Peers still control their media. Relay bandwidth is an operator expense. |
| 服务端转发 / SFU | 媒体服务器可按阶段和频道授权转发，并让发言者只上传一份音频。An SFU could revoke media centrally, but adds hosting, egress, monitoring and availability requirements. No paid relay or SFU was provisioned. |

### 十人房的负载 / Ten-seat load

大厅或复盘中，10 名真人全员入语音时最多有 45 对点对点连接，每人最多连接 9 位同桌。独占发言期间最多有 9 对发言者与听众之间的连接。应用按批交换信令，单批最多 36 条，消息体最大 120 KiB。语音租约为 20 秒，失效的接收端会从名册移除，单条信令 90 秒后失效。活跃房间以有界批次清理过期记录。音频从不进入注册或信令表。

After negotiation, clients renew their voice admission about every eight seconds. Ten connected seats produce roughly 4,500 logical voice syncs per hour, plus negotiation, phase changes, retries and ordinary state reads. With WebSocket these are application messages. D1 access and fallback HTTP requests have separate quota effects. Measure actual room traffic in the hosting dashboard. Acknowledging bot narration requires completion or skip, with no per-word progress messages. Solo practice uses local state and generates no room or voice signaling requests. [Operating costs](operations.md) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

### 配置自己的中继 / Optional self-hosted TURN

1. Use an existing coturn service with time-limited REST authentication, a configured realm, reachable ports, and a valid TLS certificate for `turns:`. Align the server clock with the game backend. Costs depend on the relay host and traffic.
2. Only for an existing relay whose costs the operator has verified are unmetered, set `TURN_COST_MODE=unmetered`. Set `TURN_URLS` on the game Worker to the public relay URLs (comma separated). Put the relay's matching signing key in the **server secret** `TURN_SHARED_SECRET`. To override discovery set `STUN_URLS`. Never put the signing key in Pages, the public config or the repository. The backend returns short-lived client credentials to admitted players.
3. Apply all numbered D1 migrations to the existing database, deploy the compatible Worker with its existing `DB` binding, then deploy Pages. The Node development server applies pending SQLite migrations on startup. Start new rooms on both web origins and confirm that a mobile client can exchange audio while using a different network.

[模拟数据 / Simulation](simulation/by-difficulty.csv) · [测试记录 / Test coverage](test-results.md)
