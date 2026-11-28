/**
 * 第一关：货运站（x −40..30，z −30..28），河岸关卡：东边是河，远处天际线上是港口的吊机。
 * 傍晚的蓝调时刻，泛光灯刚亮。
 * - 四股道南北向穿过场地，停着的棚车、平板车、罐车隔出一条条通道；
 * - 西边两层的调度楼，一层的柜子里有门禁卡；
 * - 东边是装卸站台：集装箱、托盘、叉车；
 * - 北边围栏上一扇电动推拉大门，刷卡后守在控制柜旁等门充能，门开了走到门洞。
 */

import type { DistrictPiece, LevelDef, LevelSpawnDef, Vec3Tuple } from './types';

const HALF_PI = Math.PI / 2;
/** 与 world/building.ts 的 STOREY_HEIGHT 相同。 */
const STOREY = 2.6;
/** 与 props/builders-rail.ts 的 RAIL_SECTION_M、FLATCAR_DECK_TOP_M 相同。 */
const RAIL_SECTION = 12;
const FLATCAR_DECK = 1.4;
/** 四股道的 x：间距 6 m，停着车时两车之间留出约 3 m 的通道。 */
const TRACKS = [-16.5, -10.5, -4.5, 1.5] as const;
/** 北边的大门：门扇中心、控制柜（门扇右端外 1.1 m，见 buildRailGate）。 */
const GATE = { x: -4.5, z: 27.4 } as const;
const GATE_CABINET_X = GATE.x + 4.5 + 1.1;
const OFFICE = { at: [-31, -4] as const, size: [10, 8] as const, storeys: 2 };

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
    opts: { seed: 3000 + pieces.length, ...opts },
  });
};

// 外围：西、南两面围栏；北面围栏在大门两边断开
pieces.push(
  { kind: 'fence', from: [-40, -30], to: [-40, 28], seed: 3000 },
  { kind: 'fence', from: [-40, -30], to: [29, -30], seed: 3050 },
  { kind: 'fence', from: [-40, 28], to: [GATE.x - 4.9, 28], seed: 3100 },
  { kind: 'fence', from: [GATE_CABINET_X + 0.7, 28], to: [29, 28], seed: 3150 },
);

// 轨道：每股道从南到北一节节铺，伸出北边的大门
// 只有中间那股道（TRACKS[2]）穿过大门伸出去，其余三股在大门前用车挡截住
for (const x of TRACKS) {
  const through = x === TRACKS[2];
  for (let z = -30 + RAIL_SECTION / 2; z < (through ? 36 : 18); z += RAIL_SECTION) {
    place('rail_track', x, z, HALF_PI);
  }
  // 车挡的混凝土块在 +x 一侧，转到轨道外头
  place('buffer_stop', x, -29, HALF_PI);
  if (!through) {
    place('buffer_stop', x, 18.6, -HALF_PI);
  }
}

// 停着的车：长度沿 z（yaw π/2）。两车之间留缺口，人能从车厢之间横穿
const wagons: ReadonlyArray<readonly [string, number, number, Record<string, string>?]> = [
  ['boxcar', TRACKS[0], -20],
  ['flatcar', TRACKS[0], -5],
  ['tank_car', TRACKS[0], 10],
  ['tank_car', TRACKS[1], -16],
  ['boxcar', TRACKS[1], 4, { color: 'paint_blue' }],
  ['flatcar', TRACKS[2], -21],
  ['boxcar', TRACKS[3], -9, { color: 'paint_green' }],
  ['flatcar', TRACKS[3], 7.5],
  ['tank_car', TRACKS[2], -3, { color: 'paint_grey' }],
];
for (const [name, x, z, opts] of wagons) {
  place(name, x, z, HALF_PI, opts ?? {});
}
// 平板车上的集装箱
place('container40', TRACKS[0], -5, HALF_PI, { color: 'orange' }, FLATCAR_DECK);
place('container20', TRACKS[3], 4.4, HALF_PI, { color: 'grey' }, FLATCAR_DECK);
place('container20', TRACKS[3], 10.8, HALF_PI, { color: 'teal' }, FLATCAR_DECK);
place('container40', TRACKS[2], -21, HALF_PI, { color: 'blue' }, FLATCAR_DECK);

