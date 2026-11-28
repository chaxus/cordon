/**
 * Berth 4 西侧的进港道路（x −100..−40，z −30..28），从堆场西门（x −38，z 2..8，levels/berth4-yard.ts）出去就是。
 * 中间是一条进港路：外侧检查站（岗亭、道闸），水泥隔离墩隔出车道，车道上停着排队的集装箱；
 * 北边是两排冷藏箱和发电机，南边是堆放场（托盘、木箱、叉车、管材）。
 */

import type {
  DistrictPiece,
  LevelDistrictDef,
  LevelSpawnDef,
  LevelZoneDef,
  Vec3Tuple,
} from './types';

const HALF_PI = Math.PI / 2;
/** 道路两侧隔离墩的 z（进港路宽约 11 m，对着老西门 z 2..8）。 */
const ROAD_Z = [-0.6, 10.6] as const;
const CHECKPOINT_X = -72;

const pieces: DistrictPiece[] = [];
const place = (
  name: string,
  x: number,
  z: number,
  yaw = 0,
  opts: Record<string, string | number | boolean> = {},
): void => {
  pieces.push({
    kind: 'place',
    name,
    at: [x, z],
    yaw,
    opts: { seed: 800 + pieces.length, ...opts },
  });
};

// 外围：北、南两面接老围栏的西端，西面是地图边，封死
pieces.push(
  { kind: 'fence', from: [-100, 28], to: [-38, 28], seed: 800 },
  { kind: 'fence', from: [-100, -30], to: [-38, -30], seed: 850 },
  { kind: 'fence', from: [-100, -30], to: [-100, 28], seed: 900 },
);

// 道路两侧的隔离墩：每 4 个一段，段间留口子，人可以横穿
for (const z of ROAD_Z) {
  for (let x = -96; x <= -46; x += 3.2) {
    if (Math.floor((x + 96) / 3.2) % 5 === 4) continue;
    if (Math.abs(x - CHECKPOINT_X) < 4) continue;
    place('jersey_barrier', x, z, 0);
  }
}

// 路面标线：中间白色虚线，两侧黄色边线，检查站前一条停车线
pieces.push(
  { kind: 'line', from: [-99, 5], to: [-41, 5], width: 0.15, color: 'white', dash: 3 },
  { kind: 'line', from: [-99, 0.3], to: [-41, 0.3], width: 0.12, color: 'yellow' },
  { kind: 'line', from: [-99, 9.7], to: [-41, 9.7], width: 0.12, color: 'yellow' },
  {
    kind: 'line',
    from: [CHECKPOINT_X + 2.5, 0.3],
    to: [CHECKPOINT_X + 2.5, 9.7],
    width: 0.4,
    color: 'white',
  },
);

// 外侧检查站：两个岗亭夹着道闸
place('guard_booth', CHECKPOINT_X, -2.6, 0);
place('guard_booth', CHECKPOINT_X, 13.4, Math.PI);
place('gate_arm', CHECKPOINT_X - 1.2, 5, HALF_PI);
place('sign_post', CHECKPOINT_X + 3, -1.8, HALF_PI, { sign: 'no_entry' });
place('sign_post', -44, 11.8, HALF_PI, { sign: 'berth4' });
for (const x of [-68, -66.5, -65]) place('traffic_cone', x, 5 + (x + 66.5) * 0.4, 0);

// 车道上排队的集装箱（像停着的挂车），错开留出通道
pieces.push(
  { kind: 'stack', at: [-88, 2.6], items: [[40, 'blue']], jitter: 0 },
  { kind: 'stack', at: [-52, 2.6], items: [[40, 'orange']], jitter: 0 },
  { kind: 'stack', at: [-82, 7.6], items: [[40, 'grey']], jitter: 0 },
  { kind: 'stack', at: [-58, 7.6], items: [[20, 'red']], jitter: 0 },
);

// 灯杆沿路
for (const [x, z] of [
  [-94, -2.4],
  [-80, 12.6],
  [-58, -2.4],
  [-46, 12.6],
] as const) {
  place('light_mast', x, z);
}

