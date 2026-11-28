/**
 * 海浪：浪谱取样、三组浪按位置的权重、某点的海面位移。
 *
 * 浪按真实港口排（gpu/wgsl/water/sea.wgsl 按同一张浪表、同一组常数画，常数经 uniform 传过去，只在这里定一次）：
 * - 港内：防波堤到码头约 330 m 的风区，风浪按 JONSWAP 的有限风区公式，只有十来厘米、周期一秒左右的碎浪；
 * - 堤外：长周期的涌浪，加上外海充分成长的风浪；
 * - 口门：涌浪从防波堤的口门透进港，正对口门的水域多、两边的掩护区少，越往港里越弱。
 * 每道浪是一个 Gerstner 波，从浪谱上按频率分段取样。河岸关卡没有防波堤和涌浪，只有风浪。
 */
import { smoothstep } from '../core/prelude';
import { SKYLINE } from './harbour-skyline';

const G = 9.81;
/** 浪的三组：堤外的涌浪、堤外的风浪、港内的碎浪。 */
export const Group = { Swell: 0, OpenSea: 1, Harbour: 2 } as const;
export type Group = (typeof Group)[keyof typeof Group];
export interface Wave {
  dir: readonly [number, number];
  amp: number;
  k: number;
  omega: number;
  phase: number;
  /** Gerstner 的水平位移系数（浪尖多尖）。 */
  q: number;
  group: Group;
}

/** 风：10 m/s（6 级强风，下着暴雨），风向和雨一致（world/rain.ts 的 WIND），从海上吹向码头。 */
export const WIND_SPEED = 10;
const unit = (x: number, z: number) => [x / Math.hypot(x, z), z / Math.hypot(x, z)] as const;
export const WIND_DIR = unit(-2.4, 1.0);
/** 涌浪从东南外海来，往码头走。 */
const SWELL_DIR = unit(-1, 0.25);
/** 港内风区：码头到防波堤（m）。 */
const HARBOUR_FETCH = SKYLINE.breakwater.x - 30;
/** 堤外风区（m）：外海开阔水域约 20 km。 */
const OPEN_FETCH = 20_000;
/** 堤外涌浪：有效波高（m）、谱峰周期（s）。 */
const SWELL = { hs: 1.2, tp: 9 };
/** 着色器里浪表的槽位（sea.wgsl 的 WAVES）。 */
export const WAVE_SLOTS = 14;

/**
 * 口门透浪（sea.wgsl 经 uGate、uBreakwater 拿到同一组数）：堤线两侧 edge m 内过渡；正对口门的水域留 lit + shadow，
 * 口门两边的掩护区留 shadow（口门端头外 soft m 内过渡）；从堤线往港里每 decay m 再衰减到 1/e。
 * 量级按港工的绕射系数：口门后几百米处约 0.2–0.5，掩护区约 0.1–0.2。
 */
export const GATE = { edge: 15, soft: 40, shadow: 0.15, lit: 0.35, decay: 600 } as const;

/**
 * 海面网格的格子（world/sea.ts 的 seaGeometry 按它铺，着色器按它估格子大小，CPU 的海面高也按它滤掉网格画不出的短浪）：
 * 往海里、往陆地、沿 z 各一条从 first 起、每格放大 grow 倍、到 cap 为止的坐标。
 */
export const GRID = {
  sea: { first: 0.6, grow: 1.06, cap: 40 },
  land: { first: 4, grow: 1.12, cap: 60 },
  z: { first: 0.8, grow: 1.06, cap: 40 },
} as const;
/** (x, z) 处网格格子的边长（m）：等比数列在距离 d 处的格子约 first + (grow − 1)·d。 */
export const cellAt = (x: number, z: number, quayX: number) => {
  const along = x >= quayX ? GRID.sea : GRID.land,
    cx = Math.min(along.cap, along.first + (along.grow - 1) * Math.abs(x - quayX)),
    cz = Math.min(GRID.z.cap, GRID.z.first + (GRID.z.grow - 1) * Math.abs(z));
  return Math.max(cx, cz);
};
/** 一道波长 lambda 的浪在格子 cell 上能做多少位移：短于四格的不做，八格以上全做（免得锯齿）。 */
export const shownOnGrid = (lambda: number, cell: number) => smoothstep(4 * cell, 8 * cell, lambda);

/** JONSWAP 有限风区：有效波高和谱峰周期（Hasselmann 等 1973，CERC 的拟合）。 */
const fetchLimited = (u: number, fetch: number) => {
  const x = (G * fetch) / (u * u);
  return { hs: (0.0016 * Math.sqrt(x) * u * u) / G, tp: (0.286 * Math.cbrt(x) * u) / G };
};

/** 带种子的 0–1 随机数（xorshift32），浪表每次建出来一样。 */
const seeded = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4_294_967_296;
  };
};

