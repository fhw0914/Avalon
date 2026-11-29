# 结构与数据流 / Architecture

## 部署拓扑 / Deployment

| 组件 / Component | 职责 / Responsibility |
| --- | --- |
| GitHub Pages — `public/` | 分发界面、双语文本及美术。Serves the browser app, translations and artwork. |
| Cloudflare Worker — `server/cloudflare.mjs`, `server/api.mjs` | 接收创建、加入、读取和操作请求。Validates the caller's seat and dispatches each operation to the game engine. |
| Game engine — `server/game.mjs` | 按当前阶段、玩家资格和角色验证操作，按玩家生成视图。Enforces game rules and projects a separate view for each player. |
| Cloudflare D1 — `drizzle/` | 按房间保存权威状态、凭证摘要和版本。Stores room state, hashed credentials and the revision used for concurrent writes. |
| Local adapter — `server/local.mjs` | 本地运行相同的 API、引擎与 SQL 迁移。Runs the same API, engine and migrations against SQLite. |

前端发起操作后使用服务器返回的状态更新画面。其他玩家轮询自己的房间视图。每个浏览器独立管理语言和个人设置。房主是具备开局前管理权限的一个座位；主持逻辑持续运行于后端。Each operation returns a fresh player-specific view. The other seats poll for updates. Language and local preferences belong to each browser. The host's browser can disconnect without taking the game authority offline.

## 状态机 / State machine

| 当前阶段 / Phase | 转移 / Transition |
| --- | --- |
| 等待 / Lobby | 满员且全员准备后，由房主开始。A valid start deals a fresh random deck and selects the first Leader. |
| 认人 / Reveal | 私密确认界面显示本人的身份、目标和依法可见的座位。All players confirm their opening information before the first proposal. |
| 初始组队 / Initial team | 队长公布完整初始队伍。With Targeting, the leader also chooses the quest. Quest 5 requires two earlier successes. |
| 讨论 / Discussion | 默认从队长下一席顺时针发言，队长留到最后总结。The host can choose free discussion or add an open floor after seat turns. |
| 队长总结 / Final team | 队长可调整队伍，明确确认最终车型后进入投票。Every player votes on the same locked lineup. |
| 表决与揭晓 / Vote and vote reveal | 全员表决结束后，公开每人选票。The central result panel shows the tally and next phase for eight seconds by default. A strict majority approves. Five consecutive rejections give Evil the win. |
| 出牌 / Quest | 仅队员出牌。Good must play Success. The server counts the cards, discards individual submissions and publishes totals. |
| 任务揭晓 / Quest reveal | 公开任务结果、两种任务牌的总数、失败门槛和比分。Three failed quests give Evil the win. Three successful quests lead to assassination. Otherwise the next leader begins after any required Lady inspection. |
| 湖中仙女 / Lady | 持有者查验符合条件的玩家，结果私发，标记移交。Only the examiner receives the loyalty result. |
| 刺杀 / Assassination | 刺客指认一名好人，猜中梅林则坏人胜。One guess, then the final reveal. |
| 终局 / End | 公开身份、组队票与任务汇总。A participant can return the table to the lobby for a new deal. |

开局私密确认后，圆桌上方默认保留本人专属的认人提示。它按座位号和昵称列出坏人队友、梅林可见的坏人或派西维尔的候选人。候选人按公开座位顺序排列，并使用相同样式。奥伯伦及忠臣也会看见各自的认人说明。选择“暂时隐藏”会一并隐藏该设备上的提示和圆桌私密标记。“我的身份与已知信息”可重新打开身份牌。

After confirmation, a private banner above the table shows exactly the seat numbers and names in the caller’s authorized opening knowledge. The client never receives other players’ private roles during online play. Players can hide clues and private seat markers together or revisit their own card. The local concealment preference and fixed seats survive refreshes. Vote and quest reveals can be reopened from history. Closing a result panel affects only the viewer.

## 权限和恢复 / Access and recovery

- 同一房间的公开座位 ID 和邀请链接均不能用于接管座位。创建/加入时服务器生成 256 位随机 bearer token，持有者才能读取本人的视图。数据库保存 SHA-256 摘要。The API authenticates each private read and write. The creator has the same secrecy boundaries as every other player.
- 浏览器没有数据库绑定，生产 D1 通过 Worker 访问。数据库访问由宿主平台与部署维护者控制。D1 has no client-operated SQL endpoint in this app. The Worker enforces per-room and per-seat authorization; the project does not use PostgreSQL RLS.
- 房间版本号对更新进行比较并交换。在同一版本上冲突的操作重新读取、重新验证并重试。每阶段均有随机 ID，用于拒绝延迟到达的旧操作。A short per-seat window deduplicates retried request IDs. Unique membership checks and phase rules separately prevent duplicate votes, Quest cards and final decisions.
- 等待室离开会让出座位；对局中掉线会保留座位及凭证。服务器依据心跳显示在线状态。An inactive room expires after seven days. Expired rooms become inaccessible and are removed in bounded batches on subsequent room creation.
- 成员只能收到自己的角色、认人和查验结果。所有人提交组队票后才公开个人表决。任务执行阶段仅返回提交总数及本人是否已提交。Public Quest results contain aggregated card counts. Private data may be seen by the holder of that player's device and by authorized database administrators.
- 房间聊天和公开事件保留最近 160 条，投票和任务历史单独记录。Room history persists for the current game. Starting a rematch clears prior game records from the active room view.

字段与接口细节见 [game contract](../CONTRACT.md)。

## 语音与人机 / Voice and bots

`server/voice-rules.mjs` derives channel membership and the timed speaker from the authoritative phase. `server/voice.mjs` authenticates signaling and writes expiring, recipient-specific messages and registrations to the voice tables. Audio travels between browsers using WebRTC. Opening the game alone does not request microphone access.

`server/bots.mjs` schedules due actions during authenticated room updates. `server/strategy.mjs` consumes a projected player view, uses only role-appropriate evidence and emits ordinary game actions. Human and bot writes use the same room revision check. If every browser is closed, the scheduler waits for the next visit. [设置、策略与部署 / Configuration, strategy and deployment](voice-ai.md)
