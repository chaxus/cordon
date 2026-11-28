/**
 * 第一人称步枪 TR-4 Linesman 的模型：只出几何体（按材质分组，带顶点色）和一份尺寸表，
 * 动画、手的姿势、枪口焰、抛壳、开镜对准都读这份尺寸表（RIFLE）。
 *
 * 坐标：米，枪口朝 −z，y 向上；u 表示往前的距离（u = −z）。造型和两种敌人一个路子：
 * 平直的倒角面、六角护木上的长斜槽、拱顶的封闭式红点、带侧孔的制退器、短骨架托。
 */
import type { Marking } from './markings';
import {
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Shape,
  Path,
  Vector2,
  Vector3,
} from '../../three/binds';
import { merge, paint, type RGB } from './model-kit';

type P2 = readonly [number, number];

/** 尺寸表：手、动画、特效、开镜都从这里取。 */
export const RIFLE = {
  name: 'TR-4 Linesman',
  /** 枪口（制退器前端）。 */
  muzzle: [0, 0, -0.531],
  /** 抛壳口里弹壳出来的位置。 */
  eject: [0.023, 0.004, -0.028],
  /** 瞄准光轴的高度；开镜时把它对到眼睛上。 */
  sightY: 0.069,
  /** 瞄具的窗口（镜片的轮廓，x、y）。 */
  window: [
    [-0.016, 0.057],
    [0.016, 0.057],
    [0.016, 0.0772],
    [0.0122, 0.081],
    [-0.0122, 0.081],
    [-0.016, 0.0772],
  ],
  /** 弹匣组的位置（弹匣几何以它为原点，向下 0.212 m）。 */
  magPos: [0, -0.02, -0.0665],
  /** 开火时枪机后坐的距离。 */
  boltTravel: 0.062,
  railTop: 0.0435,
  /** 握把上扣扳机那只手的掌心。 */
  grip: [0, -0.1, 0.073],
  handguard: [0, 0, -0.255],
  /** 护木的内切半径（托护木那只手按它握）。 */
  handguardR: 0.021,
  /** 垂直前握把握把身的中心（托护木那只手绕着它握）。 */
  foregrip: [0, -0.061, -0.28],
  /** 左侧拉机柄。 */
  handlePos: [-0.026, 0.007, -0.078],
} as const;

/**
 * 枪身上的刻字（贴花）：[名字，x, y, z, 高，面]。名字是贴花图集里的格子；位置贴在本模型的表面上，
 * 第四个数是往前的距离 u（不是 z），面 'L' / 'R' 朝 ∓x，'T' 朝上。
 */
export const RIFLE_MARKINGS: readonly Marking[] = [
  // 下机匣两侧、弹匣井上方：型号、厂名、口径
  ['model', -0.0168, -0.0165, 0.078, 0.0085, 'L'],
  ['maker', -0.0168, -0.03, 0.083, 0.0028, 'L'],
  ['cal', -0.0168, -0.0335, 0.083, 0.0026, 'L'],
  ['model', 0.0168, -0.0165, 0.078, 0.0085, 'R'],
  // 右侧一枚厂标，在型号的后方（从右侧看是型号左边）
  ['logo', 0.0168, -0.017, 0.05, 0.009, 'R'],
  // 快慢机周围的档位
  ['auto', -0.0168, -0.027, 0.0335, 0.0036, 'L'],
  ['semi', -0.0168, -0.0262, 0.049, 0.0036, 'L'],
  ['safe', -0.0168, -0.0362, 0.062, 0.0036, 'L'],
  ['auto', 0.0168, -0.027, 0.0335, 0.0036, 'R'],
  ['safe', 0.0168, -0.0362, 0.062, 0.0036, 'R'],
  // 护木侧面留空的那块平面
  ['rack', -0.0213, -0.002, 0.205, 0.016, 'L'],
  ['rack', 0.0213, -0.002, 0.205, 0.016, 'R'],
  // 上机匣左侧板、下机匣右后
  ['warn', -0.0221, 0.0185, -0.03, 0.0052, 'L'],
  ['warn', 0.0168, -0.026, -0.064, 0.006, 'R'],
  // 红点镜身两侧
  ['optic', -0.0207, 0.056, 0.021, 0.0024, 'L'],
  ['optic', 0.0207, 0.056, 0.021, 0.0024, 'R'],
  // 导轨齿顶的编号
  ['r2', 0, 0.04365, -0.049, 0.003, 'T'],
  ['r4', 0, 0.04365, -0.029, 0.003, 'T'],
  ['r6', 0, 0.04365, 0.061, 0.003, 'T'],
  ['r8', 0, 0.04365, 0.081, 0.003, 'T'],
  ['r10', 0, 0.04365, 0.101, 0.003, 'T'],
  ['r12', 0, 0.04365, 0.121, 0.003, 'T'],
];

/** 每种材质一组几何体：ano 阳极氧化铝（机匣、护木、导轨）、gun 磷化钢（枪管、小零件）、poly 聚合物（握把、托）、
 * plain 哑光（孔里的暗面、橡胶）、bolt 枪机（单独的网格，开火时后坐）、mag 弹匣、round 弹匣口那发子弹、
 * handle 拉机柄（单独的网格，换弹时被拉动）。 */
export type RifleGeometries = Record<
  'ano' | 'gun' | 'poly' | 'plain' | 'bolt' | 'mag' | 'round' | 'handle',
  BufferGeometry
>;

// ---------------------------------------------------------------------------------------------
// 几何工具

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1),
  FWD = new Vector3(0, 0, -1);

/** 用三个轴和原点把局部几何放进枪的坐标系（三个轴要构成右手系，面才不会翻）。 */
const place = (
  geo: BufferGeometry,
  ex: Vector3,
  ey: Vector3,
  ez: Vector3,
  origin: Vector3,
): BufferGeometry => geo.applyMatrix4(new Matrix4().makeBasis(ex, ey, ez).setPosition(origin));

const toShape = (outline: readonly P2[], holes: readonly (readonly P2[])[] = []): Shape => {
  const shape = new Shape(outline.map(([a, b]) => new Vector2(a, b)));
  for (const hole of holes) {
    shape.holes.push(new Path(hole.map(([a, b]) => new Vector2(a, b))));
  }
  return shape;
};

