/**
 * 撤离用的接应艇：一艘 7.5 m 级的救援硬底充气艇（RIB）。
 *
 * 船形用解析式定义，不是一张站位表：平行中体以前按椭圆收成船头；龙骨从 x 1 m 往船头按幂函数抬起；船底底升角 24°。
 * 浮筒骑在甲板边外侧，直径 0.6 m，在船头中线上合拢，船尾伸出尾板外收成封闭的尖头。
 * 布局按常见的中控台救援艇：驾驶台靠前，上面一个铝管遮阳顶棚（雷达、桅灯、闪灯、天线都装在顶棚上），
 * 驾驶台后一个靠站架（带靠垫和储物箱座），船头一块锚舱盖，尾板正中一台大功率舷外机。
 * 局部坐标：x 朝船头，y 朝上（0 是吃水线），z 朝右舷。
 */
import type { GameContext } from '../context';
import {
  PropBuilder,
  bevelBox,
  box,
  cyl,
  pose,
  ring,
  rod,
  slab,
  smooth,
  type RGB,
  type V3,
} from '../props/kit';
import { BufferAttribute, BufferGeometry, Group } from '../three/binds';
import type { Lamps } from './lamps';

const WHITE: RGB = [1, 1, 1];
const HULL_WHITE: RGB = [0.93, 0.94, 0.95];
const ALU: RGB = [0.86, 0.87, 0.89];
/** 做旧：船上没有"贴地"的暗（吃水线不是地面）。 */
const CLEAN = { ground: 0 };

/** 船体主尺度：尾板、船头的 x，平行中体的半宽、它到哪里为止，底升角。 */
const HULL = {
  stern: -3.2,
  bow: 3.75,
  half: 1.07,
  parallelTo: 0.8,
  deadrise: (24 * Math.PI) / 180,
};
/** 浮筒半径、浮筒中心离甲板边的距离（往外、往上）、尾端伸出尾板外多长。 */
const TUBE = { r: 0.3, out: 0.17, up: 0.17, tail: 0.55 };
/** 甲板高（吃水线以上）。 */
const DECK_Y = 0.24;
/** 缆绳、吊绳的半径（mooring.ts 用同一个粗细）。 */
export const ROPE_R = 0.016;

/** 船体在 x 处的横截面：半宽 w、龙骨高、舭部高（船底在 0.85 w 处转到舷侧）、甲板边高。龙骨不高过舷边。 */
const hullAt = (x: number) => {
  const { bow, half, parallelTo } = HULL,
    k = Math.max(0, (x - parallelTo) / (bow - parallelTo)),
    w = half * Math.sqrt(Math.max(0, 1 - k * k)),
    rise = Math.max(0, (x - 1) / (bow - 1)),
    sheer = 0.26 + 0.18 * Math.min(1, Math.max(0, (x - 0.5) / (bow - 0.5))) ** 1.5,
    keel = Math.min(sheer - 0.06, -0.48 + 0.95 * rise ** 2.2);
  return {
    w,
    keel,
    chine: Math.min(sheer - 0.03, keel + w * 0.85 * Math.tan(HULL.deadrise)),
    sheer,
  };
};
/** 船壳内侧在 y 高处的半宽（截面折线 龙骨 → 舭部 → 舷边 和水平线的交点）；y 在龙骨以下时是 0。 */
const beamAt = (x: number, y: number) => {
  const { w, keel, chine, sheer } = hullAt(x);
  if (y <= keel) return 0;
  if (y <= chine) return (0.85 * w * (y - keel)) / Math.max(1e-6, chine - keel);
  return 0.85 * w + 0.15 * w * Math.min(1, (y - chine) / Math.max(1e-6, sheer - chine));
};
/** 沿船长取 24 个截面（船头密一些）。 */
const STATIONS = Array.from(
  { length: 24 },
  (_, i) => HULL.stern + (HULL.bow - HULL.stern) * (1 - (1 - i / 23) ** 1.4),
);

