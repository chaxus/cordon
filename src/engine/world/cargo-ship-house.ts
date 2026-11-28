/**
 * 货轮船尾的上层建筑：五层生活楼（每层的窗、门、外挑甲板和栏杆，后面外梯），驾驶室和两侧的桥楼翼，
 * 驾驶室顶上的雷达桅（两台雷达会转）、卫星天线罩，生活楼后面的烟囱，船尾斜架上的自由降落救生艇，两舷的艇甲板
 * （左舷救助艇和吊艇架、救生筏），右舷前面的物料吊，船尾的系泊甲板。
 */
import {
  bevelBox,
  box,
  cyl,
  lathe,
  pose,
  rod,
  slab,
  type PropBuilder,
  type V3,
} from '../props/kit';
import { Group, type BufferGeometry } from '../three/binds';
import { bitts, chock, railAlong, winch } from './cargo-ship-deck';
import {
  CLEAN,
  FAIRLEADS,
  HOUSE,
  HOUSE_WHITE,
  HULL_GREEN,
  NAME,
  PAINTED_TEXT,
  SHIP,
  UNTINTED,
  WEATHERED,
  dark,
  deckAt,
  deckTop,
  galv,
  shellTop,
  zOf,
} from './cargo-ship-kit';

const white = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('paint_white', geo, HOUSE_WHITE, { ...CLEAN, streaks: 0.45 });
const yellow = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('paint_yellow', geo, [1, 0.95, 0.85], WEATHERED);
const orange = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('paint_orange', geo, [1.15, 1, 1], CLEAN);
const glass = (b: PropBuilder, geo: BufferGeometry) => b.add('glass', geo, UNTINTED, CLEAN);
const ALONG_Z = { r: [Math.PI / 2, 0, 0] as V3 };

/** 生活楼底（甲板）高，每层层高。 */
const BASE = deckAt(HOUSE.u1) - 0.05;
const STOREY = 2.8;
/**
 * 五层：后端 u、前端 u、半宽。下面两层往上一层后端往前收，让出一条外挑甲板。
 * 层数定的是驾驶台眼高（约 21 m）：从那里往前看，甲板上的箱子挡住的水面不超过两倍船长（SOLAS 的要求，见 cargo-ship-deck.ts 的 STACK_TIERS）。
 */
const STOREYS = [
  { u0: HOUSE.u0, u1: HOUSE.u1, half: 8.0 },
  { u0: 9.5, u1: HOUSE.u1, half: 8.0 },
  { u0: 11, u1: 21.6, half: 7.8 },
  { u0: 11, u1: 21.4, half: 7.7 },
  { u0: 11, u1: 21.2, half: 7.6 },
] as const;
const TOP = STOREYS[STOREYS.length - 1]!;
/** 驾驶室：后端、前端、半宽、高；桥楼翼伸到哪里（半宽）。 */
const BRIDGE = { u0: 15.5, u1: 21, half: 6.2, h: 2.9, wing: 9.6 };
const floorOf = (i: number) => BASE + i * STOREY;
/** 艇甲板的前后（u）和横向范围（离中线）。 */
const BOAT_DECK = { u0: 10, u1: 19.6, inner: 7.9, outer: 10.1 };
const BRIDGE_Y = floorOf(STOREYS.length);
/** 驾驶室顶（罗经甲板）的高。 */
export const ROOF_Y = BRIDGE_Y + BRIDGE.h;

/** 一面墙上的一排窗：沿 along 方向从 a 到 c，间距 step，窗大小 w × h；随机一些窗亮着灯。 */
const windows = (
  b: PropBuilder,
  a: V3,
  c: V3,
  step: number,
  w: number,
  h: number,
  facing: number,
) => {
  const len = Math.hypot(c[0] - a[0], c[2] - a[2]),
    n = Math.max(1, Math.floor(len / step));
  for (let k = 0; k <= n; k += 1) {
    const t = k / n,
      p: V3 = [a[0] + (c[0] - a[0]) * t, a[1], a[2] + (c[2] - a[2]) * t],
      geo = pose(box(w, h, 0.04, Infinity), { p, r: [0, facing, 0] });
    if (b.rand() < 0.3) b.glow(geo, 0xffd9a8, 1.6);
    else glass(b, geo);
  }
};

