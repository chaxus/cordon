/**
 * 敌人共用的调参：感知（看、听、互相通报）、开火的名额、对象池的大小。
 *
 * 量出基线；之后（9b–9d）每一步改行为都拿评测台对比，指标要留在基线的范围里。
 * 每种敌人自己的数（血量、伤害、射速、速度）在它自己的模块里。
 */

/** 看：多远看得见（m）、视野多宽（度，脸朝向两边各一半）、贴身多近不看朝向也知道（m）。 */
export const SIGHT = {
  range: 45,
  coneDeg: 200,
  near: 3.5,
  /** 隔多久看一次（s，范围里随机：一群敌人的视线检查错开到不同的帧）。 */
  interval: [0.11, 0.19] as const,
} as const;

/**
 * 认出玩家：连续看见多久才进入交战（s，每种敌人自己给）。已经起了疑心（在查、在搜）的，只要这个时间乘
 * ALERTED_REACTION；看不见以后"看见的时长"按 SEE_DECAY 倍的速度退回去。
 */
export const ALERTED_REACTION = 0.45;
export const SEE_DECAY = 0.6;

/**
 * 交战：看不见玩家多久就转去搜（s）；搜多久（s，范围里随机）；"暴露度"（看见玩家越久，打得越准）每秒涨多少、跌多少。
 */
export const ENGAGE = {
  loseSight: 4,
  searchTime: [8, 11] as const,
  exposureUp: 0.1,
  exposureDown: 0.45,
} as const;

/**
 * 听和通报：
 * - 枪声多远听得见（m），装了消音器多远；爆炸多远；两次枪声至少隔多久才再算一次（s，连射不会每发都通报）；
 * - 发现玩家时叫多远的同伴来（m）；挨打时叫多远的；
 * - 被叫来、听到动静去查看多久（s，范围里随机）；挨打以后查看多久（s）。
 */
export const HEARING = {
  gunshot: 45,
  suppressed: 8,
  explosion: 30,
  cooldown: 0.3,
  rally: 18,
  provoke: 20,
  investigate: [9, 13] as const,
  provokeInvestigate: 10,
  /** 别的系统（关卡脚本、道具）报一处动静、没说多远时，多远的敌人会来（m）。 */
  alertRadius: 40,
} as const;

/**
 * 开火的名额：同时最多几个敌人在打玩家（场上超过 crowdAbove 个时多给一个），两次发名额至少隔多久（s）；
 * 两种敌人轮流拿：同一种刚拿过、另一种这 alternateWindow 秒里也想要，且离上次发不到 alternateSpan 倍间隔时，让给另一种。
 */
export const TOKENS = {
  max: 2,
  crowdMax: 3,
  crowdAbove: 5,
  gap: 1.25,
  alternateWindow: 0.5,
  alternateSpan: 2.2,
} as const;

/** 对象池：最多几架探照机、几台扑击机、留几具残骸、空中最多几发弹。 */
export const POOLS = { spotters: 10, lurchers: 8, wrecks: 5, bolts: 32 } as const;
