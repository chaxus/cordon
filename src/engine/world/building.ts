/**
 * 按 LevelBuildingDef 搭一栋能走进去的建筑：四面外墙按门窗开口切成实心块（每块两层皮、带碰撞体），
 * 楼板（多层时留楼梯口）、楼梯、屋顶。材质同库棚：外皮下段混凝土、上段压型钢板，内皮用室内材质。
 */

import type { Stage } from './stage';
import type { BuildingOpening, LevelBuildingDef } from './levels/types';

/** 多层建筑的层高：正好一段金属楼梯的高度（props 的 stairs_metal 升高 2.6 m）。 */
export const STOREY_HEIGHT = 2.6;
const WALL = 0.25;
/** 外皮的厚度；内皮占剩下的部分。 */
const SKIN = 0.12;
/** 外墙下段混凝土的高度，同 Berth 4 的库棚。 */
const BAND = 1.2;
const SLAB = 0.15;
const ROOF = 0.2;
/** 楼梯口比楼梯（长 3 m、宽 1 m）四周各放宽一点，免得碰头。 */
const STAIR_HOLE = { halfX: 1.6, halfZ: 0.6 } as const;

export type InteriorBox = { min: [number, number, number]; max: [number, number, number] };

type Rect = { x0: number; z0: number; x1: number; z1: number };

/** 墙面坐标（u 沿墙、depth 从外表面往里）换成世界坐标的 xz 范围。 */
const wallRect = (
  b: LevelBuildingDef,
  side: BuildingOpening['side'],
  u0: number,
  u1: number,
  d0: number,
  d1: number,
): Rect => {
  const [cx, cz] = b.at,
    [sx, sz] = b.size;
  switch (side) {
    case 'n':
      return { x0: cx + u0, x1: cx + u1, z0: cz + sz / 2 - d1, z1: cz + sz / 2 - d0 };
    case 's':
      return { x0: cx + u0, x1: cx + u1, z0: cz - sz / 2 + d0, z1: cz - sz / 2 + d1 };
    case 'e':
      return { x0: cx + sx / 2 - d1, x1: cx + sx / 2 - d0, z0: cz + u0, z1: cz + u1 };
    case 'w':
      return { x0: cx - sx / 2 + d0, x1: cx - sx / 2 + d1, z0: cz + u0, z1: cz + u1 };
  }
};

