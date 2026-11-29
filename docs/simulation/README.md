# 阿瓦隆人机模拟 / Bot calibration

使用 V3.0 定制认人规则，在相同的 288 组初始牌局上分别使用四个难度自我对弈，共 1,152 局。每种难度均包含 5–10 人、基础与推荐角色两种配置，每一组合 24 局。所有对局都进入正式终局；规则引擎拒绝的策略操作为零。复跑全部 1,152 局，除机器耗时外，逐局结果和所有指标一致。

| 难度 | 好人胜率 | 坏人胜率 | 任务成功率 | 刺中梅林 / 尝试 | 好人队长全好队占比 | 忠臣判断准确率 | Brier 分数 | 决策耗时 ms | 加速整局 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 简单 Easy | 25.7% | 74.3% | 44.8% | 30.2% / 106 | 57.3% | 66.5% | 0.2018 | 0.0341 | 10.5898 |
| 普通 Normal | 28.1% | 71.9% | 61.8% | 63.3% / 221 | 66.0% | 71.9% | 0.1828 | 0.0289 | 7.5999 |
| 困难 Hard | 29.2% | 70.8% | 61.9% | 61.3% / 217 | 62.8% | 69.7% | 0.1935 | 0.0296 | 7.5733 |
| 专家 Expert | 27.4% | 72.6% | 60.1% | 61.7% / 206 | 59.0% | 66.1% | 0.2054 | 0.0368 | 8.7195 |

与 V2.1 的同一批种子对照，1,152 局中有 10 局的获胜阵营变化，均为包含莫德雷德的 9 人或 10 人推荐配置。V3.0 首次运行共记录 38,820 条公开人机发言。

普通比简单有更高的全好队提案占比和忠臣阵营判断准确率。专家模型在本批自我对弈中的这两项指标均低于普通。每局双方使用同一难度，这些数据衡量不同策略在同等级对手前的表现。与真人的胜率以及不同等级之间的直接胜率需要另行测试。

## 口径 / Interpretation

- 项目使用原始 `viewRoom()` 给每个座位分别建立观测，再调用实际策略的评估、发言和决策函数。评估器为统计目的在操作返回后读取真实身份；策略从未获得这个评分输入。开局后通过真实的掉线托管授权路径运行双方策略，发言经正式 botChat 操作写入中英字幕。初选和最终组队分别提交，模拟按座位完成顺序发言或召开自由讨论，并实际穿过投票与任务揭晓阶段。
- 同一组人数、阵容和序号使用相同的可复现开局抽牌与首任队长，以及每席独立的策略随机流。六种性格按座位和重复序号轮换。半数牌局使用顺序发言并启用任务选择，其中一半追加自由讨论，7–10 人局启用湖中仙女。
- 任务成功率是成功任务数占已执行任务数的比例。刺中率的分母是到达刺杀阶段的局数。组队质量以好人队长提案中完全没有坏人的比例衡量，无论提案是否通过；任务成功仍依照投出的牌及规则计算。
- 身份判断在普通忠臣投完组队票前评分，排除本人和本人先前通过仙女已查验的座位。逐人估计坏人概率，阈值 0.5。Brier 分数是估计概率与实际阵营标签的均方误差，越低越好；同一对局的多次观察并不相互独立。
- 决策与加速整局耗时是本次 Node 24 运行时的墙钟时间，含调度开销的游戏时长指这段模拟从认人到终局的时间。模拟直接调用引擎，跳过网络等待、真人讨论和线上思考间隔。浏览器实测与线上局的时长应单独统计。每次运行的机器耗时会改变。
- The V3.0 run includes the exact non-Oberon Evil ally information supplied to each entitled seat. Of 1,152 paired games, ten changed winner from V2.1, all in nine- or ten-seat recommended line-ups. All four tiers use the same starting deals, with both factions at the same tier. These are self-play measurements, not head-to-head rankings or estimates of human play time. Accuracy and Brier score measure unknown faction estimates from ordinary Loyal Servant ballots. A complete simulation match runs without live pacing.

## 复现 / Reproduce

```sh
node scripts/simulation/run.mjs 24 docs/simulation
```

[逐局 CSV / Games](games.csv) · [按难度 / Difficulty](by-difficulty.csv) · [按难度、人数和阵容 / Configuration](by-configuration.csv)

每行 `games.csv` 记录随机种子、人数、难度、阵容、可选规则、胜负、任务与刺杀、提案和概率评分的分子分母、决策数量及耗时。该脚本只在独立模拟进程中给分配抽样设置固定种子；上线服务使用平台随机源。
