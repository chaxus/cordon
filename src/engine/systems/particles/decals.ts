/**
 * 弹孔和焦痕：贴在墙上、地上的小方片，一个网格画完，最多 CAP 个，一直留着。
 *
 * 图集程序生成（4 × 4 格），每格是一种痕迹的高度场，按它算出颜色、覆盖度、法线、粗糙度和金属度，受光：
 * - 混凝土：子弹把表面崩出一个锥形的浅坑（5.56 mm 打混凝土，坑口约 4–8 cm，深 1–2 cm），坑里露出没风化的浅色
 *   混凝土，坑底弹头钻进去的地方发黑，坑外一圈崩掉的薄片，几条放射状的裂纹；
 * - 薄钢板（集装箱的波纹板 1.6–2 mm）：打穿一个小孔，孔边被撕开往里翻成几瓣，孔口一圈弹头擦下的铅和火药残渣
 *   （发黑的"擦痕环"），外面一圈漆崩掉、露出亮的钢（漆皮崩掉的范围可到 5–6 cm）；
 * - 厚钢板：打不穿，一个浅凹坑，坑底被磨亮，坑沿一圈擦痕环，周围漆崩掉一圈；
 * - 木头：孔边的纤维顺着木纹撕开，孔是长的，边上翘起木刺；
 * - 橡胶、塑料：口子小，边上鼓起一圈；篷布、绳子：撕开一个小口；
 * - 玻璃：中间一小片压碎的白色，外面放射状的裂纹加同心圆的裂纹（没钢化的平板玻璃被子弹打的样子）；
 * - 泥土：一个深色的坑；焦痕：爆炸烧黑的一大片；烟熏：一小圈。
 * 满了挤掉"又远又老"的那个（距离的平方 × 贴上去以后又贴了多少个），远处的墙上不会只剩最新的一个。
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DynamicDrawUsage,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RGBAFormat,
  SRGBColorSpace,
  Sphere,
  UnsignedByteType,
  Vector2,
  Vector3,
} from '../../three/binds';
import { saturate, smoothstep } from '../../core/prelude';
import { byte, hash01, layered } from '../../world/noise';
import { TAU, logBetween } from './sample';

type Vec = { x: number; y: number; z: number };

/**
 * 每种痕迹：图集里的格（几种变体轮着用）、世界里的大小（m，整格的宽）。
 * 弹孔按上面的实物尺寸；玻璃：4–6 mm 的平板玻璃被步枪弹打中，放射裂纹伸出 10–15 cm；
 * 焦痕：手雷那么大的装药（约 0.2 kg TNT），地面烧黑的一片直径约 2 m（爆炸时按装药缩放）；烟熏：枪口、排气口熏黑的一小圈。
 */
export const DECALS = {
  bullet_concrete: { tiles: [0, 1], size: 0.16 },
  bullet_metal: { tiles: [2], size: 0.1 },
  bullet_metal_thick: { tiles: [3], size: 0.1 },
  bullet_wood: { tiles: [4, 5], size: 0.1 },
  bullet_soft: { tiles: [6], size: 0.035 },
  bullet_fabric: { tiles: [7], size: 0.06 },
  bullet_glass: { tiles: [8, 9], size: 0.28 },
  bullet_dirt: { tiles: [10], size: 0.14 },
  scorch: { tiles: [11, 12], size: 2 },
  soot: { tiles: [13], size: 0.25 },
} as const;
export type DecalKind = keyof typeof DECALS;

const COLS = 4;
const TILE = 128;
/** 最多留多少个（一场仗打下来的量；一个网格画完，1,000 个三角形）。 */
const CAP = 500;
/**
 * 离开墙面多远（m），再加一点斜率偏移：深度是 24 位定点，50 m 外相邻两个深度值差约 1 mm，
 * 正对着看 2 mm 够了，斜着看再靠斜率偏移。
 */
const LIFT = 0.002;
const SLOPE_BIAS = -1;
/**
 * 同一种痕迹大小不一：弹头的速度、角度、墙面的骨料都不一样，大小在 ±20% 里按对数均匀取。
 */
