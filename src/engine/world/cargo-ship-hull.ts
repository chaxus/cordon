/**
 * 货轮的船体：三道漆（红色防污漆、黑色水线带、深绿船壳）的外壳，平底，方尾封板，主甲板和艏楼甲板，艏楼舷墙，
 * 水下的球鼻艏、尾鳍、舵和露出水面一截的螺旋桨。船形见 cargo-ship-kit.ts。
 */
import { box, lathe, pose, slab, smooth, type PropBuilder, type RGB, type V3 } from '../props/kit';
import { BufferAttribute, BufferGeometry, Vector3 } from '../three/binds';
import {
  ANTIFOUL,
  BOOT_TOP,
  CLEAN,
  DECK,
  DECK_GREY,
  HOUSE_WHITE,
  HULL_GREEN,
  KEEL,
  PAINT,
  SHIP,
  WATERLINE,
  WEATHERED,
  clampU,
  deckAt,
  halfBreadth,
  shellTop,
  stemU,
  sternU,
  zOf,
} from './cargo-ship-kit';

/** 沿船长取的截面（u）：两头密；艏楼后壁（u 106）、船尾舷墙前端（u 8）两边各一个，舷墙在这里断开。 */
const STATIONS = [
  0,
  0.5,
  1,
  2,
  3,
  4,
  5,
  6.5,
  SHIP.poop.to - 0.01,
  SHIP.poop.to,
  10,
  12,
  14,
  17,
  20,
  23,
  26,
  30,
  36,
  42,
  48,
  54,
  60,
  66,
  72,
  78,
  84,
  87,
  90,
  93,
  96,
  99,
  102,
  104,
  SHIP.forecastle.from - 0.01,
  SHIP.forecastle.from,
  108,
  110,
  112,
  113,
  114,
  115,
  116,
  117,
  118,
  119,
  119.6,
  120,
];

/** 一行（沿船长）的高：可以随 u 变（甲板以上那几行跟着舷弧、艏楼走）。 */
type Row = (u: number) => number;
const at =
  (y: number): Row =>
  () =>
    y;
/** 甲板以上：从主甲板高（船中舷边）到船壳上沿，按比例取。 */
const above =
  (k: number): Row =>
  (u) =>
    DECK + (shellTop(u) - DECK) * k;

/** 三道漆各自的行：每道漆单独一条带，带与带之间的点重合（smooth 把法线接上）。 */
const BANDS: ReadonlyArray<{ color: RGB; rows: Row[] }> = [
  {
    color: ANTIFOUL,
    rows: [
      at(KEEL),
      at(KEEL + 0.12),
      at(KEEL + 0.45),
      at(KEEL + 0.9),
      at(KEEL + SHIP.bilge),
      at(-2.4),
      at(WATERLINE),
      at(-0.6),
      at(0.4),
      at(0.8),
      at(1.0),
      at(SHIP.transomY - 0.1),
      at(SHIP.transomY),
      at(PAINT.antifoul),
    ],
  },
  { color: BOOT_TOP, rows: [at(PAINT.antifoul), at(PAINT.bootTop)] },
  {
    color: HULL_GREEN,
    rows: [at(PAINT.bootTop), at(3.4), at(4.6), above(0), above(0.5), above(1)],
  },
];

/**
 * 一张网格面：rows[i][j]（i 沿截面、j 沿截面里的点）。三角形的朝向按 out（朝外的大致方向）自动定，
 * 贴图坐标按米（u 沿 z，v 沿 y + x）。
 */
