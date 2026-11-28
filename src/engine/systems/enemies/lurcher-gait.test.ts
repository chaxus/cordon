import { describe, expect, it } from 'vitest';
import {
  createGait,
  GAIT,
  type GaitFoot,
  legFoot,
  type LegDims,
  neutralFoot,
  solveLeg,
  stepGait,
  supportAttitude,
} from './lurcher-gait';

const DIMS: LegDims = {
  hipX: 0.24,
  hipY: -0.06,
  hipZ: 0.36,
  l0: 0.07,
  thighLen: 0.36,
  shinLen: 0.4,
  footX: 0.44,
  footZ: [0.42, 0.42, -0.44, -0.44],
  side: [1, -1, 1, -1],
  fore: [1, 1, -1, -1],
  footR: 0.06,
};
const UPPER = DIMS.thighLen,
  LOWER = DIMS.shinLen - DIMS.footR * 0.6;

describe('solveLeg', () => {
  it('解出来的角度代回去，脚正好落在目标上', () => {
    for (let i = 0; i < 500; i += 1) {
      const side = i % 2 ? 1 : -1,
        target = {
          x: side * (0.05 + ((i * 37) % 100) / 400),
          y: -0.3 - ((i * 53) % 100) / 300,
          z: (((i * 71) % 100) - 50) / 200,
        },
        angles = solveLeg(
          { abd: 0, hip: 0, knee: 0, reach: 0 },
          target.x,
          target.y,
          target.z,
          side,
          DIMS.l0,
          UPPER,
          LOWER,
        );
      if (angles.reach > 0.9) continue;
      const foot = legFoot(angles, side, DIMS.l0, UPPER, LOWER);
      expect(foot.x).toBeCloseTo(target.x, 6);
      expect(foot.y).toBeCloseTo(target.y, 6);
      expect(foot.z).toBeCloseTo(target.z, 6);
      // 膝盖往后弯
      expect(angles.knee).toBeLessThan(0);
    }
  });

  it('够不着的目标：腿伸到接近最直，但不会完全伸直，越远越直、不跳变', () => {
    const angles = (y: number) =>
      solveLeg({ abd: 0, hip: 0, knee: 0, reach: 0 }, 0.07, y, 0, 1, DIMS.l0, UPPER, LOWER).knee;
    const near = angles(-0.68),
      far = angles(-0.75),
      farther = angles(-1.5);
    expect(near).toBeLessThan(far);
    expect(far).toBeLessThan(farther);
    expect(farther).toBeLessThan(0);
    // 软限位：离开限位起点一点点，角度只变一点点
    expect(Math.abs(angles(-0.7) - angles(-0.701))).toBeLessThan(0.05);
  });
});

const makeFeet = (yaw = 0): GaitFoot[] =>
  [0, 1, 2, 3].map((leg) => {
    const p = neutralFoot({ x: 0, y: 0, z: 0 }, leg, DIMS, 0, 0, yaw);
    return { p, from: { ...p }, to: { ...p } };
  });
const flat = () => 0;

/** 机身以 speed 往 +z 走 seconds 秒，记下每条腿落地的时刻。 */
const walk = (speed: number, seconds: number) => {
  const gait = createGait(),
    feet = makeFeet(),
    landings: number[][] = [[], [], [], []],
    dt = 1 / 60;
  let z = 0;
  for (let t = 0; t < seconds; t += dt) {
    z += speed * dt;
    const landed = stepGait(
      gait,
      feet,
      { x: 0, y: 0, z, yaw: 0, velX: 0, velZ: speed, yawRate: 0 },
      DIMS,
      flat,
      dt,
    );
    for (let leg = 0; leg < 4; leg += 1) if (landed & (1 << leg)) landings[leg]!.push(t);
  }
  return { gait, feet, landings, z };
};

