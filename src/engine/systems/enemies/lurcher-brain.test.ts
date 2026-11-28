import { describe, expect, it } from 'vitest';
import { Vector3 } from '../../three/binds';
import type { LurcherState } from '../weapon/types';
import { createLurcherBrain, LURCHER, type LurcherWorld } from './lurcher-brain';
import { BREAK } from './lurcher-tactics';

const DT = 1 / 60;

/** 一台站在原点、朝 +z 的扑击机（只填决策用得到的字段）。 */
const lurcher = (over: Partial<LurcherState> = {}): LurcherState =>
  ({
    pos: new Vector3(0, 0, 0),
    yaw: 0,
    speed: 0,
    goal: new Vector3(),
    hasGoal: false,
    planT: 0,
    stuckT: 0,
    path: null,
    pathIdx: 0,
    maxSpeed: 0,
    wantYaw: 0,
    firePos: new Vector3(),
    firePlayer: new Vector3(),
    lurcherPhase: 'move',
    esT: 0,
    moveT: 0,
    bursts: 0,
    tokenWaitT: 0,
    shots: 0,
    lungeCd: 0,
    cool: 0,
    flare: 0,
    sP: { x: 0, v: 0 },
    los: true,
    noSeeT: 0,
    hurt: 0,
    breakCd: 0,
    mode: 'engage',
    lastKnown: new Vector3(),
    searchAt: new Vector3(),
    searchLeft: 2,
    scan: 0,
    waitT: 0,
    patrolLine: null,
    patrolI: 0,
    home: new Vector3(),
    patrolR: 5,
    tyaw: 0,
    alive: true,
    ...over,
  }) as unknown as LurcherState;

/** 空旷平地上的世界：玩家在 (0, 0, playerZ)；记下预警、开火、扑中和名额。 */
const world = (playerZ: number, opts: { token?: boolean; clear?: boolean } = {}) => {
  const log = {
    telegraphs: [] as { time: number; melee: boolean }[],
    shots: 0,
    bites: 0,
    released: 0,
  };
  let hp = 100;
  const player = {
    alive: true,
    pos: new Vector3(0, 0, playerZ),
    eye: new Vector3(0, 1.6, playerZ),
    yaw: Math.PI,
    damage: (n: number) => {
      hp -= n;
    },
  };
  let seed = 1;
  const w: LurcherWorld = {
    rng: () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646,
    player: () => player as never,
    findPath: (_from, to) => [to.clone()],
    randomPoint: (c, r) => new Vector3(c.x + r * 0.5, 0, c.z),
    isWalkable: () => true,
    groundHeight: () => 0,
    lineOfSight: () => opts.clear ?? true,
    coverPoints: () => [],
    others: () => [],
    requestToken: () => opts.token ?? true,
    releaseToken: () => {
      log.released += 1;
    },
    telegraph: (time, melee) => log.telegraphs.push({ time, melee }),
    bit: () => {
      log.bites += 1;
    },
    fire: () => {
      log.shots += 1;
    },
    meleeTelegraph: () => 0.36,
    flareRamp: () => 6,
  };
  return { w, log, player, hp: () => hp };
};

const run = (brain: ReturnType<typeof createLurcherBrain>, seconds: number) => {
  for (let t = 0; t < seconds; t += DT) brain.update(DT);
};

describe('lurcher brain', () => {
  it('交战时挑一个射程里的射击位走过去', () => {
    const l = lurcher(),
      { w } = world(30),
      brain = createLurcherBrain(l, w);
    brain.modeChanged();
    expect(l.lurcherPhase).toBe('move');
    expect(l.hasGoal).toBe(true);
    const range = Math.hypot(l.firePos.x, l.firePos.z - 30);
    expect(range).toBeGreaterThanOrEqual(LURCHER.rangeMin);
    expect(range).toBeLessThanOrEqual(LURCHER.rangeMax);
  });

  it('瞄准好了：亮预警，再打一轮 burst 发，发与发隔 burstGap', () => {
    const l = lurcher({ lurcherPhase: 'aim' }),
      { w, log } = world(12),
      brain = createLurcherBrain(l, w);
    brain.update(DT);
    expect(l.lurcherPhase).toBe('tele');
    expect(log.telegraphs).toEqual([{ time: LURCHER.telegraph, melee: false }]);
    run(brain, LURCHER.telegraph + LURCHER.burst * LURCHER.burstGap + 0.05);
    expect(log.shots).toBe(LURCHER.burst);
    // 打完还名额、进冷却（或换位置）
    expect(['cool', 'move']).toContain(l.lurcherPhase);
    expect(log.released).toBeGreaterThan(0);
  });

  it('预警亮了以后挨两枪也不躲：这一轮照常打完', () => {
    const l = lurcher({ lurcherPhase: 'aim' }),
      { w, log } = world(12),
      brain = createLurcherBrain(l, w);
    brain.update(DT);
    expect(l.lurcherPhase).toBe('tele');
    l.hurt = 60;
    run(brain, LURCHER.telegraph + LURCHER.burst * LURCHER.burstGap + 0.05);
    expect(log.shots).toBe(LURCHER.burst);
  });

  it('走位时挨了两枪：去挡视线的地方躲；7 s 内不再躲', () => {
    const l = lurcher({ lurcherPhase: 'move', hasGoal: true }),
      { w } = world(12, { clear: false }),
      brain = createLurcherBrain(l, w);
    l.hurt = 52;
    brain.update(DT);
    expect(l.lurcherPhase).toBe('hide');
    expect(l.breakCd).toBeCloseTo(BREAK.cooldown, 5);
    // 躲完探出来又挨两枪：冷却没过就不再躲
    l.lurcherPhase = 'move';
    l.breakCd = 3;
    l.hurt = 52;
    brain.update(DT);
    expect(l.lurcherPhase).not.toBe('hide');
  });

  it('玩家贴近：亮扑咬预警、扑出去、扑中扣血，然后缓一下', () => {
    const l = lurcher({ lurcherPhase: 'aim', cool: 5 }),
      { w, log, hp } = world(1),
      brain = createLurcherBrain(l, w);
    brain.update(DT);
    expect(l.lurcherPhase).toBe('wind');
    expect(log.telegraphs.at(-1)).toEqual({ time: 0.36, melee: true });
    run(brain, 0.4);
    expect(log.bites).toBe(1);
    expect(hp()).toBe(100 - LURCHER.lungeDamage);
    expect(['recover', 'move']).toContain(l.lurcherPhase);
    expect(l.lungeCd).toBeGreaterThan(0);
  });

  it('看得见、冷却好了却一直拿不到名额：等 2.5 s 后换位置，不开火', () => {
    const l = lurcher({ lurcherPhase: 'aim' }),
      { w, log } = world(12, { token: false }),
      brain = createLurcherBrain(l, w);
    run(brain, 2.4);
    expect(l.lurcherPhase).toBe('aim');
    run(brain, 0.2);
    expect(l.lurcherPhase).toBe('move');
    expect(log.shots).toBe(0);
  });

  it('不交战了：没打完的这一轮收起、还名额', () => {
    const l = lurcher({ lurcherPhase: 'burst', mode: 'search' }),
      { w, log } = world(12),
      brain = createLurcherBrain(l, w);
    brain.modeChanged();
    expect(l.lurcherPhase).toBe('move');
    expect(log.released).toBe(1);
  });
});