/** 后墙的门：开在下面一层露天的外挑甲板上（后墙和下面一层齐平的就不开门）。 */
const aftDoors = (b: PropBuilder, i: number, y: number, z0: number) => {
  const below = STOREYS[i - 1];
  if (below && below.u0 >= STOREYS[i]!.u0 - 0.5) return;
  for (const s of [-1, 1])
    dark(b, pose(box(0.9, 2.0, 0.05, Infinity), { p: [SHIP.x + s * 2.2, y + 1.0, z0 - 0.02] }));
};

/** 一层生活楼：墙体、四面的窗、后墙的门，顶上外挑的甲板和露天那几边的栏杆。 */
const tier = (b: PropBuilder, i: number) => {
  const { u0, u1, half } = STOREYS[i]!,
    y = floorOf(i),
    z0 = zOf(u0),
    z1 = zOf(u1),
    wy = y + 1.5,
    x0 = SHIP.x - half,
    x1 = SHIP.x + half;
  white(
    b,
    pose(bevelBox(2 * half, STOREY, u1 - u0, 0.04), { p: [SHIP.x, y + STOREY / 2, (z0 + z1) / 2] }),
  );
  white(
    b,
    pose(box(2 * half + 0.6, 0.15, u1 - u0 + 0.6, 4), {
      p: [SHIP.x, y + STOREY + 0.07, (z0 + z1) / 2],
    }),
  );
  windows(b, [x0 + 1.2, wy, z1 + 0.02], [x1 - 1.2, wy, z1 + 0.02], 1.8, 1.1, 0.9, 0);
  for (const s of [-1, 1])
    windows(
      b,
      [SHIP.x + s * (half + 0.02), wy, z0 + 1.2],
      [SHIP.x + s * (half + 0.02), wy, z1 - 1.2],
      2.2,
      1.0,
      0.8,
      Math.PI / 2,
    );
  aftDoors(b, i, y, z0);
  const next = STOREYS[i + 1],
    deck = y + STOREY + 0.15,
    back = z0 - 0.28,
    upTo = next ? zOf(next.u0) : zOf(BRIDGE.u0),
    // 一层顶的两舷接着艇甲板，栏杆到艇甲板为止
    side = i === 1 ? Math.min(upTo, zOf(BOAT_DECK.u0)) : upTo;
  if (upTo > back + 0.5) {
    railAlong(b, [
      [x0 - 0.28, deck, side],
      [x0 - 0.28, deck, back],
      [x1 + 0.28, deck, back],
      [x1 + 0.28, deck, side],
    ]);
    // 外梯贴着上一层外挑甲板的后沿，上去就是上一层的顶
    if (next) stair(b, SHIP.x + 4.2, SHIP.x + 5.9, deck, deck + STOREY, upTo - 0.3 - 0.45);
  }
};

/** 外梯：沿 x 的一段陡梯（两根梯梁、踏板、扶手），从 (x0, y0) 上到 (x1, y1)，在 z 处。 */
const stair = (b: PropBuilder, x0: number, x1: number, y0: number, y1: number, z: number) => {
  for (const dz of [-0.4, 0.4]) {
    galv(b, rod([x0, y0, z + dz], [x1, y1, z + dz], 0.04, 4));
    galv(b, rod([x0, y0 + 1, z + dz], [x1, y1 + 1, z + dz], 0.02, 4));
  }
  for (let k = 1; k < 10; k += 1) {
    const t = k / 10;
    galv(
      b,
      pose(box(0.22, 0.03, 0.8, Infinity), { p: [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z] }),
    );
  }
};

