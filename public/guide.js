// Public reference material. Nothing in this module reads a live player's identity.
const pair = (zh, en) => ({ zh, en });

const role = (id, side, name, summary, play) => ({
  id, side, name, summary, play, art: './art/role-' + id + '.webp',
});

export const roleCatalog = [
  role('merlin', 'good', pair('梅林', 'Merlin'),
    pair('开局知道除莫德雷德外所有坏人的阵营，包括奥伯伦。名单只显示座位与坏人阵营，具体角色仍保密。', 'Learns the Evil loyalty of every Evil player except Mordred, including Oberon. These seats’ individual characters stay hidden from Merlin.'),
    pair('你知道谁可能破坏任务，却不能暴露自己。用大家都能观察到的投票和任务记录来解释你的判断。', 'Guide the group using evidence everyone can see. If the Assassin identifies you after three successful Quests, Evil wins.')),
  role('percival', 'good', pair('派西维尔', 'Percival'),
    pair('看见可能是梅林的人选。梅林和莫甘娜同时在场时，无法区分二人。', 'Sees Merlin and Morgana together as possible Merlins. Percival cannot tell which is which.'),
    pair('莫甘娜未入局时，你只会看见梅林。留意候选人的发言与投票，尽量帮助梅林隐藏身份。', 'When Morgana is absent, the only candidate you see is Merlin. Look at the candidates’ votes and reasoning while protecting Merlin.')),
  role('loyal', 'good', pair('亚瑟的忠臣', 'Loyal Servant of Arthur'),
    pair('开局没有额外身份信息。任务中只能提交成功牌。', 'Begins with no knowledge of other players’ loyalties. Must play Success on every Quest.'),
    pair('比较队伍组成、公开投票和任务结果。从多轮证据推断阵营；一次任务成功仍可能有坏人在队。', 'Compare team choices, public votes and Quest results. An Evil player can choose Success, so a successful Quest does not clear everyone on it.')),
  role('assassin', 'evil', pair('刺客', 'Assassin'),
    pair('按本桌定制规则，私下知道每位非奥伯伦坏人队友的座位和具体角色。三项任务成功后，由你指认梅林。', 'Under this table’s house rule, sees the seat and exact character of each Evil ally except Oberon. After three successful Quests, the Assassin names Merlin.'),
    pair('坏人可在刺杀前讨论。只有你能提交目标，且只有一次机会：猜中梅林，坏人获胜。', 'Evil may discuss the final choice together. Only you can name the target, and you get one attempt. A correct guess wins the game for Evil.')),
  role('morgana', 'evil', pair('莫甘娜', 'Morgana'),
    pair('私下知道每位非奥伯伦坏人队友的具体角色。派西维尔会将你与梅林一同看作候选人。', 'Privately learns each Evil ally’s exact character except Oberon’s. Appears to Percival alongside Merlin as a possible Merlin.'),
    pair('利用派西维尔无法区分你的特点来争取信任。梅林仍可以看见你属于坏人。', 'Earn Percival’s trust by making a convincing case for your team choices. Merlin can still see your Evil loyalty.')),
  role('mordred', 'evil', pair('莫德雷德', 'Mordred'),
    pair('梅林开局看不见你。你私下知道每位非奥伯伦坏人队友的具体角色，他们也能认出你是莫德雷德。', 'Remains hidden from Merlin at the opening reveal. Learns the exact characters of Evil allies except Oberon. Those allies recognize Mordred by name.'),
    pair('你在梅林视野中留下盲点，但投票和任务结果仍可能暴露你的阵营。', 'Merlin begins with a gap in their information. Your votes and team choices can still give your loyalty away.')),
  role('oberon', 'evil', pair('奥伯伦', 'Oberon'),
    pair('你和其他坏人开局互不相识。梅林能认出你是坏人，你的具体角色对梅林保密。', 'Begins without knowledge of other Evil players, and they cannot recognize Oberon. Merlin sees this seat’s Evil loyalty only.'),
    pair('你仍与坏人共享胜负，可以提交失败牌，并在刺杀阶段参与坏人讨论。', 'You share Evil’s victory conditions, can play Fail on a Quest, and may join Evil’s discussion during assassination.')),
  role('minion', 'evil', pair('莫德雷德的爪牙', 'Minion of Mordred'),
    pair('私下知道每位非奥伯伦坏人队友的具体角色。其他能互认的坏人也会知道你是普通爪牙。', 'Privately learns the exact characters of Evil allies except Oberon. Those allies also see this seat identified as a Minion of Mordred.'),
    pair('每次任务可选择成功或失败。有时主动帮助任务成功，可以为下一次组队争取信任。', 'Choose Success or Fail on each Quest you join. A well-timed Success can win trust for a later team proposal.')),
];