/** 把轮廓挤出 depth，带一圈很小的倒角；返回的几何 z 在 [0, depth]。 */
const extrude = (
  outline: readonly P2[],
  depth: number,
  bevel: number,
  holes: readonly (readonly P2[])[] = [],
) => {
  const b = Math.min(bevel, depth / 3);
  const geo = new ExtrudeGeometry(toShape(outline, holes), {
    depth: Math.max(1e-5, depth - 2 * b),
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    // 外形往里收一个倒角宽，尺寸才和轮廓一致；带孔的不收（兼容层里收进会把孔一起封掉），这类件倒角取小
    bevelOffset: holes.length ? 0 : -b,
    bevelSegments: 1,
    curveSegments: 6,
  });
  return geo.translate(0, 0, b);
};

/** 侧面轮廓（u 往前、y 往上）沿 x 从 x0 挤到 x1。 */
const side = (
  outline: readonly P2[],
  x0: number,
  x1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, x1 - x0, bevel, holes), FWD, Y, X, new Vector3(x0, 0, 0));

/** 截面轮廓（x、y）沿枪身从 u0 挤到 u1。 */
const section = (
  outline: readonly P2[],
  u0: number,
  u1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, u1 - u0, bevel, holes), X, Y, Z, new Vector3(0, 0, -u1));

/** 回转体：轮廓是 [半径，u]，绕平行于枪管、过 (x, y) 的轴转一圈。 */
const lathe = (profile: readonly P2[], x = 0, y = 0, segments = 20) =>
  place(
    new LatheGeometry(
      profile.map(([r, u]) => new Vector2(r, u)),
      segments,
    ),
    X,
    FWD,
    Y,
    new Vector3(x, y, 0),
  );

/** 倒角方块：中心 (x, y, u)，尺寸 w（x）、h（y）、d（沿枪身）。 */
const block = (w: number, h: number, d: number, x: number, y: number, u: number, bevel = 0.0006) =>
  section(
    [
      [x - w / 2, y - h / 2],
      [x + w / 2, y - h / 2],
      [x + w / 2, y + h / 2],
      [x - w / 2, y + h / 2],
    ],
    u - d / 2,
    u + d / 2,
    bevel,
  );

/** 沿 x 的短圆柱（销钉、旋钮）：中心 (x, y, u)。 */
const pin = (r: number, len: number, x: number, y: number, u: number, seg = 12) =>
  new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, -u);

/** 沿枪身的细圆杆（磨亮的棱、管线）：从 u0 到 u1，轴心在 (x, y)。 */
const rodZ = (r: number, u0: number, u1: number, x: number, y: number, seg = 6) =>
  new CylinderGeometry(r, r, u1 - u0, seg).rotateX(Math.PI / 2).translate(x, y, -(u0 + u1) / 2);

/**
 * 跑道形的孔（沿 u 长 len、宽 w），中心 (cu, cv)，可以斜 tilt：绕中心一圈取 20 个方向，
 * 每个方向落在离它近的那个半圆上（两个半圆的圆心在长轴上，相距 len − w）。
 */
const slot = (cu: number, cv: number, len: number, w: number, tilt = 0): P2[] => {
  const r = w / 2,
    reach = Math.max(0, len / 2 - r),
    pts: P2[] = [];
  for (let k = 0; k < 20; k += 1) {
    const a = ((k + 0.5) / 20) * Math.PI * 2,
      dx = Math.cos(a),
      dy = Math.sin(a),
      along = Math.sign(dx) * reach + dx * r,
      across = dy * r;
    pts.push([
      cu + along * Math.cos(tilt) - across * Math.sin(tilt),
      cv + along * Math.sin(tilt) + across * Math.cos(tilt),
    ]);
  }
  return pts;
};

// ---------------------------------------------------------------------------------------------
// 模型

/** 顶点色：材质给底色，这里只调明暗；大于 1 的是磨亮的金属边。 */
const TONE = {
  base: [1, 1, 1],
  edge: [5.2, 5.25, 5.5],
  /** 护木的钨灰涂层：和黑色机匣分出两色。 */
  grey: [4.4, 4.45, 4.7],
  dim: [0.55, 0.55, 0.57],
  dark: [0.02, 0.02, 0.022],
  rubber: [0.06, 0.06, 0.062],
  steel: [0.75, 0.75, 0.78],
  bright: [4.5, 4.5, 4.7],
  brass: [1, 1, 1],
  copper: [1.3, 0.62, 0.38],
} as const satisfies Record<string, RGB>;

/**
 * 上机匣：一个空心的盒子——两块侧墙（右墙开抛壳口，左墙开拉机柄槽）、顶板、底板。
 * 后端是低一截的尾板，前端斜切；里面左墙贴一层暗衬，从抛壳口看进去是枪机和暗面。
 */
