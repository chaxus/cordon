/**
 * Berth 4 的堆场（围栏 x −38..30，z −30..28，库棚以外的部分）。
 *
 * 布局：西门进来是一条东西向的主车道（z 2..8），一直通到码头前沿；北门（x −7..−3）下来是一条南北向的车道，
 * 过了主车道往东错 1.5 m、放宽到 5 m，对准库棚北门（x −6..−1），两条车道交成十字。箱子都顺着南北向码（和北侧堆场的东西向箱排错开）：
 * - 西北箱块：三列，列间是 7 m 和 6 m 的通道，东边两列在半截断开，留一条东西向的穿行口，北头那只顶到围栏；
 * - 东北箱块：两只单层 40 尺箱之间架一段走道，楼梯从主车道边爬上西边那只，箱顶是制高点，背后靠一列两层箱；
 * - 东南是两排冷藏箱（东西向，挂冷藏机组），西南是空出来的停放区：一只斜停的 40 尺箱、一只开门的 20 尺箱、叉车；
 * - 库棚西边码两排空箱，码头前沿（起重机轨道之间）是等装船的箱子和散货。
 * 地面的积水坑、车辙和标线也按这里的车道和箱位生成（world/berth4-ground.ts）。
 */

import type {
  DistrictPiece,
  DistrictPieceOpts,
  LevelDistrictDef,
  LevelSpawnDef,
  Vec2Tuple,
  Vec3Tuple,
} from './types';

const HALF_PI = Math.PI / 2;
const WIDTH = 2.44;
const LEN = { 20: 6.06, 40: 12.19 } as const;
const TIER = 2.59;
/** 走道放在箱顶上的高度（与北侧堆场一致）。 */
const DECK = 2.54;

export const YARD = {
  west: -38,
  east: 30,
  south: -30,
  north: 28,
  westGate: [2, 8] as Vec2Tuple,
  northGate: [-7, -3] as Vec2Tuple,
  /** 码头胸墙的内边（world/quay.ts：岸线 x 30 往里 1.3 m）：掩体点不放到胸墙上。 */
  cope: 28.7,
} as const;

/**
 * 库棚的外墙（world/berth4-shed-kit.ts 的 SHED，levels/ 不引 world/，这里抄一份，levels.test 核对两边一致）。
 * 里面的出生点、掩体点在 berth4.ts，这里生成的点落进来就去掉。
 */
export const SHED_RECT = { x0: -16, x1: 12, z0: -28, z1: -11 } as const;

type Item = readonly [20 | 40, string, DistrictPieceOpts?];
/** 一个箱位：中心、朝向（0 = 长边沿 x）、从下往上的箱子；row 是地面上喷的箱位号（不写就不喷）。 */
export interface YardStack {
  at: Vec2Tuple;
  yaw: number;
  items: readonly Item[];
  row?: string;
}