/** 桥楼翼：驾驶室两侧伸出去的甲板，前面和翼端的挡风板，斜撑到下面一层，翼端操纵台。 */
const wings = (b: PropBuilder) => {
  const { u1, half, wing } = BRIDGE,
    y = BRIDGE_Y,
    wz = zOf(u1) - 1.3;
  for (const s of [-1, 1]) {
    const mid = SHIP.x + (s * (wing + half)) / 2;
    white(b, pose(box(wing - half, 0.18, 2.6, 4), { p: [mid, y, wz] }));
    white(b, pose(box(wing - half, 1.1, 0.06, Infinity), { p: [mid, y + 0.64, wz + 1.27] }));
    white(b, pose(box(0.06, 1.1, 2.6, Infinity), { p: [SHIP.x + s * wing, y + 0.64, wz] }));
    white(
      b,
      rod(
        [SHIP.x + s * (wing - 0.3), y - 0.1, wz],
        [SHIP.x + s * (TOP.half - 0.1), y - 1.8, wz],
        0.1,
        6,
      ),
    );
    b.add(
      'polymer_black',
      pose(bevelBox(0.5, 1.0, 0.6, 0.03), { p: [SHIP.x + s * (wing - 0.6), y + 0.6, wz + 0.6] }),
      UNTINTED,
      CLEAN,
    );
  }
};

/** 驾驶室：墙、前面一整排窗（窗框）、两侧和后面的窗；顶上的罗经甲板和栏杆。 */
const wheelhouse = (b: PropBuilder) => {
  const { u0, u1, half, h } = BRIDGE,
    y = BRIDGE_Y,
    z0 = zOf(u0),
    z1 = zOf(u1),
    r = ROOF_Y + 0.15;
  white(b, pose(bevelBox(2 * half, h, u1 - u0, 0.04), { p: [SHIP.x, y + h / 2, (z0 + z1) / 2] }));
  glass(b, pose(box(2 * half - 0.3, 1.25, 0.05, Infinity), { p: [SHIP.x, y + 1.85, z1 + 0.02] }));
  for (let x = -half + 0.15; x <= half - 0.1; x += 1.18)
    white(b, pose(box(0.07, 1.3, 0.07, Infinity), { p: [SHIP.x + x, y + 1.85, z1 + 0.04] }));
  for (const s of [-1, 1])
    windows(
      b,
      [SHIP.x + s * (half + 0.02), y + 1.8, z0 + 0.9],
      [SHIP.x + s * (half + 0.02), y + 1.8, z1 - 0.9],
      1.4,
      1.0,
      1.1,
      Math.PI / 2,
    );
  windows(
    b,
    [SHIP.x - half + 1, y + 1.8, z0 - 0.02],
    [SHIP.x + half - 1, y + 1.8, z0 - 0.02],
    1.6,
    1.0,
    1.0,
    0,
  );
  white(
    b,
    pose(box(2 * half + 0.4, 0.15, u1 - u0 + 0.5, 4), {
      p: [SHIP.x, ROOF_Y + 0.07, (z0 + z1) / 2],
    }),
  );
  railAlong(b, [
    [SHIP.x - half - 0.2, r, z0 - 0.2],
    [SHIP.x - half - 0.2, r, z1 + 0.2],
    [SHIP.x + half + 0.2, r, z1 + 0.2],
    [SHIP.x + half + 0.2, r, z0 - 0.2],
    [SHIP.x - half - 0.2, r, z0 - 0.2],
  ]);
};

/** 生活楼前脸顶层写船名，右舷侧面写 IMO 号。 */
const houseNames = (b: PropBuilder) => {
  b.label(
    NAME.ship,
    0.75,
    { p: [SHIP.x, floorOf(STOREYS.length - 1) + 2.45, zOf(TOP.u1) + 0.03] },
    PAINTED_TEXT,
  );
  b.label(
    NAME.imo,
    0.55,
    { p: [SHIP.x - STOREYS[2].half - 0.03, floorOf(2) + 2.35, zOf(18)], r: [0, -Math.PI / 2, 0] },
    PAINTED_TEXT,
  );
};

/**
 * 雷达桅：驾驶室顶上一根桅杆，中间一个往前伸的平台（X 波段雷达坐在平台前头的底座上，转起来扫不到桅杆和栏杆），
 * 信号横桁（拉索往前落到驾驶室顶）、桅顶灯座；右后方一根短柱上 S 波段雷达；卫星天线罩、鞭状天线。
 * 返回两台雷达转轴的位置（X 波段、S 波段）和桅顶灯的位置。
 */