/** (rows + 1) × (cols + 1) 个顶点排成的网格，连成三角形。 */
const grid = (pos: number[], uv: number[], rows: number, cols: number) => {
  const index: number[] = [];
  for (let i = 0; i < rows; i += 1) {
    for (let k = 0; k < cols; k += 1) {
      const a = i * (cols + 1) + k,
        b = a + cols + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(index);
  return smooth(geo);
};

/** 一条带：沿 xs 的每个截面取 from、to 两个点，三角形朝 (to − from) × x 的那一侧（flip 翻过来）。 */
const strip = (
  xs: readonly number[],
  from: (x: number) => V3,
  to: (x: number) => V3,
  flip: boolean,
) => {
  const pos: number[] = [],
    uv: number[] = [];
  for (const x of xs) {
    const [a, b] = flip ? [to(x), from(x)] : [from(x), to(x)];
    pos.push(...a, ...b);
    uv.push(x, a[1] + a[2], x, b[1] + b[2]);
  }
  return grid(pos, uv, xs.length - 1, 1);
};

/** 船体：深色防污漆的船底、白色舷侧、尾板；甲板按船壳内侧收边，船头一块锚舱盖接到浮筒。 */
const hull = (b: PropBuilder) => {
  for (const s of [-1, 1]) {
    const keel = (x: number): V3 => [x, hullAt(x).keel, 0],
      chine = (x: number): V3 => [x, hullAt(x).chine, s * hullAt(x).w * 0.85],
      sheer = (x: number): V3 => [x, hullAt(x).sheer, s * hullAt(x).w];
    b.add('polymer_black', strip(STATIONS, keel, chine, s < 0), WHITE, { blotch: 0.2, ...CLEAN });
    b.add('paint_white', strip(STATIONS, chine, sheer, s < 0), HULL_WHITE, {
      streaks: 0.25,
      ...CLEAN,
    });
  }
  const t = hullAt(HULL.stern),
    transom: Array<readonly [number, number]> = [
      [-t.w, t.sheer],
      [-t.w * 0.85, t.chine],
      [0, t.keel],
      [t.w * 0.85, t.chine],
      [t.w, t.sheer],
    ];
  b.add(
    'paint_white',
    pose(slab(transom, 0.05), { p: [HULL.stern, 0, 0], r: [0, Math.PI / 2, 0] }),
    HULL_WHITE,
    {
      streaks: 0.35,
      ...CLEAN,
    },
  );
  const deckXs = STATIONS.filter((x) => beamAt(x, DECK_Y) > 0.12),
    outline: Array<readonly [number, number]> = [
      ...deckXs.map((x) => [x, beamAt(x, DECK_Y) - 0.02] as const),
      ...deckXs.toReversed().map((x) => [x, -(beamAt(x, DECK_Y) - 0.02)] as const),
    ];
  b.add(
    'rubber',
    pose(slab(outline, 0.03), { p: [0, DECK_Y, 0], r: [Math.PI / 2, 0, 0] }),
    [0.5, 0.52, 0.55],
    {
      blotch: 0.3,
      ...CLEAN,
    },
  );
  // 锚舱盖：从甲板前沿到船头，舷边高，盖住浮筒之间的口子（朝上：右舷一列在前）
  const lid = STATIONS.filter((x) => x >= deckXs.at(-1)! - 0.1);
  b.add(
    'paint_white',
    strip(
      lid,
      (x) => [x, hullAt(x).sheer, hullAt(x).w],
      (x) => [x, hullAt(x).sheer, -hullAt(x).w],
      false,
    ),
    HULL_WHITE,
    { streaks: 0.2, ...CLEAN },
  );
};

/** 浮筒中心线在右舷（side 1）或左舷（−1）x 处：中心和半径。船头 x = bow 时两舷都落在中线上。 */
const tubeAtX = (x: number, side: number): { p: V3; r: number } => {
  const h = hullAt(Math.max(HULL.stern, x)),
    z = side * (h.w + TUBE.out * Math.min(1, h.w / 0.3)),
    taper = Math.min(1, (x - (HULL.stern - TUBE.tail)) / TUBE.tail);
  return { p: [x, h.sheer + TUBE.up, z], r: TUBE.r * Math.sqrt(Math.max(0, taper)) };
};
/** 浮筒中心线：t 从 0（右舷尾端尖）经 0.5（船头）到 1（左舷尾端尖）；船头附近取点密一些。 */
const tubeAt = (t: number) => {
  const u = t < 0.5 ? t * 2 : (1 - t) * 2,
    x0 = HULL.stern - TUBE.tail;
  return tubeAtX(x0 + (HULL.bow - x0) * (1 - (1 - u) ** 1.6), t < 0.5 ? 1 : -1);
};

/** 浮筒：沿中心线扫一圈圆截面（截面竖着，横向是水平面里朝外的法向），两头收成尖，船头在中线上合拢。 */
const tubes = (b: PropBuilder) => {
  const steps = 140,
    seg = 14,
    pos: number[] = [],
    uv: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps,
      { p, r } = tubeAt(t),
      q = tubeAt(Math.min(1, t + 1e-3)).p,
      o = tubeAt(Math.max(0, t - 1e-3)).p,
      len = Math.hypot(q[0] - o[0], q[2] - o[2]) || 1,
      nx = -(q[2] - o[2]) / len,
      nz = (q[0] - o[0]) / len;
    for (let k = 0; k <= seg; k += 1) {
      const a = (k / seg) * Math.PI * 2;
      pos.push(p[0] + nx * Math.cos(a) * r, p[1] + Math.sin(a) * r, p[2] + nz * Math.cos(a) * r);
      uv.push(t * 15, k / seg);
    }
  }
  b.add('paint_orange', grid(pos, uv, steps, seg), [1.04, 0.97, 0.94], {
    blotch: 0.22,
    streaks: 0.15,
    ...CLEAN,
  });
};

/** 浮筒上的模压扶手：两舷各五个黑色半圆把手，立在浮筒顶上、顺着浮筒的走向。 */
const HANDLE_XS = [-2.4, -1.3, -0.2, 0.9, 2.0];
const handles = (b: PropBuilder) => {
  for (const x of HANDLE_XS) {
    for (const s of [-1, 1]) {
      const { p, r } = tubeAtX(x, s),
        ahead = tubeAtX(x + 0.05, s).p,
        yaw = Math.atan2(-(ahead[2] - p[2]), ahead[0] - p[0]);
      // 先竖起来（圆环面转到 xy），再按浮筒走向转
      const loop = pose(ring(0.08, 0.016, 10, 5), { r: [Math.PI / 2, 0, 0] });
      b.add(
        'polymer_black',
        pose(loop, { p: [p[0], p[1] + r, p[2]], r: [0, yaw, 0] }),
        WHITE,
        CLEAN,
      );
    }
  }
};

/** 驾驶台的位置和尺寸（x 中心、沿 x 的深、沿 z 的宽、高）。 */
const HELM = { x: 1.0, d: 0.9, w: 0.95, h: 1.1 };

/** 驾驶台：台身、朝驾驶员斜的仪表板、三片往后包的低挡风玻璃，正面写 RESCUE。 */
const helmConsole = (b: PropBuilder) => {
  const { x, d, w, h } = HELM,
    top = DECK_Y + h;
  b.add(
    'paint_white',
    pose(bevelBox(d, h, w, 0.05), { p: [x, DECK_Y + h / 2, 0] }),
    HULL_WHITE,
    CLEAN,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.4, 0.03, w - 0.12, 0.01), { p: [x - 0.1, top + 0.09, 0], r: [0, 0, 0.5] }),
    WHITE,
    CLEAN,
  );
  for (const [z, yaw, span] of [
    [0, 0, 0.6],
    [-0.38, 0.55, 0.3],
    [0.38, -0.55, 0.3],
  ] as const) {
    const fx = x + d / 2 - 0.06 - (z ? 0.12 : 0);
    b.add(
      'glass',
      pose(box(0.015, 0.3, span, Infinity), { p: [fx, top + 0.15, z], r: [0, yaw, 0.28] }),
      WHITE,
      CLEAN,
    );
  }
  b.label(
    'RESCUE',
    0.14,
    { p: [x + d / 2 + 0.003, DECK_Y + 0.7, 0], r: [0, Math.PI / 2, 0] },
    { color: 'red' },
  );
};

