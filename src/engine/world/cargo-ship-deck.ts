/**
 * 货轮甲板上的东西：舱口围板和舱盖，甲板上的集装箱，绑扎桥和绑扎杆，艏楼上的防浪板、锚机、带缆绞车、
 * 双柱缆桩、导缆孔、前桅，舷边栏杆，两舷的锚。
 */
import {
  bevelBox,
  box,
  cyl,
  pose,
  ring,
  rod,
  type PropBuilder,
  type RGB,
  type V3,
} from '../props/kit';
import type { BufferGeometry } from '../three/binds';
import { onHull, shellPoint } from './cargo-ship-hull';
import {
  BAYS,
  CLEAN,
  DECK,
  FAIRLEADS,
  HATCH,
  HOUSE,
  HULL_GREEN,
  SHIP,
  WEATHERED,
  dark,
  deckAt,
  deckTop,
  galv,
  halfBreadth,
  zOf,
} from './cargo-ship-kit';
const deckGear = (b: PropBuilder, geo: BufferGeometry, color: RGB = [0.55, 0.6, 0.58]) =>
  b.add('paint_grey', geo, color, WEATHERED);
const ALONG_X = { r: [0, 0, Math.PI / 2] as V3 };
/** 电机的蓝漆；桅杆的白漆。 */
const MOTOR_BLUE: RGB = [0.6, 0.65, 0.8];
const MAST_WHITE: RGB = [0.9, 0.9, 0.88];

/** 一段栏杆沿着一串点：每隔约 2 m 一根立柱，扶手、中横杆。 */
export const railAlong = (b: PropBuilder, pts: readonly V3[]) => {
  let run = 0;
  pts.forEach((p, i) => {
    const prev = pts[i - 1];
    run += prev ? Math.hypot(p[0] - prev[0], p[2] - prev[2]) : 2;
    if (run >= 2 || i === pts.length - 1) {
      galv(b, rod(p, [p[0], p[1] + 1.05, p[2]], 0.022, 5));
      run = 0;
    }
    if (prev)
      for (const h of [1.05, 0.55])
        galv(b, rod([prev[0], prev[1] + h, prev[2]], [p[0], p[1] + h, p[2]], 0.02, 5));
  });
};

/** 双柱缆桩：底板上两根短柱，柱顶一圈帽檐挡缆；坐在 u 处、离中线 x − SHIP.x 的甲板面上。 */
export const bitts = (b: PropBuilder, x: number, u: number, alongZ = true) => {
  const y = deckTop(u, x - SHIP.x),
    z = zOf(u);
  deckGear(
    b,
    pose(box(alongZ ? 0.6 : 1.5, 0.08, alongZ ? 1.5 : 0.6, Infinity), { p: [x, y + 0.04, z] }),
  );
  for (const k of [-0.42, 0.42]) {
    const p: V3 = alongZ ? [x, y, z + k] : [x + k, y, z];
    deckGear(b, pose(cyl(0.2, 0.22, 0.62, 12, false, 1), { p: [p[0], y + 0.39, p[2]] }));
    deckGear(b, pose(cyl(0.27, 0.27, 0.05, 12, false, 1), { p: [p[0], y + 0.72, p[2]] }));
  }
};

/**
 * 导缆孔（巴拿马导缆孔）：舷墙上一个沿船长拉长的椭圆钢环，环面贴着船壳（跟着船头的斜度转），
 * 环身穿过 0.14 m 厚的舷墙，里外两面都露出来。
 */
export const chock = (b: PropBuilder, u: number, y: number, s: number) => {
  const { p, ry } = onHull(u, y, s, -0.07);
  dark(
    b,
    pose(pose(ring(0.32, 0.07, 14, 5), { r: [Math.PI / 2, 0, 0], s: [1.5, 2.5, 1] }), {
      p,
      r: [0, ry, 0],
    }),
  );
};