const copy = {
  title: pair('圆桌手册', 'Round Table Handbook'),
  close: pair('关闭手册', 'Close handbook'),
  label: pair('手册章节', 'Handbook sections'),
  rules: pair('游戏规则', 'How to play'),
  roles: pair('角色图鉴', 'Characters'),
  table: pair('人数与任务', 'Quest table'),
  variants: pair('可选规则', 'Variants'),
  good: pair('好人阵营', 'Good'),
  evil: pair('坏人阵营', 'Evil'),
  object: pair('阵营与胜利', 'Loyalties & victory'),
  intro: pair('5–10 人围坐圆桌，轮流提名队伍，秘密投票并执行任务。所有玩家全程参与，无人中途淘汰。', 'Gather 5–10 players. Take turns proposing teams, vote on whom to trust, and send the approved team on a Quest. Everyone stays in play until the end.'),
  goodWin: pair('完成三项任务，并在最终刺杀中保护梅林。', 'Succeed on three Quests and keep Merlin safe from the Assassin.'),
  evilWin: pair('破坏三项任务、让五次连续组队遭否决，或在最终刺杀中找出梅林。', 'Fail three Quests, reject five consecutive teams, or identify Merlin in the final assassination.'),
  playHeading: pair('一局如何进行', 'Playing a game'),
  ref: pair('查看人数与任务表', 'View the Quest table'),
  dialogueGuide: pair('人机问答实例', 'Bot conversation examples'),
  browse: pair('查看八种角色', 'Browse all eight characters'),
  knowledge: pair('开局视野', 'Opening knowledge'),
  tactics: pair('角色提示', 'Playing this role'),
  cards: pair('任务出牌', 'Quest cards'),
  goodCards: pair('只能提交成功牌。', 'Must submit Success.'),
  evilCards: pair('可以提交成功牌或失败牌。', 'May submit Success or Fail.'),
  back: pair('全部角色', 'All characters'),
  showRole: pair('查看角色', 'View character'),
  roleHint: pair('选择角色，查看其开局视野与玩法。', 'Select a character to read their opening knowledge and role tips.'),
  tableHeading: pair('阵营人数与组队人数', 'Loyalties & Quest team sizes'),
  tableIntro: pair('按房间人数查阅每个阵营所需人数、组队通过的最低票数，以及各项任务的队员人数。', 'Find the loyalty split, the minimum approval votes and the required team size for each Quest.'),
  size: pair('玩家', 'Players'),
  countGood: pair('好人', 'Good'),
  countEvil: pair('坏人', 'Evil'),
  approve: pair('赞成票', 'Approve'),
  quests: pair('每项任务的队员人数', 'Players required per Quest'),
  exception: pair('第四项任务的例外', 'Quest IV exception'),
  exceptionBody: pair('7–10 人局中，任务 IV 至少要出现两张失败牌才会失败。其余任务一张失败牌即失败。', 'With 7–10 players, Quest IV requires at least two Fail cards to fail. Every other Quest fails with one or more Fail cards.'),
  example: pair('七人局示例', 'A seven-player example'),
  exampleBody: pair('任务 I 成功，任务 II 失败，任务 III 成功。任务 IV 的四名队员交出三张成功牌和一张失败牌，任务仍然成功。比分为 3 比 1，直接进入刺杀。', 'Quests I and III succeed, and Quest II fails. The four players on Quest IV submit three Success cards and one Fail. That Quest succeeds, making the score 3–1. Proceed directly to assassination.'),
  optionsHeading: pair('开局前的选择', 'Options before the first Quest'),
  optionsHint: pair('由房主在等待房间中配置；所有玩家都能查看本局启用的规则。', 'The host chooses options in the waiting room. Everyone can review the settings before play.'),
  expansion: pair('剧情牌扩展（未实现）', 'Plot cards (unavailable)'),
  expansionBody: pair('本游戏未实现《抵抗组织》的跨游戏剧情牌。实体扩展中，要求展示角色牌时改为展示真实阵营牌，以保护具体角色身份。', 'The crossover Plot cards from The Resistance are unavailable here. In that tabletop expansion, effects revealing a Character card instead reveal the matching Loyalty card.'),
};

