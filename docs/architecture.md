# 结构与数据流 / Architecture

## 部署拓扑 / Deployment

| 组件 / Component | 职责 / Responsibility |
| --- | --- |
| GitHub Pages — `public/` | 分发界面、双语文本及美术。Serves the browser app, translations and artwork. |
| Cloudflare Worker — `server/cloudflare.mjs`, `server/api.mjs` | 接收创建、加入、读取和操作请求。Validates the caller's seat and dispatches each operation to the game engine. |
| Game engine — `server/game.mjs` | 按当前阶段、玩家资格和角色验证操作，按玩家生成视图。Enforces game rules and projects a separate view for each player. |
| Cloudflare D1 — `drizzle/` | 按房间保存权威状态、凭证摘要和版本。Stores room state, hashed credentials and the revision used for concurrent writes. |
| Local adapter — `server/local.mjs` | 本地运行相同的 API、引擎与 SQL 迁移。Runs the same API, engine and migrations against SQLite. |

在线房间优先通过 WebSocket 获取各座位的状态与语音信令。浏览器连接房间的 `/events` 路径，第一帧携带座位凭证。服务器向同房连接推送版本变化提示，客户端再读取自己的私有投影。定时刷新补足跨 Worker 实例的通知，并推进倒计时。WebSocket 不可用或中断时，客户端恢复使用原有带凭证的 HTTP 状态和信令端点。创建、加入和游戏操作仍用 HTTP，请求 ID 用于安全重试。

The authenticated socket carries state and signaling. A revision hint contains only the revision. Each seat fetches its own view. Periodic reads cover different Worker instances and timed transitions. The client retries socket enrollment with backoff and can use the existing HTTPS endpoints while disconnected. The room remains authoritative when the host’s browser goes offline.

## 状态机 / State machine

| 当前阶段 / Phase | 转移 / Transition |
| --- | --- |
| 等待 / Lobby | 玩家自由选空位、与 AI 调换或向真人申请换座。The host may place bots, resize the table and propose a unanimous shuffle. A full, ready room can start. |
| 认人 / Reveal | 私密确认界面显示本人的身份、目标和依法可见的座位。All players confirm their opening information before the first proposal. |
| 初始组队 / Initial team | 队长点座位公开初选名单，只有队长可发言或发送文字。With Targeting, the Leader also chooses an eligible Quest. Quest V requires two prior successes. |
| 讨论 / Discussion | 从队长下一席顺时针逐人发言。Only the active seat may speak or type. A human ends their turn or a configured timer passes it. Turns are untimed by default. |
| 队长总结 / Final team | 队长最后总结、调整队员并锁定最终名单。The Leader has the floor and their final confirmation opens the ballot. |
| 表决与揭晓 / Vote and vote reveal | 全员表决结束后，公开每人选票。The central result panel shows the tally and next phase for eight seconds by default. A strict majority approves. Five consecutive rejections give Evil the win. |
| 出牌 / Quest | 仅队员出牌。Good must play Success. The server counts the cards, discards individual submissions and publishes totals. |
| 任务揭晓 / Quest reveal | 公开任务结果、两种任务牌的总数、失败门槛和比分。Three failed quests give Evil the win. Three successful quests lead to assassination. Otherwise the next leader begins after any required Lady inspection. |
| 湖中仙女 / Lady | 持有者查验符合条件的玩家，结果私发，标记移交。Only the examiner receives the loyalty result. |
| 刺杀 / Assassination | 坏人（含奥伯伦）获得独立讨论频道，好人看不到该频道活动。The Assassin names one Good seat. A hit on Merlin wins for Evil. |
| 终局 / End | 公开身份、组队票与任务汇总，并恢复全桌自由交流。Participants can review the game and return to the lobby for a fresh deal. |

## 开局线索与公开记录 / Opening clues and the public record

| 观察者 / Viewer | 当前座位依法可见的其他玩家信息 / Opening information about other seats |
| --- | --- |
| 刺客、莫甘娜、莫德雷德、普通爪牙 / Assassin, Morgana, Mordred, Minion | 每位其他非奥伯伦坏人队友的座位、昵称、具体角色。Exact character for every other non-Oberon Evil ally. |
| 奥伯伦 / Oberon | 与其他坏人双向隔离。No Evil allies are identified to Oberon, and the other Evil players do not see Oberon in their ally list. |
| 梅林 / Merlin | 除莫德雷德外坏人的阵营，包括奥伯伦。Learns Evil loyalty only, including Oberon and excluding Mordred. |
| 派西维尔 / Percival | 梅林与莫甘娜以相同样式按公开座号排列；无莫甘娜时只看到梅林。Two equally marked candidates when Morgana is present, otherwise Merlin alone. |
| 忠臣 / Loyal Servant | 无额外开局线索。No additional opening information. |