export const YARD_STACKS: readonly YardStack[] = [
  // 西北箱块；W3、W4、W5 北头那只顶到围栏（留 0.4 m，人过不去）
  {
    at: [-33.4, 19.3],
    yaw: HALF_PI,
    items: [
      [40, 'blue'],
      [40, 'white'],
    ],
    row: 'W1',
  },
  {
    at: [-30.9, 19.3],
    yaw: HALF_PI,
    items: [
      [40, 'grey'],
      [20, 'white', { dz: -3 }],
    ],
    row: 'W2',
  },
  {
    at: [-21.4, 15],
    yaw: HALF_PI,
    items: [
      [20, 'red'],
      [20, 'blue'],
    ],
    row: 'W3',
  },
  { at: [-21.4, 24.6], yaw: HALF_PI, items: [[20, 'green']], row: 'W3' },
  {
    at: [-18.9, 15],
    yaw: HALF_PI,
    items: [
      [20, 'red'],
      [20, 'teal'],
      [20, 'yellow'],
    ],
    row: 'W4',
  },
  {
    at: [-18.9, 24.6],
    yaw: HALF_PI,
    items: [
      [20, 'orange', { doors: 0.25 }],
      [20, 'blue'],
    ],
    row: 'W4',
  },
  { at: [-10.6, 14.6], yaw: HALF_PI, items: [[20, 'blue']], row: 'W5' },
  {
    at: [-10.6, 24.6],
    yaw: HALF_PI,
    items: [
      [20, 'orange'],
      [20, 'red'],
    ],
    row: 'W5',
  },
  // 东北箱块：C1、C2 单层（箱顶走道），C3 两层
  { at: [1.6, 18.2], yaw: HALF_PI, items: [[40, 'green']], row: 'C1' },
  { at: [7, 18.2], yaw: HALF_PI, items: [[40, 'white']], row: 'C2' },
  {
    at: [9.5, 18.2],
    yaw: HALF_PI,
    items: [
      [40, 'blue'],
      [40, 'red'],
    ],
    row: 'C3',
  },
  { at: [15, 13.5], yaw: HALF_PI, items: [[20, 'orange']], row: 'C4' },
  {
    at: [15, 24.6],
    yaw: HALF_PI,
    items: [
      [20, 'green'],
      [20, 'yellow'],
    ],
    row: 'C4',
  },
  // 东南冷藏箱：两排背靠背，机组都在西头
  { at: [6.4, -1.9], yaw: 0, items: [[20, 'white', { reefer: true }]], row: 'R1' },
  {
    at: [13, -1.9],
    yaw: 0,
    items: [
      [20, 'white', { reefer: true }],
      [20, 'white', { reefer: true }],
    ],
    row: 'R1',
  },
  {
    at: [6.4, -4.4],
    yaw: 0,
    items: [
      [20, 'white', { reefer: true }],
      [20, 'teal', { reefer: true }],
    ],
    row: 'R2',
  },
  { at: [13, -4.4], yaw: 0, items: [[20, 'white', { reefer: true }]], row: 'R2' },
  // 西南停放区：斜停的 40 尺箱、开门的 20 尺箱
  { at: [-23.5, -4.2], yaw: 0.42, items: [[40, 'red']] },
  { at: [-13.6, -6.2], yaw: HALF_PI + 0.18, items: [[20, 'blue', { doors: 1 }]] },
  // 库棚西边的空箱
  {
    at: [-27.5, -24.5],
    yaw: 0,
    items: [
      [40, 'grey'],
      [40, 'yellow'],
    ],
    row: 'E1',
  },
  { at: [-27.5, -22], yaw: 0, items: [[40, 'teal']], row: 'E2' },
  // 主车道路口东边：一只临时停在车道北半边的 20 尺箱，从西门望过来挡住北半边
  { at: [5.6, 6.8], yaw: 0, items: [[20, 'grey']] },
  // 码头前沿：等装船的两层 40 尺箱，一只歪停开门的 20 尺箱
  {
    at: [23.4, -17.5],
    yaw: HALF_PI,
    items: [
      [40, 'orange'],
      [40, 'green'],
    ],
    row: 'Q1',
  },
  { at: [22.8, 9.5], yaw: HALF_PI + 0.12, items: [[20, 'red', { doors: 1 }]] },
];

/** 箱位里最长那只箱子的长度。 */
export const stackLen = (s: YardStack) => Math.max(...s.items.map(([size]) => LEN[size]));
const byRow = (row: string) => YARD_STACKS.find((s) => s.row === row)!;

/**
 * 点 (x, z) 是否落在某个箱位里（按箱子的实际朝向算，pad 是往外放宽多少）。
 * 掩体点、出生点、积水坑都靠它避开箱子。
 */
export const onStack = (x: number, z: number, pad = 0): boolean =>
  YARD_STACKS.some((s) => {
    const dx = x - s.at[0],
      dz = z - s.at[1],
      c = Math.cos(s.yaw),
      n = Math.sin(s.yaw),
      u = dx * c - dz * n,
      v = dx * n + dz * c;
    return Math.abs(u) < stackLen(s) / 2 + pad && Math.abs(v) < WIDTH / 2 + pad;
  });