const chapters = [
  {
    title: pair('准备与秘密认人', 'Set up & learn your role'),
    paragraphs: [
      pair('房主选择 5–10 人、角色配置和可选规则，分享房间码或邀请链接。所有人准备后开始。系统随机指定首任队长，洗牌分配身份。仅查看自己的角色卡与系统允许的认人信息。所有人确认后进入组队。', 'Choose 5–10 seats, a line-up and any variants, then share the room code or invitation. When everyone is ready, the host starts. The game randomly selects the first Leader and deals secret roles. Read your own card and permitted information. Team building begins once everyone confirms.'),
      pair('在“单人练习”输入昵称，选 5–10 人桌，其余座位自动补人机。游戏与存档在此浏览器中运行。和朋友使用不同设备时，选择“创建房间”并分享邀请。房主可以在等待室移动座位或随机排座。开局后即使重连或更换队长，座号也保持固定。', 'For Solo practice, enter a nickname and choose 5–10 seats. Bots fill the remaining seats and this browser runs and saves the game. To play across devices, create a room and share the invitation. The host can move or shuffle seats in the lobby. Once play begins, reconnecting or rotating the Leader preserves seat numbers.'),
      pair('本桌采用定制开局规则。刺客、莫甘娜、莫德雷德和普通爪牙私下看到其他非奥伯伦坏人队友的具体角色；经典实体规则只要求这些队友互认。奥伯伦与其他坏人双向隔离。梅林只知道除莫德雷德外的坏人阵营，包括奥伯伦。派西维尔看到外观相同的候选人，普通忠臣没有额外开局线索。', 'This table has a house rule. The Assassin, Morgana, Mordred and ordinary Minions privately learn the exact characters of other non-Oberon Evil allies. The classic tabletop reveal requires only mutual recognition. Oberon and the other Evil players cannot recognize one another. Merlin sees Evil loyalty only, including Oberon and excluding Mordred. Percival sees identically marked candidates. Loyal Servants receive no opening clues.'),
      pair('查看“秘密身份确认”中的目标和名单，再点“我已确认身份”。对局中可打开“我的身份与已知信息”。圆桌的私密线索栏会列出你有权知道的座号和昵称。例如刺客点开私密队友标记，可查阅“3 号 Elian · 莫甘娜”这样的角色详情。派西维尔看到相同的候选标记；未启用莫甘娜时直接显示梅林。奥伯伦会看到双方无法互认的说明。点“暂时隐藏”收起线索栏及座位标记。', 'Read the objective and seat list in Private identity confirmation, then confirm your role. During play, reopen My role & information. The private clue banner lists permitted seats and names. For example, the Assassin can open a private ally marker to see a detail such as “Seat 3 · Elian · Morgana”. Percival sees identical candidate markers, or Merlin alone if Morgana is absent. Oberon sees an explanation of mutual isolation. Hide clues conceals both the banner details and the private seat markers.'),
    ],
  },
  {
    title: pair('队长提名与全员投票', 'Propose a team & vote'),
    paragraphs: [
      pair('队长先公开初始队伍，可以选自己。顺序模式从队长的下一席开始顺时针发言，队长最后总结。例如八人局由 4 号带队，5、6、7、8、1、2、3 号依次发言，最后回到 4 号。每到新队长都重新计算顺序。房主可以追加自由讨论。', 'The Leader proposes an initial team and may include themselves. In seat-turn mode, the clockwise neighbor speaks first and the Leader summarizes last. At an eight-seat table led by seat 4, seats 5, 6, 7, 8, 1, 2 and 3 speak before seat 4. The order follows each new Leader. The host can add open discussion.'),
      pair('队长听完意见后可以调整名单，确认最终队伍才开始投票。自由讨论模式也有初选和最终确认。全员秘密投票后，在独立揭晓面板同时显示每人的投票及合计票数。默认停留 8 秒，可由房主在开局前更改。提前关闭自己的面板不会影响其他玩家；历史记录里可以重看。', 'After discussion, the Leader may revise the line-up. Final confirmation locks the team and opens the secret ballot in either discussion mode. Once everyone votes, the reveal panel shows individual ballots and totals together. It stays for eight seconds by default, configurable before play. Dismissing your own panel only affects your screen. You can reopen past votes from history.'),
      pair('赞成票必须严格超过半数。平票或赞成未过半，队伍即遭否决，队长顺时针移交，重新组队。连续五次否决，坏人立即获胜。组队通过后，否决计数清零。', 'Approval requires a strict majority. A tie or a majority against rejects the team and passes leadership clockwise for another proposal. Five consecutive rejections give Evil an immediate win. An approved team resets the rejection count.'),
    ],
  },
  {
    title: pair('执行任务与转交队长', 'Resolve the Quest & rotate'),
    paragraphs: [
      pair('仅入选队员各秘密提交一张任务牌。好人必须提交成功牌，坏人可以提交成功或失败。系统在全员交牌后匿名公布两种牌的总数，不公开谁提交了哪一张。', 'Only team members submit a card, one each, in secret. Good must submit Success, while Evil may submit Success or Fail. Once everyone on the team has played, only the aggregate card counts are revealed.'),
      pair('通常一张失败牌就会导致任务失败。7–10 人局的任务 IV 至少需两张失败牌。未触发终局时，顺时针转交队长并进行下一项任务；开启湖中仙女时可能先进行查验。', 'One Fail normally fails the Quest. In 7–10-player games, Quest IV needs at least two. If the game continues, pass leadership clockwise and proceed to the next Quest, resolving any Lady of the Lake inspection first.'),
      pair('任务揭晓面板列出队员、两种任务牌的张数、失败门槛、当前比分及下一阶段。一张失败牌在需要双失败的任务中可能仍是任务成功。谁提交了哪张任务牌不会公开。', 'The Quest reveal lists the team, both card totals, the failure threshold, the score and the next step. A single Fail can appear in a successful two-Fail Quest. The individual cards remain anonymous.'),
    ],
  },
  {
    title: pair('刺杀梅林与结算', 'Assassinate Merlin & reveal'),
    paragraphs: [
      pair('三次任务成功后立即停止任务。坏人可共同讨论（包括奥伯伦），但不能公开身份牌。刺客独自从好人玩家中指定一次目标。刺中梅林则坏人获胜，刺错则好人获胜。', 'Stop carrying out Quests after the third success. Evil players, including Oberon, may discuss without showing their cards. The Assassin alone selects one Good player. Finding Merlin wins for Evil. A missed assassination wins for Good.'),
      pair('三次任务失败或五次连续组队被否决时，坏人直接获胜。对局结束后公开所有身份，并可回顾队伍、投票和任务结果。再来一局会重新随机分配角色。', 'Three failed Quests or five consecutive rejected teams give Evil victory immediately. The end screen reveals the roles and records the teams, votes and Quest outcomes. The next game deals fresh roles.'),
    ],
  },
  {
    title: pair('讨论边界与推理提示', 'Discussion & deduction'),
    paragraphs: [
      pair('玩家可以自由声称任何身份或信息，也可以说谎。对局中不应展示角色牌、分享私密界面或讨论卡面插画。组队投票是公开记录，任务出牌始终保密。', 'Players may claim any identity or information, including bluffs. Keep Character cards and private screens hidden, and avoid discussing card artwork. Team votes become public records. Individual Quest cards stay secret.'),
      pair('任务成功不等于队员都是好人。失败说明队伍中至少有一名坏人。反对某次组队也不等于坏人；比较多个队伍、投票与发言，并用私人笔记整理判断。', 'A success can include Evil players. A Fail proves there was at least one Evil player on the team. A Reject vote on its own proves neither loyalty. Compare proposals, votes and explanations, and keep your deductions in private notes.'),
      pair('常用说法：“发车”指提议组队，“上车”指成为队员，“炸车”指破坏任务，“挡刀”指引导刺客误判，“双炸”指出现两张失败牌。', 'Table vocabulary includes proposing a team, being on the team, sabotaging a Quest, acting as a decoy for Merlin, and a double Fail.'),
    ],
  },
  {
    title: pair('读圆桌与对局记录', 'Read the table & game record'),
    paragraphs: [
      pair('桌边内侧的铭牌按顺时针显示座号，对应外侧的昵称。队长、当前发言者和任务队伍会高亮；麦克风与音量在语音区控制。房主只能在开局前调换座位。本局开始后，座号随玩家保留，包括掉线和托管期间。', 'Match the numbered plaque inside the table edge to the name directly outside it. Highlights identify the Leader, speaker and task team. Use the voice controls for microphones and volume. The host may rearrange seats before play. Once started, a player keeps the same number through disconnects and caretaker control.'),
      pair('桌面右侧的对局记录可折叠、调宽并独立滚动。手机上点“对局记录”打开底部抽屉。按任务和组队次数查找记录；点总览中的一行，可以查看当时的队长、初始与最终队伍、每个人的公开选票及票数。任务只列匿名牌数、结果和比分。聊天也能在记录中回看。湖中仙女的真实查验结果始终只供查验者查看。', 'On desktop, the game record stays beside the table and can be resized, collapsed and scrolled independently. On mobile, open the game record drawer. Find a Quest and proposal attempt, then open its overview row to see the Leader, initial and final teams, each revealed vote and the tally. Quest entries contain anonymous card totals, outcome and score. Chat has its own view. Only the Lady examiner learns the inspected player’s actual loyalty.'),
    ],
  },
  {
    title: pair('听 AI 发言与点名提问', 'Hear the bots & ask a player'),
    paragraphs: [
      pair('房主选择“文字与朗读”或“互动语音”后，点“开启 AI 声音”，再用“试听”检查本机输出。新发言按顺序自动朗读，与中文字幕或英文字幕一致。可以暂停、跳过、重听及调整各座位音量。普通话和英语均可使用设备上的声音，也可由内置语音引擎在设备上合成。', 'With Text and speech or Interactive voice selected, press Enable AI voices and Test audio. Upcoming lines play in order with matching subtitles. You can pause, skip, replay, or adjust each seat’s volume. English and Mandarin use device voices or a bundled on-device speech engine.'),
      pair('试着问“三号，你为什么上次反对，这次又带我？”人机会在合法的发言时段查阅公开投票和两次名单，再给出答复。支持语音识别的浏览器可经同意口述自己的问题，核对识别结果并发送。个别浏览器可能把音频交给厂商处理；也可直接打字。游戏不保存录音。', 'Try asking “Seat three, why did you reject my team last round and now include me?” On its legal turn, the bot checks the revealed ballot and team lists. On browsers with speech recognition, consent to dictate, review the text and send it. Some browsers send microphone input to their recognition provider. Typing works as well. The game does not record audio.'),
    ],
  },
  {
    title: pair('实体桌游参考', 'At a physical table'),
    paragraphs: [
      pair('经典版含 14 张角色牌（6 个特殊角色、5 忠臣、3 爪牙），10 张任务牌，5 枚队员标记，20 枚投票标记，5 枚计分标记，以及队长、轮次与投票轨道标记。另有 3 张双面计分板、2 张可选阵营牌与 1 枚湖中仙女标记。', 'The classic set includes 14 Character cards (six specials, five servants, three minions), 10 Quest cards, five Team tokens, 20 Vote tokens, five Score markers, and the Leader, Round and Vote Track markers. It also includes three double-sided boards, two optional Loyalty cards and the Lady token.'),
      pair('经典实体版认人只互认坏人阵营。所有人闭眼握拳。除奥伯伦外的坏人睁眼互认后闭眼。除莫德雷德外的坏人竖拇指，梅林睁眼确认后复位。若有派西维尔，梅林与莫甘娜（如在场）竖拇指供其确认，最后全员睁眼。每步留出停顿。', 'In the classic tabletop reveal, Evil teammates recognize loyalty only. Everyone closes their eyes and makes a fist. Evil except Oberon open their eyes, recognize one another, then close them. Evil except Mordred raise their thumbs for Merlin, then reset. If Percival is present, Merlin and Morgana (if present) raise their thumbs for Percival, then reset. Pause between steps before everyone opens their eyes.'),
      pair('实体任务牌应面朝下提交，洗匀后再公开。弃牌可交给另一名未入选玩家并另行洗匀，以免追溯来源。网页版由系统完成秘密认人与匿名结算。', 'At the table, collect Quest cards face down and shuffle them before revealing. A different player can collect and shuffle discarded cards separately to prevent tracing a submission. Online play handles the reveal and anonymous totals automatically.'),
    ],
  },
];