/** 舵和油门：方向盘装在驾驶台后壁上，转向轴垂直于后壁；油门是台身右舷侧壁上的一个侧装手柄。 */
const helmControls = (b: PropBuilder) => {
  const { x, d, w, h } = HELM,
    back = x - d / 2,
    wheelY = DECK_Y + h - 0.12;
  b.add(
    'polymer_black',
    pose(ring(0.17, 0.016, 20, 6), { p: [back - 0.07, wheelY, -0.1], r: [0, 0, Math.PI / 2] }),
    WHITE,
    CLEAN,
  );
  b.add('steel_galv', rod([back, wheelY, -0.1], [back - 0.07, wheelY, -0.1], 0.02, 6), ALU, CLEAN);
  b.add(
    'polymer_black',
    pose(bevelBox(0.2, 0.18, 0.06, 0.01), { p: [back + 0.18, wheelY - 0.05, w / 2 + 0.03] }),
    WHITE,
    CLEAN,
  );
  b.add(
    'steel_galv',
    rod(
      [back + 0.18, wheelY - 0.02, w / 2 + 0.06],
      [back + 0.05, wheelY + 0.12, w / 2 + 0.1],
      0.013,
      6,
    ),
    ALU,
    CLEAN,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.05, 0.05, 0.12, 0.02), { p: [back + 0.05, wheelY + 0.12, w / 2 + 0.1] }),
    WHITE,
    CLEAN,
  );
};