/** 箱位在地面上的外接矩形：[x0, z0, x1, z1]（地面画箱位框用，只对轴对齐的箱位准）。 */
export const stackFootprint = (s: YardStack): readonly [number, number, number, number] => {
  const L = stackLen(s),
    c = Math.abs(Math.cos(s.yaw)),
    n = Math.abs(Math.sin(s.yaw)),
    hx = (c * L + n * WIDTH) / 2,
    hz = (n * L + c * WIDTH) / 2;
  return [s.at[0] - hx, s.at[1] - hz, s.at[0] + hx, s.at[1] + hz];
};

/** 制高点：C1 南头的楼梯（3 m 长，朝北爬），C1 到 C2 的走道。 */
const C1 = byRow('C1');
const C2 = byRow('C2');
export const YARD_STAIRS: Vec2Tuple = [C1.at[0], C1.at[1] - LEN[40] / 2 - 1.5];
const CATWALK_X = (C1.at[0] + WIDTH / 2 + (C2.at[0] - WIDTH / 2)) / 2;
export const YARD_VANTAGE = {
  stairsFoot: [YARD_STAIRS[0], 0, YARD_STAIRS[1] - 1.9] as Vec3Tuple,
  roof: [C1.at[0], TIER, C1.at[1] + 2.3] as Vec3Tuple,
};

/** 车道：中线两端和宽度（地面的车辙和标线用）。 */
export interface YardLane {
  from: Vec2Tuple;
  to: Vec2Tuple;
  width: number;
}
export const YARD_LANES = {
  /** 西门到码头前沿。 */
  main: { from: [-38, 5], to: [17, 5], width: 6 },
  /** 北门到主车道，和北门一样宽。 */
  north: { from: [-5, 28], to: [-5, 8], width: 4 },
  /** 主车道到库棚北门，和门一样宽。 */
  spur: { from: [-3.5, 2], to: [-3.5, -11], width: 5 },
  /** 码头前沿 Q1 东边的一段（叉车、拖车走的地方）。 */
  apron: { from: [26.6, -24], to: [26.6, -5], width: 3 },
} as const satisfies Record<string, YardLane>;

/**
 * 积水坑：中心、x 和 z 方向的半径、深度。都在车道、通道和停放区里，1.2 倍半径以内（水还有一成多深的地方）
 * 不压箱子和道具（world/berth4-ground.ts 的 yardHeight：1.45 倍半径处见底）。
 */
export const YARD_PUDDLES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [-26.8, 3.4, 2.2, 1.4, 0.22],
  [-15, 6.6, 2.6, 1.2, 0.25],
  [-6, 4.2, 2, 1.8, 0.2],
  [4, 3.4, 2.6, 1.1, 0.22],
  [14.2, 6.4, 1.8, 1.3, 0.18],
  [-4, 16.6, 1.2, 2.4, 0.2],
  [-5.2, 24.4, 1.6, 2, 0.18],
  [-25.4, -11.2, 2.6, 1.5, 0.2],
  [-8.6, -3.6, 1.6, 1.6, 0.17],
  [-2.6, -6.2, 1.8, 1.4, 0.2],
  [-26, 14.6, 1.4, 3, 0.18],
  [4.4, 15.2, 1.1, 2.6, 0.17],
  [21.2, -6.4, 1.4, 3.2, 0.2],
  [24.6, 16.2, 2.4, 1.6, 0.2],
  [27, -9.6, 1, 2.2, 0.2],
  [-29.4, -17.6, 2.4, 1.6, 0.18],
  [14.4, -26.4, 1.1, 2.2, 0.2],
];

