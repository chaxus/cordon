/**
 * 下挂榴弹：沿弹道飞，碰到墙、地面或敌人就炸。飞不到 3 m 就碰到东西是哑弹（不炸，免得贴脸炸到自己）。
 * stepGrenade 是纯函数，方便单测；模型、碰撞查询和爆炸在 game.ts（launchGrenade / updateGrenades）。
 */

export const GRENADE = {
  /** 出膛速度，米 / 秒。 */
  speed: 28,
  gravity: 9.8,
  /** 飞多远才上膛，米。 */
  armDist: 3,
  /** 最长飞多久，到时间空中爆炸，秒。 */
  fuse: 4,
  radius: 6,
  // 正中一只普通犬机（140 血）能炸死：爆炸按到敌人脚下的距离衰减，正中时约剩八成多
  damage: 180,
  /** 每局几发。 */
  rounds: 3,
} as const;

export type Vec3 = { x: number; y: number; z: number };
export type GrenadeState = { pos: Vec3; vel: Vec3; travelled: number; age: number };

/** 这一帧走到哪：只算弹道（重力），碰撞由调用方按 from → to 这段去查。 */
export const stepGrenade = (
  g: GrenadeState,
  dt: number,
): { next: GrenadeState; from: Vec3; to: Vec3 } => {
  const vel = { x: g.vel.x, y: g.vel.y - GRENADE.gravity * dt, z: g.vel.z };
  const to = { x: g.pos.x + vel.x * dt, y: g.pos.y + vel.y * dt, z: g.pos.z + vel.z * dt };
  const travelled = g.travelled + Math.hypot(to.x - g.pos.x, to.y - g.pos.y, to.z - g.pos.z);
  return { next: { pos: to, vel, travelled, age: g.age + dt }, from: g.pos, to };
};

/** EMP：抛出去，碰到东西或 2.5 s 后放电。只对机械有效，不伤玩家，所以不用上膛距离。 */
export const EMP = {
  /** 抛出速度（比榴弹慢），另外往上加一点，抛物线更高。 */
  speed: 16,
  lift: 4,
  fuse: 2.5,
  radius: 9,
  /** 犬机被定住多久，秒。 */
  stunSec: 3,
  /** 每局几个。 */
  count: 2,
} as const;

/** 碰到东西时：上膛了就炸，没上膛就是哑弹。 */
export const onContact = (g: GrenadeState): 'explode' | 'dud' =>
  g.travelled >= GRENADE.armDist ? 'explode' : 'dud';
