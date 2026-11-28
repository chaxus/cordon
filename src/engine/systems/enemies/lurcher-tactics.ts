/**
 * 扑击机的战术（敌人 AI 9b）：交战时去哪儿打、挨了几枪以后躲到哪儿、看丢以后去哪儿搜。
 * 沿用既有数值在旁边写明。
 *
 * 只做决定，不改敌人的状态：weapon/actors.ts 的扑击机要挑位置时调这里，拿回分数或"要不要"。
 * 伤害、射速、开火名额都不在这里：9b 只改走位和时机，不加火力（难度用 scripts/ai-eval.mjs 按种子配对对比）。
 */

interface Point {
  x: number;
  y: number;
  z: number;
}

/** 从一个点看玩家：站着（枪口的高度）看不看得见，蹲着（机身的高度）看不看得见。 */
export interface SpotView {
  standing: boolean;
  low: boolean;
}

/**
 * 挑射击位的分数（越小越好）。
 * - 路程：离自己每米 0.9 分（沿用既有数值的权重：换位走多远决定交火的节奏）；
 * - 散开：和别的交战扑击机在玩家那里张开的角度小于 SPREAD.angle 就加分，站得太近再加（同伴挤在一条线上，玩家一梭子扫过去）；
 * - 包抄：玩家正对着的扇区（FLANK.angle 以内）加分，宁可绕到侧面；
 * - 视线：站着看不见玩家加 22 分（沿用既有数值：看不见不是不能去，只是要走出来才能打）；站着看得见、蹲下看不见的是
 *   "半身掩体"，减分：探出来打，缩回去躲；
 * - 一点随机，几只扑击机不会挑同一个点。
 */
export const FIRE_SPOT = {
  travel: 0.9,
  noLos: 22,
  peekCover: -5,
  jitter: 3,
} as const;

/** 散开：张角小于 angle（弧度）按比例加分，最多 penalty；两个位置不到 near 米再加 crowd。 */
export const SPREAD = { angle: (35 * Math.PI) / 180, penalty: 14, near: 3, crowd: 16 } as const;

/** 包抄：玩家朝向两边各 angle（弧度）以内按比例加分，最多 penalty。 */
export const FLANK = { angle: (25 * Math.PI) / 180, penalty: 6 } as const;

export interface FireSpotInput<P extends Point = Point> {
  spot: P;
  self: Point;
  player: Point;
  /** 玩家的水平朝向 player.yaw：玩家看的方向是 (-sin yaw, -cos yaw)（player.ts 的 forward 是 (0,0,-1) 转 yaw）。 */
  playerYaw: number;
  /** 别的交战扑击机要去的或正站着的位置。 */
  allies: readonly Point[];
  /** 关卡标好的掩体点给一点优惠（负数）。 */
  bias: number;
  /** [0, 1) 的随机数。 */
  noise: number;
  /** 看视线要打射线，贵：只在前面几项加起来还有希望比 best 好时才调。 */
  view: (spot: P) => SpotView;
}

/** 两个水平方向的夹角（0..π）。 */
const flatAngle = (ax: number, az: number, bx: number, bz: number): number => {
  const la = Math.hypot(ax, az),
    lb = Math.hypot(bx, bz);
  if (la < 1e-4 || lb < 1e-4) return 0;
  const cos = (ax * bx + az * bz) / (la * lb);
  return Math.acos(Math.min(1, Math.max(-1, cos)));
};