const SIZE_SPREAD = 1.2;
/** 夹在其他半透明东西（玻璃、特效）前面画：先贴在墙上，玻璃再盖上来。 */
const RENDER_ORDER = -1;

/** 一个像素：高度（m，相对墙面，往里是负的）、覆盖度、颜色、粗糙度、金属度。 */
interface Px {
  h: number;
  a: number;
  r: number;
  g: number;
  b: number;
  rough: number;
  metal: number;
}
/** 一格里的位置：u、v 在 −1..1（v 向上），半径 r 和角度 ang，一点细碎的起伏 grain。下面的尺寸都按半格宽算。 */
interface At {
  u: number;
  v: number;
  r: number;
  ang: number;
  grain: number;
  tile: number;
}
const gray = (out: Px, c: number) => {
  out.r = out.g = out.b = c;
};
/** 沿一圈起伏的半径：base × (1 + amp × 噪声 (角度))，角度上首尾接上。 */
const ragged = (base: number, amp: number, ang: number, seed: number) =>
  base * (1 + amp * layered(Math.cos(ang) * 2 + 5, Math.sin(ang) * 2 + 5, seed, 3) * 2);
/** 放射状的裂纹：n 条，每条在角度 ang 附近，长 len，越往外越细。返回 0–1 的裂纹强度。 */
const cracks = (r: number, ang: number, n: number, len: number, seed: number) => {
  let best = 0;
  for (let k = 0; k < n; k += 1) {
    const a0 = hash01(k, seed, 11) * TAU,
      reach = len * (0.5 + 0.5 * hash01(k, seed, 13)),
      // 裂纹不是直的：角度随半径抖一点
      a = a0 + 0.25 * layered(r * 4, k, seed + 7, 2),
      d = Math.abs(Math.atan2(Math.sin(ang - a), Math.cos(ang - a))) * r,
      width = 0.022 * (1 - r / reach);
    if (r < reach && width > 0) best = Math.max(best, 1 - smoothstep(0, width, d));
  }
  return best;
};

/** 混凝土：坑口半径约 0.4 半格宽，边缘参差；坑外崩掉的薄片到约 0.6；放射状的裂纹。 */
const concrete = ({ r, ang, u, v, grain, tile }: At, out: Px) => {
  const rim = ragged(0.4, 0.18, ang, tile * 7 + 1),
    spall = ragged(0.58, 0.25, ang, tile * 7 + 2);
  if (r < rim) {
    const t = r / rim,
      // 坑里是新鲜的浅色混凝土；坑底弹头钻进去的地方又深又在自己的阴影里，发黑
      fresh = 0.62 + 0.12 * grain;
    out.h = -0.015 * (1 - t) ** 1.3 + 0.002 * grain;
    out.a = 1;
    out.r = fresh;
    out.g = fresh * 0.98;
    out.b = fresh * 0.93;
    if (t < 0.35) gray(out, fresh * (1 - 0.85 * smoothstep(0.35, 0.1, t)));
  } else if (r < spall) {
    // 崩掉的薄片：按噪声分块，掉了的是浅色、低一点，还在的透明
    const chip = layered(u * 9 + 3, v * 9, 50 + tile, 2) + 0.15 * (1 - (r - rim) / (spall - rim));
    if (chip > 0.02) {
      out.a = smoothstep(0.02, 0.08, chip) * 0.9;
      out.h = -0.002;
      gray(out, 0.55 + 0.1 * grain);
    }
  }
  const c = cracks(r, ang, 5, 0.95, tile + 3);
  if (c > 0 && out.a < c) {
    out.a = Math.max(out.a, c * 0.8);
    out.h = Math.min(out.h, -0.001 * c);
    gray(out, 0.18);
  }
};

