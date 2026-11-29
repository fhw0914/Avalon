# 圆桌语音与人机 / Voice and bots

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

## 语音在哪些阶段开放 / When players can talk

| 阶段 / Phase | 权限 / Channel |
| --- | --- |
| 大厅、终局 / Lobby, end | 全桌自由发言 / Open table |
| 身份确认、任务出牌、仙女查验 / Reveal, Quest cards, Lady | 暂停 / Paused |
| 组队、任务结算后回到组队 / Proposals, discussion after a Quest | 自由或按座位顺序，5–300 秒/人，一轮后自由讨论 / Open or timed turns, then open discussion |
| 组队投票 / Team vote | 默认暂停，可在开局前开启 / Off by default, configurable before play |
| 刺杀 / Assassination | 仅坏人可加入 / Evil seats only |

每人主动加入语音，可只听、选择输入设备、测试自己的麦克风、调节其他玩家音量。发言光环根据本机接收或采集的音频电平生成。每位听者在“AI 发言”中点击“开启 AI 声音”，即可自动收听之后的发言，也可先点“试听”。朗读优先选用设备自带、明确标为本地的对应语言声音；缺少这种声音时，游戏会下载本站提供的离线引擎，在本机合成普通话或英语。听者可以逐席调整音量和静音，也可以暂停、跳过或重听。轮到 AI 的正式发言会等待已开启朗读的在线听者播放完毕或主动跳过；断线和超时会释放等待。互动语音仅识别自愿参与者自己的输入，先生成可编辑草稿，确认发送后才进入公开讨论。文稿作为聊天消息保存在房间中，其他人机只能分析自己可见的消息。游戏不保存语音录音。

Players opt into room audio. Listen without a microphone, select and test an input, and adjust individual voices. Activity indicators measure the local audio signal. Select **Enable AI voices** once to hear subsequent lines automatically. **Test audio** plays a short sample. The game uses an explicitly local voice in the selected language, or synthesizes English or Mandarin on-device with its bundled engine. Individual volume, mute, pause, skip and replay are available in the AI voices panel. The speaking turn waits for enrolled listeners to finish or skip, subject to disconnect and timeout recovery. Interactive dictation requires individual consent and browser support. Review and send the draft to share it. Dictation may pass audio to the browser vendor. The application stores submitted chat but does not record microphone or peer audio. [Browser speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)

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

The browser exchanges WebRTC audio directly with eligible peers. The HTTPS Worker authenticates signaling using the same seat token and D1 room state as the game. Voice registrations, signaling messages and channel epochs are scoped to the room, seat, browser registration and game phase. Re-entry to a private discussion requires a new authorized connection. In a mesh, the endpoints necessarily know their own peer connection details. Access control cannot prevent an authorized participant from independently repeating what they heard.

十人自由讨论最多有 45 对连接，每人最多发给 9 位同桌。顺序发言时只需连接当前发言人与听众。点对点方案免去媒体服务器；手机、上行带宽以及严格 NAT 会影响效果。SFU 可让发言者只上传一份音频，再由服务端转发，但需要持续运营媒体服务。TURN 解决直连受限的问题，仍需承载中继流量。

The public deployment uses Cloudflare's free STUN endpoint for address discovery. A TURN relay or SFU has not been provisioned for this release. Restricted school, corporate, cellular or symmetric NAT networks may block some peer pairs. Worker calls, D1 operations and end-user bandwidth still count against the relevant hosting and network plans. See [hosting quotas](operations.md) and [Cloudflare's STUN/TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/).

### 十人房的负载 / Ten-seat load

十人全部加入后，每台设备最多维持九条连接。测试在十个经过认证的座位间投递了 90 个有方向的消息；公开 STUN 只帮助发现连接地址，音频带宽取决于实际连接和设备。服务器按批收发信令，最多每批 36 条、请求体 120 KiB。在数据库适配器测试中，满批投递同时遇到房间更新时，一个请求执行 9 条 SQL，单条最多使用 18 个绑定参数。稳定连接的普通查询执行 4 条 SQL 且不写入。Cloudflare D1 免费版的对应上限是每次 Worker 调用 50 条查询、每条查询 100 个绑定参数。[D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

After a bounded negotiation burst, voice clients refresh their 20-second admission lease every eight seconds. Ten settled clients therefore issue about 4,500 voice requests per hour, excluding ordinary game polling, new peers, phase changes and retries. AI read-aloud uses a single completion acknowledgment when needed. No speech progress request is sent per word or second. Solo practice makes no game or voice signaling requests. This is an estimate from the polling interval. The Workers Free plan includes 100,000 requests per account per day; the D1 Free plan includes 5 million row reads and 100,000 row writes per day. Ten players fit the per-request database limits, but repeated long sessions can exhaust daily quotas. Use the provider dashboard for actual requests, row operations, compute time and storage. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

未续约的成员在 20 秒后从接收者名单消失。信令有效期为 90 秒。活跃房间以有索引的小批清理过期记录；完全停止访问时，过期数据可能留在磁盘，后续清理前也无法通过接口读取。Browser-to-browser media never enters either signaling table. Provider-managed database backups may retain previous table contents under the operator's retention policy.

### 配置自己的中继 / Optional self-hosted TURN

1. Use an existing coturn service with time-limited REST authentication, a configured realm, reachable ports, and a valid TLS certificate for `turns:`. Align the server clock with the game backend. Costs depend on the relay host and traffic.
2. Set `TURN_URLS` on the game Worker to the public relay URLs (comma separated). Put the relay's matching signing key in the **server secret** `TURN_SHARED_SECRET`. To override discovery set `STUN_URLS`. Never put the signing key in Pages, the public config or the repository. The backend returns short-lived client credentials to admitted players.
3. Apply all numbered D1 migrations to the existing database, deploy the compatible Worker with its existing `DB` binding, then deploy Pages. The Node development server applies pending SQLite migrations on startup. Start new rooms on both web origins and confirm that a mobile client can exchange audio while using a different network.

[模拟数据 / Simulation](simulation/by-difficulty.csv) · [测试记录 / Test coverage](test-results.md)