/** 挑射击位：返回分数，比 best 差（或不在射程里）就返回 Infinity。射程外的点调用前就该滤掉。 */
export const scoreFireSpot = <P extends Point>(input: FireSpotInput<P>, best: number): number => {
  const { spot, self, player } = input,
    toSpotX = spot.x - player.x,
    toSpotZ = spot.z - player.z;
  let score = Math.hypot(spot.x - self.x, spot.z - self.z) * FIRE_SPOT.travel + input.bias;
  score += input.noise * FIRE_SPOT.jitter;
  for (const ally of input.allies) {
    const angle = flatAngle(toSpotX, toSpotZ, ally.x - player.x, ally.z - player.z);
    if (angle < SPREAD.angle) score += SPREAD.penalty * (1 - angle / SPREAD.angle);
    if (Math.hypot(spot.x - ally.x, spot.z - ally.z) < SPREAD.near) score += SPREAD.crowd;
  }
  const facing = flatAngle(
    -Math.sin(input.playerYaw),
    -Math.cos(input.playerYaw),
    toSpotX,
    toSpotZ,
  );
  if (facing < FLANK.angle) score += FLANK.penalty * (1 - facing / FLANK.angle);
  // 视线最多改 FIRE_SPOT.peekCover 的优惠：加上它都比 best 差就不必打射线
  if (score + FIRE_SPOT.peekCover >= best) return Infinity;
  const view = input.view(spot);
  if (!view.standing) score += FIRE_SPOT.noLos;
  else if (!view.low) score += FIRE_SPOT.peekCover;
  return score < best ? score : Infinity;
};

/**
 * 挨打以后躲开：最近 BREAK.window 秒里挨的伤害（按指数衰减累计）到了最大血量的 share，就从射击位退到一个挡住视线的
 * 地方躲 hide 秒，再重新挑射击位探出来。两次躲之间至少隔 cooldown 秒，免得一直躲着不打。
 * 只在走位、瞄准、冷却这三段躲：预警亮了的那一发要打完（玩家看到了预警，就该挨这一轮），扑咬一旦起跳也收不回来。
 * share 0.3 是 42 HP：步枪打身体两枪（每枪 26）就到了，一枪不够。
 */
export const BREAK = {
  share: 0.3,
  window: 1.5,
  cooldown: 7,
  hide: [1.2, 2.2] as const,
  /** 躲的地方离自己最远几米、离玩家至少几米。 */
  reach: 12,
  keepAway: 5,
} as const;

/** 能躲的阶段：还没开始打。 */
const CAN_BREAK = new Set(['move', 'aim', 'cool']);

/** 最近挨的伤害（挨打时直接加上）过了 dt 秒，累计的伤害还剩多少。 */
export const hurtDecay = (recent: number, dt: number): number =>
  recent * Math.exp(-dt / BREAK.window);

/** 该不该躲：伤害够了、冷却过了、在能躲的阶段。 */
export const shouldBreakOff = (
  recent: number,
  maxHp: number,
  phase: string,
  cooldownLeft: number,
): boolean => cooldownLeft <= 0 && CAN_BREAK.has(phase) && recent >= BREAK.share * maxHp;

export interface HideSpotInput<P extends Point = Point> {
  spot: P;
  self: Point;
  player: Point;
  noise: number;
  view: (spot: P) => SpotView;
}

/** 躲的地方的分数（越小越好）：站着看不见玩家才行，离自己越近越好；不行返回 Infinity。 */
export const scoreHideSpot = <P extends Point>(input: HideSpotInput<P>, best: number): number => {
  const { spot, self, player } = input,
    away = Math.hypot(spot.x - self.x, spot.z - self.z);
  if (away > BREAK.reach) return Infinity;
  if (Math.hypot(spot.x - player.x, spot.z - player.z) < BREAK.keepAway) return Infinity;
  const score = away + input.noise * 2;
  if (score >= best) return Infinity;
  return input.view(spot).standing ? Infinity : score;
};

/**
 * 看丢以后搜：走到最后知道的位置还没看见人，就在那一带再走 points 个随机点（radius 米内，用潜行的速度）再停下张望，
 * 而不是原地转圈。最后知道的位置挪了超过 moved 米（又听到动静、同伴报了新位置）就重新数。
 */
export const SEARCH = { points: 2, radius: 6, moved: 2 } as const;

/**
 * 等名额：看得见玩家、冷却好了、却一直拿不到开火名额超过 wait 秒，就换一个射击位（往侧面走）而不是站在原地干等。
 * 不多开火：名额还是那几个，只是等的时候在动。
 */
export const TOKEN_WAIT = { wait: 2.5 } as const;
