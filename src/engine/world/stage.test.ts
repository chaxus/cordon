import { describe, expect, it } from 'vitest';
import { Group } from '../three/binds';
import type { GameContext } from '../context';
import { createStage } from './stage';

type Box = { min: number[]; max: number[]; opts: { surface?: string; playerOnly?: boolean } };

/** 假的上下文：道具都是一个 4 × 2 × 1 的盒子（长边沿 x），物理只记下登记的盒子。 */
const fake = () => {
  const boxes: Box[] = [];
  const toArr = (v: number[] | { x: number; y: number; z: number }) =>
    Array.isArray(v) ? v : [v.x, v.y, v.z];
  const ctx = {
    mats: { get: () => ({}), label: () => ({}), decal: () => ({}), emissive: () => ({}) },
    physics: {
      addBox: (min: never, max: never, opts: Box['opts']) =>
        boxes.push({ min: toArr(min), max: toArr(max), opts }),
    },
    props: {
      build: () => {
        const g = new Group();
        g.userData['colliders'] = [{ min: [-2, 0, -0.5], max: [2, 2, 0.5], surface: 'metal' }];
        g.userData['size'] = [4, 2, 1];
        return g;
      },
    },
  } as unknown as GameContext;
  return { stage: createStage(ctx), boxes };
};

/** 点 (x, z) 是否落在某个登记的盒子里。 */
const covered = (boxes: Box[], x: number, z: number) =>
  boxes.some((b) => x >= b.min[0]! && x <= b.max[0]! && z >= b.min[2]! && z <= b.max[2]!);

describe('stage.place colliders', () => {
  it('axis-aligned placement registers the box rotated into the world', () => {
    const { stage, boxes } = fake();
    stage.place('crate', 10, 5, Math.PI / 2);
    expect(boxes).toHaveLength(1);
    const [b] = boxes;
    expect(b!.min[0]).toBeCloseTo(9.5);
    expect(b!.max[0]).toBeCloseTo(10.5);
    expect(b!.min[2]).toBeCloseTo(3);
    expect(b!.max[2]).toBeCloseTo(7);
  });

  it('a diagonal placement covers the rotated footprint without spilling far outside it', () => {
    const { stage, boxes } = fake();
    const yaw = Math.PI / 4;
    stage.place('crate', 0, 0, yaw);
    expect(boxes.length).toBeGreaterThan(1);
    // 盒子中线上的点都被挡住
    for (let t = -1.7; t <= 1.7; t += 0.1) {
      expect(covered(boxes, t * Math.cos(yaw), -t * Math.sin(yaw))).toBe(true);
    }
    // 离盒子 0.4 m 以外的点不被挡
    for (let t = -1.5; t <= 1.5; t += 0.5) {
      const nx = Math.sin(yaw),
        nz = Math.cos(yaw);
      expect(covered(boxes, t * Math.cos(yaw) + nx * 0.9, -t * Math.sin(yaw) + nz * 0.9)).toBe(
        false,
      );
    }
  });

  it('boxes entirely below knee height are not registered (walk over them)', () => {
    const { stage, boxes } = fake();
    const ctxBuild = stage.ctx.props as unknown as { build: () => Group };
    ctxBuild.build = () => {
      const g = new Group();
      g.userData['colliders'] = [{ min: [-0.6, 0, -0.4], max: [0.6, 0.15, 0.4] }];
      return g;
    };
    stage.place('pallet', 0, 0);
    expect(boxes).toHaveLength(0);
  });
});

describe('stage.fenceRun', () => {
  it('blocks the whole run and adds a tall player-only wall', () => {
    const { stage, boxes } = fake();
    stage.fenceRun(0, 0, 12, 0, 1);
    const solid = boxes.filter((b) => !b.opts.playerOnly),
      tall = boxes.filter((b) => b.opts.playerOnly);
    expect(solid.length).toBeGreaterThan(0);
    expect(tall.length).toBeGreaterThan(0);
    for (let x = 0; x <= 12; x += 0.5) {
      expect(covered(solid, x, 0)).toBe(true);
    }
    expect(Math.max(...tall.map((b) => b.max[1]!))).toBeGreaterThan(4);
  });
});
