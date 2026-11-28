/**
 * 扑击机的运动（敌人 AI 9d-2）：把决策层（lurcher-brain.ts）给的朝向、速度上限变成这一帧实际怎么转、怎么走，
 * 再处理同伴之间、和玩家之间互相推开，前方有东西挡就停下转开，走到不能走的地方就贴边滑，卡久了告诉决策层；
 * 最后让炮塔和头转向要瞄、要看的地方（炮塔对准了才能开火，所以这也是行为的一部分）。
 * 数值沿用既有数值（MOTION 里写明），它们决定扑击机的手感和难度。
 */
import type { Vector3 } from '../../three/binds';
import type { LurcherState } from '../weapon/types';
import { LURCHER, type LurcherIntent, type LurcherStats } from './lurcher-brain';
import { LURCHER_DIMS } from '../weapon/enemy-models';

/** 运动参数（决定手感与难度）。 */
export const MOTION = {
  /** 转向：朝向误差乘 gain 得到想要的角速度，最多 LURCHER.turnRate，扑出去时再乘 lungeTurn；角速度按 smooth 每秒追上去。 */
  yawGain: 6,
  yawSmooth: 10,
  lungeTurn: 2,
  /** 减速比加速快多少倍。 */
  brake: 1.4,
  /** 同伴之间：小于 apart 米就推开，推力 strength；和玩家小于 personal 米推开（扑出去时不推）；推力每秒衰减 decay。 */
  apart: 1.7,
  apartStrength: 2.2,
  personal: 1.25,
  personalStrength: 3,
  pushGain: 6,
  pushDecay: 5,
  /** 前方探测：每 every 秒一次，从离地 height 米往前打 reach + 速度 × perSpeed 米；速度低于 slow 不探。 */
  feel: { every: 0.12, height: 0.55, reach: 0.75, perSpeed: 0.12, slow: 0.3 },
  /** 挡住了：速度乘 keep，往一边转（每秒 turn 弧度），卡住超过 stuck 秒告诉决策层。扑出去的最后 lungeStop 秒才会被挡住。 */
  blockedKeep: 0.6,
  blockedTurn: 4,
  stuck: 0.5,
  lungeStop: 0.3,
  /** 贴地：高度每秒按 follow 追地面。 */
  groundFollow: 12,
  crouchFollow: 12,
  /** 炮塔：水平每秒最多转 turretRate 弧度，俯仰按 turretPitchFollow 追；炮塔比机身高 turretHeight，瞄玩家离地 aimHeight。 */
  turretRate: 4.5,
  turretPitchFollow: 10,
  turretPitch: [-0.9, 0.35] as const,
  turretHeight: 0.25,
  aimHeight: 1,
  /** 没目标时炮塔来回扫：速度 scanRate、幅度 scanReach。 */
  scanRate: 0.5,
  scanReach: 1.1,
  /** 头：左右最多 headYaw，俯仰范围 headPitch，按 headFollow 追；看的点离地 lookHeight，头比机身高 headHeight。 */
  headYaw: 1.2,
  headPitch: [-0.6, 0.5] as const,
  headFollow: 7,
  lookHeight: 1.2,
  headHeight: 0.2,
} as const;

/** 运动要的外部世界。 */
export interface MotionWorld {
  player: () => { pos: Vector3 } | null;
  /** 场上的敌人（推开同伴）。 */
  others: () => readonly { type?: string; active?: boolean; pos: Vector3 }[];
  isWalkable: (x: number, z: number) => boolean;
  /** 从 origin 沿 dir 打 length 米，碰到东西返回真。 */
  hits: (ox: number, oy: number, oz: number, dx: number, dz: number, length: number) => boolean;
  groundHeight: (x: number, z: number, hint: number) => number;
  /** 游戏时间（s），头没目标时轻轻晃。 */
  time: () => number;
  /** 卡住了。 */
  stuck: () => void;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const angleDelta = (to: number, from: number) => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};