/** 薄钢板：孔约 0.07 半格宽（7 mm），往里翻的瓣带着擦痕环的黑，外面一圈崩掉的漆露出亮钢到约 0.55。 */
const sheet = ({ r, ang }: At, out: Px) => {
  const hole = ragged(0.07, 0.15, ang, 21),
    petal = 0.07 + 0.07 * Math.max(0, Math.cos(ang * 4 + 0.7)),
    flake = ragged(0.55, 0.3, ang, 22);
  if (r < hole) {
    out.a = 1;
    out.h = -0.004;
    gray(out, 0.02);
    out.rough = 1;
  } else if (r < hole + petal) {
    out.a = 1;
    out.h = -0.003 * (1 - (r - hole) / petal);
    gray(out, 0.12);
    out.rough = 0.6;
    out.metal = 0.5;
  } else if (r < flake) {
    // 亮钢，往外带一点锈黄的热影
    const t = (r - hole) / (flake - hole);
    out.a = smoothstep(flake, flake - 0.05, r);
    out.h = -0.0003;
    out.r = 0.75 - 0.15 * t;
    out.g = 0.73 - 0.2 * t;
    out.b = 0.7 - 0.27 * t;
    out.rough = 0.3 + 0.3 * t;
    out.metal = 1;
  }
};

/** 厚钢板：凹坑半径 0.16 半格宽，坑底磨亮、坑沿擦痕环，周围崩掉的漆到约 0.55。 */
const plate = ({ r, ang }: At, out: Px) => {
  const dent = 0.16,
    flake = ragged(0.55, 0.3, ang, 31);
  if (r < dent) {
    const t = r / dent;
    out.a = 1;
    out.h = -0.003 * (1 - t * t);
    gray(out, t > 0.75 ? 0.12 : 0.75);
    out.rough = 0.2 + 0.2 * t;
    out.metal = 1;
  } else if (r < flake) {
    out.a = smoothstep(flake, flake - 0.05, r);
    out.h = 0.0005 * (1 - (r - dent) / (flake - dent));
    gray(out, 0.5);
    out.rough = 0.45;
    out.metal = 1;
  }
};

/** 木头：木纹沿 v，孔顺纹撕开成长的（半宽 0.12、半长 0.3 半格宽），两头翘起木刺，孔里发暗。 */
const wood = ({ u, v, tile }: At, out: Px) => {
  const e = Math.hypot(u / 0.12, v / (0.3 + 0.08 * (tile - 4))),
    fibers = layered(u * 40, v * 3, 60 + tile, 2);
  if (e < 1 + 0.35 * fibers) {
    const t = Math.min(1, e);
    out.a = 1;
    out.h = -0.008 * (1 - t);
    // 新鲜的木头比风化的表面浅、偏黄
    out.r = 0.62;
    out.g = 0.48;
    out.b = 0.3;
    if (t < 0.45) gray(out, 0.05);
    out.rough = 0.85;
  } else if (Math.abs(u) < 0.25 && Math.abs(v) < 0.75 && fibers > 0.12) {
    out.a = 0.9;
    out.h = 0.002;
    out.r = 0.58;
    out.g = 0.45;
    out.b = 0.28;
  }
};

/** 橡胶、塑料：口子半径 0.28 半格宽，边上鼓起一圈到 0.5。 */
const soft = ({ r }: At, out: Px) => {
  if (r < 0.28) {
    out.a = 1;
    out.h = -0.003;
    gray(out, 0.03);
  } else if (r < 0.5) {
    out.a = smoothstep(0.5, 0.4, r);
    out.h = 0.0008 * Math.sin(((r - 0.28) / 0.22) * Math.PI);
    gray(out, 0.25);
    out.rough = 0.7;
  }
};

/** 篷布、绳子：撕开一个 L 形的小口，口边起毛。 */
const fabric = ({ u, v }: At, out: Px) => {
  const fray = 0.04 * layered(u * 30, v * 30, 70, 2);
  if (
    (Math.abs(v) < 0.06 + fray && u > -0.45 && u < 0.2) ||
    (Math.abs(u - 0.2) < 0.06 + fray && v > -0.35 && v < 0.06)
  ) {
    out.a = 1;
    out.h = -0.002;
    gray(out, 0.04);
  }
};