const upperReceiver = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const wall: P2[] = [
    [-0.097, -0.004],
    [0.1, -0.004],
    [0.1, 0.022],
    [0.09, 0.031],
    [-0.06, 0.031],
    [-0.075, 0.024],
    [-0.097, 0.024],
  ];
  ano.push(
    paint(side(wall, 0.0172, 0.0205, 0.0009, [slot(0.026, 0.0095, 0.054, 0.015)]), TONE.base),
  );
  ano.push(
    paint(side(wall, -0.0205, -0.0172, 0.0009, [slot(0.07, 0.0085, 0.05, 0.007)]), TONE.base),
  );
  // 顶板（导轨坐在上面）和底板
  ano.push(
    paint(
      section(
        [
          [-0.0205, 0.028],
          [0.0205, 0.028],
          [0.0205, 0.0318],
          [0.0178, 0.0342],
          [-0.0178, 0.0342],
          [-0.0205, 0.0318],
        ],
        -0.062,
        0.092,
        0.0006,
      ),
      TONE.base,
    ),
  );
  ano.push(paint(block(0.0344, 0.003, 0.197, 0, -0.0025, 0.0015, 0.0004), TONE.base));
  // 顶板两条斜棱磨亮
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0008, -0.061, 0.091, sx * 0.0193, 0.0331), TONE.edge));
  }
  // 尾板顶上的盖板（缓冲管从这里进去）
  ano.push(paint(block(0.041, 0.004, 0.037, 0, 0.022, -0.0795, 0.0008), TONE.base));
  plain.push(paint(block(0.001, 0.028, 0.064, -0.0166, 0.0125, 0.026, 0), TONE.dark));
  // 侧墙上一道加强筋、抛壳口后面的挡壳板
  for (const sx of [-1, 1]) {
    ano.push(paint(block(0.0022, 0.0036, 0.15, sx * 0.0211, 0.025, 0.01), TONE.base));
  }
  ano.push(paint(block(0.006, 0.01, 0.012, 0.0232, 0.014, -0.012, 0.0015), TONE.base));
  // 左侧一块加高的侧板，和拉机柄槽之间留一道暗缝；侧板上三道纵向凹槽，两端各一颗内六角螺钉
  ano.push(paint(block(0.0014, 0.011, 0.1, -0.0212, 0.0185, -0.03, 0.0005), TONE.base));
  // 三道暗线在刻字（u −0.03 附近）处断开
  for (const y of [0.0155, 0.0185, 0.0215]) {
    for (const [u, len] of [
      [-0.059, 0.022],
      [-0.005, 0.014],
    ] as const) {
      plain.push(paint(block(0.0004, 0.0011, len, -0.022, y, u, 0), TONE.dark));
    }
  }
  for (const u of [-0.075, 0.013]) {
    gun.push(paint(pin(0.0017, 0.0008, -0.0222, 0.0185, u, 6), TONE.bright));
  }
  ano.push(paint(block(0.0006, 0.0016, 0.1, -0.0219, 0.0123, -0.03, 0.0002), TONE.dark));
  // 两侧一道分件缝和几颗螺钉
  for (const sx of [-1, 1]) {
    ano.push(paint(block(0.0008, 0.0012, 0.17, sx * 0.0206, 0.004, 0.0, 0.0002), TONE.dark));
    for (const [y, u] of [
      [0.018, -0.085],
      [0.02, 0.088],
      [0.006, -0.085],
    ] as const) {
      gun.push(paint(pin(0.0026, 0.0014, sx * 0.0209, y, u, 6), TONE.bright));
    }
  }
  // 左墙下段一条长凹窗：暗的窗底，上下两条磨亮的边，两端各一颗六角螺钉（拉机柄槽在它前面）
  plain.push(paint(block(0.0004, 0.0062, 0.1, -0.0207, 0.0075, -0.018, 0), TONE.dark));
  for (const y of [0.0042, 0.0108]) {
    ano.push(paint(rodZ(0.0007, -0.068, 0.032, -0.0207, y), TONE.edge));
  }
  for (const u of [-0.074, 0.038]) {
    gun.push(paint(pin(0.0024, 0.0012, -0.0211, 0.0075, u, 6), TONE.bright));
  }
  // 前端和护木接口的螺圈
  gun.push(
    paint(
      lathe(
        [
          [0, 0.1],
          [0.019, 0.1],
          [0.0195, 0.101],
          [0.0195, 0.106],
          [0.019, 0.107],
          [0, 0.107],
        ],
        0,
        0.004,
        24,
      ),
      TONE.steel,
    ),
  );
};

