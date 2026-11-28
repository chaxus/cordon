/**
 * 生成贴图、高度场用的噪声：整数哈希、梯度噪声（可选按周期平铺）、叠层。
 * world/apron-field.ts（高度场）和 world/apron-maps.ts（平铺细节贴图）共用。
 */

/** 整数哈希（murmur3 的收尾混合）。 */
export const hashInt = (x: number, z: number, seed: number) => {
  let h = (Math.imul(x, 0x85ebca6b) ^ Math.imul(z, 0xc2b2ae35) ^ Math.imul(seed, 0x27d4eb2f)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};
/** 0–1 的哈希。 */
export const hash01 = (x: number, z: number, seed: number) => hashInt(x, z, seed) / 4_294_967_296;

/** 256 个均匀分布的单位方向（格点的梯度按哈希取，不用每次算三角函数：一张贴图要算上百万次）。 */
const GRAD = Float32Array.from({ length: 512 }, (_, i) =>
  (i & 1 ? Math.sin : Math.cos)(((i >> 1) / 256) * 2 * Math.PI),
);
const wrap = (i: number, n: number) => (n > 0 ? ((i % n) + n) % n : i);
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** 梯度噪声（每个格点一个随机方向，五次插值），约 −0.5 到 0.5；period > 0 时每 period 格重复一次（平铺贴图用）。 */
export const gradient = (x: number, z: number, seed: number, period = 0) => {
  const ix = Math.floor(x),
    iz = Math.floor(z),
    fx = x - ix,
    fz = z - iz,
    corner = (cx: number, cz: number) => {
      const g = (hashInt(wrap(ix + cx, period), wrap(iz + cz, period), seed) & 255) * 2;
      return GRAD[g]! * (fx - cx) + GRAD[g + 1]! * (fz - cz);
    },
    u = fade(fx),
    v = fade(fz),
    top = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * u,
    bottom = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * u;
  return top + (bottom - top) * v;
};

/** 叠几层梯度噪声，每层频率翻倍、幅度减半，结果约 −0.5 到 0.5；period > 0 时第一层每 period 格重复。 */
export const layered = (x: number, z: number, seed: number, layers: number, period = 0) => {
  let sum = 0,
    amp = 1,
    norm = 0,
    f = 1;
  for (let i = 0; i < layers; i += 1) {
    sum += gradient(x * f, z * f, seed + i * 101, period * f) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
};

/** 0–1 夹住后乘 255 取整（RGBA8 贴图的一个通道）。 */
export const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
