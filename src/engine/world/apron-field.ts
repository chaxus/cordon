/**
 * 码头地面的高度场（米）、积水水位、积水查询。
 *
 * - 高度：重箱压出来的沉降、摊铺留下的不平、每隔一段一道排水沟（沟边最先积水），Berth 4 堆场再加积水坑和车辙
 *   （world/berth4-ground.ts）；码头前沿最后 1.5 m 往胸墙的排水口斜下去，水流进海、不积水；
 * - 水位：地面上存的水（mm）按雨强进来、按排水和下渗出去，水位跟着存水涨落：暴雨里水洼一分钟内明显变大、连成片，
 *   雨停了慢慢退干；
 * - 比水位低 PUDDLE_DEPTH 以上的地方就是水洼：脚步声、弹着点、雨的水花（gpu/wgsl/custom/rain-splash.wgsl）、
 *   地面着色器（gpu/wgsl/water/apron.wgsl）都按同一个水位、同一个门槛判断。
 * 着色器拿到的是遮罩贴图（fillMask：R 高度、G 车轮磨亮、B 油污）和此刻的水位。
 */
import { smoothstep } from '../core/prelude';
import { yardHeight } from './berth4-ground';
import { YARD_LANES, YARD_PUDDLES, YARD_STACKS } from './levels/berth4-yard';
import { byte, layered } from './noise';

/** 高度贴图存的范围（米）：R 0 是 HEIGHT_MIN，1 是 HEIGHT_MIN + HEIGHT_SPAN（8 位，每级约 0.5 mm）。 */
export const HEIGHT_MIN = -0.07;
export const HEIGHT_SPAN = 0.12;
/** 比水位低多少才算水洼（米）：薄于 2 mm 的水只是湿，踩上去没有水声。 */
export const PUDDLE_DEPTH = 0.002;
/** 堆场数据（levels/berth4-yard.ts 的积水坑深度、berth4-ground.ts 的车辙）的一个单位是多少米：坑约 3 cm，车辙约 2 cm。 */
const YARD_UNIT = 0.15;
/** 堆场的排水沟：平行于岸线，每隔 DRAIN_SPACING 一道；沟两边各 1 m 往沟里低下去 DRAIN_DEPTH。 */
const DRAIN_SPACING = 24;
const DRAIN_DEPTH = 0.012;

/** 高度贴图盖住哪里：x0、z0 起 w × h（world/ground-setup.ts 按关卡的场地范围定）。 */
export interface FieldRect {
  x0: number;
  z0: number;
  w: number;
  h: number;
}
export interface FieldOpts {
  rect: FieldRect;
  /** 岸线 x。 */
  quayX: number;
  /** 加上 Berth 4 堆场的积水坑和车辙。 */
  yard: boolean;
}

/**
 * 路面本身（不含堆场）：
 * - 沉降：约 11 m 一片、±1.8 cm 上下（重箱和集卡长年压出来的）；
 * - 不平：约 1.5 m 一波、±0.4 cm 上下（摊铺时留下的）；
 * - 排水沟：岸线往陆地每 DRAIN_SPACING 一道，沟边 1 m 内低下去；
 * - 码头前沿最后 1.5 m 往胸墙斜下去 2 cm，再往外就是胸墙的排水口（这一条按"不积水"处理：抬到水位以上）。
 */
const baseHeight = (x: number, z: number, opts: FieldOpts) => {
  const fromQuay = opts.quayX - x,
    toDrain = Math.abs(fromQuay - Math.round(fromQuay / DRAIN_SPACING) * DRAIN_SPACING);
  return (
    layered(x / 11, z / 11, 13, 2) * 0.06 +
    layered(x / 1.5, z / 1.5, 29, 2) * 0.012 -
    DRAIN_DEPTH * (1 - smoothstep(0, 1, toDrain)) * (fromQuay > DRAIN_SPACING / 2 ? 1 : 0) +
    0.02 * Math.min(1, Math.max(0, (x - (opts.quayX - 1.5)) / 1.5))
  );
};
/** 积水坑、车道（含车辙）盖住的范围：外面没有坑也没有车辙，高度贴图上百万个像素大多不用逐个去比。 */
const YARD_BOUNDS = (() => {
  const xs: number[] = [],
    zs: number[] = [];
  for (const [x, z, rx, rz] of YARD_PUDDLES) {
    xs.push(x - 2 * rx, x + 2 * rx);
    zs.push(z - 2 * rz, z + 2 * rz);
  }
  for (const lane of Object.values(YARD_LANES))
    for (const [x, z] of [lane.from, lane.to]) {
      xs.push(x - 3, x + 3);
      zs.push(z - 3, z + 3);
    }
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
})();
/** 堆场的积水坑和车辙（米，负数往下凹）。 */
const yardAt = (x: number, z: number) =>
  x < YARD_BOUNDS.x0 || x > YARD_BOUNDS.x1 || z < YARD_BOUNDS.z0 || z > YARD_BOUNDS.z1
    ? 0
    : yardHeight(x, z, (u, v) => layered(u, v, 47, 2) + 0.5) * YARD_UNIT;