/** 下机匣：比上机匣窄，弹匣井往下张开，扳机护圈、扳机、弹匣释放钮、空仓挂机柄。 */
const lowerReceiver = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const half = 0.0166;
  ano.push(
    paint(
      side(
        [
          [-0.092, -0.04],
          [-0.044, -0.04],
          [-0.04, -0.034],
          [0.034, -0.034],
          [0.03, -0.052],
          [0.102, -0.052],
          [0.104, -0.038],
          [0.1, -0.004],
          [-0.092, -0.004],
        ],
        -half,
        half,
        0.0011,
        [],
      ),
      TONE.base,
    ),
  );
  // 弹匣井口一圈张开的唇
  ano.push(
    paint(
      section(
        [
          [-0.0185, -0.056],
          [0.0185, -0.056],
          [0.0185, -0.05],
          [-0.0185, -0.05],
        ],
        0.03,
        0.104,
        0.001,
        [
          [
            [-0.0125, -0.0558],
            [0.0125, -0.0558],
            [0.0125, -0.0502],
            [-0.0125, -0.0502],
          ],
        ],
      ),
      TONE.base,
    ),
  );
  // 扳机护圈：一条整体的弯板
  const guard: P2[] = [];
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    guard.push([-0.046 + t * 0.078, -0.054 - 0.006 * Math.sin(t * Math.PI)]);
  }
  for (let i = 10; i >= 0; i -= 1) {
    const t = i / 10;
    guard.push([-0.046 + t * 0.078, -0.05 - 0.006 * Math.sin(t * Math.PI)]);
  }
  gun.push(paint(side(guard, -0.0055, 0.0055, 0.0006), TONE.steel));
  // 护圈前后两根立柱接到机匣上
  gun.push(paint(block(0.009, 0.014, 0.006, 0, -0.047, -0.044, 0.0008), TONE.steel));
  gun.push(paint(block(0.009, 0.012, 0.006, 0, -0.046, 0.031, 0.0008), TONE.steel));
  // 扳机：一片弯刃
  gun.push(
    paint(
      side(
        [
          [-0.026, -0.034],
          [-0.02, -0.034],
          [-0.022, -0.042],
          [-0.027, -0.05],
          [-0.031, -0.049],
          [-0.027, -0.041],
        ],
        -0.0035,
        0.0035,
        0.0004,
      ),
      TONE.steel,
    ),
  );
  // 右侧弹匣释放钮、左侧空仓挂机柄、两颗贯穿销
  gun.push(paint(pin(0.0042, 0.003, half + 0.0012, -0.014, 0.036, 14), TONE.steel));
  gun.push(paint(block(0.0026, 0.012, 0.02, -half - 0.0012, -0.02, 0.016, 0.0008), TONE.steel));
  for (const [y, u] of [
    [-0.03, -0.012],
    [-0.024, 0.088],
  ] as const) {
    gun.push(paint(pin(0.0022, 2 * half + 0.0012, 0, y, u, 10), TONE.bright));
  }
  plain.push(paint(block(0.025, 0.002, 0.06, 0, -0.0505, 0.0665, 0), TONE.dark));
  // 护圈前面一片往下伸的弹匣释放拨片，后端一颗分解销（带磨亮的销头）和快慢机定位螺钉
  gun.push(
    paint(
      side(
        [
          [0.026, -0.052],
          [0.034, -0.052],
          [0.033, -0.062],
          [0.029, -0.063],
        ],
        -0.0045,
        0.0045,
        0.0006,
      ),
      TONE.steel,
    ),
  );
  for (const sx of [-1, 1]) {
    gun.push(paint(pin(0.0034, 0.0014, sx * (half + 0.0007), -0.009, -0.084, 16), TONE.steel));
    gun.push(paint(pin(0.002, 0.0016, sx * (half + 0.0009), -0.009, -0.084, 12), TONE.bright));
  }
  gun.push(paint(pin(0.0014, 0.0012, -half - 0.0006, -0.0485, 0.056, 8), TONE.bright));
  // 弹匣井两侧：一圈凸起的边框（前后两条竖边、下沿一条横边，边上磨亮）、中间三条竖筋；上下机匣之间一道合缝线
  for (const sx of [-1, 1]) {
    const x = sx * (half + 0.0006);
    for (const u of [0.036, 0.099]) {
      ano.push(paint(block(0.0012, 0.017, 0.0028, x, -0.0435, u, 0.0003), TONE.base));
      ano.push(paint(block(0.0004, 0.017, 0.0008, x + sx * 0.0007, -0.0435, u, 0), TONE.edge));
    }
    ano.push(paint(block(0.0012, 0.0026, 0.066, x, -0.0505, 0.0675, 0.0003), TONE.base));
    for (const u of [0.052, 0.0675, 0.083]) {
      ano.push(paint(block(0.0009, 0.011, 0.0018, x, -0.0435, u, 0.0002), TONE.base));
    }
    plain.push(
      paint(block(0.0004, 0.001, 0.19, sx * (half + 0.0001), -0.0042, 0.004, 0), TONE.dark),
    );
  }
  // 下机匣下沿两条磨亮的棱（扳机前一段、弹匣井一段）
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0008, -0.038, 0.033, sx * (half - 0.0003), -0.0338), TONE.edge));
    ano.push(paint(rodZ(0.0008, -0.09, -0.046, sx * (half - 0.0003), -0.0398), TONE.edge));
  }
  // 弹匣井口的唇边磨亮
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0009, 0.031, 0.103, sx * 0.0185, -0.0562), TONE.edge));
  }
  // 左侧后段一块凹板：暗的板面、凸起的边框（边上磨亮）、四角四颗六角螺钉
  {
    const x = -half - 0.0003,
      [ua, ub, ya, yb] = [-0.079, -0.046, -0.036, -0.014];
    plain.push(
      paint(block(0.0004, yb - ya, ub - ua, x, (ya + yb) / 2, (ua + ub) / 2, 0), TONE.dark),
    );
    for (const y of [ya, yb]) {
      ano.push(
        paint(
          block(0.0014, 0.0018, ub - ua + 0.0018, x - 0.0004, y, (ua + ub) / 2, 0.0003),
          TONE.base,
        ),
      );
      ano.push(paint(rodZ(0.0006, ua, ub, x - 0.0011, y), TONE.edge));
    }
    for (const u of [ua, ub]) {
      ano.push(
        paint(block(0.0014, yb - ya, 0.0018, x - 0.0004, (ya + yb) / 2, u, 0.0003), TONE.base),
      );
    }
    for (const u of [ua + 0.004, ub - 0.004]) {
      for (const y of [ya + 0.0035, yb - 0.0035]) {
        gun.push(paint(pin(0.0019, 0.001, x - 0.0006, y, u, 6), TONE.bright));
      }
    }
  }
  // 两侧的减重凹槽（暗）和弹匣井前缘的防滑横纹
  for (const sx of [-1, 1]) {
    for (const [u, y, len] of [[-0.01, -0.021, 0.03]] as const) {
      plain.push(
        paint(
          side(
            slot(u, y, len, 0.0062),
            sx > 0 ? half - 0.0004 : -half - 0.0002,
            sx > 0 ? half + 0.0002 : -half + 0.0004,
            0,
          ),
          TONE.dark,
        ),
      );
    }
  }
  for (let i = 0; i < 5; i += 1) {
    ano.push(paint(block(0.035, 0.0014, 0.0022, 0, -0.04 - i * 0.0026, 0.1045, 0.0003), TONE.base));
  }
};

/** 握把：往后斜的聚合物握把，两侧一块细纹防滑面板，底部收口。 */
const grip = (poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const outline: P2[] = [
    [-0.046, -0.038],
    [-0.054, -0.07],
    [-0.062, -0.1],
    [-0.067, -0.124],
    [-0.074, -0.134],
    [-0.1, -0.134],
    [-0.104, -0.126],
    [-0.096, -0.094],
    [-0.09, -0.06],
    [-0.088, -0.04],
  ];
  poly.push(paint(side(outline, -0.0128, 0.0128, 0.0026), TONE.base, 0.05));
  // 防滑面板：每侧一块略凸的薄片
  const panel: P2[] = [
    [-0.06, -0.058],
    [-0.067, -0.092],
    [-0.073, -0.118],
    [-0.093, -0.118],
    [-0.088, -0.092],
    [-0.084, -0.058],
  ];
  for (const sx of [-1, 1]) {
    plain.push(
      paint(
        side(panel, sx > 0 ? 0.0128 : -0.0136, sx > 0 ? 0.0136 : -0.0128, 0.0003),
        TONE.rubber,
        0.3,
      ),
    );
  }
  poly.push(paint(block(0.022, 0.004, 0.03, 0, -0.1355, -0.087, 0.0012), TONE.dim));
};