const sheet = (rows: V3[][], out: V3): BufferGeometry => {
  const n = rows.length,
    m = rows[0]!.length,
    pos: number[] = [],
    uv: number[] = [];
  for (const row of rows)
    for (const p of row) {
      pos.push(...p);
      uv.push(p[2], p[1] + p[0]);
    }
  const index: number[] = [];
  for (let i = 0; i < n - 1; i += 1)
    for (let j = 0; j < m - 1; j += 1) {
      const a = i * m + j,
        b = a + m;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  // 找一个不退化的三角形，看它的法线和 out 是不是同向，不是就整张翻过来
  const v = (k: number) => new Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  for (let t = 0; t < index.length; t += 3) {
    const a = v(index[t]!),
      nrm = v(index[t + 1]!)
        .sub(a)
        .cross(v(index[t + 2]!).sub(a));
    if (nrm.lengthSq() < 1e-8) continue;
    if (nrm.dot(new Vector3(...out)) < 0)
      for (let k = 0; k < index.length; k += 3) {
        const tmp = index[k + 1]!;
        index[k + 1] = index[k + 2]!;
        index[k + 2] = tmp;
      }
    break;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(index);
  return smooth(geo);
};

const hullPaint = (b: PropBuilder, geo: BufferGeometry, color: RGB, wear: object = WEATHERED) =>
  b.add('hull_plate', geo, color, wear);

/** 船壳在 (u, y) 处、s 舷（−1 右舷、+1 左舷）的点（u 夹到船体前后边界里）。 */
export const shellPoint = (u: number, y: number, s: number): V3 => {
  const uu = clampU(u, y);
  return [SHIP.x + s * halfBreadth(uu, y), y, zOf(uu)];
};

/** 船壳上 (u, y) 处、s 舷往外 off 的点，和让贴在那里的平面朝外的转角。 */
export const onHull = (u: number, y: number, s: number, off = 0.03) => {
  const a = shellPoint(u - 0.3, y, s),
    c = shellPoint(u + 0.3, y, s),
    tx = c[0] - a[0],
    tz = c[2] - a[2],
    len = Math.hypot(tx, tz) || 1,
    nx = (s < 0 ? -tz : tz) / len,
    nz = (s < 0 ? tx : -tx) / len,
    p = shellPoint(u, y, s);
  return { p: [p[0] + nx * off, y, p[2] + nz * off] as V3, ry: Math.atan2(nx, nz) };
};

/** 外壳：两舷各三道漆。 */
const shell = (b: PropBuilder) => {
  for (const s of [-1, 1])
    for (const { color, rows } of BANDS)
      hullPaint(
        b,
        sheet(
          STATIONS.map((u) => rows.map((row) => shellPoint(u, row(u), s))),
          [s, 0, 0],
        ),
        color,
      );
};

/** 船底：龙骨高的平底，从右舷舭部到左舷舭部。 */
const bottom = (b: PropBuilder) => {
  const xs = STATIONS.filter((u) => u > sternU(KEEL) && u < stemU(KEEL)),
    us = [sternU(KEEL), ...xs, stemU(KEEL)];
  hullPaint(
    b,
    sheet(
      us.map((u) => [-1, 0, 1].map((k) => [SHIP.x + k * halfBreadth(u, KEEL), KEEL, zOf(u)] as V3)),
      [0, -1, 0],
    ),
    ANTIFOUL,
  );
};

/** 一块横向的板（在 u 处）的外形 (x 离中线, y)：两边跟着船壳，从 lo 到 hi；顶边按甲板拱起 camber。 */
const crossPlate = (u: number, lo: number, hi: number, camber = 0) => {
  const ys = Array.from({ length: 6 }, (_, i) => lo + ((hi - lo) * i) / 5),
    w = halfBreadth(u, hi),
    top = [0.75, 0.5, 0.25, 0, -0.25, -0.5, -0.75].map(
      (k) => [k * w, hi + camber * (1 - k * k)] as const,
    );
  return [
    ...ys.map((y) => [-halfBreadth(u, y), y] as const),
    ...top.toReversed(),
    ...ys.toReversed().map((y) => [halfBreadth(u, y), y] as const),
  ];
};

/**
 * 方尾封板：封板底到舷墙顶，两边跟着船壳，和舷侧一样三道漆。
 * 封板底下的船底往前收进尾鳍，两舷的船壳在中线上收到一点，中间留下的那块三角（封板底边两角和这一点）单独补上。
 */
const transom = (b: PropBuilder) => {
  const z = zOf(0) + 0.03,
    plate = (lo: number, hi: number, color: RGB) =>
      hullPaint(b, pose(slab(crossPlate(0, lo, hi), 0.06), { p: [SHIP.x, 0, z] }), color);
  plate(SHIP.transomY, PAINT.antifoul, ANTIFOUL);
  plate(PAINT.antifoul, PAINT.bootTop, BOOT_TOP);
  plate(PAINT.bootTop, shellTop(0), HULL_GREEN);
  const tip = shellPoint(0, SHIP.transomY - 0.1, 1);
  hullPaint(
    b,
    sheet(
      [
        [shellPoint(0, SHIP.transomY, -1), shellPoint(0, SHIP.transomY, 1)],
        [tip, tip],
      ],
      [0, -1, 0],
    ),
    ANTIFOUL,
  );
};

/** 一块甲板：u0 到 u1 的截面上，舷边到舷边，中间按梁拱拱起。 */
const deckSheet = (us: readonly number[], y: (u: number) => number) =>
  sheet(
    us.map((u) => {
      const yy = y(u),
        uu = clampU(u, yy),
        w = halfBreadth(uu, yy);
      return [-1, -0.5, 0, 0.5, 1].map(
        (k) => [SHIP.x + k * w, yy + SHIP.camber * (1 - k * k), zOf(uu)] as V3,
      );
    }),
    [0, 1, 0],
  );

/** 甲板：主甲板（船尾到艏楼前沿），艏楼甲板，艏楼后壁。 */
const decks = (b: PropBuilder) => {
  const fc = SHIP.forecastle.from,
    main = STATIONS.filter((u) => u < fc),
    fore = STATIONS.filter((u) => u >= fc);
  hullPaint(b, deckSheet(main, deckAt), DECK_GREY, CLEAN);
  hullPaint(b, deckSheet(fore, deckAt), DECK_GREY, CLEAN);
  b.add(
    'paint_white',
    pose(slab(crossPlate(fc, deckAt(fc - 0.01), deckAt(fc), SHIP.camber), 0.08), {
      p: [SHIP.x, 0, zOf(fc) - 0.04],
    }),
    HOUSE_WHITE,
    CLEAN,
  );
};

/**
 * 舷墙（艏楼一段、船尾系泊甲板一段）：外面就是船壳，里面一层白色内板（离船壳 0.14 m，到首柱处收在中线上），
 * 顶上一道压条，靠船中那头封口。end 是封口的那个截面。
 */
const bulwark = (b: PropBuilder, us: readonly number[], end: number) => {
  const t = 0.14;
  for (const s of [-1, 1]) {
    const inner = (u: number, y: number): V3 => {
      const uu = clampU(u, y);
      return [SHIP.x + s * Math.max(0, halfBreadth(uu, y) - t), y, zOf(uu)];
    };
    hullPaint(
      b,
      sheet(
        us.map((u) => [inner(u, deckAt(u)), inner(u, shellTop(u))]),
        [-s, 0, 0],
      ),
      HOUSE_WHITE,
      CLEAN,
    );
    hullPaint(
      b,
      sheet(
        us.map((u) => [inner(u, shellTop(u)), shellPoint(u, shellTop(u), s)]),
        [0, 1, 0],
      ),
      HOUSE_WHITE,
      CLEAN,
    );
    const h = shellTop(end) - deckAt(end),
      p = shellPoint(end, deckAt(end), s),
      dz = end > SHIP.length / 2 ? 0.05 : -0.05;
    hullPaint(
      b,
      pose(box(t, h, 0.1, Infinity), { p: [p[0] - (s * t) / 2, deckAt(end) + h / 2, p[2] + dz] }),
      HOUSE_WHITE,
      CLEAN,
    );
  }
};

/** 球鼻艏：一个往前伸出首柱的椭球，顶部刚好碰到水面（压载时球鼻艏的顶露出一点）。 */
const bulb = (b: PropBuilder) => {
  const len = 3.8,
    r = 1.55,
    profile = Array.from({ length: 13 }, (_, i) => {
      const t = -1 + (2 * i) / 12;
      return [r * Math.sqrt(Math.max(0, 1 - t * t)), t * len] as const;
    });
  hullPaint(
    b,
    pose(lathe(profile, 20), {
      p: [SHIP.x, WATERLINE - r + 0.12, zOf(115.6)],
      r: [Math.PI / 2, 0, 0],
      s: [0.82, 1, 1],
    }),
    ANTIFOUL,
  );
};

/** 船尾往前收的船底在中线上的高（sternU 的反函数）。 */
const runY = (u: number) => {
  const t = Math.min(1, Math.max(0, u / SHIP.runKeel));
  return SHIP.transomY - (SHIP.transomY - KEEL) * t ** (1 / 0.7);
};

/** 尾鳍（中线上一块竖板，填在龙骨线和往上收的船底之间）和舵。 */
const stern = (b: PropBuilder) => {
  const along = { r: [0, -Math.PI / 2, 0] as V3 },
    skeg = [7, 10, 14, 18, 22, SHIP.runKeel + 0.5].map((u) => [u, runY(u) + 0.3] as const);
  hullPaint(
    b,
    pose(slab([[7, KEEL], [SHIP.runKeel + 0.5, KEEL], ...skeg.toReversed()], 0.5), {
      p: [SHIP.x, 0, SHIP.sternZ],
      ...along,
    }),
    ANTIFOUL,
  );
  const rudder = [
    [1.0, KEEL + 0.35],
    [3.6, KEEL + 0.35],
    [3.4, runY(3.4) + 0.2],
    [1.2, SHIP.transomY - 0.05],
  ] as const;
  hullPaint(b, pose(slab(rudder, 0.45), { p: [SHIP.x, 0, SHIP.sternZ], ...along }), ANTIFOUL);
};

/** 螺旋桨的轴心高、桨毂的 z。 */
const PROP = { y: -2.7, z: zOf(5.2) };

/** 桨毂（往后收尖的导流帽）和尾轴架（接到尾鳍上）。 */
const hub = (b: PropBuilder) => {
  const hubY = PROP.y,
    hubZ = PROP.z;
  b.add(
    'steel_dark',
    pose(
      lathe(
        [
          [0.01, -0.6],
          [0.36, -0.4],
          [0.4, 0.3],
          [0.5, 0.6],
        ],
        16,
      ),
      { p: [SHIP.x, hubY, hubZ + 0.1], r: [Math.PI / 2, 0, 0] },
    ),
  );
  hullPaint(
    b,
    pose(
      lathe(
        [
          [0.4, -1.3],
          [0.55, 0],
          [0.5, 1.3],
        ],
        14,
      ),
      {
        p: [SHIP.x, hubY, zOf(7.2)],
        r: [Math.PI / 2, 0, 0],
      },
    ),
    ANTIFOUL,
  );
};

/** 螺旋桨：四片桨叶，每片按螺距斜着装在桨毂上；压载时上面的桨叶露出水面。 */
const propeller = (b: PropBuilder) => {
  const blade = [
    [0, 0.3],
    [0.28, 0.6],
    [0.38, 1.1],
    [0.3, 1.55],
    [0.08, 1.8],
    [-0.12, 1.65],
    [-0.2, 1.1],
    [-0.12, 0.55],
  ] as const;
  for (let k = 0; k < 4; k += 1) {
    const geo = pose(slab(blade, 0.05), { r: [0, 0.55, 0] });
    b.add(
      'brass',
      pose(geo, { p: [SHIP.x, PROP.y, PROP.z], r: [0, 0, 0.4 + (k * Math.PI) / 2] }),
      [0.75, 0.62, 0.42],
      CLEAN,
    );
  }
};

/** 船体（不含甲板上的东西）。 */
export const buildHull = (b: PropBuilder) => {
  shell(b);
  bottom(b);
  transom(b);
  decks(b);
  bulwark(
    b,
    STATIONS.filter((u) => u >= SHIP.forecastle.from),
    SHIP.forecastle.from,
  );
  bulwark(
    b,
    STATIONS.filter((u) => u < SHIP.poop.to),
    SHIP.poop.to - 0.01,
  );
  bulb(b);
  stern(b);
  hub(b);
  propeller(b);
};