const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export const createLurcherMotion = (
  l: LurcherState,
  world: MotionWorld,
  stats: Pick<LurcherStats, 'turnRate' | 'accel'> = LURCHER,
) => {
  /** 转向、加减速。 */
  const steer = (dt: number, lunging: boolean) => {
    // 先按平时的上限截，扑出去时再整体翻倍（不是把上限翻倍：小角度的修正也要快一倍）
    const wantRate =
      clamp(angleDelta(l.wantYaw, l.yaw) * MOTION.yawGain, -stats.turnRate, stats.turnRate) *
      (lunging ? MOTION.lungeTurn : 1);
    l.yawRate += (wantRate - l.yawRate) * follow(MOTION.yawSmooth, dt);
    l.yaw += l.yawRate * dt;
    l.prevSpeed = l.speed;
    if (lunging) return;
    const speeding = l.maxSpeed > l.speed,
      accel = speeding ? stats.accel : -stats.accel * MOTION.brake;
    l.speed = clamp(l.speed + accel * dt, 0, Math.max(l.maxSpeed, 0));
    // 减速不会减过头：到上限就停在上限
    if (!speeding && l.speed < l.maxSpeed) l.speed = l.maxSpeed;
  };

  /** 推开：同伴之间、和玩家之间（扑出去时不推玩家），推力慢慢衰减。 */
  const separate = (dt: number, lunging: boolean) => {
    const gain = dt * MOTION.pushGain;
    for (const o of world.others()) {
      if (o === (l as unknown) || o.type !== 'lurcher' || !o.active) continue;
      const dx = l.pos.x - o.pos.x,
        dz = l.pos.z - o.pos.z,
        d = Math.hypot(dx, dz);
      if (d >= MOTION.apart || d <= 0.001) continue;
      const k = ((MOTION.apart - d) * MOTION.apartStrength) / d;
      l.push.x += dx * k * gain;
      l.push.z += dz * k * gain;
    }
    const player = world.player();
    if (player && !lunging) {
      const dx = l.pos.x - player.pos.x,
        dz = l.pos.z - player.pos.z,
        d = Math.hypot(dx, dz);
      if (d < MOTION.personal && d > 0.001) {
        const k = ((MOTION.personal - d) * MOTION.personalStrength) / d;
        l.push.x += dx * k * gain;
        l.push.z += dz * k * gain;
      }
    }
    l.push.multiplyScalar(Math.exp(-MOTION.pushDecay * dt));
  };

  /** 往前看一眼有没有东西挡着（隔一会看一次；停着就不算挡）。 */
  const feel = (dt: number, dirX: number, dirZ: number) => {
    const f = MOTION.feel;
    if ((l.feelT -= dt) <= 0 && l.speed > f.slow) {
      l.feelT = f.every;
      l.blocked = world.hits(
        l.pos.x,
        l.pos.y + f.height,
        l.pos.z,
        dirX,
        dirZ,
        f.reach + l.speed * l.speedMul * f.perSpeed,
      );
    } else if (l.speed <= f.slow) {
      l.blocked = false;
    }
  };

  /** 走一步：被挡住就只吃推力、往一边转；走进不能走的地方就沿能走的那个轴滑；卡久了告诉决策层。 */
  const advance = (dt: number, lunging: boolean) => {
    const dirX = Math.sin(l.yaw),
      dirZ = Math.cos(l.yaw);
    separate(dt, lunging);
    let x = l.pos.x + (dirX * l.speed * l.speedMul + l.push.x) * dt,
      z = l.pos.z + (dirZ * l.speed * l.speedMul + l.push.z) * dt;
    feel(dt, dirX, dirZ);
    const blocked = l.blocked && (!lunging || l.esT < MOTION.lungeStop);
    if (blocked || !world.isWalkable(x, z)) {
      if (l.blocked) {
        x = l.pos.x + l.push.x * dt;
        z = l.pos.z + l.push.z * dt;
        // 往哪边转由这台扑击机自己的相位定（一半往左一半往右）
        l.yawRate += (l.phase > Math.PI ? 1 : -1) * MOTION.blockedTurn * dt;
      } else if (world.isWalkable(x, l.pos.z)) z = l.pos.z;
      else if (world.isWalkable(l.pos.x, z)) x = l.pos.x;
      else {
        x = l.pos.x;
        z = l.pos.z;
      }
      l.speed *= MOTION.blockedKeep;
      if ((l.stuckT += dt) > MOTION.stuck) {
        l.stuckT = 0;
        world.stuck();
      }
    }
    l.pos.x = x;
    l.pos.z = z;
    l.pos.y +=
      (world.groundHeight(x, z, l.pos.y + 0.6) - l.pos.y) * follow(MOTION.groundFollow, dt);
  };

  /** 炮塔转向要瞄的地方（没有就来回扫），头转向要看的地方（没有就轻轻晃）。 */
  const aim = (dt: number, intent: LurcherIntent) => {
    const c = Math.cos(l.yaw),
      s = Math.sin(l.yaw),
      bodyY = l.pos.y + LURCHER_DIMS.stand + l.sY.x - l.crouch,
      // 世界里的水平方向换到机身坐标：机身朝向是 +z
      localYaw = (dx: number, dz: number) => Math.atan2(dx * c - dz * s, dx * s + dz * c);
    let turretYaw: number,
      turretPitch = 0,
      headYaw: number,
      headPitch = 0.05;
    if (intent.aimAt) {
      const dx = intent.aimAt.x - l.pos.x,
        dz = intent.aimAt.z - l.pos.z,
        dy = intent.aimAt.y + MOTION.aimHeight - (bodyY + MOTION.turretHeight);
      turretYaw = localYaw(dx, dz);
      turretPitch = clamp(Math.atan2(-dy, Math.hypot(dx, dz)), ...MOTION.turretPitch);
    } else {
      l.scan += dt * MOTION.scanRate;
      turretYaw = Math.sin(l.scan * 0.9 + l.phase) * MOTION.scanReach;
    }
    if (intent.lookAt) {
      const dx = intent.lookAt.x - l.pos.x,
        dz = intent.lookAt.z - l.pos.z,
        dy = intent.lookAt.y + MOTION.lookHeight - (bodyY + MOTION.headHeight);
      headYaw = clamp(localYaw(dx, dz), -MOTION.headYaw, MOTION.headYaw);
      headPitch = clamp(Math.atan2(-dy, Math.hypot(dx, dz)), ...MOTION.headPitch);
    } else {
      headYaw = Math.sin(world.time() * 0.7 + l.phase) * 0.5 + clamp(l.yawRate * 0.25, -0.6, 0.6);
    }
    const turn = clamp(MOTION.turretRate * dt, 0, 1);
    l.tyaw += clamp(angleDelta(turretYaw, l.tyaw), -turn, turn);
    l.tpitch += (turretPitch - l.tpitch) * follow(MOTION.turretPitchFollow, dt);
    const head = follow(MOTION.headFollow, dt);
    l.hyaw += (headYaw - l.hyaw) * head;
    l.hpitch += (headPitch - l.hpitch) * head;
  };

  return {
    /** 按决策走一帧：转向、加减速、推开、走、贴地、蹲。之后推进步态，再调 aim（在姿势更新之前，和原来一样用上一帧的机身弹簧）。 */
    update(dt: number, intent: LurcherIntent) {
      steer(dt, intent.lunging);
      advance(dt, intent.lunging);
      l.crouch += (intent.crouch - l.crouch) * follow(MOTION.crouchFollow, dt);
    },
    aim,
  };
};