/** 短骨架托：缓冲管上一块带颊托的托身，托底一块橡胶垫（整支枪的最后端不过 z 0.177）。 */
const stock = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  gun.push(
    paint(
      lathe(
        [
          [0, -0.098],
          [0.0145, -0.098],
          [0.0145, -0.165],
          [0.012, -0.168],
          [0, -0.168],
        ],
        0,
        0.004,
        20,
      ),
      TONE.steel,
    ),
  );
  const frame: P2[] = [
    [-0.112, 0.03],
    [-0.168, 0.034],
    [-0.172, 0.03],
    [-0.172, -0.058],
    [-0.162, -0.062],
    [-0.15, -0.04],
    [-0.13, -0.022],
    [-0.112, -0.018],
  ];
  poly.push(
    paint(
      side(frame, -0.0115, 0.0115, 0.0022, [
        [
          [-0.14, -0.012],
          [-0.156, -0.012],
          [-0.162, -0.036],
          [-0.152, -0.036],
        ],
      ]),
      TONE.base,
      0.05,
    ),
  );
  plain.push(
    paint(
      side(
        [
          [-0.172, 0.032],
          [-0.175, 0.031],
          [-0.175, -0.059],
          [-0.172, -0.06],
        ],
        -0.0125,
        0.0125,
        0.0008,
      ),
      TONE.rubber,
    ),
  );
  gun.push(paint(pin(0.0035, 0.026, 0, -0.008, -0.12, 12), TONE.steel));
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? 0.0115 : -0.0127,
      x1 = sx > 0 ? 0.0127 : -0.0115;
    // 两侧的颊托板：钨灰色（同护木），上沿一道磨亮的棱，两颗螺钉固定
    poly.push(
      paint(
        side(
          [
            [-0.118, 0.01],
            [-0.164, 0.012],
            [-0.166, 0.029],
            [-0.12, 0.026],
          ],
          x0,
          x1,
          0.0006,
        ),
        TONE.grey,
        0.06,
      ),
    );
    for (const u of [-0.126, -0.156]) {
      gun.push(paint(pin(0.0019, 0.0008, sx * 0.0131, 0.019, u, 6), TONE.bright));
    }
    poly.push(paint(rodZ(0.0007, -0.164, -0.121, sx * 0.0126, 0.0272), TONE.edge));
    // 托身后段一条钨灰侧板（在通孔后面），和颊托之间露出一道黑色
    poly.push(
      paint(
        side(
          [
            [-0.1635, -0.014],
            [-0.1695, -0.014],
            [-0.1695, -0.055],
            [-0.1645, -0.057],
          ],
          x0,
          x1,
          0.0006,
        ),
        TONE.grey,
        0.06,
      ),
    );
    // 托身下沿一个背带穿孔（暗）
    plain.push(
      paint(
        side(
          slot(-0.158, -0.047, 0.012, 0.005, 1.2),
          sx > 0 ? 0.0115 : -0.0119,
          sx > 0 ? 0.0119 : -0.0115,
          0,
        ),
        TONE.dark,
      ),
    );
  }
  // 托底橡胶垫上的横纹
  for (let i = 0; i < 7; i += 1) {
    plain.push(
      paint(block(0.025, 0.0016, 0.0012, 0, 0.022 - i * 0.012, -0.1755, 0.0003), TONE.rubber),
    );
  }
};

/** 顶部导轨：一条底座加一排齿（齿距 1 cm），一直伸到护木前端。 */
const rail = (ano: BufferGeometry[]) => {
  ano.push(
    paint(
      section(
        [
          [-0.0098, 0.034],
          [0.0098, 0.034],
          [0.0106, 0.0395],
          [-0.0106, 0.0395],
        ],
        -0.06,
        0.397,
        0.0005,
      ),
      TONE.dim,
    ),
  );
  // 导轨底座两条上棱磨亮
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0007, -0.058, 0.395, sx * 0.0104, 0.0393), TONE.edge));
  }
  // 导轨两端各一块挡块
  for (const u of [-0.057, 0.394]) {
    ano.push(paint(block(0.0226, 0.0058, 0.006, 0, 0.0412, u, 0.0012), TONE.base));
  }
  for (let u = -0.049; u < 0.382; u += 0.01) {
    ano.push(paint(block(0.0212, 0.004, 0.0046, 0, 0.0415, u, 0.0006), TONE.base));
  }
};

/**
 * 护木：侧面朝 ±x 的六角管，每块面板上一排长斜槽（侧面的刻字处留空），前端一块端板、
 * 底下一个止手块；顶部的尖角由导轨的底座盖住。
 */
