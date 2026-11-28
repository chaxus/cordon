/**
 * 探照机的飞行和开火（敌人 AI 9d-3）：每帧决定往哪飞、怎么避开墙和地面、朝哪看，以及什么时候亮预警、打一轮、往哪打。
 * 数值沿用既有数值（SPOTTER、FLIGHT 写明来源），9c 的战术（报点、躲准星、伤重躲开、看路）
 * 在 spotter-tactics.ts。
 *
 * fly：定飞行目标（交战绕着玩家飞，查看 / 搜绕着最后知道的位置，巡逻绕着家），算出转向力，加上避让，
 * 积分速度、逐轴挡墙、贴地，再转向要看的地方。返回这一帧的转向力和水平速度（机身倾斜、旋翼转速用，在 weapon/actors.ts）。
 * attack：空闲 → 预警 → 点射三段；弹的方向按玩家的速度往前带一点，再加散布。弹本身、枪口焰和开火事件由 world.fire 做。
 */
import { Vector3 } from '../../three/binds';
import type { SpotterState, WeaponPlayer } from '../weapon/types';
import {
  BREAK_LOS,
  DODGE,
  dodgeDir,
  inCrosshair,
  LOOKAHEAD,
  pickHideAngle,
  REPORT,
} from './spotter-tactics';

/** 探照机参数（决定难度）。 */
export const SPOTTER = {
  hp: 45,
  boltDamage: 7,
  boltSpeed: 70,
  burst: 3,
  burstGap: 0.12,
  telegraph: 0.55,
  cooldown: [1.9, 3.3] as const,
  rangeMin: 12,
  rangeMax: 25,
  altMin: 4,
  altMax: 8,
  maxSpeed: 8,
  patrolSpeed: 3,
  accel: 11,
  spreadFar: 0.065,
  spreadNear: 0.018,
  fireRange: 42,
  explodeRadius: 3,
  explodeDamage: 30,
} as const;

/** 数值表的形状（可以改：weapon/actors.ts 传进来的是一份可改的副本，开发时 TUNE 能实时调）。 */
export type SpotterStats = {
  -readonly [K in keyof typeof SPOTTER]: (typeof SPOTTER)[K] extends readonly [number, number]
    ? readonly [number, number]
    : number;
};

/** 飞行参数。 */
export const FLIGHT = {
  /** 伤重：血量低于这个比例，开火散布乘 damagedSpread，飞起来乱晃。 */
  damagedBelow: 0.5,
  damagedSpread: 1.5,
  /** 交战：每 flip 秒（范围）有 flipChance 的概率换绕飞方向，绕飞半径随机挪 ±flipRadius/2；绕飞的线速度（攻击时、平时）。 */
  flip: [3, 8] as const,
  flipChance: 0.6,
  flipRadius: 6,
  orbitSpeed: { attacking: 0.9, cruising: 3.6 },
  /** 看不见玩家多久（s）就飞向最后知道的位置（高出 lostLift 米）。 */
  lostAfter: 1.5,
  lostLift: 1,
  /** 查看 / 搜：速度、绕最后知道的位置转的角速度和半径、最高飞多高。 */
  search: { speed: 5.5, turn: 0.5, radius: 4.5, maxAlt: 5.5 },
  /** 巡逻绕家转的角速度。 */
  patrolTurn: 0.28,
  /** 飞行目标最低多高（悬停的除外）。 */
  floor: 2.2,
  /** 转向力：水平和竖直方向的位置增益、速度阻尼。 */
  steer: { gain: 2.2, damp: 2.4, gainY: 5, dampY: 3.6 },
  /** 墙：沿速度方向探 reach + 水平速度 × perSpeed 米，推开 push、抬高 lift（乘离墙多近）；近到 flipAt 以上就掉头。 */
  wall: { minSpeed: 0.6, reach: 2.2, perSpeed: 0.5, push: 26, lift: 9, flipAt: 0.5, flipHold: 2.5 },
  /** 地：往下探 reach 米，越近往上推得越狠（每米 push）。 */
  ground: { reach: 2.4, push: 10 },
  /** 顶：每 every 秒（游戏时间乘 3 走）往上探 reach 米，飞行上限留 margin 米。 */
  ceiling: { every: 0.35, rate: 3, reach: 4, margin: 1.3 },
  /** 避让力每秒衰减。 */
  avoidDecay: 6,
  /** 伤重乱晃：水平、竖直的幅度。 */
  wobble: { x: 5, z: 5, y: 3 },
  /** 逐轴挡墙：水平、竖直留多少空隙（m），撞上了速度反弹几成、避让推多少。 */
  clearance: { side: 0.62, up: 0.35 },
  bounce: 0.25,
  bump: 8,
  /** 离地最低多高（m）。 */
  minHeight: 1.1,
  /** 转向：每秒最多转多少弧度；水平速度超过 faceSpeed 才按速度方向转。 */
  turnRate: 3.2,
  faceSpeed: 0.4,
  /** 开火：朝向误差小于多少弧度才亮预警；预判玩家走位的比例（范围）；开一枪机身往后推多少。 */
  aimTolerance: 0.35,
  lead: [0.2, 0.85] as const,
  recoil: 0.35,
  /** 弹瞄玩家离地多高。 */
  aimHeight: 1.05,
  /** 玩家每 m/s 让散布大多少。 */
  spreadPerSpeed: 0.45,
} as const;

