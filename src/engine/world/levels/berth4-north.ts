/**
 * Berth 4 北侧的集装箱堆场（x −38..24，z 28..90），从堆场北面围栏上的北门（x −7..−3，levels/berth4-yard.ts）进入，正对第一组箱排的横向通道。
 * 四组背靠背的 40 英尺箱排，组间是 9 m 的通道；每组缺一个位置，横向通道因此错开、形成迷宫。
 * 最南一排只码一层，南侧有楼梯上去，缺口用走道连起来，成了一条箱顶通道。
 */

import type {
  DistrictPiece,
  LevelDistrictDef,
  LevelSpawnDef,
  LevelZoneDef,
  Vec3Tuple,
} from './types';

const LEN_40 = 12.19;
const WIDTH = 2.44;
/** 后排相对前排的 z 间距：箱宽 2.44 再留 6 cm 缝，免得相邻的箱子穿模。 */
const ROW_PITCH = 2.5;
/** 单层箱顶上放走道的高度。 */
const TOP_1 = 2.54;
/** 40 英尺箱长 12.19，间距 12.28 留出 9 cm 缝。 */
const SLOTS_X = [-28.5, -16.22, -3.94, 8.34] as const;
const EAST_20_X = 17.5;
/** 每组前一排的 z；后一排紧贴在它北边。 */
const PAIRS_Z = [36, 50, 64, 78] as const;
/** 每组缺的那个位置（SLOTS_X 的下标），横向通道错开。 */
const GAP_SLOT = [2, 1, 3, 0] as const;
const COLORS = ['green', 'grey', 'orange', 'white', 'blue', 'teal', 'red', 'yellow'] as const;

const color = (i: number): string => COLORS[i % COLORS.length] ?? 'grey';

const tallStack = (pair: number, slot: number): DistrictPiece => {
  const tiers = 2 + ((pair * 7 + slot * 3) % 3);
  const items: Array<readonly [40, string]> = [];
  for (let t = 0; t < tiers; t += 1) items.push([40, color(pair * 5 + slot * 3 + t)]);
  return {
    kind: 'stack',
    at: [SLOTS_X[slot] ?? 0, (PAIRS_Z[pair] ?? 0) + ROW_PITCH],
    items,
    jitter: 0.3,
  };
};

const pieces: DistrictPiece[] = [];

// 外围：西、北、东三面（南面是堆场的北围栏，levels/berth4-yard.ts）
pieces.push(
  { kind: 'fence', from: [-38, 28], to: [-38, 90], seed: 600 },
  // 北围栏在 x −16..−8 留口，通往作业区（berth4-works.ts）
  { kind: 'fence', from: [-38, 90], to: [-16, 90], seed: 650 },
  { kind: 'fence', from: [-8, 90], to: [24, 90], seed: 670 },
  { kind: 'fence', from: [24, 90], to: [24, 28], seed: 700 },
);

PAIRS_Z.forEach((z, pair) => {
  SLOTS_X.forEach((x, slot) => {
    if (slot === GAP_SLOT[pair]) return;
    // 第一组的前排只码一层，当作箱顶通道
    const front: Array<readonly [40, string]> =
      pair === 0
        ? [[40, color(slot + 2)]]
        : [
            [40, color(pair + slot)],
            [40, color(pair + slot + 3)],
          ];
    pieces.push({ kind: 'stack', at: [x, z], items: front, jitter: pair === 0 ? 0 : 0.3 });
    pieces.push(tallStack(pair, slot));
  });
  pieces.push({
    kind: 'stack',
    at: [EAST_20_X, z],
    items: [
      [20, color(pair + 4)],
      [20, color(pair + 6)],
    ],
  });
});

// 通道中线：黄色虚线（每组箱排北边那条通道）
for (const z of PAIRS_Z.slice(0, 3)) {
  const mid = z + ROW_PITCH + WIDTH / 2 + 4.5;
  pieces.push({
    kind: 'line',
    from: [-36, mid],
    to: [22, mid],
    width: 0.12,
    color: 'yellow',
    dash: 2,
  });
}