/** 遮阳顶棚：四根立柱的 x（前后）、z（左右）和顶高。 */
const TTOP = { x0: 0.6, x1: 1.4, z: 0.42, y: 2.3 };

/** 顶棚：四根铝立柱立在驾驶台台面四角，篷板往后伸过驾驶员头顶；篷板上雷达罩、桅杆、两根鞭状天线；后柱上挂救生圈。 */
const tTop = (b: PropBuilder) => {
  const { x0, x1, z, y } = TTOP,
    foot = DECK_Y + HELM.h,
    alu = (a: V3, c: V3, r = 0.024) => b.add('steel_galv', rod(a, c, r, 8), ALU, CLEAN);
  for (const x of [x0, x1]) {
    for (const s of [-1, 1]) alu([x, foot, s * z], [x, y, s * z]);
    alu([x, y, -z], [x, y, z]);
  }
  for (const s of [-1, 1]) alu([x0 - 0.7, y, s * z], [x1, y, s * z]);
  b.add(
    'paint_white',
    pose(bevelBox(x1 - x0 + 0.95, 0.05, 2 * z + 0.4, 0.02), {
      p: [(x0 + x1) / 2 - 0.32, y + 0.05, 0],
    }),
    HULL_WHITE,
    CLEAN,
  );
  b.add(
    'paint_white',
    pose(cyl(0.3, 0.3, 0.22, 22, false, 1), { p: [(x0 + x1) / 2 + 0.1, y + 0.185, 0] }),
    HULL_WHITE,
    CLEAN,
  );
  alu([x0 - 0.45, y + 0.075, 0.25], [x0 - 0.45, y + 0.8, 0.25], 0.018);
  for (const s of [-1, 1]) {
    b.add(
      'polymer_black',
      rod([x1 + 0.1, y + 0.075, s * (z + 0.12)], [x1 + 0.06, y + 2.0, s * (z + 0.14)], 0.007, 4),
      WHITE,
      CLEAN,
    );
  }
  // 救生圈挂在左舷后柱外侧的托架上
  alu([x0, 1.75, -z], [x0, 1.75, -z - 0.12], 0.015);
  b.add(
    'paint_orange',
    pose(ring(0.29, 0.055, 18, 6), { p: [x0, 1.48, -z - 0.17], r: [Math.PI / 2, 0, 0] }),
    [1.1, 1, 1],
    CLEAN,
  );
};

/** 靠站架：驾驶员站着靠的软垫横在两根立管上，下面一个当座位用的储物箱，后面一道扶手。 */
const leaningPost = (b: PropBuilder) => {
  const x = -0.15,
    alu = (a: V3, c: V3, r = 0.022) => b.add('steel_galv', rod(a, c, r, 8), ALU, CLEAN);
  b.add(
    'paint_white',
    pose(bevelBox(0.55, 0.5, 0.85, 0.04), { p: [x - 0.1, DECK_Y + 0.25, 0] }),
    HULL_WHITE,
    CLEAN,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.5, 0.08, 0.82, 0.03), { p: [x - 0.1, DECK_Y + 0.54, 0] }),
    WHITE,
    CLEAN,
  );
  for (const s of [-1, 1]) {
    alu([x - 0.3, DECK_Y + 0.5, s * 0.36], [x - 0.3, DECK_Y + 1.05, s * 0.36]);
    alu([x - 0.3, DECK_Y + 1.05, s * 0.36], [x - 0.45, DECK_Y + 1.05, s * 0.36]);
  }
  alu([x - 0.45, DECK_Y + 1.05, -0.36], [x - 0.45, DECK_Y + 1.05, 0.36]);
  b.add(
    'polymer_black',
    pose(bevelBox(0.16, 0.22, 0.8, 0.05), { p: [x - 0.22, DECK_Y + 0.85, 0], r: [0, 0, 0.12] }),
    WHITE,
    CLEAN,
  );
};

