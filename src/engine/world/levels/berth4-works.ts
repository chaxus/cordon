/**
 * Berth 4 北端的作业区（x −38..24，z 90..140），从集装箱堆场北围栏的口子（x −16..−8）进来。
 * 一座能进去的仓库（36 × 22 m，高 8 m：南面两扇卷帘门、北面一扇、东侧小门、西侧高窗；
 * 里面三排货架、托盘、叉车，北墙边有楼梯上夹层走道），东北角一座四层控制楼（楼上每层北、东、西三面带窗，顶层能俯瞰全场）。
 */

import type {
  BuildingOpening,
  DistrictPiece,
  LevelDistrictDef,
  LevelSpawnDef,
  LevelZoneDef,
  Vec3Tuple,
} from './types';

const HALF_PI = Math.PI / 2;
const WAREHOUSE = { at: [-12, 113] as const, size: [36, 22] as const, height: 8 };
const TOWER = { at: [16, 132] as const, size: [7, 7] as const, storeys: 4 };
/** 与 world/building.ts 的 STOREY_HEIGHT 相同。 */
const STOREY = 2.6;

const pieces: DistrictPiece[] = [];
const place = (
  name: string,
  x: number,
  z: number,
  yaw = 0,
  opts: Record<string, string | number | boolean> = {},
  y = 0,
): void => {
  pieces.push({
    kind: 'place',
    name,
    at: [x, z],
    yaw,
    y,
    opts: { seed: 1100 + pieces.length, ...opts },
  });
};

// 外围：西、北、东三面（南面是堆场的北围栏，开了口）
pieces.push(
  { kind: 'fence', from: [-38, 90], to: [-38, 140], seed: 1000 },
  { kind: 'fence', from: [-38, 140], to: [24, 140], seed: 1050 },
  { kind: 'fence', from: [24, 140], to: [24, 90], seed: 1100 },
);

// 仓库
{
  const doors: BuildingOpening[] = [
    { side: 's', at: -9, width: 5, y0: 0, y1: 4.6 },
    { side: 's', at: 9, width: 5, y0: 0, y1: 4.6 },
    { side: 'n', at: 0, width: 5, y0: 0, y1: 4.6 },
    // 门至少 2.2 m 宽：导航网格把墙外扩 0.5 m，再窄猎犬就进不来
    { side: 'e', at: 4, width: 2.2, y0: 0, y1: 2.2 },
    ...[-6, 0, 6].map((at): BuildingOpening => ({ side: 'w', at, width: 3, y0: 5.2, y1: 6.4 })),
  ];
  pieces.push({
    kind: 'building',
    at: WAREHOUSE.at,
    size: WAREHOUSE.size,
    height: WAREHOUSE.height,
    openings: doors,
  });
  const [cx, cz] = WAREHOUSE.at;
  // 三排货架（东西向），中间是通道
  for (const z of [cz - 5, cz, cz + 5]) {
    for (const x of [cx - 13, cx - 10.2, cx - 7.4, cx + 2.6, cx + 5.4])
      place('shelf_rack', x, z, 0);
  }
  place('forklift', cx + 10, cz - 2, 0.3, { forksUp: 0.5 });
  place('pallet_stack', cx + 13, cz - 7, 0.1);
  place('pallet_stack', cx + 14.4, cz - 7.2, -0.05);
  place('crate_stack', cx + 13.5, cz + 2, 0);
  place('ibc_tote', cx - 15.5, cz - 8, 0);
  place('ibc_tote', cx - 15.5, cz - 6.6, 0.05);
  place('cardboard_boxes', cx - 2.5, cz - 8.5, 0.2);
  // 南面两扇卷帘门前的装卸区：黄色框线
  for (const dx of [-9, 9]) {
    const doorZ = cz - WAREHOUSE.size[1] / 2;
    pieces.push(
      {
        kind: 'line',
        from: [cx + dx - 3, doorZ - 6],
        to: [cx + dx - 3, doorZ - 0.3],
        width: 0.15,
        color: 'yellow',
      },
      {
        kind: 'line',
        from: [cx + dx + 3, doorZ - 6],
        to: [cx + dx + 3, doorZ - 0.3],
        width: 0.15,
        color: 'yellow',
      },
      {
        kind: 'line',
        from: [cx + dx - 3, doorZ - 6],
        to: [cx + dx + 3, doorZ - 6],
        width: 0.15,
        color: 'yellow',
      },
    );
  }
  // 顶灯三盏，挂在屋架下
  for (const dx of [-11, 0, 11]) {
    pieces.push({
      kind: 'light',
      at: [cx + dx, cz],
      y: WAREHOUSE.height - 1,
      intensity: 40,
      distance: 16,
    });
  }
  // 夹层：西头楼梯上去，沿北墙的走道，东头楼梯下来
  const deckZ = cz + WAREHOUSE.size[1] / 2 - 1.2;
  pieces.push({ kind: 'stairs', at: [cx - 15.5, deckZ], yaw: 0, seed: 1201 });
  for (let i = 0; i < 6; i += 1) {
    pieces.push({ kind: 'catwalk', at: [cx - 12.5 + i * 3, deckZ], y: 2.54, seed: 1210 + i });
  }
  // 走道外沿的立柱（走道零件本身没有腿），避开北门（x cx−2.5..cx+2.5）
  for (const x of [cx - 14, cx - 11, cx - 8, cx - 5, cx + 4]) {
    pieces.push({ kind: 'post', at: [x, deckZ - 0.55], height: 2.5 });
  }
  // 走道东头再下来一段楼梯，夹层是一圈，不会走到头掉下去
  pieces.push({ kind: 'stairs', at: [cx + 5.5, deckZ], yaw: Math.PI, seed: 1220 });
}

