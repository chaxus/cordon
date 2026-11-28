/**
 * Berth 4 库棚的共用部分：外形和尺寸、墙面坐标、按开口切墙、H 型钢、南北对称、材质颜色。
 * 库棚本身在 world/berth4-shed.ts（墙、钢架、屋面、门），里面的东西在 world/berth4-shed-interior.ts。
 * 
 */
import type { BufferGeometry } from '../three/binds';
import { box, pose, type PropBuilder, type RGB } from '../props/kit';
import type { Wave } from '../props/structures/containers';

/** 库棚的外形（关卡把它当第一个室内范围：室内探针、室内灰尘只认它）。 */
export const SHED = {
  x0: -16,
  x1: 12,
  z0: -28,
  z1: -11,
  eave: 7,
  ridge: 9.5,
  ridgeZ: -19.5,
  floor: 0.03,
} as const;

export const {
  x0: X0,
  x1: X1,
  z0: Z0,
  z1: Z1,
  eave: EAVE,
  ridge: RIDGE,
  ridgeZ: ZR,
  floor: FLOOR,
} = SHED;
export const HALF = (Z1 - Z0) / 2;
export const RISE = RIDGE - EAVE;
export const PITCH = Math.atan2(RISE, HALF);
export const SLOPE = Math.hypot(HALF, RISE);
export const XC = (X0 + X1) / 2;
export const WHITE: RGB = [1, 1, 1];
/** 门式钢架的位置（5.6 m 一开间）。 */
export const FRAMES = [-16, -10.4, -4.8, 0.8, 6.4, 12];
/** 混凝土挡墙高、采光带上下沿。 */
export const UPSTAND = 1.2;
export const GLAZE: [number, number] = [5.3, 6.2];
/** 墙板：常见的 32 / 1000 压型板（一米三波、波高 32 mm）；屋面板 35 / 1000（一米三波、波高 35 mm，波峰更窄）。 */
export const WALL_WAVE: Wave = { pitch: 1 / 3, depth: 0.032, outer: 0.06, inner: 0.17 };
export const ROOF_WAVE: Wave = { pitch: 1 / 3, depth: 0.035, outer: 0.045, inner: 0.2 };
/** 檩条：沿北坡从檐口量的位置（南坡对称），截面高 0.2；檩条底面在屋面外表面下 PURLIN_UNDER。 */
export const PURLINS = [0.35, 1.8, 3.25, 4.7, 6.15, 7.6];
export const PURLIN_UNDER = 0.24;
export const DOOR_N = { x0: -6, x1: -1, h: 5 };
export const DOOR_E = { z0: -22, z1: -17, h: 4.5 };
export const TORN = { z0: -15.55, z1: -13.35, y0: 3.3, y1: 5.4 };

/** 屋面在 z 处的高度。 */
export const roofY = (z: number): number => EAVE + RISE * (1 - Math.abs(z - ZR) / HALF);

export type Side = 'n' | 's' | 'e' | 'w';
export type Hole = { u0: number; u1: number; y0: number; y1: number };

/**
 * 四面墙的局部坐标：u 沿墙、y 向上、w 朝外（外表面在 w = 0）。yaw 和 at 把局部几何摆到墙上。
 * 北墙 u = x，南墙 u = −x，东墙 u = −z，西墙 u = z。
 */
export const WALLS: Record<
  Side,
  { yaw: number; at: [number, number, number]; u: [number, number] }
> = {
  n: { yaw: 0, at: [0, 0, Z1], u: [X0, X1] },
  s: { yaw: Math.PI, at: [0, 0, Z0], u: [-X1, -X0] },
  e: { yaw: Math.PI / 2, at: [X1, 0, 0], u: [-Z1, -Z0] },
  w: { yaw: -Math.PI / 2, at: [X0, 0, 0], u: [Z0, Z1] },
};
export const onWall = (side: Side, geo: BufferGeometry) =>
  pose(geo, { r: [0, WALLS[side].yaw, 0], p: WALLS[side].at });
/** 墙上一点 (u, w) 换到世界的 (x, z)。 */
export const wallXZ = (side: Side, u: number, w: number): [number, number] => {
  switch (side) {
    case 'n':
      return [u, Z1 + w];
    case 's':
      return [-u, Z0 - w];
    case 'e':
      return [X1 + w, -u];
    case 'w':
      return [X0 - w, u];
  }
};

/** [lo, hi] 减去 holes 在 y 上挡住的段，剩下的段。 */
export const spans = (lo: number, hi: number, cuts: [number, number][]): [number, number][] => {
  const out: [number, number][] = [];
  let at = lo;
  for (const [a, b] of [...cuts].sort((p, q) => p[0] - q[0])) {
    if (a > at + 0.01) out.push([at, Math.min(a, hi)]);
    at = Math.max(at, b);
  }
  if (hi > at + 0.01) out.push([at, hi]);
  return out;
};

/** 墙面按开口切成竖条：每条里没被开口挡住的高度段。 */
export const pieces = (u0: number, u1: number, h: number, holes: Hole[]) => {
  const cuts = [...new Set([u0, u1, ...holes.flatMap((o) => [o.u0, o.u1])])]
    .filter((u) => u >= u0 && u <= u1)
    .sort((a, b) => a - b);
  const out: { a: number; b: number; y: [number, number][] }[] = [];
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const a = cuts[i]!,
      b = cuts[i + 1]!,
      mid = (a + b) / 2;
    out.push({
      a,
      b,
      y: spans(
        0,
        h,
        holes.filter((o) => o.u0 < mid && o.u1 > mid).map((o): [number, number] => [o.y0, o.y1]),
      ),
    });
  }
  return out;
};

export const CLAD: RGB = [0.8, 0.84, 0.88];
export const LINER: RGB = [0.9, 0.9, 0.87];
export const OUT_WEAR = {
  ground: 0.25,
  groundH: 1.6,
  streaks: 0.5,
  blotch: 0.35,
  blotchColor: [0.5, 0.42, 0.34] as RGB,
};
export const IN_WEAR = { ground: 0.2, groundH: 1.4, streaks: 0.15, blotch: 0.15 };
export const STEEL = {
  ground: 0.1,
  streaks: 0.3,
  blotch: 0.3,
  blotchColor: [0.45, 0.3, 0.2] as RGB,
};

/** 南半边是北半边绕屋脊中线（x = XC、z = ZR 的竖线）转半圈：开间、檩条、屋面都对称。 */
export const mirror = (geo: BufferGeometry) =>
  pose(pose(geo.clone(), { p: [-XC, 0, -ZR] }), { p: [XC, 0, ZR], r: [0, Math.PI, 0] });
export const both = (b: PropBuilder, mat: string, geo: BufferGeometry, tint: RGB, wear: object) => {
  b.add(mat, mirror(geo), tint, wear);
  b.add(mat, geo, tint, wear);
};

/** H 型钢（局部 x 沿杆长、y 是截面高、z 是翼缘宽），按 at 摆。 */
export const hSection = (
  len: number,
  depth: number,
  width: number,
  at: Parameters<typeof pose>[1],
) => {
  const tf = Math.min(0.018, depth * 0.06),
    parts = [
      ...[-1, 1].map((s) =>
        box(len, tf, width, Infinity).translate(0, s * (depth / 2 - tf / 2), 0),
      ),
      box(len, depth - 2 * tf, 0.011, Infinity),
    ];
  return parts.map((g) => pose(g, at));
};