const variants = [
  {
    title: pair('角色配置', 'Character line-ups'),
    paragraphs: [
      pair('基础局使用梅林与刺客，剩余位置用忠臣和爪牙补足。推荐配置逐步引入特殊角色；自定义配置可按阵营人数替换普通角色，梅林与刺客始终在场。', 'The basic line-up uses Merlin and the Assassin with ordinary servants and minions. Recommended line-ups introduce special roles. In a custom game, specials replace ordinary roles of the same loyalty. Merlin and the Assassin always play.'),
      pair('进阶可加入派西维尔和莫甘娜。7 人可加奥伯伦，8 人可保留普通爪牙，9 人可加莫德雷德，10 人可同时加莫德雷德与奥伯伦。五人局使用派西维尔时，必须同时有莫甘娜或莫德雷德。', 'For advanced play, add Percival and Morgana. Consider Oberon at seven, an ordinary minion at eight, Mordred at nine, or both Mordred and Oberon at ten. With five players, Percival requires Morgana or Mordred.'),
    ],
  },
  {
    title: pair('湖中仙女', 'Lady of the Lake'),
    paragraphs: [
      pair('推荐 7 人以上使用。首任队长右侧的玩家公开持有标记。第 2、3、4 次任务完成后，若游戏继续，持有者须查验一名其他玩家。已经使用过仙女能力的人不可再次被选。', 'Recommended for seven or more. The player to the first Leader’s right takes the public token. After the second, third and fourth completed Quests, if play continues, the holder must examine another player who has never used the Lady.'),
      pair('只有持有者能看到该玩家的真实阵营。可以说真话或说谎，但不得展示查验结果。随后标记传给被查验者，每局最多查验三次。实体局须交出真实阵营牌；网页版自动给出正确阵营。', 'Only the holder learns the target’s true loyalty. The holder may report it truthfully or bluff, but may not show the result. The target receives the token. At most three inspections occur. In physical play the examined player must give their true Loyalty card; online the game supplies it.'),
    ],
  },
  {
    title: pair('自由选择任务顺序', 'Targeting'),
    paragraphs: [
      pair('队长可选择任一尚未执行的任务，并按该任务的人数要求提名队伍。所选任务在投票前公开。组队被否决不会消耗该任务。已经结算的任务不可再选。', 'The Leader may select any eligible, unresolved Quest and propose a team of its required size. The choice is public before the vote. A rejected proposal does not consume that Quest. Resolved Quests cannot be chosen again.'),
      pair('至少已有两项其他任务成功后，才能选择任务 V。7–10 人局的双失败牌规则始终绑定任务编号 IV。与湖中仙女同时启用时，线上按完成任务的次数安排查验。', 'Quest V unlocks only after two other Quests have succeeded. In games of 7–10, the two-Fail threshold always belongs to Quest IV. If both variants are enabled online, Lady inspections follow the number of completed Quests.'),
    ],
  },
  {
    title: pair('发言与投票时限', 'Discussion & voting timers'),
    paragraphs: [
      pair('房间可以关闭或开启发言与投票倒计时。倒计时仅提醒节奏；结束时不会代替玩家投票、交牌或结束对局。每位玩家可独立调整语言、音效和动画。', 'The room can turn discussion and voting timers on or off. A timer is a pacing aid. Expiry never casts a vote, submits a card or ends the game. Each player chooses their own language, sound and animation preferences.'),
    ],
  },
];

