/**
 * Sky dome WGSL plus environment cube capture / GGX prefilter
 * (replaces three's PMREMGenerator).
 */

import noise2Wgsl from './wgsl/sky/noise2.wgsl?raw';
import horizonWgsl from './wgsl/sky/horizon.wgsl?raw';
import commonUniformsWgsl from './wgsl/sky/common-uniforms.wgsl?raw';
import commonWgsl from './wgsl/sky/common.wgsl?raw';
import domeWgsl from './wgsl/sky/dome.wgsl?raw';
import envWgsl from './wgsl/sky/env.wgsl?raw';
import prefilterWgsl from './wgsl/sky/prefilter.wgsl?raw';

/** chunks/noise2.glsl：值噪声与 fbm（调用方声明 tNoise / noiseSamp，256² 重复采样）。 */
export const NOISE2_WGSL = noise2Wgsl;

/** chunks/sky-horizon.glsl：地平线颜色（天空与后处理体积光共用）。 */
export const SKY_HORIZON_WGSL = horizonWgsl;

/** 与 sky.ts 的写入一一对应（192 字节，SKY_BYTES）。 */
const SKY_COMMON = commonUniformsWgsl + NOISE2_WGSL + '\n' + SKY_HORIZON_WGSL + commonWgsl;

/** 主画面天空：全屏三角形，深度 1（只在没画东西的地方可见）。 */
export const SKY_SHADER = SKY_COMMON + domeWgsl;

/** 立方体图一面：invViewRot 存这一面的 裁剪 → 方向 矩阵，env 恒为 1。 */
export const SKY_ENV_SHADER = SKY_COMMON + envWgsl;

/**
 * GGX 预过滤：把源立方体图按 roughness 卷积写到目标的一面一级。
 * 方向约定与 cubeFaceDir 一致（WebGPU 立方体面：+X −X +Y −Y +Z −Z）。
 */
export const PREFILTER_SHADER = prefilterWgsl;
