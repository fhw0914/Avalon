# 阿瓦隆人机模拟 / Bot calibration

V4.1 在 288 组固定种子的开局上进行四种难度的同级对弈。每种难度覆盖 5–10 人、基础与推荐两种阵容，每组合 24 局。1,152 局均完成严格轮流发言并进入终局，合计 49,079 条公开 AI 发言，非法操作为零。第二次完整运行复现了每一局的全部非耗时指标。

| 难度 | 好人胜率 | 坏人胜率 | 任务成功率 | 刺中梅林 / 尝试 | 好人队长全好队占比 | 忠臣判断准确率 | Brier 分数 | 决策耗时 ms | 加速整局 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 简单 Easy | 22.2% | 77.8% | 41.5% | 28.1% / 89 | 53.0% | 64.9% | 0.2079 | 0.0372 | 13.0918 |
| 普通 Normal | 27.4% | 72.6% | 60.2% | 62.2% / 209 | 60.8% | 70.2% | 0.1893 | 0.0344 | 10.4142 |
| 困难 Hard | 25.7% | 74.3% | 59.2% | 63.4% / 202 | 59.2% | 69.1% | 0.1968 | 0.0361 | 10.4761 |
| 专家 Expert | 27.1% | 72.9% | 57.4% | 59.2% / 191 | 55.8% | 65.1% | 0.2095 | 0.0394 | 10.2948 |

295 局刺杀未中梅林，396 局刺中梅林，460 局以三个任务失败告终，还有一局因连续五次组队否决结束。与 V3.0 相同种子、人数、难度和阵容的记录配对后，239 局的获胜阵营发生变化。

普通比简单有更高的全好队提案占比和忠臣阵营判断准确率。专家模型在本批自我对弈中的这两项指标均低于普通。每局双方使用同一难度，这些数据衡量不同策略在同等级对手前的表现。与真人的胜率以及不同等级之间的直接胜率需要另行测试。

## 口径 / Interpretation

- 项目使用原始 `viewRoom()` 给每个座位分别建立观测，再调用实际策略的评估、发言和决策函数。评估器为统计目的在操作返回后读取真实身份；策略从未获得这个评分输入。开局后通过真实的掉线托管授权路径运行双方策略，发言经正式 botChat 操作写入中英字幕。初选和最终组队分别提交，每次正式讨论均从队长的下一席开始顺时针发言，最后由队长总结，并实际穿过投票与任务揭晓阶段。
- 同一组人数、阵容和序号使用相同的可复现开局抽牌与首任队长，以及每席独立的策略随机流。六种性格按座位和重复序号轮换。全部牌局使用严格顺序发言与默认不限时设置。半数牌局启用任务选择，7–10 人局启用湖中仙女。
- 任务成功率是成功任务数占已执行任务数的比例。刺中率的分母是到达刺杀阶段的局数。组队质量以好人队长提案中完全没有坏人的比例衡量，无论提案是否通过；任务成功仍依照投出的牌及规则计算。
- 身份判断在普通忠臣投完组队票前评分，排除本人和本人先前通过仙女已查验的座位。逐人估计坏人概率，阈值 0.5。Brier 分数是估计概率与实际阵营标签的均方误差，越低越好；同一对局的多次观察并不相互独立。
- 决策与加速整局耗时是本次 Node 24 运行时的墙钟时间，含调度开销的游戏时长指这段模拟从认人到终局的时间。模拟直接调用引擎，跳过网络等待、真人讨论和线上思考间隔。浏览器实测与线上局的时长应单独统计。每次运行的机器耗时会改变。
- V4.1 applied strict clockwise discussion to all 1,152 matches. At each authorized turn, the simulator posted the AI's bilingual remark through the normal game action. The run produced 49,079 public remarks, 295 Good wins and 857 Evil wins, with zero illegal actions. An independent second run reproduced every non-timing field in the game and aggregate tables. Paired with the previous V3.0 dataset by seed, player count, difficulty and line-up, 239 games changed winner. Each side played at the same difficulty. The timings measure accelerated Node simulation; browser audio and human-device results are tested separately.

## 复现 / Reproduce

```sh
node scripts/simulation/run.mjs 24 docs/simulation
```

[逐局 CSV / Games](games.csv) · [按难度 / Difficulty](by-difficulty.csv) · [按难度、人数和阵容 / Configuration](by-configuration.csv)

每行 `games.csv` 记录随机种子、人数、难度、阵容、可选规则、胜负、任务与刺杀、提案和概率评分的分子分母、决策数量及耗时。该脚本只在独立模拟进程中给分配抽样设置固定种子；上线服务使用平台随机源。
