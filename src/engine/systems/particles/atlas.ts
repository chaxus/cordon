/**
 * 粒子的形状图集：程序生成的 4 × 4 格，每格 TILE 像素。
 * 每格四个通道：R、G 是法线的 x、y（0.5 是正对相机，y 向上），B 是厚度（越厚越挡光），A 是覆盖度。
 * - 0–7 烟团：一团团大小不一的球挤在一起（翻滚的烟就是这样一层层鼓出来的），法线按球面算，八个样子轮着用；
 * - 8 尘：细颗粒聚成的一团，边缘碎；
 * - 9 水滴：一个小球；
 * - 10 光点：中间亮、往外按高斯衰减（火花、闪光用）；
 * - 11 波纹：一圈细环（水面上扩开的涟漪，贴着水面画）；
 * - 12–15 空着。
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  UnsignedByteType,
} from '../../three/binds';
import { smoothstep } from '../../core/prelude';
import { byte, hash01, layered } from '../../world/noise';

export const ATLAS = { cols: 4, rows: 4 } as const;
export const Frame = {
  Smoke: 0,
  SmokeVariants: 8,
  Grit: 8,
  Drop: 9,
  Glow: 10,
  Ripple: 11,
  Line: 12,
} as const;
/** 一格多少像素：烟团近处一两米大，96 像素看得清一个个鼓包，16 格的图只有 384 × 384。 */
const TILE = 96;
/** 一团烟由多少个球挤成。 */
const LOBES = 9;

/** 一格的高度场（u、v 在 −1..1，v 向上）：返回 [厚度 0–1, 球面法线 x, 球面法线 y]。 */
type Sample = readonly [number, number, number];

/** 烟团：LOBES 个球，中间的大、往外的小，取每点最高的那个球面当表面（球挤在一起的样子），表面再加一点细碎的起伏。 */
const billow = (variant: number, u: number, v: number): Sample => {
  let top = 0,
    nx = 0,
    ny = 0;
  for (let k = 0; k < LOBES; k += 1) {
    const ang = hash01(variant, k, 3) * 2 * Math.PI,
      out = k === 0 ? 0 : 0.25 + 0.4 * hash01(variant, k, 5),
      cx = Math.cos(ang) * out,
      cy = Math.sin(ang) * out,
      r = (k === 0 ? 0.55 : 0.22 + 0.25 * hash01(variant, k, 7)) * (1 - out * 0.35),
      dx = (u - cx) / r,
      dy = (v - cy) / r,
      d2 = dx * dx + dy * dy;
    if (d2 >= 1) continue;
    const h = Math.sqrt(1 - d2) * r;
    if (h > top) {
      top = h;
      nx = dx;
      ny = dy;
    }
  }
  const fine = layered(u * 6 + variant * 2.3, v * 6, 301 + variant, 2) * 0.12;
  return [Math.min(1, Math.max(0, top / 0.55 + fine)), nx, ny];
};

const sample = (tile: number, u: number, v: number): Sample => {
  const r = Math.hypot(u, v);
  if (tile < Frame.SmokeVariants) return billow(tile, u, v);
  if (tile === Frame.Grit) {
    const cloud = 1 - smoothstep(0.2, 1, r + layered(u * 2, v * 2, 211, 2) * 0.4),
      grains = smoothstep(0.05, 0.35, layered(u * 12, v * 12, 223, 2));
    return [cloud * (0.35 + 0.65 * grains), u * 0.4, v * 0.4];
  }
  if (tile === Frame.Drop)
    return r < 0.8 ? [Math.sqrt(1 - (r / 0.8) ** 2), u / 0.8, v / 0.8] : [0, 0, 0];
  if (tile === Frame.Glow) return [Math.exp(-r * r * 6), 0, 0];
  // 线：横向是高斯，纵向一直满到两头（几段首尾相接拼成一条，接缝处不变暗）
  if (tile === Frame.Line) return [Math.exp(-v * v * 6), 0, 0];
  if (tile === Frame.Ripple) {
    // 波前在半径 0.82，后面跟着一道弱一点的；法线朝波峰两侧倾（水面的坡）
    const s = (r - 0.82) / 0.06,
      ring = Math.exp(-s * s) + 0.35 * Math.exp(-(((r - 0.62) / 0.05) ** 2)),
      tilt = -2 * s * Math.exp(-s * s) * 0.5;
    return [ring, r > 1e-3 ? (u / r) * tilt : 0, r > 1e-3 ? (v / r) * tilt : 0];
  }
  return [0, 0, 0];
};

/** 建图集（RGBA8 数据贴图，带 mip）。 */
export const makeParticleAtlas = () => {
  const w = TILE * ATLAS.cols,
    h = TILE * ATLAS.rows,
    data = new Uint8Array(w * h * 4);
  for (let tile = 0; tile < ATLAS.cols * ATLAS.rows; tile += 1) {
    const ox = (tile % ATLAS.cols) * TILE,
      oy = Math.floor(tile / ATLAS.cols) * TILE;
    for (let y = 0; y < TILE; y += 1)
      for (let x = 0; x < TILE; x += 1) {
        // 贴图第 0 行对着方片的下边（v = −1），v 向上
        const [d, nx, ny] = sample(tile, ((x + 0.5) / TILE) * 2 - 1, ((y + 0.5) / TILE) * 2 - 1),
          len = Math.hypot(nx, ny, 1),
          i = ((oy + y) * w + ox + x) * 4;
        data[i] = byte(0.5 + (0.5 * nx) / len);
        data[i + 1] = byte(0.5 + (0.5 * ny) / len);
        data[i + 2] = byte(d);
        data[i + 3] = byte(tile === Frame.Drop ? (d > 0 ? 1 : 0) : Math.min(1, d * 1.5));
      }
  }
  const tex = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = NoColorSpace;
  tex.needsUpdate = true;
  return tex;
};