// 大门本身由 LevelDef.hold.gate 放（world/level.ts），这里只放周围的东西。
// 车挡和大门之间是守门时的空地，摆几样能躲的
place('pallet_stack', -13, 22.5, 0.2);
place('crate_stack', -1.8, 21.5, -0.1);
place('cable_reel', 5.5, 21, 0.6);
place('floodlight_stand', GATE.x - 7, 25.6, Math.PI + 0.3);
place('floodlight_stand', GATE_CABINET_X + 2.5, 25.4, Math.PI - 0.4);
place('jersey_barrier', GATE.x - 6.4, 23.5, 0.08);
place('jersey_barrier', GATE_CABINET_X + 3, 22.6, -0.1);
place('sign_post', GATE.x - 5.4, 26.6, 0, { sign: 'no_entry' });
pieces.push(
  { kind: 'light', at: [GATE.x - 6, 24], y: 6, intensity: 30, distance: 16 },
  { kind: 'light', at: [GATE_CABINET_X + 1.5, 24], y: 6, intensity: 30, distance: 16 },
);

// 调度楼：两层，东面一扇门，楼上三面窗
pieces.push({
  kind: 'building',
  at: OFFICE.at,
  size: OFFICE.size,
  storeys: OFFICE.storeys,
  openings: [
    { side: 'e', at: 1.6, width: 2.2, y0: 0, y1: 2.2 },
    { side: 'n', at: 0, width: 2.2, y0: 0, y1: 2.2 },
    { side: 'e', at: -2, width: 3, y0: 1.0, y1: 2.0 },
    ...(['n', 'e', 's'] as const).map((side) => ({
      side,
      at: 0,
      width: 4,
      y0: STOREY + 1.0,
      y1: STOREY + 2.1,
    })),
  ],
});
pieces.push({
  kind: 'light',
  at: [OFFICE.at[0], OFFICE.at[1] + 1],
  y: 2.2,
  intensity: 10,
  distance: 8,
});
place('cardboard_boxes', OFFICE.at[0] - 3.5, OFFICE.at[1] - 2.8, 0.2);
place('toolbox_cart', OFFICE.at[0] + 3.4, OFFICE.at[1] + 2.6, 0.4);
place('generator', OFFICE.at[0] + 7.5, OFFICE.at[1] + 5.5, HALF_PI);
place('cable_reel', OFFICE.at[0] + 7.8, OFFICE.at[1] - 3, 0.3);

// 西北角的信号房：单层小屋
pieces.push({
  kind: 'building',
  at: [-32, 19],
  size: [6, 5],
  height: 3.2,
  openings: [
    { side: 's', at: 0, width: 2.2, y0: 0, y1: 2.2 },
    { side: 'e', at: 0, width: 2.4, y0: 1.0, y1: 2.0 },
  ],
});
pieces.push({ kind: 'light', at: [-32, 19], y: 2.6, intensity: 6, distance: 6 });

// 东边的装卸站台
pieces.push(
  {
    kind: 'stack',
    at: [14, -20],
    items: [
      [40, 'red'],
      [40, 'grey'],
    ],
    yaw: HALF_PI,
    jitter: 0.3,
  },
  { kind: 'stack', at: [20, -6], items: [[20, 'blue']], yaw: HALF_PI, jitter: 0.2 },
  { kind: 'stack', at: [14, 10], items: [[40, 'green']], yaw: HALF_PI, jitter: 0.2 },
  {
    kind: 'stack',
    at: [21, 21],
    items: [
      [20, 'yellow'],
      [20, 'white'],
    ],
    yaw: HALF_PI,
    jitter: 0.3,
  },
);
const platform: ReadonlyArray<readonly [string, number, number, number]> = [
  ['forklift', 9, -9, 0.4],
  ['pallet_stack', 9.5, 2, 0.1],
  ['pallet_stack', 10.8, 2.3, -0.1],
  ['crate_stack', 19, 4, 0.05],
  ['ibc_tote', 25, -14, 0],
  ['ibc_tote', 25.1, -12.6, 0.1],
  ['tarp_cargo', 24, 9, 0.02],
  ['barrel', 8.5, 17, 0],
  ['barrel', 9.2, 17.6, 0],
  ['dumpster', 26, -26, 0],
  ['tire_stack', 8, -24, 0],
];
for (const [name, x, z, yaw] of platform) {
  place(name, x, z, yaw, name === 'forklift' ? { forksUp: 0.3 } : {});
}
for (const [x, z] of [
  [7, -16],
  [7, 14],
  [27.5, 0],
] as const) {
  place('light_mast', x, z);
}
pieces.push(
  { kind: 'light', at: [12, -14], y: 7, intensity: 26, distance: 16 },
  { kind: 'light', at: [12, 13], y: 7, intensity: 26, distance: 16 },
);
// 河边一排隔离墩
for (let z = -24; z <= 22; z += 4.2) {
  place('jersey_barrier', 27, z, HALF_PI);
}

const SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'tracks', pos: [-7.5, 0, 14] },
  { type: 'ground', zone: 'tracks', pos: [-13.5, 0, -8] },
  { type: 'ground', zone: 'office', pos: [-36, 0, 12] },
  { type: 'ground', zone: 'platform', pos: [17, 0, 16] },
  { type: 'ground', zone: 'tracks', pos: [-1.5, 0, 24] },
  { type: 'air', zone: 'tracks', pos: [-8, 10, 18] },
  { type: 'air', zone: 'office', pos: [-30, 11, 10] },
  { type: 'air', zone: 'platform', pos: [16, 10, 0] },
];

/** 掩体点：车厢两头、车厢之间的缺口、站台的集装箱后、调度楼门口。 */
const COVER: readonly Vec3Tuple[] = [
  [-13.5, 0, -12],
  [-13.5, 0, 5],
  [-7.5, 0, -6],
  [-7.5, 0, 12.5],
  [-1.5, 0, -1],
  [-1.5, 0, 16],
  [4.5, 0, -15],
  [4.5, 0, 0],
  [12, 0, -14],
  [12, 0, 6],
  [18, 0, -9],
  [-25, 0, -1],
  [-25, 0, 6],
  [-19.5, 0, 20],
  [-2, 0, 21],
];

export const RAILYARD_LEVEL: LevelDef = {
  id: 'railyard',
  title: 'Cordon · Railyard',
  base: 'riverbank',
  terrain: {
    min: [-40, -30],
    max: [40, 30],
    quayX: 30,
    groundY: 0,
    seaY: -1.6,
    nav: { min: [-40, -32], max: [31, 30] },
  },
  // yaw π 朝 +z（场地里），yaw 0 朝 −z
  playerStart: { pos: [20, 0, -26], yaw: Math.PI },
  // 门禁卡：调度楼一层，靠西墙的柜子
  relays: [
    {
      id: 'keycard',
      zone: 'office',
      pos: [OFFICE.at[0] - 3.6, 0, OFFICE.at[1] + 1.5],
      yaw: HALF_PI,
      seed: 31,
      prop: 'keycard_case',
    },
  ],
  hold: {
    pos: [GATE_CABINET_X, 0, GATE.z - 1.2],
    radius: 4.5,
    seconds: 40,
    gate: { at: [GATE.x, GATE.z], yaw: 0 },
  },
  // 门扇的碰撞体留在关着的位置（props/builders-rail.ts），出口是门洞正前方
  extraction: { pos: [GATE.x, 0, GATE.z - 1], radius: 3 },
  enemySpawns: SPAWNS,
  zones: [
    { name: 'office', min: [-40, -30], max: [-22, 28] },
    { name: 'tracks', min: [-22, -30], max: [6, 28] },
    { name: 'platform', min: [6, -30], max: [40, 28] },
  ],
  // 标题页和开场的镜头：沿东侧河岸站台大道微微俯视推进，右侧开放画面收入雨夜湿地面反光、高杆路灯、河面与亮灯远景工业天际线
  cinematicPath: [
    { pos: [23.2, 2.8, -24], look: [21.5, 1.5, 18] },
    { pos: [23.0, 2.9, -15], look: [21.0, 1.6, 24] },
    { pos: [22.8, 2.7, -6], look: [20.5, 1.5, 30] },
  ],
  coverPoints: COVER,
  districts: [{ id: 'railyard', pieces }],
  vantage: {
    stairsFoot: [OFFICE.at[0] - 1.5, 0, OFFICE.at[1] - OFFICE.size[1] / 2 + 0.95],
    roof: [OFFICE.at[0], STOREY, OFFICE.at[1] + 2],
  },
  // 门禁卡在屋里：随机挪动可能把柜子推进墙里
  relayJitterM: 0,
  // 傍晚的蓝调时刻：太阳刚落到西边地平线，天顶深蓝，地平线一抹暖色，泛光灯比天光亮
  lighting: {
    sunDir: [-0.9, 0.035, 0.43],
    sunColor: [1, 0.5, 0.42],
    sunIntensity: 0.7,
    zenith: [0.008, 0.016, 0.04],
    horizon: [0.3, 0.17, 0.2],
    horizonAway: [0.035, 0.055, 0.1],
    fog: [0.08, 0.1, 0.15],
    envIntensity: 1.4,
    viewFill: 1.1,
    exposure: 1.4,
    // 蓝调时刻：落日的暖色收一些，晴空往冷色偏，天边只剩一抹淡粉
    skyWarmth: 0.55,
    skyTint: [0.82, 0.9, 1.12],
  },
  mission: {
    introSeconds: 3.5,
    retryIntroSeconds: 1.3,
    interactRange: 2.2,
    interactFacing: 0.45,
    cutSeconds: 1.2,
    spawnFar: 18,
    boardSeconds: 2.5,
    boardMinAlive: 2,
    titleSpeed: 1.1,
    titleFov: 50,
  },
};