/** 飞行和开火要的外部世界（weapon/actors.ts 给）。 */
export interface SpotterWorld {
  rng: () => number;
  player: () => WeaponPlayer | null;
  time: () => number;
  raycast: (
    origin: Vector3,
    dir: Vector3,
    length: number,
  ) => { dist: number; normal: Vector3 } | null;
  lineOfSight: (from: Vector3, to: Vector3) => boolean;
  groundHeight: (x: number, z: number, hint: number) => number;
  /** 报点（enemies/perception.ts 的 report）。 */
  report: (radius: number, target: Vector3, type: string, again: number) => void;
  requestToken: () => boolean;
  releaseToken: () => void;
  telegraph: (time: number) => void;
  flareRamp: () => number;
  /** 玩家跑多快（m/s，散布用）。 */
  playerSpeed: () => number;
  /** 从枪口沿 dir 打一发：弹、枪口焰、开火事件。 */
  fire: (dir: Vector3) => void;
}

/** 这一帧飞出来的结果：给机身倾斜、旋翼、开火用。 */
export interface FlightResult {
  engaged: boolean;
  damaged: boolean;
  /** 朝向还差多少（转之前，开火要它够小）。 */
  yawError: number;
  /** 这一帧的转向力（m/s²），和水平速度（积分前）。 */
  steer: Vector3;
  groundSpeed: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const angleDelta = (to: number, from: number) => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};
const between = (rng: () => number, r: readonly [number, number]) => r[0] + rng() * (r[1] - r[0]);
const UP = new Vector3(0, 1, 0),
  DOWN = new Vector3(0, -1, 0),
  AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];