const mast = (b: PropBuilder) => {
  const u = 17.6,
    z = zOf(u),
    y0 = ROOF_Y + 0.15,
    top = y0 + 6.5,
    deck = y0 + 3.4,
    pz = zOf(18.4),
    xPivot: V3 = [SHIP.x, deck + 1.35, zOf(19.2)];
  white(b, pose(cyl(0.14, 0.26, top - y0, 12, false, 2), { p: [SHIP.x, (y0 + top) / 2, z] }));
  white(b, pose(box(1.8, 0.12, 3.4, Infinity), { p: [SHIP.x, deck, pz] }));
  railAlong(b, [
    [SHIP.x - 0.9, deck + 0.06, pz - 1.7],
    [SHIP.x - 0.9, deck + 0.06, pz + 1.7],
    [SHIP.x + 0.9, deck + 0.06, pz + 1.7],
    [SHIP.x + 0.9, deck + 0.06, pz - 1.7],
  ]);
  white(
    b,
    pose(cyl(0.15, 0.18, xPivot[1] - deck, 10, false, 1), {
      p: [SHIP.x, (deck + xPivot[1]) / 2, xPivot[2]],
    }),
  );
  white(b, pose(box(4.4, 0.1, 0.1, Infinity), { p: [SHIP.x, y0 + 5.2, z] }));
  for (const s of [-1, 1])
    dark(b, rod([SHIP.x + s * 2.1, y0 + 5.2, z], [SHIP.x + s * 4.5, y0, zOf(20.4)], 0.008, 3));
  dark(b, pose(cyl(0.12, 0.12, 0.35, 8, false, 1), { p: [SHIP.x, top + 0.17, z] }));
  return { pivots: [xPivot, roofKit(b, y0)], light: [SHIP.x, top + 0.45, z] as V3 };
};

/** 驾驶室顶上桅杆以外的东西：S 波段雷达的短柱（返回它的转轴）、卫星天线罩、鞭状天线。 */
const roofKit = (b: PropBuilder, y0: number): V3 => {
  const stub: V3 = [SHIP.x + 3.2, y0 + 2.3, zOf(16.2)];
  white(b, pose(cyl(0.18, 0.2, 2.3, 10, false, 1), { p: [stub[0], y0 + 1.15, stub[2]] }));
  white(
    b,
    pose(
      lathe(
        [
          [0.5, -0.25],
          [0.55, 0],
          [0.4, 0.45],
          [0.01, 0.6],
        ],
        14,
      ),
      { p: [SHIP.x - 3.4, y0 + 1.2, zOf(16.4)] },
    ),
  );
  white(b, pose(cyl(0.08, 0.08, 1, 6, false, 1), { p: [SHIP.x - 3.4, y0 + 0.5, zOf(16.4)] }));
  for (const [dx, du] of [
    [-4.6, 19.4],
    [-5.4, 18.6],
    [5.6, 15.9],
  ] as const)
    dark(b, rod([SHIP.x + dx, y0, zOf(du)], [SHIP.x + dx, y0 + 3.2, zOf(du)], 0.015, 4));
  return stub;
};

/** 一台雷达会转的部分（原点在转轴上）：底座箱、横的开槽天线。 */
const radar = (len: number, at: V3, mk: (seed: number) => PropBuilder): Group => {
  const b = mk(len * 10);
  dark(b, pose(bevelBox(0.5, 0.35, 0.5, 0.03), { p: [0, 0.17, 0] }));
  white(b, pose(bevelBox(len, 0.28, 0.3, 0.05), { p: [0, 0.5, 0.05] }));
  const g = new Group();
  g.add(b.build([len, 0.7, 0.6], []));
  g.position.set(...at);
  g.name = 'ship-radar';
  return g;
};

