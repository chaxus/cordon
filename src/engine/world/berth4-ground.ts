/**
 * Berth 4 堆场的地面：积水坑和车辙的高度、地面标线贴图。
 * 车辙、积水、车道线、箱位、警示区、胎印和油污从堆场数据（levels/berth4-yard.ts 的车道、积水坑、箱位、道具）、
 * 库棚的门（berth4-shed-kit.ts）和码头（quay.ts）算出来，堆场改了布局地面跟着变；只有几处喷字的位置是手定的。
 *
 * 高度给 world/apron-field.ts 的高度场（负数往下凹，越低越容易积水）；标线画在 world/apron.ts 的标线贴图里，
 * 贴图通道：R 黄漆、G 白漆、B 轮胎印和油污（gpu/wgsl/water/apron.wgsl）。
 */
import { createRng } from '../core/prelude';
import { DOOR_E, DOOR_N, SHED } from './berth4-shed-kit';
import { QUAY } from './quay';
import {
  YARD_LANES,
  YARD_PROPS,
  YARD_PUDDLES,
  YARD_STACKS,
  YARD_STAIRS,
  onStack,
  stackFootprint,
  stackLen,
  type YardLane,
  type YardStack,
} from './levels/berth4-yard';

const YELLOW = '#ff0000';
const WHITE = '#00ff00';
const grime = (a: number) => `rgba(0,0,255,${a.toFixed(3)})`;
/** 车辙：两道轮迹离中线各 0.9 m（集卡、叉车的轮距一半上下），一道宽约 0.7 m。 */
const WHEEL = 0.9;
const RUT = 0.3;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 点在车道上的位置：沿车道的比例 t（0..1）和离中线的横向距离 s。 */
const onLane = (lane: YardLane, x: number, z: number) => {
  const [ax, az] = lane.from,
    dx = lane.to[0] - ax,
    dz = lane.to[1] - az,
    len = Math.hypot(dx, dz),
    t = ((x - ax) * dx + (z - az) * dz) / (len * len),
    s = ((x - ax) * dz - (z - az) * dx) / len;
  return { t, s, len };
};

/**
 * 堆场造成的高度变化（负数是往下凹）：积水坑是椭圆的浅坑，边缘用噪声扰一下；
 * 车辙沿车道中线两侧各一道，深浅按噪声断续，离车道两头 3 m 内渐浅。
 * noise(x, z) 返回 0..1 的平滑噪声。
 */
export const yardHeight = (x: number, z: number, noise: (x: number, z: number) => number) => {
  let h = 0;
  for (const [px, pz, rx, rz, depth] of YARD_PUDDLES) {
    const dx = (x - px) / rx,
      dz = (z - pz) / rz,
      d2 = dx * dx + dz * dz;
    // 先粗筛：坑在 r = 1.45 处见底，扰动最多再往外推 0.25，1.7² 以外不用算噪声（高度图每个像素都要算，噪声贵）
    if (d2 > 2.9) continue;
    const r = Math.sqrt(d2) + (noise(x / 1.6, z / 1.6) - 0.5) * 0.5;
    h -= depth * (1 - smooth(0.35, 1.45, r));
  }
  for (const lane of Object.values(YARD_LANES)) {
    const { t, s, len } = onLane(lane, x, z),
      across = (Math.abs(s) - WHEEL) / RUT;
    if (t < 0 || t > 1 || Math.abs(across) > 3) continue;
    const ends = smooth(0, 3 / len, t) * smooth(0, 3 / len, 1 - t),
      broken = smooth(0.38, 0.6, noise(x / 7 + 3.3, z / 7 - 1.7));
    h -= 0.12 * ends * broken * Math.exp(-across * across);
  }
  return h;
};

interface Painter {
  g: CanvasRenderingContext2D;
  font: string;
  rand: () => number;
}