export const createSpotterFlight = (
  s: SpotterState,
  world: SpotterWorld,
  stats: SpotterStats = SPOTTER as unknown as SpotterStats,
) => {
  const steer = new Vector3(),
    probe = new Vector3(),
    spot = new Vector3(),
    aimAt = new Vector3(),
    dir = new Vector3(),
    result: FlightResult = { engaged: false, damaged: false, yawError: 0, steer, groundSpeed: 0 };

  /** 绕飞圆上 angle 处（玩家周围 orbitR 米、高 alt）看不看得见玩家的眼睛。 */
  const hiddenAt = (player: WeaponPlayer, angle: number) => {
    spot.set(
      player.pos.x + Math.cos(angle) * s.orbitR,
      player.pos.y + s.alt,
      player.pos.z + Math.sin(angle) * s.orbitR,
    );
    return !world.lineOfSight(spot, player.eye ?? player.pos);
  };

  /** 9c 的战术：报点、躲准星、伤重躲开。 */
  const tactics = (player: WeaponPlayer, attacking: boolean, damaged: boolean, dt: number) => {
    if ((s.reportT -= dt) <= 0 && s.los) {
      s.reportT = REPORT.interval;
      world.report(REPORT.radius, player.pos, 'lurcher', REPORT.again);
    }
    s.dodgeCd -= dt;
    s.dodgeT = attacking ? 0 : Math.max(0, s.dodgeT - dt);
    const aimed =
      s.los &&
      player.forward !== undefined &&
      inCrosshair(player.eye ?? player.pos, player.forward, s.pos, DODGE.cone);
    s.aimedT = aimed ? s.aimedT + dt : 0;
    if (s.aimedT > DODGE.after && s.dodgeCd <= 0 && !attacking) {
      const side = dodgeDir(player.pos, s.pos, world.rng() < 0.5 ? 1 : -1);
      s.dodge.set(side.x * DODGE.dist, 0, side.z * DODGE.dist);
      s.dodgeT = DODGE.time;
      s.dodgeCd = DODGE.cooldown;
      s.aimedT = 0;
    }
    if (!damaged || attacking || s.cool <= BREAK_LOS.leaveCool || s.noSeeT > BREAK_LOS.maxBlind) {
      // 不躲了：从躲的地方接着绕
      if (s.hideA !== null) {
        s.orbitA = s.hideA;
        s.hideA = null;
      }
      return;
    }
    if ((s.hideCheckT -= dt) > 0) return;
    s.hideCheckT = BREAK_LOS.recheck;
    if (s.hideA !== null && hiddenAt(player, s.hideA)) return;
    s.hideA = pickHideAngle(s.orbitA, (a) => hiddenAt(player, a));
  };

  /** 这一帧往哪飞（写进 target），速度上限多少。 */
  const target = (
    out: Vector3,
    player: WeaponPlayer | null,
    engaged: boolean,
    damaged: boolean,
    dt: number,
  ): number => {
    if (engaged && player) {
      const attacking = s.atk !== 'idle';
      tactics(player, attacking, damaged, dt);
      if ((s.flipT -= dt) <= 0) {
        s.flipT = between(world.rng, FLIGHT.flip);
        if (world.rng() < FLIGHT.flipChance) s.orbitDir = -s.orbitDir;
        s.orbitR = clamp(
          s.orbitR + (world.rng() - 0.5) * FLIGHT.flipRadius,
          stats.rangeMin + 1,
          stats.rangeMax - 2,
        );
      }
      if (s.hideA !== null) {
        // 伤重躲着：停在绕飞圆上看不见玩家的那个角度
        out.set(
          player.pos.x + Math.cos(s.hideA) * s.orbitR,
          player.pos.y + s.alt,
          player.pos.z + Math.sin(s.hideA) * s.orbitR,
        );
      } else if (s.noSeeT > FLIGHT.lostAfter) {
        out.set(s.lastKnown.x, s.lastKnown.y + s.alt + FLIGHT.lostLift, s.lastKnown.z);
        s.orbitA = Math.atan2(s.pos.z - s.lastKnown.z, s.pos.x - s.lastKnown.x);
      } else {
        const v = attacking ? FLIGHT.orbitSpeed.attacking : FLIGHT.orbitSpeed.cruising;
        s.orbitA += ((s.orbitDir * v) / s.orbitR) * dt;
        out.set(
          player.pos.x + Math.cos(s.orbitA) * s.orbitR,
          player.pos.y + s.alt,
          player.pos.z + Math.sin(s.orbitA) * s.orbitR,
        );
      }
      if (s.dodgeT > 0) {
        out.x += s.dodge.x;
        out.z += s.dodge.z;
      }
      return stats.maxSpeed;
    }
    if (s.mode === 'investigate' || s.mode === 'search') {
      const f = FLIGHT.search;
      s.orbitA += f.turn * dt;
      out.set(
        s.lastKnown.x + Math.cos(s.orbitA) * f.radius,
        s.lastKnown.y + Math.min(s.alt, f.maxAlt),
        s.lastKnown.z + Math.sin(s.orbitA) * f.radius,
      );
      return f.speed;
    }
    s.orbitA += FLIGHT.patrolTurn * dt * s.orbitDir;
    out.set(
      s.home.x + Math.cos(s.orbitA) * s.patrolR,
      s.hoverFixed ? s.alt : s.home.y,
      s.home.z + Math.sin(s.orbitA) * s.patrolR,
    );
    return stats.patrolSpeed;
  };

  /** 三帧轮流探一个方向：沿速度（墙，交战时再往目标看一眼）、往下（地）、往上（顶）。 */
  const feel = (to: Vector3, engaged: boolean, groundSpeed: number, dt: number) => {
    s.feeler = (s.feeler + 1) % 3;
    if (s.feeler === 0 && groundSpeed > FLIGHT.wall.minSpeed) {
      const w = FLIGHT.wall;
      probe.set(s.vel.x / groundSpeed, 0, s.vel.z / groundSpeed);
      const reach = w.reach + groundSpeed * w.perSpeed,
        hit = world.raycast(s.pos, probe, reach);
      if (hit) {
        const near = 1 - hit.dist / reach;
        s.avoid.copy(hit.normal).multiplyScalar(w.push * near);
        s.avoid.y += w.lift * near;
        if (near > w.flipAt) {
          s.orbitDir = -s.orbitDir;
          s.flipT = w.flipHold;
        }
      }
      const aheadX = to.x - s.pos.x,
        aheadZ = to.z - s.pos.z,
        aheadLen = Math.hypot(aheadX, aheadZ),
        ahead = Math.min(LOOKAHEAD.max, aheadLen);
      if (engaged && ahead > LOOKAHEAD.min) {
        probe.set(aheadX / aheadLen, 0, aheadZ / aheadLen);
        const wall = world.raycast(s.pos, probe, ahead);
        if (wall) {
          const near = 1 - wall.dist / ahead;
          s.avoid.addScaledVector(wall.normal, LOOKAHEAD.push * near);
          s.avoid.y += LOOKAHEAD.lift * near;
        }
      }
    } else if (s.feeler === 1) {
      const g = FLIGHT.ground,
        floor = world.raycast(s.pos, DOWN, g.reach);
      if (floor && !s.hoverFixed) s.avoid.y += (g.reach - floor.dist) * g.push;
    } else if (s.feeler === 2) {
      const c = FLIGHT.ceiling;
      if ((s.ceilT -= dt * c.rate) <= 0) {
        s.ceilT = c.every;
        const top = world.raycast(s.pos, UP, c.reach);
        s.ceil = top ? s.pos.y + top.dist - c.margin : 1e9;
      }
    }
  };

  /** 速度沿三个轴各走一步前看一眼：撞上了就反弹、推开，太近了退回来。 */
  const collide = (dt: number) => {
    for (let axis = 0; axis < 3; axis += 1) {
      const v = s.vel.getComponent(axis);
      if (Math.abs(v) < 0.02) continue;
      const sign = v > 0 ? 1 : -1,
        room = axis === 1 ? FLIGHT.clearance.up : FLIGHT.clearance.side;
      probe.copy(AXES[axis]!).multiplyScalar(sign);
      const hit = world.raycast(s.pos, probe, Math.abs(v) * dt + room);
      if (!hit) continue;
      s.vel.setComponent(axis, -v * FLIGHT.bounce);
      s.avoid.setComponent(axis, s.avoid.getComponent(axis) - sign * FLIGHT.bump);
      if (hit.dist < room)
        s.pos.setComponent(axis, s.pos.getComponent(axis) - sign * (room - hit.dist));
    }
  };

  return {
    /** 飞一帧：定目标、转向力、避让、速度、挡墙、贴地、转向。 */
    fly(dt: number): FlightResult {
      const player = world.player(),
        time = world.time(),
        engaged = s.mode === 'engage',
        damaged = s.hp < stats.hp * FLIGHT.damagedBelow;
      if (!engaged) {
        // 躲和闪只在交战时有效；下次交战从头算
        s.hideA = null;
        s.dodgeT = 0;
      }
      let cap = target(aimAt, player, engaged, damaged, dt);
      if (aimAt.y > s.ceil) aimAt.y = s.ceil;
      if (!s.hoverFixed && aimAt.y < FLIGHT.floor) aimAt.y = FLIGHT.floor;
      const st = FLIGHT.steer;
      steer.set(
        (aimAt.x - s.pos.x) * st.gain - s.vel.x * st.damp,
        (aimAt.y - s.pos.y) * st.gainY - s.vel.y * st.dampY,
        (aimAt.z - s.pos.z) * st.gain - s.vel.z * st.damp,
      );
      const groundSpeed = Math.hypot(s.vel.x, s.vel.z);
      feel(aimAt, engaged, groundSpeed, dt);
      steer.add(s.avoid);
      s.avoid.multiplyScalar(Math.exp(-FLIGHT.avoidDecay * dt));
      if (damaged) {
        const w = FLIGHT.wobble;
        steer.x += Math.sin(time * 7.3 + s.phase) * w.x;
        steer.z += Math.cos(time * 6.1 + s.phase) * w.z;
        steer.y += Math.sin(time * 9.7) * w.y;
      }
      const force = steer.length();
      if (force > stats.accel) steer.multiplyScalar(stats.accel / force);
      s.vel.addScaledVector(steer, dt);
      cap *= s.speedMul;
      const speed = s.vel.length();
      if (speed > cap) s.vel.multiplyScalar(cap / speed);
      collide(dt);
      s.pos.addScaledVector(s.vel, dt);
      if (!s.hoverFixed) {
        const low = world.groundHeight(s.pos.x, s.pos.z, s.pos.y + 0.5) + FLIGHT.minHeight;
        if (s.pos.y < low) {
          s.pos.y = low;
          if (s.vel.y < 0) s.vel.y = 0;
        }
      }
      // 交战、查看、搜时转向玩家或最后知道的位置；巡逻时转向飞的方向
      let wantYaw = s.yaw;
      if ((engaged || s.mode === 'search' || s.mode === 'investigate') && player) {
        const look = engaged && s.noSeeT < FLIGHT.lostAfter ? player.pos : s.lastKnown;
        wantYaw = Math.atan2(look.x - s.pos.x, look.z - s.pos.z);
      } else if (groundSpeed > FLIGHT.faceSpeed) {
        wantYaw = Math.atan2(s.vel.x, s.vel.z);
      }
      const yawError = angleDelta(wantYaw, s.yaw);
      s.yaw += clamp(yawError, -FLIGHT.turnRate * dt, FLIGHT.turnRate * dt);
      result.engaged = engaged;
      result.damaged = damaged;
      result.yawError = yawError;
      result.groundSpeed = groundSpeed;
      return result;
    },

    /** 开火一帧：空闲时条件都够就拿名额亮预警；预警完打一轮；打完冷却。s.muzzle 要先放好。 */
    attack(dt: number, flight: FlightResult) {
      const player = world.player();
      s.cool -= dt;
      if (s.atk === 'idle') {
        if (
          flight.engaged &&
          s.los &&
          s.cool <= 0 &&
          player &&
          player.alive &&
          Math.abs(flight.yawError) < FLIGHT.aimTolerance &&
          s.pos.distanceTo(player.pos) < stats.fireRange &&
          world.requestToken()
        ) {
          s.atk = 'tele';
          s.atkT = stats.telegraph;
          world.telegraph(s.atkT);
        }
        return;
      }
      if (s.atk === 'tele') {
        s.atkT -= dt;
        s.flare = Math.min(1, s.flare + dt * world.flareRamp());
        if (!flight.engaged) {
          s.atk = 'idle';
          world.releaseToken();
        } else if (s.atkT <= 0) {
          s.atk = 'burst';
          s.shots = stats.burst;
          s.atkT = 0;
          s.lead = between(world.rng, FLIGHT.lead);
        }
        return;
      }
      if (s.atk !== 'burst') return;
      // 点射：每 burstGap 秒一发
      s.atkT -= dt;
      s.flare = 1;
      if (s.atkT > 0) return;
      s.atkT = stats.burstGap;
      s.shots -= 1;
      if (player) {
        // 弹飞到玩家要 t 秒：往玩家走的方向带 lead × t 秒
        const t = s.muzzle.distanceTo(player.pos) / stats.boltSpeed;
        aimAt.set(
          player.pos.x + player.vel.x * t * s.lead,
          player.pos.y + FLIGHT.aimHeight,
          player.pos.z + player.vel.z * t * s.lead,
        );
        dir.copy(aimAt).sub(s.muzzle).normalize();
        const spread =
          (stats.spreadFar + (stats.spreadNear - stats.spreadFar) * s.exposure) *
          (1 + world.playerSpeed() * FLIGHT.spreadPerSpeed) *
          (flight.damaged ? FLIGHT.damagedSpread : 1);
        dir.x += (world.rng() - 0.5) * 2 * spread;
        dir.y += (world.rng() - 0.5) * 2 * spread;
        dir.z += (world.rng() - 0.5) * 2 * spread;
        dir.normalize();
        world.fire(dir);
        s.vel.addScaledVector(dir, -FLIGHT.recoil);
      }
      if (s.shots <= 0) {
        s.atk = 'idle';
        s.cool = between(world.rng, stats.cooldown);
        world.releaseToken();
      }
    },
  };
};