// 箱顶通道：楼梯在第一排南侧的空地上，朝北爬上箱顶；第一组的缺口用四段走道接起来
pieces.push({
  kind: 'stairs',
  at: [SLOTS_X[0], PAIRS_Z[0] - WIDTH / 2 - 1.5],
  yaw: -Math.PI / 2,
  seed: 601,
});
{
  const gapX = SLOTS_X[GAP_SLOT[0]] ?? 0;
  for (let i = 0; i < 4; i += 1) {
    pieces.push({
      kind: 'catwalk',
      at: [gapX - LEN_40 / 2 + 1.55 + i * 3, PAIRS_Z[0]],
      y: TOP_1,
      seed: 610 + i,
    });
  }
}

// 灯杆放在东西两侧的边通道里
for (const [x, z] of [
  [-36.5, 44],
  [22.5, 44],
  [-36.5, 72],
  [22.5, 72],
] as const) {
  pieces.push({
    kind: 'place',
    name: 'light_mast',
    at: [x, z],
    opts: { seed: 620 + Math.round(z) },
  });
}

// 通道里的掩体
const loose: Array<readonly [string, number, number, number]> = [
  ['jersey_barrier', -22, 43.5, 0.05],
  ['pallet_stack', 4, 44.6, 0.2],
  ['tire_stack', 14, 42.8, 0],
  ['barrel', -31, 57.2, 0],
  ['crate_stack', -9, 58.8, 0.1],
  ['jersey_barrier', 12, 57.6, -0.04],
  ['cable_reel', -25, 71.4, 0.3],
  ['pallet_stack', -2, 72.8, -0.1],
  ['ibc_tote', 19.6, 70.8, 0],
  ['jersey_barrier', -12, 86.2, 0.08],
  ['tarp_cargo', 6, 86.6, 0.02],
];
loose.forEach(([name, x, z, yaw], i) => {
  pieces.push({ kind: 'place', name, at: [x, z], yaw, opts: { seed: 640 + i } });
});

export const BERTH4_NORTH_STACKS: LevelDistrictDef = { id: 'north_stacks', pieces };

export const BERTH4_NORTH_ZONE: LevelZoneDef = { name: 'stacks', min: [-38, 30], max: [24, 90] };

/** 敌人出生点：地面的在各条通道里，空中的在箱排上方。 */
export const BERTH4_NORTH_SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'stacks', pos: [-30, 0, 44] },
  { type: 'ground', zone: 'stacks', pos: [12, 0, 45] },
  { type: 'ground', zone: 'stacks', pos: [-22, 0, 58] },
  { type: 'ground', zone: 'stacks', pos: [18, 0, 58] },
  { type: 'ground', zone: 'stacks', pos: [-6, 0, 72] },
  { type: 'ground', zone: 'stacks', pos: [-28, 0, 86] },
  { type: 'ground', zone: 'stacks', pos: [8, 0, 86] },
  { type: 'air', zone: 'stacks', pos: [-18, 9, 46] },
  { type: 'air', zone: 'stacks', pos: [6, 9, 60] },
  { type: 'air', zone: 'stacks', pos: [-10, 10, 80] },
];

/** 掩体点：每组箱排朝南、朝北两面靠通道的位置。 */
export const BERTH4_NORTH_COVER: readonly Vec3Tuple[] = PAIRS_Z.flatMap((z, pair) =>
  SLOTS_X.filter((_, slot) => slot !== GAP_SLOT[pair]).flatMap((x): Vec3Tuple[] => [
    [x - 3, 0, z - WIDTH / 2 - 0.7],
    [x + 3, 0, z + ROW_PITCH + WIDTH / 2 + 0.7],
  ]),
);