/** 散放的道具：[名字，x, z, 朝向]。地面的油污按里面的叉车、发电机摆。 */
export const YARD_PROPS: ReadonlyArray<readonly [string, number, number, number]> = [
  // 西门里：两道横着的隔离墩，各挡车道的一半，一南一北错开，车要绕 S 弯
  ['jersey_barrier', -30.5, 2.7, HALF_PI],
  ['jersey_barrier', -26.5, 7.3, HALF_PI + 0.04],
  // 主车道路口西边：同样一北一南两道横着的隔离墩（矮，挡子弹不挡视线）
  ['jersey_barrier', -19.5, 6.6, HALF_PI + 0.06],
  ['jersey_barrier', -10.5, 3.5, HALF_PI - 0.1],
  ['pallet_stack', -13, 3, 0.3],
  ['tire_stack', -7.8, 7.4, 0],
  ['cable_reel', -0.6, 2.8, 0.5],
  ['crate_stack', 8.6, 5, 0.1],
  ['jersey_barrier', 12.6, 3.3, -0.05],
  // 北门车道
  ['jersey_barrier', -6, 13.2, HALF_PI + 0.05],
  ['jersey_barrier', -3.6, 20.4, HALF_PI - 0.04],
  ['ibc_tote', -14.8, 26.6, 0.2],
  // 西北、东北箱块的通道
  ['barrel', -25.2, 25.6, 0],
  ['barrel', -24.5, 26.1, 0],
  ['pallet_stack', -14.4, 18.8, -0.2],
  ['tire_stack', 4.4, 25.8, 0],
  ['gas_cylinders', -27.4, 21.8, 0],
  ['toolbox_cart', -25, 20.2, 0.6],
  ['crate_wood', -31.8, 11.6, 0.3],
  ['crate_wood', -30.3, 10.9, -0.2],
  ['floodlight_stand', -32.4, 9.6, 2.8],
  ['pallet_stack', 5.2, 11.2, 0.1],
  // 停放区、冷藏箱
  ['forklift', -16.8, -1.4, 2.3],
  ['tarp_cargo', -31.5, -2.2, 0.1],
  ['pallet_stack', -30.6, -6.8, 0],
  ['pallet_stack', -29.4, -7.9, 0.15],
  ['crate_stack', -10.2, -1.2, -0.1],
  ['cardboard_boxes', -11.4, -1.8, 0.4],
  ['traffic_cone', -11.6, -4.4, 0],
  ['traffic_cone', -11.4, -8.2, 0],
  ['tarp_cargo', -8.6, -7.4, 0.1],
  ['ibc_tote', -0.2, -8.6, 0],
  ['generator', 8, -7.6, 0],
  ['cable_reel', 3.4, -7.2, 1.2],
  ['toolbox_cart', 14.6, -8, 0.1],
  // 库棚西边
  ['dumpster', -35.6, -19.2, HALF_PI],
  ['barrel', -34.5, -27, 0],
  ['barrel', -35.2, -26.2, 0],
  ['ibc_tote', -21, -28.4, 0.1],
  ['sandbags', -24, -15.8, 0.1],
  ['cable_reel', -33.4, -18, 0.4],
  ['pipe_stack', -30.2, -13.4, 0.05],
  // 码头前沿（起重机轨道 x 18.5、28.5 上不放东西）
  ['forklift', 25.6, 2, 0.3],
  ['pipe_stack', 24.6, -4.2, HALF_PI],
  ['cable_reel', 24, 0.2, 0.2],
  ['ibc_tote', 26.4, -26, 0],
  ['ibc_tote', 25, -26.6, 0.1],
  ['barrel', 20.6, -27.4, 0],
  ['barrel', 21.4, -27, 0],
  ['guard_booth', 21.2, 24.8, HALF_PI],
  ['generator', 26.2, 13.6, HALF_PI],
  ['jersey_barrier', 25.8, 7.4, HALF_PI],
  ['gas_cylinders', 20.6, -15.4, HALF_PI],
  ['crate_stack', 20.4, -10.8, 0.2],
  ['pallet_stack', 20.2, -21.2, 0],
  ['traffic_cone', 26, 17.6, 0],
  ['traffic_cone', 26, 22.4, 0],
];

const pieces: DistrictPiece[] = [];
const place = (name: string, x: number, z: number, yaw = 0, opts: DistrictPieceOpts = {}, y = 0) =>
  pieces.push({
    ...(name === 'gate_post' ? { post: true } : {}),
    kind: 'place',
    name,
    at: [x, z],
    yaw,
    y,
    opts: { seed: 800 + pieces.length, ...opts },
  });