const questTable = [
  [5, 3, 2, 3, 2, 3, 2, 3, 3],
  [6, 4, 2, 4, 2, 3, 4, 3, 4],
  [7, 4, 3, 4, 2, 3, 3, 4, 4],
  [8, 5, 3, 5, 3, 4, 4, 5, 5],
  [9, 6, 3, 5, 3, 4, 4, 5, 5],
  [10, 6, 4, 6, 3, 4, 4, 5, 5],
];

const paths = {
  book: '<path d="M3 4.5c3-.8 6-.3 9 1.7 3-2 6-2.5 9-1.7v14c-3-.8-6-.3-9 1.7-3-2-6-2.5-9-1.7zM12 6.2v14"/>',
  roles: '<path d="M6 3h11l2 2v15H6z"/><circle cx="12.5" cy="9" r="2.2"/><path d="M8.8 16c.5-3.6 6.8-3.6 7.4 0M3 6v15l1 1h12"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 10h18M9 4v16M15 10v10"/>',
  variants: '<path d="M3 7h6m4 0h8M3 17h11m4 0h3"/><circle cx="11" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  good: '<path d="m12 2 8 3v5.5c0 5-3.7 8.5-8 11-4.3-2.5-8-6-8-11V5z"/><path d="M12 6v10m-4-6h8"/>',
  evil: '<path d="m12 2 8 3v5.5c0 5-3.7 8.5-8 11-4.3-2.5-8-6-8-11V5z"/><path d="m9 8 6 7m0-7-6 7"/>',
};
const icon = key => '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">' + paths[key] + '</svg>';
const tabs = ['rules', 'roles', 'table', 'variants'];
const tabIcon = {rules: 'book', roles: 'roles', table: 'table', variants: 'variants'};
let dialog;
let lang = 'zh';
let currentTab = 'rules';
let currentRole = null;
let onLanguage;
let opener;
let expanded = new Set();
const t = key => copy[key][lang];