/** (x, z) 处路面的高度（米，相对设计标高）。 */
export const heightAt = (x: number, z: number, opts: FieldOpts) =>
  baseHeight(x, z, opts) + (opts.yard ? yardAt(x, z) : 0);

/**
 * 集卡停的地方（车道两头）和箱块两端（跨运车、正面吊作业的位置）：漏油最多。每处 [x, z, 半径 m, 浓淡]。
 * 只有 Berth 4 有堆场数据；别的关卡只有零星的滴漏（fillMask 里的噪声）。
 */
const OIL_SPOTS: ReadonlyArray<readonly [number, number, number, number]> = [
  ...Object.values(YARD_LANES).flatMap((l) => [
    [l.from[0], l.from[1], 2.5, 0.8] as const,
    [l.to[0], l.to[1], 2.5, 0.8] as const,
  ]),
  ...YARD_STACKS.map((s) => [s.at[0], s.at[1], 4, 0.4] as const),
];
const oilAt = (x: number, z: number, yard: boolean) => {
  const drip = smoothstep(0.2, 0.35, layered(x / 2.5, z / 2.5, 61, 2)) * 0.3;
  if (!yard) return drip;
  let spot = 0;
  for (const [ox, oz, r, k] of OIL_SPOTS) {
    const d2 = ((x - ox) ** 2 + (z - oz) ** 2) / (r * r);
    if (d2 < 1) spot = Math.max(spot, k * (1 - d2));
  }
  // 斑块边缘被轮胎带开，不是圆的
  return Math.max(drip, spot * smoothstep(-0.2, 0.2, layered(x / 1.2, z / 1.2, 67, 2)));
};

/**
 * 着色器的遮罩贴图（w × h 像素，RGBA8，每像素 cell 米）：
 * - R：高度（HEIGHT_MIN 起，HEIGHT_SPAN 一满格）；
 * - G：车轮磨亮（堆场的车辙一带、岸桥轨道两侧：钢轮和集卡反复压过的地方变光变浅）；
 * - B：油污。
 */
export const fillMask = (cell: number, opts: FieldOpts, rails: readonly number[]) => {
  const w = Math.round(opts.rect.w / cell),
    hgt = Math.round(opts.rect.h / cell),
    out = new Uint8Array(w * hgt * 4);
  for (let r = 0; r < hgt; r += 1) {
    const z = opts.rect.z0 + ((r + 0.5) * opts.rect.h) / hgt;
    for (let c = 0; c < w; c += 1) {
      const x = opts.rect.x0 + ((c + 0.5) * opts.rect.w) / w,
        i = (r * w + c) * 4,
        yard = opts.yard ? yardAt(x, z) : 0;
      let nearRail = 0;
      for (const rx of rails)
        nearRail = Math.max(nearRail, 1 - smoothstep(0.4, 1.5, Math.abs(x - rx)));
      out[i] = byte((baseHeight(x, z, opts) + yard - HEIGHT_MIN) / HEIGHT_SPAN);
      // 车辙越深压得越多（积水坑也算进去了，坑底同样被压得光）
      out[i + 1] = byte(
        Math.max((-yard / YARD_UNIT) * 5, nearRail * 0.7) + layered(x / 5, z / 5, 79, 2) * 0.25,
      );
      out[i + 2] = byte(oilAt(x, z, opts.yard));
      out[i + 3] = 255;
    }
  }
  return { data: out, w, h: hgt };
};

/** 雨强（mm/h）：着色器的雨量 0–1 对应 1–40 mm/h（world/rain.ts、rain-shared.wgsl 的 MAX_RATE）；没雨就是 0。 */
const rateOf = (rain: number) => (rain > 0.01 ? 1 + 39 * rain : 0);
/** 地面存水的排出时间常数（s）：雨水口和下渗把存水排掉。 */
const DRAIN_S = 60;
/**
 * 存水（mm）换成水位（m）：没雨时水位在 DRY_LEVEL，每多存 1 mm 水，水位升 LEVEL_PER_MM（水只积在洼处，比摊开升得快）。
 * 按这里的高度场定（apron-field.test.ts 核对）：小雨只有堆场的积水坑和沟边有水，开局（25 mm/h）几个百分点的地面有水洼，
 * 40 mm/h 的暴雨到一成以上、连成片。
 */
const DRY_LEVEL = -0.0285;
const LEVEL_PER_MM = 0.0286;

/** 地面的积水：update(dt, rain) 每帧按雨量推进；level 是此刻的水位（m）。开局按 rain 的平衡存水起步。 */
export const createWater = (rain: number) => {
  // dS/dt = R / 3600 − S / τ，平衡时 S = R·τ / 3600
  let stored = (rateOf(rain) * DRAIN_S) / 3600;
  return {
    update(dt: number, rainNow: number): void {
      const k = Math.min(1, dt / DRAIN_S);
      stored += ((rateOf(rainNow) * DRAIN_S) / 3600 - stored) * k;
    },
    get level() {
      return DRY_LEVEL + stored * LEVEL_PER_MM;
    },
  };
};