/** 带缆绞车：底座上一个卷筒（缠着缆）、一个绞缆筒、一台电机；坐在 u 处的甲板面上。 */
export const winch = (b: PropBuilder, x: number, u: number) => {
  const y = deckTop(u, x - SHIP.x),
    z = zOf(u);
  deckGear(b, pose(bevelBox(2.6, 0.5, 1.2, 0.03), { p: [x, y + 0.25, z] }));
  b.add(
    'rope',
    pose(cyl(0.42, 0.42, 1.0, 16, false, 1), { p: [x, y + 0.95, z], ...ALONG_X }),
    [0.85, 0.75, 0.55],
    CLEAN,
  );
  for (const dx of [-0.6, 0.6])
    deckGear(b, pose(cyl(0.6, 0.6, 0.05, 18, false, 1), { p: [x + dx, y + 0.95, z], ...ALONG_X }));
  deckGear(b, pose(cyl(0.3, 0.35, 0.5, 14, false, 1), { p: [x + 1.0, y + 0.95, z], ...ALONG_X }));
  b.add(
    'paint_blue',
    pose(bevelBox(0.6, 0.6, 0.7, 0.03), { p: [x - 1.0, y + 0.8, z] }),
    MOTOR_BLUE,
    CLEAN,
  );
};

/** 箱子的颜色：各家船公司常见的那几种，都偏旧。 */
const BOX_COLORS: RGB[] = [
  [0.22, 0.05, 0.035],
  [0.035, 0.09, 0.16],
  [0.04, 0.13, 0.14],
  [0.2, 0.2, 0.2],
  [0.4, 0.4, 0.38],
  [0.05, 0.11, 0.06],
  [0.3, 0.12, 0.03],
  [0.04, 0.045, 0.1],
  [0.27, 0.22, 0.06],
  [0.13, 0.06, 0.08],
];
/** 箱子：宽 2.44，长 12.19（40 尺）或 6.06（20 尺），高 2.59 或 2.9（高箱）。 */
const BOX = { w: 2.44, h: 2.59, hc: 2.9, len40: 12.19, len20: 6.06 };

/** 一只箱子：瓦楞钢板的箱体，朝船尾的箱门上四根锁杆和门缝，顶上四角的角件。 */
const container = (b: PropBuilder, x: number, y: number, z: number, len: number, h: number) => {
  const color = BOX_COLORS[Math.floor(b.rand() * BOX_COLORS.length)]!;
  b.add('container_steel', pose(box(BOX.w, h, len, Infinity), { p: [x, y + h / 2, z] }), color, {
    ground: 0,
    streaks: 0.5,
    blotch: 0.2,
  });
  const door = z - len / 2 - 0.012;
  for (const dx of [-0.85, -0.35, 0.35, 0.85])
    dark(b, rod([x + dx, y + 0.15, door], [x + dx, y + h - 0.15, door], 0.018, 4));
  dark(b, pose(box(0.02, h - 0.1, 0.015, Infinity), { p: [x, y + h / 2, door] }));
  for (const dx of [-1, 1])
    for (const dz of [-1, 1])
      dark(
        b,
        pose(box(0.18, 0.12, 0.18, Infinity), {
          p: [x + dx * 1.13, y + h - 0.06, z + dz * (len / 2 - 0.09)],
        }),
      );
};

/**
 * 每个舱位甲板上最多几层。驾驶台眼高约 21 m（cargo-ship-house.ts 的 STOREYS），SOLAS 要求从驾驶台往前看，
 * 船头前面看不见的水面不超过两倍船长（240 m）：紧挨着生活楼的第一个舱位四层，往前三层，最前面两个舱位两层。
 * QC 08 正在装的那个位置空着。
 */
const STACK_TIERS = [4, 3, 3, 3, 2, 2];
const WORKING = { bay: 1, row: 3 };
/** 有 rows 列的舱位里，第 r 列箱子中心的 x。 */
const rowX = (r: number, rows: number) => SHIP.x + (r - (rows - 1) / 2) * HATCH.pitch;
/** 舱盖顶面的高。 */
export const hatchTop = (u: number) => deckAt(u) + HATCH.coaming + HATCH.cover;
/** 一个舱位的箱子最高能到多高（每层都按高箱算）：碰撞盒和船占的范围用它。 */
export const stackCeiling = (bay: number) =>
  hatchTop(BAYS[bay]!.u) + STACK_TIERS[bay]! * (BOX.hc + 0.01);

