/**
 * According to LevelBuildingDef, build a building that can be walked into: the four exterior walls are cut into solid blocks according to the door and window openings (each block has two layers of skin and a collision body).
 * Floor slabs (leave stair openings when there are multiple floors), stairs, and roofs. The materials are the same as those of the warehouse shed: the lower section of the outer skin is concrete, the upper section is profiled steel plate, and the inner skin is made of indoor materials.
 */

import type { Stage } from './stage';
import type { BuildingOpening, LevelBuildingDef } from './levels/types';

/** Floor height of a multi-story building: exactly the height of a metal staircase (stairs_metal in props raised by 2.6 m). */
export const STOREY_HEIGHT = 2.6;
const WALL = 0.25;
/** The thickness of the outer skin; the inner skin makes up the rest. */
const SKIN = 0.12;
/** The height of the concrete in the lower section of the exterior wall is the same as the storage shed in Berth 4. */
const BAND = 1.2;
const SLAB = 0.15;
const ROOF = 0.2;
/** The stairwell is wider on all sides than the staircase (3 m long and 1 m wide) to avoid bumping heads. */
const STAIR_HOLE = { halfX: 1.6, halfZ: 0.6 } as const;

export type InteriorBox = { min: [number, number, number]; max: [number, number, number] };

type Rect = { x0: number; z0: number; x1: number; z1: number };

/** The wall coordinates (u along the wall, depth from the outer surface inward) are converted into the xz range of world coordinates. */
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

/** [0, height] The solid interval remaining after removing the openings. */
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
  // The north and south walls occupy the entire width, the east and west walls are sandwiched between them, and the corners do not overlap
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

/** A section of railing: top pole, middle pole and two uprights, plus a whole collision body to block people (bullets can pass through). */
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

/** Floor slab: The whole piece minus the stairwell, leaving up to four pieces, each with a collision body. */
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
  // The ground on the first floor should be slightly higher than the outdoor ground to avoid overlapping and flickering with the ground (lower than the height that the stairs can climb)
  kit.slab(kit.MI('floor_epoxy'), inside.x0, -0.05, inside.z0, inside.x1, 0.03, inside.z1);
  // The stairs are in two side-by-side passages on the south wall: the even-numbered floors go up to the east, and the odd-numbered floors go up to the west. The stairwell of the upper floor is facing the next flight of stairs.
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
    // Fence at the stairway: Open at the upper end; block the far end and the long side toward the house to prevent falling into the stairwell from upstairs.
    // The first passage is close to the south wall, and the long side is blocked by the wall; the second passage is blocked on both long sides.
    const farX = up === 0 ? hole.x0 : hole.x1;
    buildRail(kit, farX, hole.z0, farX, hole.z1, top);
    buildRail(kit, hole.x0, hole.z1, hole.x1, hole.z1, top);
    if (s % 2 === 1) buildRail(kit, hole.x0, hole.z0, hole.x1, hole.z0, top);
  }
  // Roof: profiled steel plate on the outside, interior material on the bottom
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