/** 烟囱：顶层生活楼顶上、驾驶室后面，往后斜的箱形烟囱（公司色深绿），一道白带上一块绿色菱形的标志，黑色顶，顶上三根排气管。 */
const funnel = (b: PropBuilder) => {
  const y0 = floorOf(STOREYS.length),
    rake = 0.8,
    prof = (a: number, c: number, lo: number, hi: number, grow = 0) => {
      const k = (y: number) => (rake * (y - y0)) / 7;
      return [
        [a - k(lo) - grow, lo],
        [c - k(lo) + grow, lo],
        [c - k(hi) + grow, hi],
        [a - k(hi) - grow, hi],
      ] as const;
    },
    put = (geo: BufferGeometry) =>
      pose(geo, { p: [SHIP.x, 0, SHIP.sternZ], r: [0, -Math.PI / 2, 0] });
  b.add(
    'paint_green',
    put(slab(prof(11.4, 15, y0, y0 + 6.2), 3.4, 0.05)),
    [1.1, 1.3, 1.15],
    WEATHERED,
  );
  b.add(
    'paint_white',
    put(slab(prof(11.4, 15, y0 + 3.0, y0 + 5.2, 0.03), 3.46, 0.02)),
    HOUSE_WHITE,
    CLEAN,
  );
  b.add(
    'steel_dark',
    put(slab(prof(11.4, 15, y0 + 6.2, y0 + 7, 0.02), 3.44, 0.02)),
    [0.4, 0.4, 0.4],
    CLEAN,
  );
  for (const s of [-1, 1])
    b.add(
      'hull_plate',
      pose(box(1.2, 1.2, 0.04, Infinity), {
        p: [SHIP.x + s * 1.75, y0 + 4.1, zOf(13.2 - 0.47)],
        r: [0, (s * Math.PI) / 2, Math.PI / 4],
      }),
      HULL_GREEN,
      CLEAN,
    );
  for (const [dx, r] of [
    [-0.6, 0.28],
    [0.6, 0.28],
    [0, 0.16],
  ] as const)
    dark(b, pose(cyl(r, r, 1.4, 12, true, 1), { p: [SHIP.x + dx, y0 + 7.4, zOf(12.6)] }));
};

/** 自由降落救生艇：生活楼后面一副斜架（两根滑轨，伸出船尾封板外），上面一艘全封闭的橙色救生艇，艇头朝下朝船尾。 */
const lifeboat = (b: PropBuilder) => {
  const top: V3 = [SHIP.x, floorOf(2) + 0.2, zOf(STOREYS[1].u0 - 0.1)],
    foot: V3 = [SHIP.x, shellTop(0) + 0.5, zOf(-0.8)],
    pitch = Math.atan2(top[1] - foot[1], top[2] - foot[2]),
    along = (u: number): V3 => {
      const t = (zOf(u) - foot[2]) / (top[2] - foot[2]);
      return [foot[0], foot[1] + (top[1] - foot[1]) * t, zOf(u)];
    };
  for (const s of [-1, 1]) {
    galv(
      b,
      rod([top[0] + s * 0.9, top[1], top[2]], [foot[0] + s * 0.9, foot[1], foot[2]], 0.12, 6),
    );
    for (const u of [1.2, 5]) {
      const p = along(u);
      galv(b, rod([p[0] + s * 0.9, p[1], p[2]], [p[0] + s * 0.9, deckAt(u), p[2]], 0.1, 6));
    }
  }
  const len = 8,
    profile = Array.from({ length: 11 }, (_, i) => {
      const t = i / 10;
      return [1.3 * Math.sin(Math.PI * (0.06 + 0.88 * t)) ** 0.6, (t - 0.5) * len] as const;
    }),
    mid: V3 = [(top[0] + foot[0]) / 2, (top[1] + foot[1]) / 2 + 1.25, (top[2] + foot[2]) / 2];
  orange(b, pose(lathe(profile, 18), { p: mid, r: [Math.PI / 2 - pitch, 0, 0], s: [1, 1, 0.95] }));
  b.add(
    'glass',
    pose(box(2.45, 0.35, 3.6, Infinity), {
      p: [mid[0], mid[1] + 0.55, mid[2] + 0.6],
      r: [-pitch, 0, 0],
    }),
    UNTINTED,
    CLEAN,
  );
};