/** 一个舱位的一列箱子：随机一点少一层，40 尺的位置有时放两只 20 尺；返回这一列的层数。 */
const stack = (b: PropBuilder, bay: number, r: number) => {
  const { u, len, rows } = BAYS[bay]!,
    outer = r === 0 || r === rows - 1 ? 1 : 0,
    tiers =
      bay === WORKING.bay && r === WORKING.row
        ? 0
        : Math.max(1, STACK_TIERS[bay]! - outer - (b.rand() < 0.25 ? 1 : 0));
  let y = hatchTop(u);
  for (let t = 0; t < tiers; t += 1) {
    const h = b.rand() < 0.25 ? BOX.hc : BOX.h;
    if (len < 12 || b.rand() < 0.3)
      for (const k of len < 12 ? [0] : [-1, 1])
        container(b, rowX(r, rows), y, zOf(u + k * (BOX.len20 / 2 + 0.035)), BOX.len20, h);
    else container(b, rowX(r, rows), y, zOf(u), BOX.len40, h);
    y += h + 0.01;
  }
  return tiers;
};

/** 舱口围板（底边埋进甲板 0.1 m，舷弧处不悬空）和三块一组的舱盖板（板之间留缝）。 */
const hatch = (b: PropBuilder, u: number, len: number, rows: number) => {
  const y = deckAt(u),
    w = rows * HATCH.pitch;
  b.add(
    'hull_plate',
    pose(box(w + 0.5, HATCH.coaming + 0.1, len + 0.6, 2), {
      p: [SHIP.x, y + HATCH.coaming / 2 - 0.05, zOf(u)],
    }),
    HULL_GREEN,
    WEATHERED,
  );
  for (const k of [-1, 0, 1])
    b.add(
      'hull_plate',
      pose(bevelBox(w / 3 - 0.06, HATCH.cover, len + 0.4, 0.04), {
        p: [SHIP.x + (k * w) / 3, y + HATCH.coaming + HATCH.cover / 2, zOf(u)],
      }),
      [0.06, 0.13, 0.09],
      WEATHERED,
    );
};

/** 绑扎桥：两个舱位之间，一层箱高的平台（立柱从甲板立起、格栅、栏杆），往两边两层以上的箱列拉 X 形绑扎杆。sides：[朝哪边, 那边每列的层数]。 */
const lashingBridge = (
  b: PropBuilder,
  u: number,
  sides: ReadonlyArray<readonly [number, readonly number[]]>,
) => {
  const rows = Math.max(...sides.map(([, t]) => t.length)),
    deck = deckAt(u),
    y = hatchTop(u) + BOX.h,
    z = zOf(u),
    half = (rows * HATCH.pitch) / 2;
  for (let r = 0; r <= rows; r += 1)
    galv(
      b,
      pose(box(0.2, y - deck, 0.2, Infinity), { p: [rowX(r - 0.5, rows), (deck + y) / 2, z] }),
    );
  galv(b, pose(box(2 * half + 0.6, 0.06, 0.9, 4), { p: [SHIP.x, y, z] }));
  for (const s of [-1, 1])
    galv(
      b,
      rod(
        [SHIP.x - half, y + 1.05, z + s * 0.45],
        [SHIP.x + half, y + 1.05, z + s * 0.45],
        0.022,
        5,
      ),
    );
  for (const [side, tiers] of sides)
    tiers.forEach((t, r) => {
      if (t < 2) return;
      const x = rowX(r, tiers.length),
        zz = z + side * 0.52;
      dark(b, rod([x - 1.1, y + 0.1, z + side * 0.45], [x + 1.1, y + BOX.h - 0.1, zz], 0.02, 4));
      dark(b, rod([x + 1.1, y + 0.1, z + side * 0.45], [x - 1.1, y + BOX.h - 0.1, zz], 0.02, 4));
    });
};

/** 货舱：每个舱位的围板、舱盖、箱子，舱位之间的绑扎桥。 */
const cargo = (b: PropBuilder) => {
  const tiers = BAYS.map(({ u, len, rows }, bay) => {
    hatch(b, u, len, rows);
    return Array.from({ length: rows }, (_, r) => stack(b, bay, r));
  });
  for (let bay = 0; bay < BAYS.length - 1; bay += 1) {
    const a = BAYS[bay]!,
      n = BAYS[bay + 1]!;
    lashingBridge(b, (a.u + a.len / 2 + n.u - n.len / 2) / 2, [
      [1, tiers[bay + 1]!],
      [-1, tiers[bay]!],
    ]);
  }
};