/** [0, height] 去掉开口后剩下的实心区间。 */
const solidSpans = (
  height: number,
  gaps: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> => {
  const sorted = [...gaps].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  let y = 0;
  for (const [g0, g1] of sorted) {
    if (g0 > y + 0.01) out.push([y, g0]);
    y = Math.max(y, g1);
  }
  if (height > y + 0.01) out.push([y, height]);
  return out;
};

const buildWall = (
  kit: Stage,
  b: LevelBuildingDef,
  side: BuildingOpening['side'],
  height: number,
): void => {
  // 南北墙占满整个宽度，东西墙夹在它们之间，转角不重叠
  const half = side === 'n' || side === 's' ? b.size[0] / 2 : b.size[1] / 2 - WALL;
  const openings = b.openings.filter((o) => o.side === side);
  const cuts = new Set<number>([-half, half]);
  for (const o of openings) {
    cuts.add(Math.max(-half, Math.min(half, o.at - o.width / 2)));
    cuts.add(Math.max(-half, Math.min(half, o.at + o.width / 2)));
  }
  const us = [...cuts].sort((a, c) => a - c);
  for (let i = 0; i < us.length - 1; i += 1) {
    const u0 = us[i] ?? 0,
      u1 = us[i + 1] ?? 0;
    if (u1 - u0 < 0.01) continue;
    const mid = (u0 + u1) / 2;
    const gaps = openings
      .filter((o) => mid > o.at - o.width / 2 && mid < o.at + o.width / 2)
      .map((o) => [o.y0, o.y1] as const);
    for (const [v0, v1] of solidSpans(height, gaps)) {
      const outer = wallRect(b, side, u0, u1, 0, SKIN),
        inner = wallRect(b, side, u0, u1, SKIN, WALL),
        whole = wallRect(b, side, u0, u1, 0, WALL);
      if (v0 < BAND)
        kit.slab(kit.M('concrete'), outer.x0, v0, outer.z0, outer.x1, Math.min(v1, BAND), outer.z1);
      if (v1 > BAND)
        kit.slab(
          kit.M('corrugated_roof'),
          outer.x0,
          Math.max(v0, BAND),
          outer.z0,
          outer.x1,
          v1,
          outer.z1,
        );
      kit.slab(kit.MI('concrete_painted'), inner.x0, v0, inner.z0, inner.x1, v1, inner.z1);
      kit.col(whole.x0, v0, whole.z0, whole.x1, v1, whole.z1, 'concrete');
    }
  }
};

const RAIL_HEIGHT = 1.05;

/** 一段栏杆：顶杆、中杆和两头立柱，外加一整块挡人的碰撞体（子弹能穿过）。 */
const buildRail = (
  kit: Stage,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  floorY: number,
): void => {
  const steel = kit.M('steel_galv'),
    alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  for (const y of [RAIL_HEIGHT, RAIL_HEIGHT / 2]) {
    if (alongX) kit.slab(steel, x0, floorY + y - 0.03, z0 - 0.025, x1, floorY + y, z0 + 0.025);
    else kit.slab(steel, x0 - 0.025, floorY + y - 0.03, z0, x0 + 0.025, floorY + y, z1);
  }
  for (const [px, pz] of [
    [x0, z0],
    [x1, z1],
  ] as const) {
    kit.box(steel, 0.05, RAIL_HEIGHT, 0.05, px, floorY + RAIL_HEIGHT / 2, pz);
  }
  kit.col(
    Math.min(x0, x1) - 0.05,
    floorY,
    Math.min(z0, z1) - 0.05,
    Math.max(x0, x1) + 0.05,
    floorY + RAIL_HEIGHT,
    Math.max(z0, z1) + 0.05,
    'metal',
    { playerOnly: true },
  );
};

/** 楼板：整块减去楼梯口，剩下最多四块，每块带碰撞体。 */
const buildFloor = (kit: Stage, inside: Rect, top: number, hole: Rect | null): void => {
  const pieces: Rect[] = hole
    ? [
        { x0: inside.x0, z0: inside.z0, x1: inside.x1, z1: hole.z0 },
        { x0: inside.x0, z0: hole.z1, x1: inside.x1, z1: inside.z1 },
        { x0: inside.x0, z0: hole.z0, x1: hole.x0, z1: hole.z1 },
        { x0: hole.x1, z0: hole.z0, x1: inside.x1, z1: hole.z1 },
      ]
    : [inside];
  for (const p of pieces) {
    if (p.x1 - p.x0 < 0.05 || p.z1 - p.z0 < 0.05) continue;
    kit.slab(kit.MI('floor_epoxy'), p.x0, top - SLAB, p.z0, p.x1, top, p.z1);
    kit.col(p.x0, top - SLAB, p.z0, p.x1, top, p.z1, 'concrete');
  }
};

export const buildBuilding = (kit: Stage, b: LevelBuildingDef): InteriorBox => {
  const [cx, cz] = b.at,
    [sx, sz] = b.size,
    storeys = b.storeys ?? 1,
    height = storeys > 1 ? storeys * STOREY_HEIGHT : (b.height ?? 4),
    inside: Rect = {
      x0: cx - sx / 2 + WALL,
      z0: cz - sz / 2 + WALL,
      x1: cx + sx / 2 - WALL,
      z1: cz + sz / 2 - WALL,
    };
  for (const side of ['n', 's', 'e', 'w'] as const) buildWall(kit, b, side, height);
  // 首层地面略高于室外地面，免得和地面重叠闪烁（低于楼梯能跨上的高度）
  kit.slab(kit.MI('floor_epoxy'), inside.x0, -0.05, inside.z0, inside.x1, 0.03, inside.z1);
  // 楼梯在南墙边的两条并排通道里：偶数层朝东上、奇数层朝西上，上一层的楼梯口正对下一段楼梯
  const laneZ = [inside.z0 + 0.7, inside.z0 + 1.85] as const;
  for (let s = 0; s < storeys - 1; s += 1) {
    const z = laneZ[s % 2] ?? 0;
    const up = s % 2 === 0 ? 0 : Math.PI,
      top = (s + 1) * STOREY_HEIGHT,
      hole = {
        x0: cx - STAIR_HOLE.halfX,
        x1: cx + STAIR_HOLE.halfX,
        z0: z - STAIR_HOLE.halfZ,
        z1: z + STAIR_HOLE.halfZ,
      };
    kit.stairs(cx, z, up, s * STOREY_HEIGHT, { seed: Math.round(cx * 7 + cz * 3) + s });
    buildFloor(kit, inside, top, hole);
    // 楼梯口围栏：上楼那头敞开；远端和朝屋里的长边拦住，免得从楼上掉进楼梯口。
    // 第一条通道贴着南墙，那条长边有墙挡着；第二条通道两条长边都要拦
    const farX = up === 0 ? hole.x0 : hole.x1;
    buildRail(kit, farX, hole.z0, farX, hole.z1, top);
    buildRail(kit, hole.x0, hole.z1, hole.x1, hole.z1, top);
    if (s % 2 === 1) buildRail(kit, hole.x0, hole.z0, hole.x1, hole.z0, top);
  }
  // 屋顶：外面压型钢板，下面是室内材质
  const roof: Rect = { x0: cx - sx / 2, z0: cz - sz / 2, x1: cx + sx / 2, z1: cz + sz / 2 };
  kit.slab(kit.MI('concrete_painted'), roof.x0, height, roof.z0, roof.x1, height + 0.03, roof.z1);
  kit.slab(
    kit.M('corrugated_roof'),
    roof.x0,
    height + 0.03,
    roof.z0,
    roof.x1,
    height + ROOF,
    roof.z1,
  );
  kit.col(roof.x0, height, roof.z0, roof.x1, height + ROOF, roof.z1, 'metal');
  return { min: [inside.x0, 0, inside.z0], max: [inside.x1, height, inside.z1] };
};