// 控制楼：首层西侧一扇门，楼上每层四面一圈窗
{
  const windows: BuildingOpening[] = [];
  for (let s = 1; s < TOWER.storeys; s += 1) {
    // 南墙边是楼梯，窗开在另外三面，免得从楼梯上翻出去
    for (const side of ['n', 'e', 'w'] as const) {
      windows.push({ side, at: 0, width: 5, y0: s * STOREY + 1.0, y1: s * STOREY + 2.1 });
    }
  }
  pieces.push({
    kind: 'building',
    at: TOWER.at,
    size: TOWER.size,
    storeys: TOWER.storeys,
    openings: [{ side: 'w', at: 1.2, width: 2.2, y0: 0, y1: 2.2 }, ...windows],
  });
}

// 控制楼每层一盏灯，挂在房间中间偏北（南边是楼梯）
for (let s = 0; s < TOWER.storeys; s += 1) {
  pieces.push({
    kind: 'light',
    at: [TOWER.at[0], TOWER.at[1] + 1.2],
    y: s * STOREY + 2.2,
    intensity: 14,
    distance: 7,
  });
}

// 场院
for (const [x, z] of [
  [-36.5, 98],
  [22.5, 98],
  [-36.5, 132],
  [6, 136],
] as const) {
  place('light_mast', x, z);
}
place('generator', 18, 116, HALF_PI);
place('cable_reel', 15, 112, 0.4);
place('jersey_barrier', -12, 96.5, 0.04);
place('jersey_barrier', -30, 97.5, -0.06);
place('pallet_stack', 10, 98, 0.2);
place('tire_stack', -32, 104, 0);
place('dumpster', -34, 120, HALF_PI);
place('sign_post', -10, 93, HALF_PI, { sign: 'no_entry' });
pieces.push(
  {
    kind: 'stack',
    at: [-26, 134],
    items: [
      [40, 'grey'],
      [40, 'blue'],
    ],
    jitter: 0.3,
  },
  { kind: 'stack', at: [2, 134], items: [[20, 'red']], jitter: 0.3 },
);

export const BERTH4_NORTH_WORKS: LevelDistrictDef = { id: 'north_works', pieces };

export const BERTH4_WORKS_ZONE: LevelZoneDef = { name: 'works', min: [-38, 90], max: [24, 140] };

export const BERTH4_WORKS_SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'works', pos: [-24, 0, 97] },
  { type: 'ground', zone: 'works', pos: [14, 0, 100] },
  { type: 'ground', zone: 'works', pos: [-12, 0, 115.5] },
  { type: 'ground', zone: 'works', pos: [-34, 0, 128] },
  { type: 'ground', zone: 'works', pos: [6, 0, 129] },
  { type: 'air', zone: 'works', pos: [-12, 12, 98] },
  { type: 'air', zone: 'works', pos: [10, 14, 120] },
];

export const BERTH4_WORKS_COVER: readonly Vec3Tuple[] = [
  [-12, 0, 97.3],
  [-30, 0, 98.3],
  [10, 0, 99.2],
  [-21, 0, 101],
  [-3, 0, 101],
  [-25, 0, 110.5],
  [-9, 0, 110.5],
  [-25, 0, 115.5],
  [-9, 0, 115.5],
  [-1, 0, 108],
  [12, 0, 128],
  [-26, 0, 131.5],
];