/** 艇甲板：一层生活楼顶两舷往外伸出去的平台（到船舷），下面斜撑（撑在窗与窗之间），外沿栏杆；救助艇、救生筏放在上面。 */
const boatDecks = (b: PropBuilder) => {
  const { u0, u1, inner, outer } = BOAT_DECK,
    y = floorOf(2) + 0.08,
    z0 = zOf(u0),
    z1 = zOf(u1);
  for (const s of [-1, 1]) {
    white(
      b,
      pose(box(outer - inner, 0.15, u1 - u0, 4), {
        p: [SHIP.x + (s * (inner + outer)) / 2, y, (z0 + z1) / 2],
      }),
    );
    for (const u of [11.8, 16.2, 18.4])
      white(
        b,
        rod(
          [SHIP.x + s * STOREYS[1].half, y - 1.6, zOf(u)],
          [SHIP.x + s * (outer - 0.1), y - 0.05, zOf(u)],
          0.07,
          5,
        ),
      );
    railAlong(b, [
      [SHIP.x + s * (outer - 0.05), y + 0.07, z0],
      [SHIP.x + s * (outer - 0.05), y + 0.07, z1],
    ]);
  }
};

/** 救助艇：左舷艇甲板上的托架里一条橙色的小艇（带浮筒），后面一台吊艇架（立柱在生活楼墙外）。 */
const rescueBoat = (b: PropBuilder) => {
  const y = floorOf(2) + 0.15,
    x = SHIP.x + 8.75,
    z = zOf(16.5),
    // 艇尾宽、艇首尖：沿艇长的半宽（u 从艇尾 −2.3 到艇首 2.3）
    hull = [
      [0.7, -2.3],
      [0.9, -1.4],
      [0.92, 0.2],
      [0.72, 1.3],
      [0.3, 2.05],
      [0.02, 2.3],
    ] as const;
  galv(b, pose(box(1.4, 0.5, 3.4, Infinity), { p: [x, y + 0.25, z] }));
  orange(b, pose(lathe(hull, 14), { p: [x, y + 0.95, z], ...ALONG_Z, s: [1, 1, 0.55] }));
  b.add(
    'polymer_black',
    pose(
      lathe(
        hull.map(([r, h]) => [r + 0.08, h] as const),
        14,
      ),
      { p: [x, y + 1.15, z], ...ALONG_Z, s: [1, 1, 0.22] },
    ),
    UNTINTED,
    CLEAN,
  );
  const post: V3 = [SHIP.x + 8.2, y, zOf(19)];
  yellow(b, pose(cyl(0.18, 0.22, 3.4, 10, false, 1), { p: [post[0], y + 1.7, post[2]] }));
  yellow(b, rod([post[0], y + 3.3, post[2]], [x, y + 3.9, z + 0.4], 0.12, 6));
  dark(b, rod([x, y + 3.8, z + 0.4], [x, y + 1.6, z + 0.4], 0.01, 3));
};

/** 救生筏：两舷艇甲板上的白色筏桶，一桶一个托架。 */
const liferafts = (b: PropBuilder) => {
  for (const s of [-1, 1])
    for (const u of [10.8, 12.4]) {
      const x = SHIP.x + s * 9.2,
        y = floorOf(2) + 0.15,
        z = zOf(u);
      dark(b, pose(box(0.8, 0.3, 1.3, Infinity), { p: [x, y + 0.15, z] }));
      b.add(
        'paint_white',
        pose(cyl(0.34, 0.34, 1.25, 14, false, 1), { p: [x, y + 0.62, z], ...ALONG_Z }),
        [0.98, 0.98, 0.98],
        CLEAN,
      );
    }
};

/** 物料吊：右舷、生活楼前面的主甲板上，立柱、吊臂收在前面的搁架上。 */
const provisionCrane = (b: PropBuilder) => {
  const x = SHIP.x - 6.8,
    y = deckTop(23, x - SHIP.x),
    z = zOf(23),
    yel = (geo: BufferGeometry) => yellow(b, geo);
  yel(pose(cyl(0.38, 0.45, 2.6, 14, false, 1), { p: [x, y + 1.3, z] }));
  yel(pose(bevelBox(1.0, 0.9, 1.3, 0.04), { p: [x, y + 3.0, z] }));
  // 吊臂搁在第一个舱位围板前面（围板从 u 29.4 起）
  yel(rod([x, y + 3.2, z + 0.3], [x + 0.2, y + 2.3, zOf(28)], 0.16, 8));
  yel(pose(box(0.2, 2.1, 0.2, Infinity), { p: [x + 0.2, y + 1.05, zOf(28.2)] }));
  dark(b, rod([x + 0.2, y + 2.25, zOf(27.9)], [x + 0.2, y + 1.6, zOf(27.9)], 0.01, 3));
};