/** 舷外机：贴着尾板的夹板，整流罩、中段、齿轮箱；防蚀板和船底齐平，尾鳍、螺旋桨毂在它下面。尾板正中一台。 */
const outboard = (b: PropBuilder) => {
  const ax = HULL.stern - 0.42,
    plate = hullAt(HULL.stern).keel + 0.02,
    black = (geo: BufferGeometry) => b.add('polymer_black', geo, WHITE, CLEAN);
  b.add(
    'steel_dark',
    pose(box(0.3, 0.4, 0.4, Infinity), { p: [HULL.stern - 0.15, 0.1, 0] }),
    WHITE,
    CLEAN,
  );
  black(pose(bevelBox(0.8, 0.9, 0.58, 0.12), { p: [ax - 0.08, plate + 1.42, 0] }));
  black(pose(bevelBox(0.34, 0.98, 0.2, 0.04), { p: [ax, plate + 0.48, 0] }));
  black(pose(box(0.52, 0.02, 0.32, Infinity), { p: [ax + 0.02, plate, 0] }));
  black(pose(bevelBox(0.6, 0.2, 0.16, 0.06), { p: [ax + 0.04, plate - 0.13, 0] }));
  black(pose(box(0.22, 0.24, 0.035, Infinity), { p: [ax - 0.06, plate - 0.34, 0] }));
  b.add(
    'steel_dark',
    pose(cyl(0.07, 0.05, 0.16, 12, false, 1), {
      p: [ax - 0.33, plate - 0.13, 0],
      r: [0, 0, Math.PI / 2],
    }),
    WHITE,
    CLEAN,
  );
  for (const s of [-1, 1]) {
    b.label(
      '300',
      0.11,
      { p: [ax - 0.1, plate + 1.55, s * 0.291], r: [0, s > 0 ? 0 : Math.PI, 0] },
      { color: 'white' },
    );
  }
};
/** 船最低处（尾鳍底）在吃水线以下多深。 */
export const BOAT_DRAFT = -(hullAt(HULL.stern).keel + 0.02 - 0.46);

/** 浮筒上某处缆绳越过去的两个点：浮筒内肩（45° 处）和浮筒顶，都离浮筒表面一个绳的半径。 */
const overTube = (x: number, side: number, toward: number): V3[] => {
  const { p, r } = tubeAtX(x, side),
    k = r + ROPE_R + 0.005,
    c = Math.SQRT1_2;
  return [
    [p[0], p[1] + k * c, p[2] - side * toward * k * c],
    [p[0], p[1] + k, p[2]],
  ];
};
/** 两根缆在船上的点（从系缆桩出发，越过浮筒）：船头缆从锚舱盖上的桩越过船头，船尾缆从右舷尾桩越过右舷浮筒。 */
const bowTop = tubeAtX(HULL.bow, 1);
export const BOAT_LINES = {
  bow: [
    [HULL.bow - 0.5, hullAt(HULL.bow - 0.5).sheer, 0],
    [
      bowTop.p[0] - (bowTop.r + ROPE_R) * Math.SQRT1_2,
      bowTop.p[1] + (bowTop.r + ROPE_R) * Math.SQRT1_2,
      0,
    ],
    [bowTop.p[0], bowTop.p[1] + bowTop.r + ROPE_R + 0.005, 0],
  ] as V3[],
  stern: [[-2.85, DECK_Y, 0.78] as V3, ...overTube(-2.85, 1, 1)],
};

