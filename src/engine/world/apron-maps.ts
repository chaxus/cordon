/**
 * 地面和海面共用的两张平铺细节贴图。
 * 都是 res × res、四边无缝平铺（噪声的格点按周期取模，world/noise.ts）：
 * - detail：R 骨料颗粒（一块贴图里 128 颗：地面铺 1.6 m 一块时一颗约 12 mm，AC-13 沥青混合料的骨料粒径），
 *   G 斑驳（约 6 块），B 裂缝网（Voronoi 胞的边，1 在缝上），A 大块明暗（约 3 块）；
 * - detailN：R、G 是骨料颗粒的法线斜率，B、A 是斑驳的法线斜率（0.5 是平的）。
 * 地面着色器（gpu/wgsl/water/apron.wgsl）和海面着色器（water/sea.wgsl：泡沫用 G、A，波纹用 detailN 的 B、A）按各自的尺度平铺。
 */
import { byte, hash01, layered } from './noise';

const wrap = (i: number, n: number) => ((i % n) + n) % n;
/** 周期噪声：s、t 是 0–1 的贴图坐标，period 是第一层一块贴图里的格数。 */
const tiled = (s: number, t: number, period: number, seed: number, layers: number) =>
  layered(s * period, t * period, seed, layers, period);

/** 周期 Voronoi：到最近两个胞心的距离差（F2 − F1，格为单位），越小越靠近胞的边。 */
const tiledCells = (s: number, t: number, period: number, seed: number) => {
  const u = s * period,
    v = t * period,
    iu = Math.floor(u),
    iv = Math.floor(v);
  let f1 = 9,
    f2 = 9;
  for (let dv = -1; dv <= 1; dv += 1)
    for (let du = -1; du <= 1; du += 1) {
      const cu = iu + du,
        cv = iv + dv,
        px = cu + hash01(wrap(cu, period), wrap(cv, period), seed),
        pz = cv + hash01(wrap(cu, period), wrap(cv, period), seed + 7),
        d = Math.hypot(px - u, pz - v);
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) f2 = d;
    }
  return f2 - f1;
};

/** 建两张细节贴图（RGBA8 数据）。 */
export const makeDetailMaps = (res: number) => {
  const detail = new Uint8Array(res * res * 4),
    normal = new Uint8Array(res * res * 4),
    grain = new Float32Array(res * res),
    mottle = new Float32Array(res * res);
  for (let r = 0; r < res; r += 1)
    for (let c = 0; c < res; c += 1) {
      const s = c / res,
        t = r / res,
        i = r * res + c,
        // 骨料：细格噪声取绝对值，颗粒边缘清楚
        g = 1 - Math.abs(tiled(s, t, 128, 3, 2)) * 2.2,
        m = 0.5 + tiled(s, t, 6, 11, 4),
        // 裂缝：胞边上的细线，用一层低频噪声扭一下，裂缝不是直的
        warp = tiled(s, t, 4, 17, 2) * 0.04,
        crack = 1 - Math.min(1, tiledCells(s + warp, t - warp, 5, 23) / 0.08),
        big = 0.5 + tiled(s, t, 3, 29, 3);
      grain[i] = g;
      mottle[i] = m;
      detail[i * 4] = byte(g);
      detail[i * 4 + 1] = byte(m);
      detail[i * 4 + 2] = byte(crack);
      detail[i * 4 + 3] = byte(big);
    }
  // 法线斜率：中心差分（平铺取模）；颗粒一格就起伏，斑驳隔两格取
  const at = (a: Float32Array, r: number, c: number) => a[wrap(r, res) * res + wrap(c, res)]!;
  for (let r = 0; r < res; r += 1)
    for (let c = 0; c < res; c += 1) {
      const i = (r * res + c) * 4;
      normal[i] = byte(0.5 - (at(grain, r, c + 1) - at(grain, r, c - 1)) * 1.6);
      normal[i + 1] = byte(0.5 - (at(grain, r + 1, c) - at(grain, r - 1, c)) * 1.6);
      normal[i + 2] = byte(0.5 - (at(mottle, r, c + 2) - at(mottle, r, c - 2)) * 6);
      normal[i + 3] = byte(0.5 - (at(mottle, r + 2, c) - at(mottle, r - 2, c)) * 6);
    }
  return { detail, normal };
};
