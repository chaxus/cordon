/**
 * 探照机的战术（敌人 AI 9c）：给扑击机报点、被准星对着就闪一下、伤重时躲到看不见玩家的地方、往目标飞之前先看路上有没有墙。
 * 。
 *
 * 只做决定，不改敌人的状态：weapon/actors.ts 的探照机每帧调这里拿主意。弹的伤害、射速、预警、开火名额都不在这里：
 * 9c 只改它飞到哪儿、什么时候躲，不加火力（难度用 scripts/ai-eval.mjs 按种子配对对比）。
 */

interface Point {
  x: number;
  y: number;
  z: number;
}

/**
 * 报点：交战中看得见玩家的探照机，每 interval 秒把玩家的位置报给 radius 米内在巡逻或搜的扑击机，让它们去查看。
 * 已经在查看的不重报（不续它们的时间），交战的本来就知道；同一台扑击机 again 秒内只报一次（查完回去巡逻不会马上又被叫走）。
 * radius 比发现时叫人的 18 m 大一点：探照机在高处，看得远。
 */
export const REPORT = { interval: 1.5, radius: 25, again: 20 } as const;

/**
 * 躲准星：玩家的准星罩住探照机（视线方向和"眼睛到探照机"的夹角小于 cone）连续 after 秒，就把飞行目标往侧面挪 dist 米，
 * 挪 time 秒；两次闪至少隔 cooldown 秒。挪的是目标不是位置：转向的增益和加速度上限下，实际只横移约三分之一（推算，约 2 m）。
 * 预警亮了、点射中不闪，闪到一半开始预警就停：玩家看到了预警，就该挨这一轮。
 * cone 3°：15 m 外探照机的机身（约 0.6 m 宽）张角约 2.3°，再留一点手抖的余量。
 */
export const DODGE = {
  cone: (3 * Math.PI) / 180,
  after: 0.35,
  dist: 6,
  time: 0.6,
  cooldown: 2.5,
} as const;

/** 玩家的准星有没有罩住 target：从 eye 沿 forward（单位向量）看过去，夹角小于 cone。 */
export const inCrosshair = (eye: Point, forward: Point, target: Point, cone: number): boolean => {
  const dx = target.x - eye.x,
    dy = target.y - eye.y,
    dz = target.z - eye.z,
    dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-3) return false;
  const cos = (dx * forward.x + dy * forward.y + dz * forward.z) / dist;
  return cos > Math.cos(cone);
};

/** 往哪边闪：玩家到自己这条线的水平垂线方向（side 取 ±1），单位向量。 */
export const dodgeDir = (player: Point, self: Point, side: 1 | -1): { x: number; z: number } => {
  const dx = self.x - player.x,
    dz = self.z - player.z,
    len = Math.hypot(dx, dz) || 1;
  return { x: (-dz / len) * side, z: (dx / len) * side };
};

/**
 * 伤重时躲开：血量不到一半（和原来"伤重乱晃"同一个门槛）、没在打、离下次能开火还有 leaveCool 秒以上，就在绕飞圆上找一个看不见玩家的
 * 角度飞过去，冷却快好了再飞出来打。每 recheck 秒找一次；候选是当前角度两边各偏 offsets 弧度。
 * 看不见玩家累计到 maxBlind 秒也出来：再久，感知（ENGAGE.loseSight 4 s）就会放弃交战转去"搜"。
 */
export const BREAK_LOS = {
  leaveCool: 0.4,
  maxBlind: 2,
  recheck: 1,
  offsets: [0.6, 1.2, 1.8] as const,
} as const;

/** 在候选角度里挑离 current 最近、hidden(角度) 为真的；都不行返回 null。 */
export const pickHideAngle = (
  current: number,
  hidden: (angle: number) => boolean,
): number | null => {
  for (const offset of BREAK_LOS.offsets) {
    for (const side of [1, -1]) {
      const angle = current + offset * side;
      if (hidden(angle)) return angle;
    }
  }
  return null;
};

/**
 * 看路：往目标点飞的那条水平线上 min–max 米内有墙，就按墙的法线推开（push 乘以离墙多近），再往上抬一点，
 * 在撞上之前绕开，而不是贴着墙走到跟前才被速度方向的触须推回来。
 */
export const LOOKAHEAD = { min: 3, max: 10, push: 14, lift: 4 } as const;