/** 甲板上的系缆桩、尾部拖带桩，右舷（靠码头那侧）两个大护舷，吊在扶手上。 */
const fittings = (b: PropBuilder) => {
  const alu = (geo: BufferGeometry) => b.add('steel_galv', geo, ALU, CLEAN),
    cleat = ([x, y, z]: V3, yaw = 0) => {
      alu(pose(bevelBox(0.25, 0.035, 0.05, 0.012), { p: [x, y + 0.07, z], r: [0, yaw, 0] }));
      alu(
        pose(box(0.035, 0.06, 0.12, Infinity), {
          p: [x, y + 0.03, z],
          r: [0, yaw + Math.PI / 2, 0],
        }),
      );
    };
  cleat(BOAT_LINES.bow[0]!);
  cleat(BOAT_LINES.stern[0]!);
  cleat([BOAT_LINES.stern[0]![0], DECK_Y, -BOAT_LINES.stern[0]![2]]);
  alu(pose(cyl(0.05, 0.05, 0.32, 12, false, 1), { p: [-2.55, DECK_Y + 0.16, 0] }));
  alu(rod([-2.55, DECK_Y + 0.25, -0.12], [-2.55, DECK_Y + 0.25, 0.12], 0.018, 6));
  for (const x of [HANDLE_XS[1]!, HANDLE_XS[3]!]) {
    const { p, r } = tubeAtX(x, 1),
      fz = p[2] + r + FENDER.r,
      top: V3 = [x, p[1] - 0.2, fz];
    b.add(
      'polymer_black',
      pose(cyl(FENDER.r, FENDER.r, FENDER.len, 16, false, 2), {
        p: [x, top[1] - FENDER.len / 2, fz],
      }),
      WHITE,
      CLEAN,
    );
    // 吊绳从护舷顶拉到扶手（浮筒外上方），不穿浮筒
    b.add('rope', rod(top, [x, p[1] + r * 0.75, p[2] + r * 0.75], 0.009, 4), WHITE, CLEAN);
  }
};
/** 护舷：半径、长。 */
const FENDER = { r: 0.15, len: 0.6 };
/** 船右舷最外沿（护舷外皮）离船中线多远：靠泊时要比这再离岸壁远一点。 */
export const BOAT_REACH = tubeAtX(0, 1).p[2] + TUBE.r + 2 * FENDER.r;

/** 灯：顶棚桅杆上的白色桅灯（常亮），篷板后沿的琥珀色救援闪灯，驾驶台两侧的红绿舷灯。 */
const boatLamps = (lamps: Lamps) => {
  const { x0, y } = TTOP,
    side = HELM.w / 2 + 0.005,
    dot = (p: V3, r: number) => pose(cyl(r, r, r * 1.5, 8, false, 1), { p });
  lamps.add(dot([x0 - 0.45, y + 0.83, 0.25], 0.035), [9, 9, 8.5]);
  lamps.add(dot([x0 - 0.75, y + 0.13, -0.3], 0.07), [11, 5.2, 0.8], 1.3, 0, 0.1);
  lamps.add(dot([HELM.x + 0.2, DECK_Y + 0.95, -side], 0.03), [9, 0.6, 0.4]);
  lamps.add(dot([HELM.x + 0.2, DECK_Y + 0.95, side], 0.03), [0.6, 8, 2.4]);
};

/** 船的局部包围盒（碰撞用）：从舷外机到船头浮筒外皮，宽到浮筒外沿，高从吃水线下一点到甲板以上。 */
export const BOAT_BOX = {
  min: [HULL.stern - TUBE.tail - 0.4, -0.1, -(HULL.half + TUBE.out + TUBE.r)] as V3,
  max: [HULL.bow + TUBE.r, 0.9, HULL.half + TUBE.out + TUBE.r] as V3,
};

/**
 * 建接应艇。返回 root（摆到场景里的那一层）和 hull（随浪起伏、摇摆的那一层，灯也挂在它下面）。
 * lamps 要给船单独一个批次（时间和远景的灯共用）。
 */
export const buildRescueBoat = (ctx: GameContext, lamps: Lamps) => {
  const b = new PropBuilder(ctx, 7_301);
  hull(b);
  tubes(b);
  handles(b);
  helmConsole(b);
  helmControls(b);
  tTop(b);
  leaningPost(b);
  outboard(b);
  fittings(b);
  const size = [0, 1, 2].map((i) => BOAT_BOX.max[i]! - BOAT_BOX.min[i]!) as unknown as V3,
    hullGroup = b.build(size, []);
  boatLamps(lamps);
  const lampMesh = lamps.build();
  if (lampMesh) hullGroup.add(lampMesh);
  const root = new Group();
  root.name = 'boat';
  root.add(hullGroup);
  root.userData['noMerge'] = true;
  return { root, hull: hullGroup };
};