// 门柱先立（标成 post，districts.ts 把位置记下，后面的围栏到这里不再立自己的柱子）。
// 西门推拉门从北往南关，南边那根门柱的卡座（局部 +x）朝北接门头；其余三根不要卡座
{
  const { west: W, east: E, south: S, north: N, westGate: g, northGate: ng } = YARD;
  place('gate_post', W, g[0], -HALF_PI);
  place('gate_post', W, g[1], 0, { catch: 0 });
  for (const x of ng) place('gate_post', x, N, 0, { catch: 0 });
  // 围栏：西面在西门断开，北面在北门断开（北侧堆场的东、西围栏从这里往北接）；东面是码头
  pieces.push(
    { kind: 'fence', from: [W, S], to: [E, S], seed: 810 },
    { kind: 'fence', from: [W, S], to: [W, g[0]], seed: 820 },
    { kind: 'fence', from: [W, g[1]], to: [W, N], seed: 830 },
    { kind: 'fence', from: [W, N], to: [ng[0], N], seed: 840 },
    { kind: 'fence', from: [ng[1], N], to: [E, N], seed: 850 },
  );
}

// 西门：推拉门开着，停在围栏里侧、门洞北边（门头朝南，离门洞 0.45 m）；道闸抬起，岗亭在车道北边。
// 标志牌朝门外（进港的人看得到）；锥桶收在门洞两边
place('slide_gate', YARD.west + 0.32, YARD.westGate[1] + 0.45 + 4.25, HALF_PI);
place('gate_arm', -35.8, 4.9, -HALF_PI, { open: 1 });
place('guard_booth', -34.4, 10.6, Math.PI);
place('sign_post', -36.2, 1.3, -HALF_PI, { sign: 'berth4' });
place('sign_post', -36.4, 9.1, -HALF_PI, { sign: 'hazard_general' });
place('bollard_post', -37.3, 1.3);
place('bollard_post', -37.3, 8.7);
place('traffic_cone', -36.7, 1.7);
place('traffic_cone', -36.7, 8.3);

for (const s of YARD_STACKS) {
  pieces.push({
    kind: 'stack',
    at: s.at,
    yaw: s.yaw,
    items: s.items,
    jitter: s.items.length > 1 ? 0.3 : 0,
  });
}
// 制高点：楼梯朝北爬上 C1，C1 到 C2 一段走道（两头各搭在箱顶上 2 cm）；C1 箱顶西沿一排沙袋（朝西北箱块），C2 箱顶一垛托盘
pieces.push(
  { kind: 'stairs', at: YARD_STAIRS, yaw: -HALF_PI, seed: 870 },
  { kind: 'catwalk', at: [CATWALK_X, C1.at[1] + 2.4], y: DECK, seed: 871 },
);
place('sandbags', C1.at[0] - 0.85, C1.at[1] + 3, HALF_PI, {}, TIER);
place('pallet_stack', C2.at[0], 14.6, 0.15, {}, TIER);

// 灯杆：车道交叉口、西北通道、停放区、库棚东边
for (const [x, z] of [
  [-26.2, 21],
  [-8.6, 9.2],
  [16.4, 8.4],
  [-31.8, -9.6],
  [16, -12.6],
] as const) {
  place('light_mast', x, z);
}

for (const [name, x, z, yaw] of YARD_PROPS) place(name, x, z, yaw);

export const BERTH4_YARD: LevelDistrictDef = { id: 'yard', pieces };