const handguard = (
  ano: BufferGeometry[],
  poly: BufferGeometry[],
  gun: BufferGeometry[],
  plain: BufferGeometry[],
) => {
  const r = RIFLE.handguardR,
    thick = 0.0028,
    halfW = r * Math.tan(Math.PI / 6) - 0.0004,
    u0 = 0.102,
    u1 = 0.396;
  for (let face = 0; face < 6; face += 1) {
    const ang = (face / 6) * Math.PI * 2,
      normal = new Vector3(Math.cos(ang), Math.sin(ang), 0),
      tangent = new Vector3(-Math.sin(ang), Math.cos(ang), 0),
      sideFace = face === 0 || face === 3,
      holes: P2[][] = [];
    for (let u = 0.128; u < u1 - 0.02; u += 0.036) {
      // 侧面板在刻字的位置留出一块平面（跳过的两条槽之间，大约 u 0.18..0.255）
      if (sideFace && u > 0.165 && u < 0.245) {
        continue;
      }
      holes.push(slot(u, 0, 0.03, 0.0074, sideFace ? 0.35 : -0.35));
    }
    const plate = extrude(
      [
        [u0, -halfW],
        [u1, -halfW],
        [u1, halfW],
        [u0, halfW],
      ],
      thick,
      0.0005,
      holes,
    );
    ano.push(
      paint(
        place(plate, FWD, tangent, normal, normal.clone().multiplyScalar(r - thick)),
        TONE.grey,
      ),
    );
  }
  // 六角的每条棱上一道磨亮的边（顶上那条被导轨立筋盖住，不画）
  for (let k = 0; k < 6; k += 1) {
    const a = ((k + 0.5) / 6) * Math.PI * 2;
    if (Math.abs(a - Math.PI / 2) < 0.1) {
      continue;
    }
    const rr = r / Math.cos(Math.PI / 6) - 0.0006;
    ano.push(
      paint(rodZ(0.0009, u0 + 0.002, u1 - 0.002, Math.cos(a) * rr, Math.sin(a) * rr), TONE.edge),
    );
  }
  // 左侧前段一截小导轨（挂灯、挂激光的位置），前端一个快拆背带扣
  ano.push(paint(block(0.0026, 0.0118, 0.072, -r - 0.0013, 0, 0.334, 0.0004), TONE.base));
  for (let u = 0.302; u < 0.368; u += 0.01) {
    ano.push(paint(block(0.0022, 0.0126, 0.0046, -r - 0.0036, 0, u, 0.0005), TONE.base));
  }
  gun.push(paint(pin(0.0046, 0.0034, -r - 0.0017, 0, 0.386, 18), TONE.steel));
  plain.push(paint(pin(0.0022, 0.0006, -r - 0.0035, 0, 0.386, 12), TONE.dark));
  // 护木里面一层暗的衬管：斜槽看进去是深色，像真的开了孔
  plain.push(
    paint(
      lathe(
        [
          [0.0176, u0 + 0.003],
          [0.0176, u1 - 0.003],
        ],
        0,
        0,
        6,
      ),
      TONE.dark,
    ),
  );
  // 导轨下面的立筋，把导轨架到护木上
  ano.push(
    paint(
      section(
        [
          [-0.008, 0.018],
          [0.008, 0.018],
          [0.008, 0.0345],
          [-0.008, 0.0345],
        ],
        u0,
        u1,
        0.0006,
      ),
      TONE.base,
    ),
  );
  // 前端板：六角外形，中间穿枪管
  const hex: P2[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6,
      rr = (r + 0.0006) / Math.cos(Math.PI / 6);
    hex.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const bore: P2[] = [];
  for (let i = 0; i < 12; i += 1) {
    const a = -(i / 12) * Math.PI * 2;
    bore.push([Math.cos(a) * 0.0085, Math.sin(a) * 0.0085]);
  }
  gun.push(paint(section(hex, u1 - 0.004, u1 + 0.002, 0.0008, [bore]), TONE.steel));
  gun.push(paint(section(hex, u0 - 0.002, u0 + 0.003, 0.0008, [bore]), TONE.steel));
  // 垂直前握把（托护木那只手握着它；位置和手指一起解出来，见 hand-model.ts）：
  // 护木底下一块安装座，略往下张开的聚合物握把身，三道钨灰色防滑环，底部一块钢底盖
  ano.push(paint(block(0.016, 0.006, 0.032, 0, -0.0235, 0.28, 0.0012), TONE.base));
  poly.push(
    paint(
      new CylinderGeometry(0.0128, 0.0138, 0.07, 18).translate(...RIFLE.foregrip),
      TONE.base,
      0.05,
    ),
  );
  for (const y of [-0.047, -0.061, -0.075]) {
    poly.push(
      paint(
        new CylinderGeometry(0.0141, 0.0143, 0.0045, 18).translate(0, y, -0.28),
        TONE.grey,
        0.05,
      ),
    );
  }
  gun.push(
    paint(new CylinderGeometry(0.0146, 0.0146, 0.004, 18).translate(0, -0.0975, -0.28), TONE.steel),
  );
  // 止手块：护木底下靠前，往前斜
  poly.push(
    paint(
      side(
        [
          [0.3, -0.018],
          [0.33, -0.018],
          [0.326, -0.034],
          [0.318, -0.036],
        ],
        -0.007,
        0.007,
        0.0015,
      ),
      TONE.base,
      0.05,
    ),
  );
};

/** 枪管和制退器：制退器两侧各三个排气孔，前端倒角。 */
const barrel = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  gun.push(
    paint(
      lathe(
        [
          [0, 0.396],
          [0.0074, 0.396],
          [0.0074, 0.47],
          [0, 0.47],
        ],
        0,
        0,
        18,
      ),
      TONE.steel,
    ),
  );
  // 制退器：六角的外形，后端一圈锁紧螺母，三排侧孔、顶上两个孔，前端一圈齿冠
  gun.push(
    paint(
      lathe(
        [
          [0, 0.47],
          [0.0102, 0.47],
          [0.0108, 0.472],
          [0.0108, 0.477],
          [0.0098, 0.478],
          [0.0114, 0.48],
          [0.0118, 0.482],
          [0.0118, 0.526],
          [0.0108, 0.531],
          [0.0046, 0.531],
          [0, 0.528],
        ],
        0,
        0,
        6,
      ),
      TONE.steel,
    ),
  );
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      plain.push(
        paint(block(0.0018, 0.0074, 0.0058, sx * 0.0109, 0, 0.488 + i * 0.0115, 0), TONE.dark),
      );
    }
  }
  for (let i = 0; i < 2; i += 1) {
    plain.push(paint(block(0.0044, 0.0016, 0.0058, 0, 0.0106, 0.494 + i * 0.0115, 0), TONE.dark));
  }
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    plain.push(
      paint(
        block(0.0024, 0.0024, 0.003, Math.cos(a) * 0.0098, Math.sin(a) * 0.0098, 0.5295, 0),
        TONE.dark,
      ),
    );
  }
  plain.push(
    paint(
      lathe(
        [
          [0, 0.5306],
          [0.0036, 0.5306],
          [0, 0.5308],
        ],
        0,
        0,
        12,
      ),
      TONE.dark,
    ),
  );
};

/** 拉机柄：机匣左侧的一个折叠拉柄，前缘有防滑齿（单独一个网格，空仓换弹时被手拉着往后走）。 */
const chargingHandle = (gun: BufferGeometry[]) => {
  const [hx, hy, hz] = RIFLE.handlePos,
    u = -hz;
  gun.push(paint(block(0.009, 0.007, 0.016, hx + 0.0035, hy, u, 0.0012), TONE.steel));
  gun.push(paint(block(0.004, 0.005, 0.012, -0.0215, hy, u, 0.0008), TONE.steel));
  for (let i = 0; i < 4; i += 1) {
    gun.push(
      paint(
        block(0.0094, 0.0012, 0.0012, hx + 0.0035, hy - 0.0024 + i * 0.0016, u + 0.0082, 0.0002),
        TONE.bright,
      ),
    );
  }
};

/**
 * 红点：导轨上一块夹座，夹座上拱顶的封闭式镜身，前面一圈遮光罩，右侧调节钮、左侧电池仓、顶上一颗风偏钮。
 * 镜身的窗口和 RIFLE.window 一样大（镜片另画）。
 */