/** 玻璃：压碎的一小片（白、粗糙，半径约 0.1 半格宽），放射状的长裂纹，加三圈同心裂纹（只在一段段之间）。 */
const glass = ({ r, ang, tile }: At, out: Px) => {
  const crush = ragged(0.1, 0.3, ang, 80 + tile);
  if (r < crush) {
    out.a = 0.95;
    gray(out, 0.85);
    out.rough = 0.6;
    out.h = -0.001;
    return;
  }
  let ring = 0;
  for (const rr of [0.18, 0.33, 0.52]) {
    const rad = ragged(rr, 0.12, ang, 100 + tile + rr * 10);
    if (layered(ang * 3, rr * 10, 110 + tile, 2) > -0.05)
      ring = Math.max(ring, 1 - smoothstep(0, 0.01, Math.abs(r - rad)));
  }
  const c = Math.max(cracks(r, ang, 9, 0.98, 90 + tile), ring * 0.8);
  if (c > 0) {
    out.a = c * 0.85;
    gray(out, 0.9);
    out.rough = 0.15;
    // 裂纹两边的玻璃错开一点，法线上看得出一道棱
    out.h = 0.0006 * c;
  }
};

/** 泥土：深色的坑（半径约 0.38 半格宽），坑边一圈翻出来的湿土。 */
const dirt = ({ r, ang, grain }: At, out: Px) => {
  const rim = ragged(0.38, 0.2, ang, 120);
  if (r < rim) {
    out.a = 1;
    out.h = -0.02 * (1 - r / rim);
    out.r = 0.16;
    out.g = 0.12;
    out.b = 0.09;
    out.rough = 0.95;
  } else if (r < rim + 0.25) {
    const k = smoothstep(rim + 0.25, rim, r) * saturate(0.6 + grain * 2);
    out.a = k * 0.9;
    out.h = 0.004 * k;
    out.r = 0.22;
    out.g = 0.17;
    out.b = 0.12;
  }
};

/** 焦痕：中间最黑，边缘按噪声一块块淡出，几道从中心往外喷的条纹；格边上收干净（不切出直边）。 */
const scorch = ({ r, ang, grain, tile }: At, out: Px) => {
  const edge = ragged(0.8, 0.25, ang, 130 + tile),
    streak = 0.5 + 0.5 * layered(ang * 6, 1, 140 + tile, 2);
  if (r < edge) {
    const t = r / edge;
    out.a =
      saturate((1 - t ** 1.5) * (0.75 + 0.5 * streak)) *
      saturate(0.7 + grain * 2) *
      smoothstep(1, 0.9, r);
    gray(out, 0.03 + 0.05 * t);
    out.rough = 0.95;
  }
};

/** 烟熏：一小圈淡黑。 */
const soot = ({ r, grain }: At, out: Px) => {
  out.a = saturate((1 - r) * 0.8 * (0.8 + grain));
  gray(out, 0.05);
  out.rough = 0.95;
};

/** 每格用哪个画法（按 DECALS 里的格号）。 */
const PAINTERS: readonly ((at: At, out: Px) => void)[] = [
  concrete,
  concrete,
  sheet,
  plate,
  wood,
  wood,
  soft,
  fabric,
  glass,
  glass,
  dirt,
  scorch,
  scorch,
  soot,
];

/** 第 tile 格里一个格那么大的痕迹是多少米宽（法线按它把高度差换成坡度）。 */
const tileSize = (tile: number) =>
  Object.values(DECALS).find((d) => (d.tiles as readonly number[]).includes(tile))?.size ?? 0.1;