/** JONSWAP 谱（γ = 3.3）在角频率 w 处的形状（没乘常数，取样后按有效波高校正）。 */
const jonswap = (w: number, wp: number) => {
  const sigma = w <= wp ? 0.07 : 0.09,
    r = Math.exp(-((w - wp) ** 2) / (2 * sigma * sigma * wp * wp));
  return w ** -5 * Math.exp(-1.25 * (wp / w) ** 4) * 3.3 ** r;
};

/**
 * 从 JONSWAP 谱上取 n 道浪：频率从谱峰的 0.75 倍到 2.5 倍等分，每段的能量给一道浪，方向在主方向两边按 cos² 分布散开
 * （spread 弧度内）。波高按 Hs = 4√m0 校正，取出来的浪合起来正好是这个有效波高。
 * 三组浪可能叠在一起（口门外），每道浪的浪尖陡度 q·k·a 不超过 0.3 / n：三组叠满也不到 0.9，浪尖不会翻卷。
 */
const sampleSpectrum = (
  sea: { hs: number; tp: number },
  dir: readonly [number, number],
  spread: number,
  n: number,
  group: Group,
  rand: () => number,
): Wave[] => {
  const wp = (2 * Math.PI) / sea.tp,
    w0 = wp * 0.75,
    dw = (wp * 2.5 - w0) / n,
    energy = Array.from({ length: n }, (_, i) => jonswap(w0 + (i + 0.5) * dw, wp) * dw),
    scale = (sea.hs / 4) ** 2 / energy.reduce((a, b) => a + b, 0);
  return energy.map((e, i) => {
    const omega = w0 + (i + rand()) * dw,
      k = (omega * omega) / G,
      amp = Math.sqrt(2 * e * scale),
      // cos² 方向分布的反函数近似：偏角大多落在中间
      turn = spread * Math.asin(2 * rand() - 1) * (2 / Math.PI),
      c = Math.cos(turn),
      s = Math.sin(turn);
    return {
      dir: [dir[0] * c - dir[1] * s, dir[0] * s + dir[1] * c] as const,
      amp,
      k,
      omega,
      phase: rand() * 2 * Math.PI,
      q: Math.min(1, 0.3 / (n * Math.max(1e-6, k * amp))),
      group,
    };
  });
};

/** 浪表：堤外涌浪 4 道、堤外风浪 4 道、港内碎浪 6 道（河岸关卡只有碎浪）。 */
export const buildWaves = (swell: boolean): Wave[] => {
  const rand = seeded(7_301);
  return [
    ...(swell ? sampleSpectrum(SWELL, SWELL_DIR, 0.25, 4, Group.Swell, rand) : []),
    ...(swell
      ? sampleSpectrum(fetchLimited(WIND_SPEED, OPEN_FETCH), WIND_DIR, 0.6, 4, Group.OpenSea, rand)
      : []),
    ...sampleSpectrum(
      fetchLimited(WIND_SPEED, HARBOUR_FETCH),
      WIND_DIR,
      0.7,
      6,
      Group.Harbour,
      rand,
    ),
  ].slice(0, WAVE_SLOTS);
};

/** (x, z) 处三组浪的权重：[涌浪，堤外风浪，港内碎浪]。sea.wgsl 的 groupWeights 是同一个式子。 */
export const groupWeights = (x: number, z: number, swell: boolean): [number, number, number] => {
  if (!swell) return [0, 0, 1];
  const { x: bx, gap } = SKYLINE.breakwater,
    out = smoothstep(bx - GATE.edge, bx + GATE.edge, x),
    lit = smoothstep(gap[0] - GATE.soft, gap[0], z) * smoothstep(gap[1] + GATE.soft, gap[1], z),
    through = (GATE.shadow + GATE.lit * lit) * Math.exp(-Math.max(0, bx - x) / GATE.decay);
  return [out + (1 - out) * through, out, 1 - out];
};

/**
 * 某一时刻 (x, z) 处的海面位移 [dx, dy, dz]：和着色器的顶点位移一样，网格画不出的短浪不算（船跟着看得见的水面走）。
 */
export const surfaceAt = (
  waves: readonly Wave[],
  x: number,
  z: number,
  t: number,
  opts: { swell: boolean; quayX: number },
): [number, number, number] => {
  const w = groupWeights(x, z, opts.swell),
    cell = cellAt(x, z, opts.quayX),
    d: [number, number, number] = [0, 0, 0];
  for (const wave of waves) {
    const g = w[wave.group] * shownOnGrid((2 * Math.PI) / wave.k, cell),
      th = wave.k * (wave.dir[0] * x + wave.dir[1] * z) - wave.omega * t + wave.phase,
      h = wave.q * wave.amp * Math.cos(th) * g;
    d[0] += wave.dir[0] * h;
    d[1] += wave.amp * Math.sin(th) * g;
    d[2] += wave.dir[1] * h;
  }
  return d;
};