const optic = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const top = RIFLE.railTop,
    arch: P2[] = [
      [-0.0205, 0.052],
      [0.0205, 0.052],
    ];
  for (let i = 0; i <= 10; i += 1) {
    const a = (i / 10) * Math.PI;
    arch.push([Math.cos(a) * 0.0205, 0.0705 + Math.sin(a) * 0.017]);
  }
  const glass = RIFLE.window.map(([x, y]) => [x, y] as const).reverse();
  ano.push(paint(section(arch, 0.006, 0.036, 0.0004, [glass]), TONE.base));
  // 遮光罩：稍大一圈的拱，前缘斜切
  const hood = arch.map(([x, y]) => [x * 1.04, 0.052 + (y - 0.052) * 1.04] as const);
  ano.push(paint(section(hood, 0.036, 0.043, 0.0004, [glass]), TONE.base));
  // 遮光罩前缘一圈磨亮的边
  gun.push(
    paint(
      section(
        hood.map(([x, y]) => [x * 1.005, 0.052 + (y - 0.052) * 1.005] as const),
        0.0425,
        0.044,
        0.0003,
        [glass.map(([x, y]) => [x * 1.06, 0.069 + (y - 0.069) * 1.06] as const)],
      ),
      TONE.steel,
    ),
  );
  // 夹座：下宽上窄的梯形座，左侧一块夹爪和两颗内六角螺钉，右侧一根横穿螺栓配六角螺母和扳把
  ano.push(
    paint(
      section(
        [
          [-0.0158, top],
          [0.0158, top],
          [0.0142, top + 0.0086],
          [-0.0142, top + 0.0086],
        ],
        0.003,
        0.04,
        0.0006,
      ),
      TONE.base,
    ),
  );
  ano.push(paint(block(0.0036, 0.0062, 0.026, -0.0166, top + 0.0026, 0.0215, 0.0006), TONE.base));
  for (const u of [0.014, 0.029]) {
    gun.push(paint(pin(0.0019, 0.0012, -0.0186, top + 0.0028, u, 6), TONE.bright));
  }
  gun.push(paint(pin(0.0042, 0.0055, 0.0186, top + 0.0032, 0.0215, 6), TONE.steel));
  gun.push(paint(block(0.0022, 0.0034, 0.014, 0.0222, top + 0.0032, 0.0165, 0.0006), TONE.steel));
  // 调节钮和电池仓
  gun.push(paint(pin(0.0048, 0.004, 0.0225, 0.068, 0.02, 16), TONE.steel));
  gun.push(paint(pin(0.0058, 0.0045, -0.0228, 0.066, 0.02, 18), TONE.steel));
  gun.push(
    paint(new CylinderGeometry(0.0042, 0.0042, 0.004, 16).translate(0, 0.0892, -0.021), TONE.steel),
  );
  // 顶上风偏钮一圈滚花、镜身两侧各两颗螺钉、后端一圈橡胶护圈
  for (let k = 0; k < 14; k += 1) {
    const a = (k / 14) * Math.PI * 2;
    gun.push(
      paint(
        block(
          0.0009,
          0.0036,
          0.0009,
          Math.cos(a) * 0.0044,
          0.0886,
          0.021 + Math.sin(a) * 0.0044,
          0,
        ),
        TONE.bright,
      ),
    );
  }
  for (const sx of [-1, 1]) {
    gun.push(paint(pin(0.0013, 0.0008, sx * 0.0207, 0.0625, 0.0095, 6), TONE.bright));
  }
  plain.push(
    paint(
      section(
        glass.map(([x, y]) => [x * 1.13, 0.069 + (y - 0.069) * 1.13] as const),
        0.0035,
        0.0062,
        0.0004,
        [glass.map(([x, y]) => [x * 1.04, 0.069 + (y - 0.069) * 1.04] as const)],
      ),
      TONE.rubber,
    ),
  );
  // 镜身后端一圈暗面，让窗口的边看得出厚度
  plain.push(
    paint(
      section(
        glass.map(([x, y]) => [x * 1.08, 0.069 + (y - 0.069) * 1.08] as const),
        0.0055,
        0.0062,
        0,
        [glass],
      ),
      TONE.dark,
    ),
  );
};

/**
 * 枪机：圆柱机体，前端细一圈的机头和一圈六个闭锁凸笋，顶上导气键和凸轮销，右侧抽壳钩。
 * 静止时机头顶进枪管尾；开火时整块沿 +z 后坐 RIFLE.boltTravel。
 */
const BOLT_Y = 0.006;
const bolt = (parts: BufferGeometry[]) => {
  const alongZ = (r: number, len: number, u: number, seg = 18) =>
    new CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).translate(0, BOLT_Y, -u);
  parts.push(paint(alongZ(0.0108, 0.1, -0.002), TONE.bright));
  parts.push(paint(alongZ(0.0074, 0.014, 0.055), TONE.bright));
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2;
    parts.push(
      paint(
        block(
          0.0032,
          0.0032,
          0.004,
          Math.cos(a) * 0.0082,
          BOLT_Y + Math.sin(a) * 0.0082,
          0.06,
          0.0004,
        ),
        TONE.steel,
      ),
    );
  }
  parts.push(paint(block(0.0062, 0.0058, 0.042, 0, BOLT_Y + 0.0128, 0.006, 0.0008), TONE.steel));
  parts.push(
    paint(
      new CylinderGeometry(0.0026, 0.0026, 0.008, 10).translate(0, BOLT_Y + 0.011, -0.03),
      TONE.steel,
    ),
  );
  parts.push(paint(block(0.0026, 0.0034, 0.016, 0.0102, BOLT_Y + 0.002, 0.05, 0.0004), TONE.steel));
};

/**
 * 弹匣（以弹匣组为原点，往下共 0.212 m）：上段 6 cm 竖直，下段整体往前倾 0.2 rad（直的，不是弧）。
 * 下段两侧各一块椭圆凸起的握持面和两道横向防滑带，右侧上段一条余弹窗，底部一块随下段倾斜的托底板。
 */