/** 防浪板：艏楼甲板后部一道 V 形挡板（尖朝船头），背面一排撑板。 */
const breakwater = (b: PropBuilder) => {
  const apex = 109.6,
    endU = 107.2,
    half = halfBreadth(endU, deckAt(endU)) - 0.3,
    // 板底按两头低的那一头放（舷边比中线低一个梁拱），中间那头埋进甲板
    y = deckTop(endU, half),
    h = 2.2 + deckTop(apex, 0) - y;
  for (const s of [-1, 1]) {
    const a: V3 = [SHIP.x, y, zOf(apex)],
      c: V3 = [SHIP.x + s * half, y, zOf(endU)],
      len = Math.hypot(c[0] - a[0], c[2] - a[2]),
      yaw = Math.atan2(c[0] - a[0], c[2] - a[2]);
    b.add(
      'hull_plate',
      pose(box(0.06, h, len, 4), {
        p: [(a[0] + c[0]) / 2, y + h / 2, (a[2] + c[2]) / 2],
        r: [0, yaw, 0],
      }),
      [0.88, 0.88, 0.86],
      CLEAN,
    );
    for (let k = 1; k < 5; k += 1) {
      const t = k / 5,
        p: V3 = [a[0] + (c[0] - a[0]) * t, y, a[2] + (c[2] - a[2]) * t];
      deckGear(
        b,
        pose(box(0.05, h * 0.9, 0.9, Infinity), {
          p: [p[0], y + h * 0.45, p[2] - 0.45],
          r: [0, yaw - s * 0.6, 0],
        }),
        [0.85, 0.85, 0.83],
      );
    }
  }
};

/** 锚机、锚链筒、船壳上锚的位置（u）：链从锚机的链轮往前进甲板上的锚链筒，再斜着往前、往下穿到船壳上的锚穴。 */
const ANCHOR = { windlass: 112.6, pipe: 114.8, pocket: 115.6, y: 6.2 };

/** 锚机：底座、链轮、刹车带、电机；锚链往前到甲板上的锚链筒。 */
const windlass = (b: PropBuilder, x: number, s: number) => {
  const y = deckTop(ANCHOR.windlass, x - SHIP.x),
    z = zOf(ANCHOR.windlass);
  deckGear(b, pose(bevelBox(1.4, 0.5, 1.4, 0.03), { p: [x, y + 0.25, z] }));
  dark(b, pose(cyl(0.55, 0.55, 0.35, 10, false, 1), { p: [x, y + 0.95, z], ...ALONG_X }));
  deckGear(
    b,
    pose(cyl(0.62, 0.62, 0.08, 18, false, 1), { p: [x + s * 0.3, y + 0.95, z], ...ALONG_X }),
  );
  b.add(
    'paint_blue',
    pose(bevelBox(0.7, 0.7, 0.8, 0.03), { p: [x - s * 1.0, y + 0.6, z] }),
    MOTOR_BLUE,
    CLEAN,
  );
  const pipe: V3 = [SHIP.x + s * 2.6, deckTop(ANCHOR.pipe, s * 2.6), zOf(ANCHOR.pipe)];
  deckGear(b, pose(cyl(0.45, 0.5, 0.25, 16, false, 1), { p: [pipe[0], pipe[1] + 0.12, pipe[2]] }));
  for (let k = 0; k < 9; k += 1) {
    const t = k / 8,
      p: V3 = [x + (pipe[0] - x) * t, y + 0.42 + 0.5 * (1 - t), z + (pipe[2] - z) * t];
    dark(
      b,
      pose(ring(0.12, 0.035, 8, 4), {
        p,
        r: [0, Math.atan2(pipe[0] - x, pipe[2] - z), k % 2 ? Math.PI / 2 : 0],
      }),
    );
  }
};

/** 锚：无杆锚（锚柄、锚冠、锚冠两头各一片锚爪）收在锚穴下面，顺着外飘的船壳斜靠着；锚穴是一圈深色的圆。 */
const anchor = (b: PropBuilder, s: number) => {
  const { pocket: u, y } = ANCHOR,
    top = onHull(u, y + 0.9, s, 0.24),
    low = onHull(u, y - 1.3, s, 0.32),
    steel = (geo: BufferGeometry) => b.add('steel_dark', geo, [0.55, 0.55, 0.55], WEATHERED);
  const hole = onHull(u, y + 0.5, s, 0.02);
  dark(
    b,
    pose(pose(cyl(0.6, 0.6, 0.06, 18, false, 1), { r: [Math.PI / 2, 0, 0] }), {
      p: hole.p,
      r: [0, hole.ry, 0],
    }),
  );
  steel(rod(low.p, top.p, 0.17, 4));
  steel(pose(bevelBox(1.5, 0.45, 0.5, 0.05), { p: low.p, r: [0, low.ry, 0] }));
  for (const k of [-1, 1]) {
    const f = onHull(u + k * 0.6, y - 0.95, s, 0.4);
    steel(pose(box(0.32, 1.1, 0.16, Infinity), { p: f.p, r: [0, f.ry, k * 0.5] }));
  }
};

