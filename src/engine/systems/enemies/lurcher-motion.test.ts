import { describe, expect, it } from 'vitest';
import { Vector3 } from '../../three/binds';
import type { LurcherState } from '../weapon/types';
import { LURCHER } from './lurcher-brain';
import { createLurcherMotion, MOTION, type MotionWorld } from './lurcher-motion';

const DT = 1 / 60;
const intent = (over = {}) => ({ aimAt: null, lookAt: null, crouch: 0, lunging: false, ...over });
const lurcher = (over: Partial<LurcherState> = {}): LurcherState =>
  ({
    pos: new Vector3(),
    yaw: 0,
    yawRate: 0,
    wantYaw: 0,
    speed: 0,
    prevSpeed: 0,
    maxSpeed: 0,
    speedMul: 1,
    push: new Vector3(),
    feelT: 0,
    blocked: false,
    stuckT: 0,
    esT: 0,
    phase: 0,
    crouch: 0,
    sY: { x: 0, v: 0 },
    scan: 0,
    tyaw: 0,
    tpitch: 0,
    hyaw: 0,
    hpitch: 0,
    ...over,
  }) as unknown as LurcherState;
const world = (over: Partial<MotionWorld> = {}): MotionWorld => ({
  player: () => null,
  others: () => [],
  isWalkable: () => true,
  hits: () => false,
  groundHeight: () => 0,
  time: () => 0,
  stuck: () => {},
  ...over,
});

describe('lurcher motion', () => {
  it('加速到速度上限，按朝向走', () => {
    const l = lurcher({ maxSpeed: LURCHER.runSpeed }),
      m = createLurcherMotion(l, world());
    for (let i = 0; i < 120; i += 1) m.update(DT, intent());
    expect(l.speed).toBeCloseTo(LURCHER.runSpeed);
    expect(l.pos.z).toBeGreaterThan(5);
    expect(Math.abs(l.pos.x)).toBeLessThan(1e-6);
  });

  it('扑出去时同样的小角度修正转得快一倍（先截上限再翻倍）', () => {
    const turn = (lunging: boolean) => {
      const l = lurcher({ wantYaw: 0.3 }),
        m = createLurcherMotion(l, world());
      // 第一帧的角速度和想要的角速度成正比（再往后会转过头往回摆）
      m.update(DT, intent({ lunging }));
      return l.yawRate;
    };
    expect(turn(true)).toBeCloseTo(turn(false) * MOTION.lungeTurn, 6);
  });

  it('前方有东西挡着：不往前走，往一边转，卡久了告诉决策层', () => {
    let stuck = 0;
    const l = lurcher({ maxSpeed: LURCHER.runSpeed, speed: 3 }),
      m = createLurcherMotion(
        l,
        world({
          hits: () => true,
          stuck: () => {
            stuck += 1;
          },
        }),
      );
    for (let i = 0; i < 60; i += 1) m.update(DT, intent());
    expect(l.pos.z).toBeLessThan(0.3);
    expect(stuck).toBeGreaterThan(0);
  });

  it('炮塔每秒最多转 turretRate', () => {
    const l = lurcher(),
      m = createLurcherMotion(l, world());
    m.aim(0.1, intent({ aimAt: new Vector3(10, 0, 0) }));
    expect(l.tyaw).toBeCloseTo(MOTION.turretRate * 0.1);
  });
});