export const MAG = { len: 0.212, upper: 0.06, rake: 0.2, half: 0.0112, depth: 0.03 } as const;
const magazine = (parts: BufferGeometry[]) => {
  const d = MAG.depth,
    lowerLen = MAG.len - MAG.upper,
    /** 下段的局部几何（原点在折点、往 −y 延伸）转到弹匣坐标。 */
    tilt = (geo: BufferGeometry) => geo.rotateX(MAG.rake).translate(0, -MAG.upper, 0);
  parts.push(
    paint(
      side(
        [
          [-d, -MAG.upper - 0.004],
          [d, -MAG.upper - 0.004],
          [d, 0.002],
          [-d, 0.002],
        ],
        -MAG.half,
        MAG.half,
        0.0016,
      ),
      TONE.base,
      0.06,
    ),
  );
  parts.push(
    paint(
      tilt(
        side(
          [
            [-d, -lowerLen],
            [d, -lowerLen],
            [d, 0.008],
            [-d, 0.008],
          ],
          -MAG.half,
          MAG.half,
          0.0016,
        ),
      ),
      TONE.base,
      0.06,
    ),
  );
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? MAG.half : -MAG.half - 0.0012,
      x1 = sx > 0 ? MAG.half + 0.0012 : -MAG.half;
    // 椭圆握持面
    const oval: P2[] = [];
    for (let k = 0; k < 20; k += 1) {
      const a = (k / 20) * Math.PI * 2;
      oval.push([Math.cos(a) * 0.022, -0.07 + Math.sin(a) * 0.034]);
    }
    parts.push(paint(tilt(side(oval, x0, x1, 0.0005)), TONE.base, 0.1));
    for (const y of [-0.122, -0.132]) {
      parts.push(
        paint(
          tilt(
            side(
              [
                [-0.026, y - 0.0016],
                [0.026, y - 0.0016],
                [0.026, y + 0.0016],
                [-0.026, y + 0.0016],
              ],
              x0,
              x1,
              0.0004,
            ),
          ),
          TONE.base,
          0.1,
        ),
      );
    }
  }
  // 右侧余弹窗：一条暗的竖缝，在弹匣露出机匣的那一截上
  parts.push(
    paint(
      side(
        [
          [-0.004, -0.058],
          [0.0, -0.058],
          [0.0, -0.036],
          [-0.004, -0.036],
        ],
        MAG.half - 0.0002,
        MAG.half + 0.0004,
        0,
      ),
      TONE.dark,
    ),
  );
  // 托底板：随下段倾斜，前端多出一个拉手
  parts.push(
    paint(
      tilt(
        side(
          [
            [-d - 0.004, -lowerLen - 0.009],
            [d + 0.011, -lowerLen - 0.009],
            [d + 0.014, -lowerLen - 0.004],
            [d + 0.008, -lowerLen + 0.002],
            [-d - 0.004, -lowerLen + 0.002],
          ],
          -MAG.half - 0.0022,
          MAG.half + 0.0022,
          0.0014,
        ),
      ),
      TONE.dim,
    ),
  );
  // 供弹口：两条往里卷的唇
  for (const sx of [-1, 1]) {
    parts.push(
      paint(
        section(
          [
            [sx * MAG.half, 0.0],
            [sx * 0.0064, 0.0],
            [sx * 0.0064, 0.0036],
            [sx * 0.0078, 0.0058],
            [sx * MAG.half, 0.0058],
          ] as P2[],
          -0.026,
          0.022,
          0.0005,
        ),
        TONE.base,
      ),
    );
  }
};

/**
 * 弹匣口那发子弹：按尺寸算出来的弹壳（底缘、抽壳槽、锥形弹身、肩、弹颈）和尖头弹头（切线卵形）。
 * 只在弹匣在枪上、换弹拿着新弹匣时露出来。
 */
const cartridgeProfile = (): { brass: P2[]; copper: P2[] } => {
  const base = -0.019,
    rim = 0.0048,
    groove = 0.0039,
    body0 = 0.0048,
    body1 = 0.0045,
    shoulder = 0.012,
    neckR = 0.0032,
    neckEnd = 0.0172,
    tip = 0.0335,
    bulletR = 0.0029;
  const brass: P2[] = [
    [0, base],
    [rim, base],
    [rim, base + 0.0012],
    [groove, base + 0.0016],
    [groove, base + 0.0028],
    [body0, base + 0.0034],
    [body1, shoulder - 0.0035],
    [neckR, shoulder],
    [neckR, neckEnd],
  ];
  // 切线卵形：半径 R 的圆弧从弹颈处的 bulletR 收到尖
  const len = tip - neckEnd,
    R = (bulletR ** 2 + len ** 2) / (2 * bulletR),
    copper: P2[] = [];
  for (let k = 0; k <= 8; k += 1) {
    const t = (k / 8) * len,
      r = Math.max(0, Math.sqrt(Math.max(0, R * R - t * t)) - (R - bulletR));
    copper.push([r, neckEnd + t]);
  }
  return { brass, copper };
};
const round = (parts: BufferGeometry[]) => {
  const { brass, copper } = cartridgeProfile();
  parts.push(paint(lathe(brass, 0, 0.005, 14), TONE.brass));
  parts.push(paint(lathe(copper, 0, 0.005, 14), TONE.copper));
};

/** 整支枪的几何体（每次调用新建）。 */
export function buildRifleModel(): RifleGeometries {
  const ano: BufferGeometry[] = [],
    gun: BufferGeometry[] = [],
    poly: BufferGeometry[] = [],
    plain: BufferGeometry[] = [],
    boltParts: BufferGeometry[] = [],
    magParts: BufferGeometry[] = [],
    roundParts: BufferGeometry[] = [],
    handleParts: BufferGeometry[] = [];
  upperReceiver(ano, gun, plain);
  lowerReceiver(ano, gun, plain);
  grip(poly, plain);
  stock(poly, gun, plain);
  rail(ano);
  handguard(ano, poly, gun, plain);
  barrel(gun, plain);
  chargingHandle(handleParts);
  optic(ano, gun, plain);
  bolt(boltParts);
  magazine(magParts);
  round(roundParts);
  return {
    ano: merge(ano),
    gun: merge(gun),
    poly: merge(poly),
    plain: merge(plain),
    bolt: merge(boltParts),
    mag: merge(magParts),
    round: merge(roundParts),
    handle: merge(handleParts),
  };
}