/** 前桅：艏楼甲板上一根桅杆，横桁，桅顶的甲板照明灯座（灯在 cargo-ship-berth.ts 里点）。 */
export const FOREMAST = { u: 114.6, top: 16.2 };
const foremast = (b: PropBuilder) => {
  const { u, top } = FOREMAST,
    y = deckAt(u),
    z = zOf(u);
  deckGear(
    b,
    pose(cyl(0.16, 0.24, top - y, 12, false, 2), { p: [SHIP.x, (y + top) / 2, z] }),
    MAST_WHITE,
  );
  deckGear(b, pose(box(2.4, 0.1, 0.1, Infinity), { p: [SHIP.x, top - 1.8, z] }), MAST_WHITE);
  dark(b, pose(cyl(0.12, 0.12, 0.3, 8, false, 1), { p: [SHIP.x, top + 0.15, z] }));
};

/** 艏楼上的东西：防浪板、两台锚机、两台带缆绞车、缆桩、导缆孔、前桅、两舷的锚。 */
const forecastle = (b: PropBuilder) => {
  breakwater(b);
  for (const s of [-1, 1]) {
    windlass(b, SHIP.x + s * 1.9, s);
    winch(b, SHIP.x + s * 5.4, 111);
    bitts(b, SHIP.x + s * 2.2, 117);
    bitts(b, SHIP.x + s * 7.0, 108.4);
    for (const { u, dy } of FAIRLEADS.filter((f) => f.u > SHIP.forecastle.from))
      chock(b, u, deckAt(u) + dy, s);
    anchor(b, s);
  }
  foremast(b);
};

/** 舷梯口：右舷主甲板栏杆在这段（u）断开，舷梯从这里下去。 */
export const GANGWAY_U = [23.5, 25.2] as const;

/** 主甲板两舷的栏杆：上层建筑前面到艏楼后壁；右舷在舷梯口断开。 */
const sideRails = (b: PropBuilder) => {
  const us: number[] = [];
  for (let u = HOUSE.u1 + 0.5; u < SHIP.forecastle.from - 0.2; u += 2) us.push(u);
  us.push(SHIP.forecastle.from - 0.2);
  for (const s of [-1, 1]) {
    const edge = (u: number): V3 => {
      const p = shellPoint(u, deckAt(u), s);
      return [p[0] - s * 0.15, p[1], p[2]];
    };
    if (s < 0) {
      railAlong(b, [...us.filter((u) => u < GANGWAY_U[0]), GANGWAY_U[0]].map(edge));
      railAlong(b, [GANGWAY_U[1], ...us.filter((u) => u > GANGWAY_U[1])].map(edge));
    } else railAlong(b, us.map(edge));
  }
};

/**
 * 船壳上贴着的东西：两舷一道护舷材（半圆钢，u 20 到 104，挨码头的那一大段），主甲板边上每 6 m 一个排水口，
 * 右舷几个排水口下面挂着锈水痕。
 */
const sideFittings = (b: PropBuilder) => {
  for (const s of [-1, 1]) {
    const bar = (u: number): V3 => onHull(u, DECK - 1.6, s, 0.06).p;
    for (let u = 20; u < 104; u += 4)
      b.add('hull_plate', rod(bar(u), bar(u + 4), 0.1, 6), HULL_GREEN, WEATHERED);
    for (let u = 27; u < 104; u += 6) {
      const { p, ry } = onHull(u, deckAt(u) - 0.25, s, 0.01);
      dark(b, pose(box(0.35, 0.18, 0.04, Infinity), { p, r: [0, ry, 0] }));
      if (s < 0 && u % 18 === 9) {
        const q = onHull(u, deckAt(u) - 1.1, s, 0.02);
        b.decal('rust_run', 1.4, { p: q.p, r: [0, q.ry, 0] });
      }
    }
  }
};

/** 甲板上的东西（不含上层建筑）。 */
export const buildDeck = (b: PropBuilder) => {
  cargo(b);
  forecastle(b);
  sideRails(b);
  sideFittings(b);
};