/** 画一格：颜色、ORM 写进图集，高度写进 height（这一格的）。 */
const paintTile = (tile: number, color: Uint8Array, orm: Uint8Array, height: Float32Array) => {
  const w = TILE * COLS,
    ox = (tile % COLS) * TILE,
    oy = Math.floor(tile / COLS) * TILE,
    painter = PAINTERS[tile],
    px: Px = { h: 0, a: 0, r: 0, g: 0, b: 0, rough: 0, metal: 0 },
    at: At = { u: 0, v: 0, r: 0, ang: 0, grain: 0, tile },
    // 透明的像素取画出来的像素的平均色：过滤、降 mip 时边上不会混进别的颜色
    sum = new Float64Array(4);
  for (let y = 0; y < TILE; y += 1)
    for (let x = 0; x < TILE; x += 1) {
      at.u = ((x + 0.5) / TILE) * 2 - 1;
      at.v = ((y + 0.5) / TILE) * 2 - 1;
      at.r = Math.hypot(at.u, at.v);
      at.ang = Math.atan2(at.v, at.u);
      at.grain = layered(at.u * 6, at.v * 6, 40 + tile, 3);
      px.h = px.a = px.metal = 0;
      gray(px, 0);
      px.rough = 0.9;
      painter?.(at, px);
      height[y * TILE + x] = px.h;
      const i = ((oy + y) * w + ox + x) * 4;
      color.set([byte(px.r), byte(px.g), byte(px.b), byte(px.a)], i);
      // 遮蔽：坑越深越暗（1.5 cm 深时约一半）
      orm.set([byte(1 + px.h * 30), byte(px.rough), byte(px.metal), 255], i);
      if (px.a > 0) {
        sum[0]! += px.r * px.a;
        sum[1]! += px.g * px.a;
        sum[2]! += px.b * px.a;
        sum[3]! += px.a;
      }
    }
  const fill = sum[3]! > 0 ? [0, 1, 2].map((k) => byte(sum[k]! / sum[3]!)) : [128, 128, 128];
  for (let y = 0; y < TILE; y += 1)
    for (let x = 0; x < TILE; x += 1) {
      const i = ((oy + y) * w + ox + x) * 4;
      if (color[i + 3] === 0) color.set(fill, i);
    }
};

/** 由一格的高度场算法线（切线空间：x 沿 u、y 沿 v，朝外是 z；坡往 +u 升，法线往 −u 倒）。 */
const normalTile = (tile: number, normal: Uint8Array, height: Float32Array) => {
  const w = TILE * COLS,
    ox = (tile % COLS) * TILE,
    oy = Math.floor(tile / COLS) * TILE,
    metre = tileSize(tile) / TILE,
    at = (x: number, y: number) =>
      height[Math.min(TILE - 1, Math.max(0, y)) * TILE + Math.min(TILE - 1, Math.max(0, x))]!;
  for (let y = 0; y < TILE; y += 1)
    for (let x = 0; x < TILE; x += 1) {
      const dx = (at(x + 1, y) - at(x - 1, y)) / (2 * metre),
        dy = (at(x, y + 1) - at(x, y - 1)) / (2 * metre),
        len = Math.hypot(dx, dy, 1);
      normal.set(
        [byte(0.5 - (0.5 * dx) / len), byte(0.5 - (0.5 * dy) / len), byte(0.5 + 0.5 / len), 255],
        ((oy + y) * w + ox + x) * 4,
      );
    }
};

/** 建三张图：颜色和覆盖度（sRGB）、ORM（R 遮蔽、G 粗糙度、B 金属度）、法线。 */
const makeAtlas = () => {
  const w = TILE * COLS,
    color = new Uint8Array(w * w * 4),
    orm = new Uint8Array(w * w * 4),
    normal = new Uint8Array(w * w * 4),
    height = new Float32Array(TILE * TILE);
  for (let tile = 0; tile < COLS * COLS; tile += 1) {
    paintTile(tile, color, orm, height);
    normalTile(tile, normal, height);
  }
  const tex = (data: Uint8Array, srgb: boolean) => {
    const t = new DataTexture(data, w, w, RGBAFormat, UnsignedByteType);
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(color, true), orm: tex(orm, false), normal: tex(normal, false) };
};

