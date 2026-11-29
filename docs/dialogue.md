# 圆桌上的问答 / Questions at the table

真人在允许的发言阶段点名，例如“三号，你为什么上一轮反对我的车，现在却又带我？”也可输入同样的文字。互动语音将授权的麦克风输入转换成聊天消息后，点名识别、游戏记忆、回答和朗读走同一条路径。顺序发言期间，目标玩家在自己的合法时段回应。系统用原问题的消息编号标记回答，近期追问也可以承接同一位玩家的上一条回答。

The rule-based interpreter recognizes Chinese and English seat numbers, including spoken words such as “seat three”, as well as player names. It distinguishes the player being addressed from players merely mentioned. A seat reads its own visible game history, the available discussion, and its legal opening or Lady information. Reconnecting or changing language preserves the server’s shared history and the seat’s private view.

## 可核查的例子 / Grounded examples

以下输入和游戏记录来自可复现的对话测试。

| 场景 / Case | 生成依据与行为 / Result |
| --- | --- |
| 真人问 3 号为什么之前反对、现在又带自己 | 已揭晓的队为 1、5 号，3 号确实投了反对。本次是 1、2、3 号。回答陈述自己的票，并指出 2、3 号加入、5 号换下；保留对 1 号的判断。 |
| Same question with a mistaken premise | Changing the recorded ballot to Approve makes the bot correct the premise. If there are no published ballots, it says so. |
| “3 号，任务一是谁出的失败牌？” | 公开结果只有任务成员与失败牌总数。回答说明一张失败牌以及出牌匿名，不指认出牌人。 |
| “Seat 3, what did seat 4 say earlier?” | The seat quotes a short, visible excerpt attributed to seat 4. When no such remark is in its visible memory, it asks which statement the player means. |
| 队长收到“把 2 号换成 4 号试试” | 从当前组队尝试提取具体换人建议，结合任务风险和公开信誉重新评估。策略确实改选时，最终发言指出谁上谁下。 |
| A question arrives after the target has spoken | The question remains eligible for the next legal opportunity. For a previous-vote question deferred across proposals, the reference ballot is resolved against the original proposal. |

## 记忆与讨论 / Memory and discussion

- 每席使用公开的任务结果、初选和最终名单、已揭晓投票以及自己的可见发言记录。多人联机在服务端分别计算；单人练习在本机使用同样的规则。问题队列、先前表态、队伍调整和发言重复度从当前游戏的有限聊天记录重建。
- Candidate arguments use actual team overlap, Fail counts, ballot changes, confirmed public statements and the current score pressure. Repeated arguments and repeated openings receive lower priority. A quiet seat may pass when it has no new evidence.
- V3 定制规则将非奥伯伦坏人队友的具体角色提供给相互有权识别的真人和 AI。梅林只收到坏人阵营线索，派西维尔收到同样标记的候选人，普通忠臣和奥伯伦没有额外开局认人信息。难度只改变推断与决策。AI 的公开发言以可核对的组队、任务总数和已揭晓投票解释其判断，私有队友名单和查验结果不会自动复制到发言或记录中。
- Under the V3 house rule, a non-Oberon Evil bot can reason about the exact characters identified in its own private view. For example, its estimate of who might be Merlin can allow for Merlin’s inability to see a known allied Mordred. Other seats receive their own role-specific clues. Speech voices and shared phrasing are independent of character. An inference voiced in discussion remains a player’s claim.
- The interpreter handles a bounded set of table intents. Indirect addresses, irony, ambiguous references, difficult accents, or unsupported speech recognition can require a typed clarification. When the seat cannot identify a question, it asks for a proposal number or seat reference. The online game does not send discussions to an external large language model.

## 复现 / Verify

```sh
node --test test/dialogue.test.mjs test/strategy.test.mjs
node scripts/simulation/run.mjs 24 docs/simulation
```

听感、语音识别和浏览器兼容性的实际验收见项目测试记录。以上对话回归覆盖从已产生的语音识别文本或普通文字进入策略模块之后的处理。

[对局模拟 / Simulation](simulation/README.md) · [项目验收 / Release tests](test-results.md)