function roleArt(card) {
  return '<div class="guide-art guide-art-' + card.side + '">' + icon(card.side) +
    '<img src="' + card.art + '" alt="" loading="lazy"></div>';
}

function articles(items, type) {
  return '<div class="guide-articles">' + items.map((item, index) => {
    const id = type + index;
    return '<details data-article="' + id + '"' + (expanded.has(id) ? ' open' : '') +
      '><summary>' + item.title[lang] + icon('down') + '</summary><div>' +
      item.paragraphs.map(p => '<p>' + p[lang] + '</p>').join('') + '</div></details>';
  }).join('') + '</div>';
}

function rulesPage() {
  return '<h3>' + t('object') + '</h3><p class="guide-lede">' + t('intro') + '</p><div class="guide-loyalties">' +
    ['good', 'evil'].map(side => '<div class="guide-loyalty ' + side + '">' + icon(side) + '<div><h4>' +
      t(side) + '</h4><p>' + t(side + 'Win') + '</p></div></div>').join('') + '</div><h4 class="guide-section">' +
    t('playHeading') + '</h4>' + articles(chapters, 'c') +
    '<div class="guide-jumps"><button type="button" data-jump="table">' + icon('table') + t('ref') +
    '</button><button type="button" data-jump="roles">' + icon('roles') + t('browse') + '</button></div><p><a href="https://github.com/fhw0914/Avalon/blob/main/docs/dialogue.md" target="_blank" rel="noopener noreferrer" style="color:var(--guide-gold)">' + t('dialogueGuide') + '</a></p>';
}

