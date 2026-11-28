import { describe, expect, it } from 'vitest';
import { shipEnvelope } from './cargo-ship-berth';
import { craneEnvelope } from './quay-crane';
import { CRANE_SITES } from './quay-crane-kit';
import { FLOCKS, PATH_SHAPE } from './seabirds';

/** 货轮占的几块范围（world/cargo-ship-berth.ts 的 shipEnvelope）。 */
const SHIPS = shipEnvelope();
/** 两台吊机占的几块范围（world/quay-crane.ts 的 craneEnvelope）。 */
const CRANES = [...craneEnvelope(CRANE_SITES.main.zc), ...craneEnvelope(CRANE_SITES.second.zc)];
/** 半个翼展。 */
const WING = 0.76;

/** 一群鸟可能飞到的范围：航线中心的范围加上航线的摆动和半个翼展。 */
const reach = ({ box, radius }: (typeof FLOCKS)[number]) => {
  const r = radius[1],
    pad = (k: number) => r * k + WING;
  return [
    box[0]! - pad(PATH_SHAPE.x),
    box[2]! - pad(PATH_SHAPE.y),
    box[4]! - pad(PATH_SHAPE.z),
    box[1]! + pad(PATH_SHAPE.x),
    box[3]! + pad(PATH_SHAPE.y),
    box[5]! + pad(PATH_SHAPE.z),
  ];
};
/** 两个 [x0, y0, z0, x1, y1, z1] 盒子有没有重叠。 */
const overlap = (a: number[], b: number[]) =>
  [0, 1, 2].every((i) => a[i]! < b[i + 3]! && b[i]! < a[i + 3]!);

describe('seabirds', () => {
  it('keeps every flock clear of the cargo ship and the crane', () => {
    for (const flock of FLOCKS) {
      for (const part of SHIPS)
        expect(overlap(reach(flock), part), JSON.stringify(flock.box)).toBe(false);
      for (const part of CRANES)
        expect(overlap(reach(flock), part), JSON.stringify(flock.box)).toBe(false);
    }
  });
});