describe('stepGait', () => {
  it('对角小跑：左前和右后同时落地，另一组错开半个周期', () => {
    const { landings } = walk(2, 4);
    expect(landings[0]!.length).toBeGreaterThan(3);
    for (let i = 0; i < landings[0]!.length; i += 1) {
      expect(landings[3]![i]).toBeCloseTo(landings[0]![i]!, 5);
    }
    expect(landings[1]![0]).not.toBeCloseTo(landings[0]![0]!, 2);
  });

  it('跑得快步频高', () => {
    const slow = walk(1, 4).landings[0]!.length,
      fast = walk(4.5, 4).landings[0]!.length;
    expect(fast).toBeGreaterThan(slow);
  });

  it('脚跟得上身体：稳定跑的时候，每只脚离它的中立位置都不超过半步', () => {
    const { feet, z } = walk(4.5, 3);
    for (let leg = 0; leg < 4; leg += 1) {
      const n = neutralFoot({ x: 0, y: 0, z: 0 }, leg, DIMS, 0, z, 0);
      expect(Math.hypot(feet[leg]!.p.x - n.x, feet[leg]!.p.z - n.z)).toBeLessThan(
        GAIT.stride.max / 2,
      );
    }
  });

  it('速度突变（扑咬起跳、被定身）时，脚每帧只走一小段，不瞬移', () => {
    const gait = createGait(),
      feet = makeFeet(),
      dt = 1 / 60;
    let z = 0,
      worst = 0;
    // 2 m/s 小跑 → 突然 9.5 m/s 扑出去 0.36 s → 突然停住
    const plan = [
      [2, 1.5],
      [9.5, 0.36],
      [0, 1],
    ] as const;
    for (const [speed, seconds] of plan) {
      for (let t = 0; t < seconds; t += dt) {
        z += speed * dt;
        const before = feet.map((f) => ({ ...f.p }));
        stepGait(
          gait,
          feet,
          { x: 0, y: 0, z, yaw: 0, velX: 0, velZ: speed, yawRate: 0 },
          DIMS,
          flat,
          dt,
        );
        feet.forEach((f, i) => {
          worst = Math.max(worst, Math.hypot(f.p.x - before[i]!.x, f.p.z - before[i]!.z));
        });
      }
    }
    // 机身 9.5 m/s 时一帧走 0.16 m，摆动的脚是机身的几倍；脚瞬移会是一整步（1 m 以上）
    expect(worst).toBeLessThan(0.8);
  });

  it('站着不动、脚在中立位置：不倒腾', () => {
    const gait = createGait(),
      feet = makeFeet();
    let landed = 0;
    for (let i = 0; i < 120; i += 1) {
      landed |= stepGait(
        gait,
        feet,
        { x: 0, y: 0, z: 0, yaw: 0, velX: 0, velZ: 0, yawRate: 0 },
        DIMS,
        flat,
        1 / 60,
      );
    }
    expect(landed).toBe(0);
  });

  it('停下来时脚不在中立位置：倒腾到位以后停下', () => {
    const gait = createGait(),
      feet = makeFeet(),
      still = { x: 0, y: 0, z: 0.25, yaw: 0, velX: 0, velZ: 0, yawRate: 0 };
    let steps = 0;
    for (let i = 0; i < 600; i += 1)
      if (stepGait(gait, feet, still, DIMS, flat, 1 / 60)) steps += 1;
    expect(steps).toBeGreaterThan(0);
    for (let leg = 0; leg < 4; leg += 1) {
      const n = neutralFoot({ x: 0, y: 0, z: 0 }, leg, DIMS, 0, 0.25, 0);
      expect(Math.hypot(feet[leg]!.p.x - n.x, feet[leg]!.p.z - n.z)).toBeLessThan(0.1);
    }
    let later = 0;
    for (let i = 0; i < 120; i += 1) later |= stepGait(gait, feet, still, DIMS, flat, 1 / 60);
    expect(later).toBe(0);
  });

  it('上台阶：落地的脚踩在地面的高度上', () => {
    const gait = createGait(),
      feet = makeFeet(),
      step = (_x: number, z: number) => (z > 0.6 ? 0.2 : 0);
    let z = 0;
    for (let t = 0; t < 2; t += 1 / 60) {
      z += 2 / 60;
      stepGait(
        gait,
        feet,
        { x: 0, y: 0, z, yaw: 0, velX: 0, velZ: 2, yawRate: 0 },
        DIMS,
        step,
        1 / 60,
      );
    }
    for (const foot of feet) if (foot.p.z > 0.7) expect(foot.p.y).toBeGreaterThan(0.1);
  });
});

const att = () => ({ pitch: 0, roll: 0, height: 0 });

describe('supportAttitude', () => {
  it('平地：不俯仰不横滚', () => {
    const a = supportAttitude(att(), makeFeet(), 0, 0, 0);
    expect(a.pitch).toBeCloseTo(0);
    expect(a.roll).toBeCloseTo(0);
  });

  it('前面高抬头（俯仰为负），左边高横滚为正，朝向转了也一样', () => {
    for (const yaw of [0, 1.2, -2.5]) {
      const feet = makeFeet(yaw);
      feet[0]!.p.y = feet[1]!.p.y = 0.1;
      const up = supportAttitude(att(), feet, 0, 0, yaw);
      expect(up.pitch).toBeLessThan(0);
      expect(up.roll).toBeCloseTo(0, 5);
      const side = makeFeet(yaw);
      side[0]!.p.y = side[2]!.p.y = 0.1;
      expect(supportAttitude(att(), side, 0, 0, yaw).roll).toBeGreaterThan(0);
    }
  });
});