/** 敌人出生点：地面的在车道、通道和停放区里，空中的在箱块上方。 */
export const BERTH4_YARD_SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'yard', pos: [-15, 0, 12.2] },
  { type: 'ground', zone: 'yard', pos: [-14.6, 0, 22] },
  { type: 'ground', zone: 'yard', pos: [-5, 0, 23.8] },
  { type: 'ground', zone: 'yard', pos: [5.5, 0, 26.4] },
  { type: 'ground', zone: 'yard', pos: [11.4, 0, 8.6] },
  { type: 'ground', zone: 'yard', pos: [12.2, 0, 19] },
  { type: 'ground', zone: 'yard', pos: [-20, 0, -8.8] },
  { type: 'ground', zone: 'yard', pos: [-5.2, 0, -4] },
  { type: 'ground', zone: 'yard', pos: [1, 0, 0.6] },
  { type: 'ground', zone: 'yard', pos: [10, 0, -7.2] },
  { type: 'air', zone: 'yard', pos: [-22, 11, 18] },
  { type: 'air', zone: 'yard', pos: [-8, 12, 22] },
  { type: 'air', zone: 'yard', pos: [6, 11, 24] },
  { type: 'air', zone: 'yard', pos: [12, 10, 3] },
  { type: 'air', zone: 'yard', pos: [-16, 12, -4] },
  { type: 'air', zone: 'yard', pos: [2, 12.5, -6] },
  // 库棚外面（库棚 zone 里）
  { type: 'ground', zone: 'shed', pos: [-19.4, 0, -27.4] },
  { type: 'ground', zone: 'shed', pos: [-18.4, 0, -17.8] },
  { type: 'ground', zone: 'shed', pos: [14.4, 0, -26.2] },
  { type: 'ground', zone: 'shed', pos: [14.6, 0, -14.2] },
  // 码头前沿
  { type: 'ground', zone: 'quay', pos: [27.4, 0, -28.2] },
  { type: 'ground', zone: 'quay', pos: [21.4, 0, -8.6] },
  { type: 'ground', zone: 'quay', pos: [26.6, 0, -9] },
  { type: 'ground', zone: 'quay', pos: [20.2, 0, 3.2] },
  { type: 'ground', zone: 'quay', pos: [26.8, 0, 6.4] },
  { type: 'ground', zone: 'quay', pos: [19.8, 0, 18.6] },
  { type: 'ground', zone: 'quay', pos: [25.4, 0, 25.4] },
  { type: 'air', zone: 'quay', pos: [35, 9, 6] },
  { type: 'air', zone: 'quay', pos: [37, 11, -8] },
  { type: 'air', zone: 'quay', pos: [34, 8.5, 18] },
  { type: 'air', zone: 'quay', pos: [23, 12.5, 6] },
  { type: 'air', zone: 'quay', pos: [33, 10, 26] },
  { type: 'air', zone: 'quay', pos: [21, 13, -12] },
];

/**
 * 掩体点：每个落地的箱位两条长边外 1 m、离两头各 1/4 长处，外加隔离墩两侧 1 m、箱顶制高点两处
 * （导航网格把障碍物往外胀了约 1 m，贴得再近的点会被 level.ts 挪到最近的可走格子上）。
 * 落在别的箱位里、库棚里、胸墙上或围栏外的点去掉。
 */
const inShed = (x: number, z: number) =>
  x > SHED_RECT.x0 - 0.4 &&
  x < SHED_RECT.x1 + 0.4 &&
  z > SHED_RECT.z0 - 0.4 &&
  z < SHED_RECT.z1 + 0.4;
const inYard = (x: number, z: number) =>
  x > YARD.west + 0.8 &&
  x < YARD.cope - 0.3 &&
  z > YARD.south + 0.8 &&
  z < YARD.north - 0.8 &&
  !inShed(x, z);
const round = (v: number) => Math.round(v * 10) / 10;
const stackCover = YARD_STACKS.flatMap((s): Vec3Tuple[] => {
  const L = stackLen(s),
    c = Math.cos(s.yaw),
    n = Math.sin(s.yaw),
    d = WIDTH / 2 + 1;
  return [-L / 4, L / 4].flatMap((u) =>
    [-d, d].map((v): Vec3Tuple => [
      round(s.at[0] + u * c + v * n),
      0,
      round(s.at[1] - u * n + v * c),
    ]),
  );
});
const barrierCover = YARD_PROPS.filter(([name]) => name === 'jersey_barrier').flatMap(
  ([, x, z, yaw]): Vec3Tuple[] =>
    [-1, 1].map((s): Vec3Tuple => [round(x + s * Math.sin(yaw)), 0, round(z + s * Math.cos(yaw))]),
);
export const BERTH4_YARD_COVER: readonly Vec3Tuple[] = [
  ...[...stackCover, ...barrierCover].filter(([x, , z]) => inYard(x, z) && !onStack(x, z, 0.35)),
  [C1.at[0], TIER, C1.at[1] + 3.2],
  [C2.at[0], TIER, 15.6],
];