/** 船尾的系泊甲板（外圈是舷墙，见 cargo-ship-hull.ts）：两台带缆绞车、四组缆桩、舷墙上的导缆孔；封板上的船名和船籍港。 */
const sternDeck = (b: PropBuilder) => {
  for (const s of [-1, 1]) {
    winch(b, SHIP.x + s * 4, 4.4);
    bitts(b, SHIP.x + s * 6.6, 1.6, false);
    bitts(b, SHIP.x + s * 7.6, 6.6);
    for (const { u, dy } of FAIRLEADS.filter((f) => f.u < SHIP.poop.to))
      chock(b, u, deckAt(u) + dy, s);
  }
  const y = shellTop(0);
  b.label(
    NAME.ship,
    1.0,
    { p: [SHIP.x, y - 1.5, zOf(0) - 0.03], r: [0, Math.PI, 0] },
    PAINTED_TEXT,
  );
  b.label(
    NAME.port,
    0.6,
    { p: [SHIP.x, y - 2.6, zOf(0) - 0.03], r: [0, Math.PI, 0] },
    PAINTED_TEXT,
  );
};

/** 生活楼前面和侧面照向甲板的泛光灯。 */
const floodlights = (b: PropBuilder) => {
  for (const x of [-6, -2, 2, 6]) {
    const p: V3 = [SHIP.x + x, floorOf(STOREYS.length - 1) + 0.4, zOf(TOP.u1) + 0.25];
    dark(b, pose(box(0.5, 0.35, 0.3, Infinity), { p }));
    b.glow(pose(box(0.42, 0.28, 0.02, Infinity), { p: [p[0], p[1], p[2] + 0.16] }), 0xfff1d6, 5);
  }
};

/** 上层建筑的碰撞盒（世界坐标 {min, max}）：生活楼、驾驶室、桥楼翼、两舷艇甲板、烟囱。 */
export const houseColliders = () => {
  const x = SHIP.x,
    b3 = (x0: number, y0: number, u0: number, x1: number, y1: number, u1: number) => ({
      min: [x0, y0, zOf(u0)],
      max: [x1, y1, zOf(u1)],
    }),
    { u0, u1, half, wing } = BRIDGE;
  return [
    b3(x - 8, BASE, HOUSE.u0, x + 8, BRIDGE_Y, HOUSE.u1),
    b3(x - half, BRIDGE_Y, u0, x + half, ROOF_Y, u1),
    b3(x - wing, BRIDGE_Y - 0.1, u1 - 2.6, x + wing, BRIDGE_Y + 1.2, u1),
    b3(
      x - BOAT_DECK.outer,
      floorOf(2) - 0.1,
      BOAT_DECK.u0,
      x + BOAT_DECK.outer,
      floorOf(2) + 1.2,
      BOAT_DECK.u1,
    ),
    b3(x - 1.7, BRIDGE_Y, 10.5, x + 1.7, BRIDGE_Y + 7.4, 15),
  ];
};

/**
 * 上层建筑。radars 是两台雷达会转的那部分（X 波段、S 波段，调用方每帧转）；light 是雷达桅顶甲板照明灯的位置。
 */
export const buildHouse = (b: PropBuilder, mk: (seed: number) => PropBuilder) => {
  STOREYS.forEach((_, i) => tier(b, i));
  wheelhouse(b);
  wings(b);
  houseNames(b);
  const { pivots, light } = mast(b);
  funnel(b);
  lifeboat(b);
  boatDecks(b);
  rescueBoat(b);
  liferafts(b);
  provisionCrane(b);
  sternDeck(b);
  floodlights(b);
  return { radars: [radar(2.4, pivots[0]!, mk), radar(3.6, pivots[1]!, mk)], light };
};