// 北边：两排冷藏箱（两层），中间是发电机和电缆盘
{
  // 20 尺箱长 6.06，冷藏机组从箱尾伸出约 0.45 m，间距 6.6 才不会插进相邻的箱子
  const xs = [-94, -87.4, -80.8, -74.2, -67.6];
  for (const [i, x] of xs.entries()) {
    for (const z of [17.5, 24.5]) {
      pieces.push({
        kind: 'stack',
        at: [x, z],
        items: [
          [20, 'white', { reefer: true }],
          [20, i % 2 ? 'white' : 'blue', { reefer: true }],
        ],
        jitter: 0.3,
      });
    }
  }
  place('generator', -90.8, 21, 0);
  place('generator', -78.5, 21, Math.PI);
  place('cable_reel', -84.6, 20.6, 0.4);
  place('floodlight_stand', -64, 21, -HALF_PI);
  place('pallet_stack', -60, 16.5, 0.1);
  place('tire_stack', -56, 23, 0);
}

// 南边：堆放场
{
  const rows: Array<readonly [string, number, number, number]> = [
    ['pallet_stack', -94, -12, 0.05],
    ['pallet_stack', -91.5, -12.2, -0.1],
    ['crate_stack', -88, -12.4, 0.02],
    ['crate_stack', -94, -18, 0],
    ['ibc_tote', -90.5, -18.2, 0],
    ['ibc_tote', -89, -18.4, 0.1],
    ['pipe_stack', -82, -14, 0],
    ['pipe_stack', -82, -19.5, 0.03],
    ['forklift', -76, -16, 0.6],
    ['tarp_cargo', -68, -13.5, 0.04],
    ['tarp_cargo', -68, -19, -0.05],
    ['dumpster', -60, -27, 0],
    ['gas_cylinders', -56, -27.2, 0],
    ['sandbags', -62, -9.5, 0],
    ['cable_reel', -50, -16, 0.3],
    ['crate_wood', -47, -12, 0.4],
    ['barrel', -48, -21, 0],
    ['barrel', -47.2, -21.6, 0],
  ];
  for (const [name, x, z, yaw] of rows)
    place(name, x, z, yaw, name === 'forklift' ? { forksUp: 0.4 } : {});
  pieces.push(
    { kind: 'stack', at: [-96, -26], items: [[20, 'green']], jitter: 0.3 },
    {
      kind: 'stack',
      at: [-72, -26],
      items: [
        [40, 'yellow'],
        [40, 'teal'],
      ],
      jitter: 0.3,
    },
  );
}

export const BERTH4_WEST_ROAD: LevelDistrictDef = { id: 'west_road', pieces };

export const BERTH4_WEST_ZONE: LevelZoneDef = { name: 'road', min: [-100, -30], max: [-40, 28] };

/** 出生点都离开局点（−32, 6）40 m 以上，开局的敌人不至于总从刚打开的西门背后进来。 */
export const BERTH4_WEST_SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'road', pos: [-90, 0, 5] },
  { type: 'ground', zone: 'road', pos: [-76, 0, 4] },
  { type: 'ground', zone: 'road', pos: [-84, 0, -22] },
  { type: 'ground', zone: 'road', pos: [-72, 0, 21] },
  { type: 'air', zone: 'road', pos: [-80, 9, 0] },
  { type: 'air', zone: 'road', pos: [-74, 10, -10] },
  { type: 'air', zone: 'road', pos: [-70, 9, 22] },
];

/** 掩体点：隔离墩外侧、排队集装箱两头、堆放场里。 */
export const BERTH4_WEST_COVER: readonly Vec3Tuple[] = [
  [-90, 0, -1.6],
  [-62, 0, -1.6],
  [-86, 0, 11.6],
  [-54, 0, 11.6],
  [-95, 0, 2.6],
  [-45, 0, 2.6],
  [-89, 0, 7.6],
  [-50, 0, 7.6],
  [-92, 0, -14.5],
  [-79, 0, -16.5],
  [-66, 0, -16],
  [-58, 0, -10],
  [-72, 0, 21],
  [-97, 0, 21],
];