/**
 * 墙面里的两个方向，写进 t、b（n 是单位法线）：v 方向 t、u 方向 b = t × n，(b, t, n) 是右手系，
 * 方片正面朝外，法线图的切线空间也不镜像。
 * - 给了子弹方向：t 是它在墙面上的投影（擦着打时痕迹顺着它拉长），返回拉长的倍数（1 / cos 入射角，最多 2.5）；
 * - 木头：木纹顺着木板的长边，场景里的木板（托盘、货架板）都是水平铺的，t 取墙面里的水平方向（地上取任意方向）；
 * - 其余：t 随便转一个角度。
 */
const frame = (
  n: Vec,
  dir: Vec | null,
  grain: boolean,
  rand: () => number,
  t: Vector3,
  b: Vector3,
) => {
  let stretch = 1;
  if (dir) {
    const dn = dir.x * n.x + dir.y * n.y + dir.z * n.z;
    t.set(dir.x - dn * n.x, dir.y - dn * n.y, dir.z - dn * n.z);
    stretch = Math.min(2.5, 1 / Math.max(0.4, Math.abs(dn)));
  } else t.set(0, 0, 0);
  if (grain && Math.abs(n.y) < 0.9) {
    // 竖着的墙：水平方向 = 竖直 × 法线
    t.set(n.z, 0, -n.x);
    stretch = 1;
  } else if (grain || t.lengthSq() < 1e-6) {
    const spin = rand() * TAU,
      // 墙面里随便两个垂直的方向，再转 spin
      ref = Math.abs(n.y) < 0.9 ? b.set(0, 1, 0) : b.set(1, 0, 0),
      e1 = t
        .copy(ref)
        .cross(n as Vector3)
        .normalize(),
      e2x = n.y * e1.z - n.z * e1.y,
      e2y = n.z * e1.x - n.x * e1.z,
      e2z = n.x * e1.y - n.y * e1.x,
      c = Math.cos(spin),
      s = Math.sin(spin);
    t.set(e1.x * c + e2x * s, e1.y * c + e2y * s, e1.z * c + e2z * s);
    stretch = grain ? 1 : stretch;
  }
  t.normalize();
  b.set(t.y * n.z - t.z * n.y, t.z * n.x - t.x * n.z, t.x * n.y - t.y * n.x);
  return stretch;
};

export interface DecalOptions {
  /** 痕迹的大小（m，整格的宽）；不给按这种痕迹的。 */
  size?: number | null;
  /** 子弹飞来的方向（单位向量）：擦着打时痕迹顺着它拉长。 */
  dir?: Vec | null;
  /** 乘在颜色上（墙面在阴影里时调暗）。 */
  shade?: number;
  rand: () => number;
}