const line = (
  { g }: Painter,
  [x0, z0]: readonly [number, number],
  [x1, z1]: readonly [number, number],
  w: number,
  c: string,
  dash: number[] = [],
) => {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.lineCap = 'butt';
  g.setLineDash(dash);
  g.beginPath();
  g.moveTo(x0, z0);
  g.lineTo(x1, z1);
  g.stroke();
  g.setLineDash([]);
};

/**
 * 地上喷的字。画布 x 向右、z 向下：angle 0 的字从北往南看是正的，π/2 从西往东看，π 从南往北看。
 */
const text = (
  { g, font }: Painter,
  s: string,
  [x, z]: readonly [number, number],
  size: number,
  angle: number,
  c: string,
  maxWidth?: number,
) => {
  g.save();
  g.translate(x, z);
  g.rotate(angle);
  g.scale(size / 100, size / 100);
  g.font = `800 100px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = c;
  g.fillText(s, 0, 0, maxWidth === undefined ? undefined : (maxWidth * 100) / size);
  g.restore();
};

/** 斜纹警示区：45° 斜线，外加一圈边框。 */
const hatch = (p: Painter, x0: number, z0: number, x1: number, z1: number, step: number) => {
  const { g } = p,
    h = z1 - z0;
  g.save();
  g.beginPath();
  g.rect(x0, z0, x1 - x0, h);
  g.clip();
  for (let o = -h; o < x1 - x0; o += step) line(p, [x0 + o, z1], [x0 + o + h, z0], 0.16, YELLOW);
  g.restore();
  g.strokeStyle = YELLOW;
  g.lineWidth = 0.14;
  g.strokeRect(x0, z0, x1 - x0, h);
};

/** 库棚北门门外的斜纹区，再往北 1.4 m 是"KEEP CLEAR"的字；门前那段车道的标线从字的北边开始画。 */
const NORTH_HATCH = {
  x0: DOOR_N.x0 - 0.5,
  x1: DOOR_N.x1 + 0.5,
  z0: SHED.z1 + 0.4,
  z1: SHED.z1 + 2.6,
} as const;

/** 沿 z 的车道（北门车道、库棚门前）：两条白边线、黄虚中线。 */
const laneAlongZ = (p: Painter, lane: YardLane, z0: number, z1: number) => {
  const x = lane.from[0],
    h = lane.width / 2 - 0.15;
  for (const side of [-h, h]) line(p, [x + side, z0], [x + side, z1], 0.15, WHITE);
  line(p, [x, z0 + 0.8], [x, z1 - 0.8], 0.12, YELLOW, [2.4, 3.6]);
};

/** 车道标线：边线、虚中线（十字路口断开）、进主车道前的让行虚线、西门进来的字。 */
const paintLanes = (p: Painter) => {
  const { main, north, spur } = YARD_LANES,
    mz = main.from[1],
    mh = main.width / 2,
    n0 = north.from[0] - north.width / 2,
    n1 = north.from[0] + north.width / 2,
    s0 = spur.from[0] - spur.width / 2,
    s1 = spur.from[0] + spur.width / 2;
  // 主车道北边线在北门车道接进来的地方断开，南边线在库棚门前那段接进来的地方断开；中线按两者的并集断开
  for (const [z, g0, g1] of [
    [mz + mh - 0.15, n0, n1],
    [mz - mh + 0.15, s0, s1],
  ] as const) {
    line(p, [main.from[0] + 0.6, z], [g0, z], 0.15, WHITE);
    line(p, [g1, z], [main.to[0] - 0.6, z], 0.15, WHITE);
  }
  const c0 = Math.min(n0, s0) - 0.5,
    c1 = Math.max(n1, s1) + 0.5;
  // 西门里那段地上有字，中线从字后面开始
  line(p, [main.from[0] + 14, mz], [c0, mz], 0.12, YELLOW, [2.4, 3.6]);
  line(p, [c1, mz], [main.to[0] - 1, mz], 0.12, YELLOW, [2.4, 3.6]);
  laneAlongZ(p, north, mz + mh, north.from[1] - 0.6);
  laneAlongZ(p, spur, NORTH_HATCH.z1 + 1.4, mz - mh);
  line(p, [n0, mz + mh + 0.5], [n1, mz + mh + 0.5], 0.3, WHITE, [0.6, 0.45]);
  line(p, [s0, mz - mh - 0.5], [s1, mz - mh - 0.5], 0.3, WHITE, [0.6, 0.45]);
  text(p, 'BERTH 4', [main.from[0] + 4.4, mz], 1.9, Math.PI / 2, YELLOW, main.width - 1);
  text(p, 'NO PARKING', [main.from[0] + 11, mz], 0.9, Math.PI / 2, WHITE, main.width - 1);
};

/** 楼梯在地上占的矩形 [x0, z0, x1, z1]（YARD_STAIRS 朝北爬，3 m 长、1 m 宽）。 */
const STAIRS_RECT = [
  YARD_STAIRS[0] - 0.5,
  YARD_STAIRS[1] - 1.5,
  YARD_STAIRS[0] + 0.5,
  YARD_STAIRS[1] + 1.5,
] as const;
const blocked = (x: number, z: number) =>
  onStack(x, z, 0.3) ||
  (x > STAIRS_RECT[0] - 0.6 &&
    x < STAIRS_RECT[2] + 0.6 &&
    z > STAIRS_RECT[1] - 0.6 &&
    z < STAIRS_RECT[3] + 0.6);

/** 箱位号的候选位置 [x, z, 字的转角]：南北向的箱位先南头再北头，东西向的先北边再南边。 */
const bayLabelSpots = (s: YardStack, [, z0, , z1]: readonly number[]) =>
  Math.abs(Math.sin(s.yaw)) > 0.5
    ? ([
        [s.at[0], z0! - 0.75, Math.PI],
        [s.at[0], z1! + 0.75, 0],
      ] as const)
    : ([
        [s.at[0], z1! + 0.75, 0],
        [s.at[0], z0! - 0.75, Math.PI],
      ] as const);

/**
 * 箱位：轴对齐的箱位画白框，号码喷在空着的一头或一边（被别的箱子、楼梯占了就换一处，都占了就不喷），
 * 朝向让站在那一侧的人看是正的。
 */
const paintBays = (p: Painter) => {
  const count = new Map<string, number>();
  for (const s of YARD_STACKS) {
    const along = Math.abs(Math.sin(s.yaw));
    if (!s.row || (along > 0.01 && along < 0.99)) continue;
    const rect = stackFootprint(s),
      [x0, z0, x1, z1] = rect,
      n = (count.get(s.row) ?? 0) + 1;
    count.set(s.row, n);
    p.g.strokeStyle = WHITE;
    p.g.lineWidth = 0.1;
    p.g.strokeRect(x0 - 0.2, z0 - 0.2, x1 - x0 + 0.4, z1 - z0 + 0.4);
    const spot = bayLabelSpots(s, rect).find(([x, z]) => !blocked(x, z));
    if (spot) {
      text(p, `${s.row}-${String(n).padStart(2, '0')}`, [spot[0], spot[1]], 0.62, spot[2], YELLOW);
    }
  }
};

/** 警示区：库棚北门、东门门外，楼梯脚前，码头梯子口；码头前沿的泊位名。 */
const paintHazards = (p: Painter) => {
  const n = NORTH_HATCH;
  hatch(p, n.x0, n.z0, n.x1, n.z1, 0.7);
  text(p, 'KEEP CLEAR', [(n.x0 + n.x1) / 2, n.z1 + 0.7], 0.6, 0, WHITE, n.x1 - n.x0);
  hatch(p, SHED.x1 + 0.4, DOOR_E.z0 - 0.5, SHED.x1 + 3.4, DOOR_E.z1 + 0.5, 0.75);
  // 楼梯脚前：从主车道北边线往北到楼梯脚，不压边线
  const laneEdge = YARD_LANES.main.from[1] + YARD_LANES.main.width / 2 + 0.1;
  hatch(p, STAIRS_RECT[0] - 0.2, laneEdge, STAIRS_RECT[2] + 0.2, STAIRS_RECT[1] - 0.1, 0.6);
  // 码头梯子口：梯子两边各 1.6 m，从里面那条起重机轨道往里 2 m
  const ladderX0 = QUAY.rails[1] - 2.3;
  hatch(p, ladderX0, QUAY.ladderZ - 1.6, QUAY.rails[1] - 0.3, QUAY.ladderZ + 1.6, 0.65);
  text(p, 'LADDER', [ladderX0 - 0.8, QUAY.ladderZ], 0.7, Math.PI / 2, WHITE);
  // 泊位名：码头前沿 Q1 北边、积水坑之间的空地上
  text(p, 'BERTH 4', [21.4, 0.8], 2.1, Math.PI / 2, WHITE, 6.4);
};

/**
 * 一辆车开过留下的两道胎印：沿 a→b 分成约 1.5 m 的小段，横向随机游走一点（车不会开得笔直），
 * 每段深浅略有不同；前后两头淡出。
 */
const tyreRun = (p: Painter, a: readonly number[], b: readonly number[], alpha: number) => {
  const { g, rand } = p,
    dx = b[0]! - a[0]!,
    dz = b[1]! - a[1]!,
    len = Math.hypot(dx, dz) || 1,
    nx = -dz / len,
    nz = dx / len,
    steps = Math.max(2, Math.round(len / 1.5)),
    drift: number[] = [0];
  for (let i = 1; i <= steps; i += 1) drift.push(drift[i - 1]! * 0.85 + (rand() - 0.5) * 0.18);
  g.lineCap = 'round';
  g.lineWidth = 0.3;
  for (const side of [-WHEEL, WHEEL]) {
    for (let i = 0; i < steps; i += 1) {
      const fade = Math.min(1, (i + 0.5) / 2, (steps - i - 0.5) / 2),
        o0 = side + drift[i]!,
        o1 = side + drift[i + 1]!,
        t0 = i / steps,
        t1 = (i + 1) / steps;
      g.strokeStyle = grime(alpha * fade * (0.75 + rand() * 0.5));
      g.beginPath();
      g.moveTo(a[0]! + dx * t0 + nx * o0, a[1]! + dz * t0 + nz * o0);
      g.lineTo(a[0]! + dx * t1 + nx * o1, a[1]! + dz * t1 + nz * o1);
      g.stroke();
    }
  }
};

/**
 * 一辆车从主车道拐进南北向的车道：内外两道同心的四分之一圆弧，和主车道中线、那条车道中线都相切。
 * fromWest 是车从西边来，north 是往北拐（否则往南拐进库棚门前）。
 */
const tyreTurn = (
  p: Painter,
  laneX: number,
  fromWest: boolean,
  north: boolean,
  r: number,
  alpha: number,
) => {
  const { g } = p,
    mz = YARD_LANES.main.from[1],
    cx = laneX + (fromWest ? -r : r),
    cz = mz + (north ? r : -r),
    // 起点在主车道中线上（相对圆心正北或正南），终点在那条车道中线上（相对圆心正东或正西）
    a0 = north ? -Math.PI / 2 : Math.PI / 2,
    a1 = fromWest ? 0 : Math.PI,
    ccw = (a1 - a0 + 2 * Math.PI) % (2 * Math.PI) > Math.PI;
  g.lineCap = 'round';
  g.lineWidth = 0.3;
  g.strokeStyle = grime(alpha);
  for (const side of [-WHEEL, WHEEL]) {
    g.beginPath();
    g.arc(cx, cz, r + side, a0, a1, ccw);
    g.stroke();
  }
};

/** 胎印：每条车道按长度分配几趟车，十字路口几道拐弯的弧。 */
const paintTyres = (p: Painter) => {
  const { rand } = p;
  for (const lane of Object.values(YARD_LANES)) {
    const dx = lane.to[0] - lane.from[0],
      dz = lane.to[1] - lane.from[1],
      len = Math.hypot(dx, dz),
      nx = -dz / len,
      nz = dx / len;
    for (let i = 0, runs = Math.round(len / 2.2); i < runs; i += 1) {
      const t0 = rand() * 0.8,
        t1 = Math.min(1, t0 + 0.15 + rand() * 0.5),
        off = (rand() - 0.5) * Math.max(0, lane.width - 2 * WHEEL - 0.4);
      tyreRun(
        p,
        [lane.from[0] + dx * t0 + nx * off, lane.from[1] + dz * t0 + nz * off],
        [lane.from[0] + dx * t1 + nx * off, lane.from[1] + dz * t1 + nz * off],
        0.1 + rand() * 0.16,
      );
    }
  }
  for (let i = 0; i < 8; i += 1) {
    const north = i % 2 === 0,
      lane = north ? YARD_LANES.north : YARD_LANES.spur;
    tyreTurn(p, lane.from[0], rand() < 0.5, north, 3.4 + rand() * 1.4, 0.08 + rand() * 0.12);
  }
};

/** 油污、刮痕：叉车、发电机停的地方和冷藏机组底下的污渍，车道里零碎的刮痕。 */
const paintGrime = (p: Painter) => {
  const { g, rand } = p,
    stain = (x: number, z: number, r: number, a: number) => {
      const grad = g.createRadialGradient(x, z, 0, x, z, r);
      grad.addColorStop(0, grime(a));
      grad.addColorStop(0.6, grime(a * 0.5));
      grad.addColorStop(1, grime(0));
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x, z, r, r * (0.6 + rand() * 0.4), rand() * Math.PI, 0, Math.PI * 2);
      g.fill();
    };
  for (const s of YARD_STACKS) {
    if (!s.items.some(([, , o]) => o?.['reefer'])) continue;
    // 冷藏机组挂在箱子局部 −x 那头、伸出 0.25 m（world/stage.ts 的 stack）
    const d = stackLen(s) / 2 + 0.25;
    stain(s.at[0] - d * Math.cos(s.yaw), s.at[1] + d * Math.sin(s.yaw), 0.9, 0.32);
  }
  for (const [name, x, z] of YARD_PROPS) {
    if (name !== 'forklift' && name !== 'generator') continue;
    stain(x + (rand() - 0.5), z + (rand() - 0.5), 1 + rand() * 0.8, 0.28 + rand() * 0.14);
  }
  g.lineCap = 'round';
  const lanes = Object.values(YARD_LANES);
  for (let i = 0; i < 45; i += 1) {
    const lane = lanes[Math.floor(rand() * lanes.length)]!,
      t = rand(),
      off = (rand() - 0.5) * lane.width,
      dx = lane.to[0] - lane.from[0],
      dz = lane.to[1] - lane.from[1],
      len = Math.hypot(dx, dz),
      x = lane.from[0] + dx * t - (dz / len) * off,
      z = lane.from[1] + dz * t + (dx / len) * off,
      a = rand() * Math.PI,
      l = 0.4 + rand() * 1.6;
    g.strokeStyle = grime(0.07 + rand() * 0.18);
    g.lineWidth = 0.06 + rand() * 0.12;
    g.beginPath();
    g.moveTo(x, z);
    g.lineTo(x + Math.cos(a) * l, z + Math.sin(a) * l);
    g.stroke();
  }
};

/**
 * 在标线贴图上画堆场的标线、箱位、警示区、胎印和油污。g 已经换成世界坐标（x 向右、z 向下），
 * 混合模式是 'lighter'（各通道相加）。随机数每次从同一个种子开始，贴图每局一样。
 */
export const paintYard = (g: CanvasRenderingContext2D, font: string) => {
  const p: Painter = { g, font, rand: createRng(4417) };
  paintLanes(p);
  paintBays(p);
  paintHazards(p);
  paintTyres(p);
  paintGrime(p);
};