坏人互认具体角色是本项目定制规则。经典线下认人只要求这些队友确认彼此的坏人阵营。服务器为每个已认证座位计算 `private.known` 和 `private.knownRoles`，具体角色映射排除本人和奥伯伦。房主和高难度 AI 均遵守相同权限。开局在秘密认人阶段查看，之后点本人昵称旁的身份标签复查。

The exact allied character map is derived for the authenticated seat on each read. Only non-Oberon Evil receives named allies. Public seat IDs resolve to the same fixed number and nickname for everyone. Those IDs by themselves grant no access. The full public cast is revealed at game end. The local practice worker stores its single-device simulation in IndexedDB. An online multiplayer client receives only the server’s projection for that player.

桌面内圈座号与外圈昵称一一对应。桌面端对局记录固定在圆桌右侧，可独立滚动、调宽及折叠；手机端用固定入口打开底部抽屉。总览行按任务与提案次数关联初选、最终名单、公开组队票及任务结果。在投票揭晓前不显示各人选项。任务牌只公开两种牌的总数。仙女真实查验归查验者本人，传递标记的事件可以公开。

The ledger groups each completed proposal with its Quest and attempt. Public ballots appear together after the vote closes. Quest summaries use anonymous card totals. The role badge beside the viewer’s nickname opens their permitted clues, exact allies and Lady inspections. Reopening it leaves the shared game and records unchanged.

## 权限和恢复 / Access and recovery

- 同一房间的公开座位 ID 和邀请链接均不能用于接管座位。创建/加入时服务器生成 256 位随机 bearer token，持有者才能读取本人的视图。数据库保存 SHA-256 摘要。The API authenticates each private read and write. The creator has the same secrecy boundaries as every other player.
- 浏览器没有数据库绑定，生产 D1 通过 Worker 访问。数据库访问由宿主平台与部署维护者控制。D1 has no client-operated SQL endpoint in this app. The Worker enforces per-room and per-seat authorization; the project does not use PostgreSQL RLS.
- 座位操作使用房间版本和大厅阶段 ID。选择空椅或 AI 时必须匹配点击时的占位者。换座申请仅双方能读，45 秒有效。随机排座须全体真人同意，成员或座位变化会取消未完成的随机排座。Each update uses a revision compare-and-swap. Conflicts re-read the current room and revalidate. Authenticated reads restore a pending request after refresh. Per-seat request IDs deduplicate transport retries. Game start clears proposals and locks chairs through reconnects and takeover.
- 等待室离开会让出座位；对局中掉线会保留座位及凭证。服务器依据心跳显示在线状态。V6 enforces separate absence, inactivity and hard lifetime deadlines. Expired rooms become inaccessible immediately and are removed in metered batches. [Room lifecycle](V6.md)
- 成员只能收到自己的角色、认人和查验结果。所有人提交组队票后才公开个人表决。任务执行阶段仅返回提交总数及本人是否已提交。Public Quest results contain aggregated card counts. Private data may be seen by the holder of that player's device and by authorized database administrators.
- 房间聊天和公开事件保留最近 160 条，投票和任务历史单独记录。Room history persists for the current game. Starting a rematch clears prior game records from the active room view.

[字段与接口 / Game contract](../CONTRACT.md)

## 语音与人机 / Voice and bots

`server/voice-rules.mjs` computes voice and text permission from the room, phase, seat and current speaking turn. A silent phase closes both directions. If live audio is turned off, the legal speaker can still type. The media grant includes a phase/turn epoch. `server/voice.mjs` checks the seat token, peer audience, registration lease, receiving browser and epoch for signaling. During a speaking turn, the server checks the SDP directions and the listener receives only the current speaker. The official client gates outgoing tracks and incoming playback, and removes obsolete connections when the grant changes. Recordings and audio traffic never enter the room channel or D1.

刺杀时好人没有私聊收发权限。其投影不含坏人消息、私有 AI 播放、连接名单或说话标志。公开房间仍保留全体座位。授权坏人通过私有频道取得对自己可见的信息。直接点对点媒体由参会端控制，串通的改版客户端可以保留先前的直连或在游戏外通话。需要服务器逐包撤销媒体时须使用带房间权限的 SFU。

The public deployment offers STUN-assisted direct ICE connections. The backend can issue temporary credentials for an operator’s existing TURN relay. TURN forwards media when a direct route fails. A permission-aware SFU can centrally authorize forwarded tracks, at the cost of operating a media service. No paid TURN or SFU was provisioned for this release.

`server/bots.mjs` schedules due actions during authenticated room updates. `server/strategy.mjs` consumes a projected player view, uses only role-appropriate evidence and emits ordinary game actions. Human and bot writes use the same room revision check. If every browser is closed, the scheduler waits for the next visit. [设置、策略与部署 / Configuration, strategy and deployment](voice-ai.md)