export const createDecals = (camera: () => Vec | null) => {
  const atlas = makeAtlas(),
    geo = new BufferGeometry(),
    attr = (n: number) => {
      const a = new BufferAttribute(new Float32Array(CAP * 4 * n), n);
      a.setUsage(DynamicDrawUsage);
      return a;
    },
    pos = attr(3),
    nor = attr(3),
    uv = attr(2),
    col = attr(3),
    index = new Uint16Array(CAP * 6),
    centers = new Float32Array(CAP * 3),
    born = new Float64Array(CAP),
    tan = new Vector3(),
    bit = new Vector3(),
    unit = new Vector3();
  // 四个角按 (−,−) (−,+) (+,+) (+,−) 排，两个三角形 0-2-1、0-3-2 都是逆时针朝外
  for (let i = 0; i < CAP; i += 1)
    index.set(
      [0, 2, 1, 0, 3, 2].map((k) => i * 4 + k),
      i * 6,
    );
  geo.setAttribute('position', pos);
  geo.setAttribute('normal', nor);
  geo.setAttribute('uv', uv);
  geo.setAttribute('color', col);
  geo.setIndex(new BufferAttribute(index, 1));
  geo.setDrawRange(0, 0);
  // 痕迹贴满整个场景，包围球给一个够大的：不用每次贴完都重算
  geo.boundingSphere = new Sphere(new Vector3(), 1e4);
  const material = new MeshStandardMaterial({
    map: atlas.map,
    normalMap: atlas.normal,
    normalScale: new Vector2(1, 1),
    // ORM 一张图：R 遮蔽、G 粗糙度、B 金属度（材质的 roughness、metalness 是乘在图上的倍数）
    aoMap: atlas.orm,
    roughnessMap: atlas.orm,
    metalnessMap: atlas.orm,
    roughness: 1,
    metalness: 1,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: SLOPE_BIAS,
    polygonOffsetUnits: SLOPE_BIAS,
  });
  material.name = 'impact-marks';
  const mesh = Object.assign(new Mesh(geo, material), {
    name: 'impact-marks',
    renderOrder: RENDER_ORDER,
    frustumCulled: false,
    castShadow: false,
    receiveShadow: true,
    matrixAutoUpdate: false,
    visible: false,
  });
  let count = 0,
    added = 0;

  /** 放哪一格：没满放在最后；满了挤掉"距离² × 之后又贴了多少个"最大的那个（又远又老）。 */
  const slot = () => {
    if (count < CAP) return count++;
    const c = camera() ?? { x: 0, y: 0, z: 0 };
    let pick = 0,
      worst = -1;
    for (let i = 0; i < CAP; i += 1) {
      const d =
          (centers[i * 3]! - c.x) ** 2 +
          (centers[i * 3 + 1]! - c.y) ** 2 +
          (centers[i * 3 + 2]! - c.z) ** 2,
        score = (d + 1) * (added - born[i]!);
      if (score > worst) {
        worst = score;
        pick = i;
      }
    }
    return pick;
  };

  const CORNERS = [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ] as const;

  return {
    mesh,
    /** 贴一个：p 在墙面上，n 是墙面的法线；kind 是哪种痕迹。 */
    add(p: Vec, n: Vec, kind: DecalKind, o: DecalOptions) {
      const spec = DECALS[kind],
        tile = spec.tiles[Math.floor(o.rand() * spec.tiles.length)]!,
        half = ((o.size ?? spec.size) * logBetween(o.rand, 1 / SIZE_SPREAD, SIZE_SPREAD)) / 2,
        unitN = unit.set(n.x, n.y, n.z).normalize(),
        stretch = frame(unitN, o.dir ?? null, kind === 'bullet_wood', o.rand, tan, bit),
        i = slot(),
        cx = p.x + unitN.x * LIFT,
        cy = p.y + unitN.y * LIFT,
        cz = p.z + unitN.z * LIFT,
        lu = half,
        lv = half * stretch,
        u0 = (tile % COLS) / COLS,
        v0 = Math.floor(tile / COLS) / COLS,
        // 往格里缩半个像素，线性过滤时不混进旁边的格
        inset = 0.5 / (TILE * COLS),
        shade = o.shade ?? 1;
      centers[i * 3] = cx;
      centers[i * 3 + 1] = cy;
      centers[i * 3 + 2] = cz;
      born[i] = added++;
      for (let k = 0; k < 4; k += 1) {
        const [su, sv] = CORNERS[k]!,
          vtx = i * 4 + k;
        pos.setXYZ(
          vtx,
          cx + bit.x * su * lu + tan.x * sv * lv,
          cy + bit.y * su * lu + tan.y * sv * lv,
          cz + bit.z * su * lu + tan.z * sv * lv,
        );
        nor.setXYZ(vtx, unitN.x, unitN.y, unitN.z);
        uv.setXY(
          vtx,
          u0 + (su > 0 ? 1 / COLS - inset : inset),
          v0 + (sv > 0 ? 1 / COLS - inset : inset),
        );
        col.setXYZ(vtx, shade, shade, shade);
      }
      pos.needsUpdate = nor.needsUpdate = uv.needsUpdate = col.needsUpdate = true;
      geo.setDrawRange(0, count * 6);
      mesh.visible = true;
    },
    clear() {
      count = 0;
      geo.setDrawRange(0, 0);
      mesh.visible = false;
    },
    get count() {
      return count;
    },
  };
};