function rolesPage() {
  const card = roleCatalog.find(r => r.id === currentRole);
  if (card) {
    return '<button class="guide-back" type="button" data-back>' + icon('back') + t('back') +
      '</button><article class="guide-detail">' + roleArt(card) + '<div><span class="guide-side ' + card.side +
      '">' + icon(card.side) + t(card.side) + '</span><h3>' + card.name[lang] + '</h3>' +
      [[t('knowledge'), card.summary[lang]], [t('cards'), t(card.side + 'Cards')], [t('tactics'), card.play[lang]]]
        .map(([title, value]) => '<h4>' + title + '</h4><p>' + value + '</p>').join('') + '</div></article>';
  }
  return '<h3>' + t('roles') + '</h3><p class="guide-lede">' + t('roleHint') + '</p><div class="guide-rolegrid">' +
    roleCatalog.map(r => '<button class="guide-role" type="button" data-role="' + r.id + '" aria-label="' +
      t('showRole') + ' · ' + r.name[lang] + '">' + roleArt(r) + '<span>' + r.name[lang] +
      '<small class="guide-side ' + r.side + '">' + icon(r.side) + t(r.side) + '</small></span></button>').join('') + '</div>';
}

function tablePage() {
  return '<h3>' + t('tableHeading') + '</h3><p class="guide-lede">' + t('tableIntro') +
    '</p><div class="guide-tablewrap" tabindex="0" role="region" aria-label="' + t('tableHeading') +
    '"><table><caption>' + t('quests') + '</caption><thead><tr>' +
    [t('size'), t('countGood'), t('countEvil'), t('approve'), 'I', 'II', 'III', 'IV', 'V']
      .map(x => '<th scope="col">' + x + '</th>').join('') + '</tr></thead><tbody>' +
    questTable.map(row => '<tr><th scope="row">' + row[0] + '</th>' + row.slice(1).map((n, i) =>
      '<td>' + n + (i === 6 && row[0] >= 7 ? '<sup>*</sup>' : '') + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div><div class="guide-callout"><h4>* ' + t('exception') + '</h4><p>' + t('exceptionBody') +
    '</p></div><h4 class="guide-section">' + t('example') + '</h4><p>' + t('exampleBody') + '</p>';
}

function variantsPage() {
  return '<h3>' + t('optionsHeading') + '</h3><p class="guide-lede">' + t('optionsHint') + '</p>' +
    articles(variants, 'v') + '<div class="guide-callout"><h4>' + t('expansion') + '</h4><p>' + t('expansionBody') + '</p></div>';
}

function ensureGuide() {
  if (dialog?.isConnected) return;
  dialog = document.createElement('dialog');
  dialog.id = 'avalon-handbook';
  dialog.className = 'guide-dialog';
  dialog.setAttribute('aria-labelledby', 'guide-title');
  document.body.append(dialog);
  dialog.addEventListener('click', handleClick);
  dialog.addEventListener('keydown', handleKey);
  dialog.addEventListener('error', event => {
    if (event.target.tagName === 'IMG') event.target.hidden = true;
  }, true);
  dialog.addEventListener('close', () => {
    if (opener?.isConnected) opener.focus({preventScroll:true});
    opener = null;
  });
}

function redraw() {
  dialog.lang = lang === 'zh' ? 'zh-CN' : 'en';
  dialog.innerHTML = '<section class="guide-frame"><header class="guide-head"><span class="guide-seal">' + icon('book') +
    '</span><h2 id="guide-title">' + t('title') + '</h2><button class="guide-lang" type="button" data-lang lang="' +
    (lang === 'zh' ? 'en' : 'zh-CN') + '">' + icon('globe') + (lang === 'zh' ? 'English' : '简体中文') +
    '</button><button class="guide-close" data-close type="button" aria-label="' + t('close') + '">' +
    icon('close') + '</button></header><nav role="tablist" class="guide-tabs" aria-label="' + t('label') + '">' +
    tabs.map(tab => '<button type="button" role="tab" id="guide-tab-' + tab + '" data-tab="' + tab +
      '" aria-controls="guide-content" aria-selected="' + (tab === currentTab) + '" tabindex="' +
      (tab === currentTab ? 0 : -1) + '">' + icon(tabIcon[tab]) + '<span>' + t(tab) + '</span></button>').join('') +
    '</nav><div id="guide-content" role="tabpanel" aria-labelledby="guide-tab-' + currentTab +
    '" tabindex="0" class="guide-content">' +
    ({rules:rulesPage,roles:rolesPage,table:tablePage,variants:variantsPage})[currentTab]() + '</div></section>';
}

function selectPage(tab, id = null, focus = 'tab') {
  currentTab = tab;
  currentRole = id;
  redraw();
  dialog.querySelector(focus === 'content' ? '#guide-content' : '[aria-selected="true"]').focus({preventScroll:true});
}

function handleClick(event) {
  if (event.target === dialog) {
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    return;
  }
  const btn = event.target.closest('button');
  if (!btn) return;
  if (btn.hasAttribute('data-close')) return dialog.close();
  if (btn.hasAttribute('data-lang')) {
    const next = lang === 'zh' ? 'en' : 'zh';
    updateGuideLanguage(next);
    if (onLanguage) onLanguage(next);
    else window.dispatchEvent(new CustomEvent('avalon:language', {detail:next}));
    return;
  }
  rememberExpanded();
  if (btn.hasAttribute('data-tab')) selectPage(btn.dataset.tab);
  else if (btn.hasAttribute('data-jump')) selectPage(btn.dataset.jump, null, 'content');
  else if (btn.hasAttribute('data-role')) selectPage('roles', btn.dataset.role, 'content');
  else if (btn.hasAttribute('data-back')) {
    const previous = currentRole;
    selectPage('roles');
    dialog.querySelector('[data-role="' + previous + '"]')?.focus({preventScroll:true});
  }
}

function handleKey(event) {
  if (!event.target.hasAttribute('data-tab')) return;
  const index = tabs.indexOf(currentTab);
  const indexByKey = {ArrowLeft:(index + 3) % 4, ArrowRight:(index + 1) % 4, Home:0, End:3};
  if (Object.hasOwn(indexByKey, event.key)) {
    event.preventDefault();
    rememberExpanded();
    selectPage(tabs[indexByKey[event.key]]);
  }
}

function rememberExpanded() {
  for (const item of dialog.querySelectorAll('[data-article]')) {
    if (item.open) expanded.add(item.dataset.article);
    else expanded.delete(item.dataset.article);
  }
}

export function openGuide({lang:language = 'zh', tab = 'rules', role:roleId = null, onLanguage:changeLanguage} = {}) {
  ensureGuide();
  lang = language.startsWith('en') ? 'en' : 'zh';
  currentRole = roleCatalog.some(r => r.id === roleId) ? roleId : null;
  currentTab = currentRole ? 'roles' : tabs.includes(tab) ? tab : 'rules';
  onLanguage = changeLanguage;
  expanded = new Set(['c0','v0']);
  if (!dialog.open) opener = document.activeElement;
  redraw();
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('[aria-selected="true"]').focus({preventScroll:true});
}

export function updateGuideLanguage(language) {
  const next = language.startsWith('en') ? 'en' : 'zh';
  if (!dialog?.open || next === lang) return;
  rememberExpanded();
  const active = document.activeElement;
  const scrollTop = dialog.querySelector('.guide-content').scrollTop;
  const focusSelector = active?.closest('details') ? '[data-article="' + active.closest('details').dataset.article + '"] summary' :
    active?.dataset.role ? '[data-role="' + active.dataset.role + '"]' :
    active?.hasAttribute('data-lang') ? '[data-lang]' : '[aria-selected="true"]';
  lang = next;
  redraw();
  dialog.querySelector('.guide-content').scrollTop = scrollTop;
  dialog.querySelector(focusSelector)?.focus({preventScroll:true});
}
