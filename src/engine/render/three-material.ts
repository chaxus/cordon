/**
 * three 材质的约定，翻译成渲染器要的数据：自定义材质 uniform 放在哪、three 的混合常量对应哪种 WebGPU 混合。
 * 只给 render/extract.ts 用；gpu/ 不认识 three 的常量。
 */

import type { UniformSource } from '../gpu/custom';

/**
 * userData.shaderUniforms（MeshStandard / MeshBasic 补丁材质自己持有的 uniform）优先，否则 material.uniforms（ShaderMaterial）。
 * 顺序不能反：shim 的 Material 自带一个空的 uniforms 对象。
 */
export const uniformSource = (m: {
  userData?: Record<string, unknown>;
  uniforms?: unknown;
}): UniformSource =>
  (m.userData?.['shaderUniforms'] as UniformSource | undefined) ??
  (m.uniforms as UniformSource | undefined) ??
  {};

/** three 混合模式 / 因子 → WebGPU（NormalBlending 1，AdditiveBlending 2，CustomBlending 5）。 */
const FACTOR: Record<number, GPUBlendFactor> = {
  200: 'zero',
  201: 'one',
  202: 'src',
  203: 'one-minus-src',
  204: 'src-alpha',
  205: 'one-minus-src-alpha',
  206: 'dst-alpha',
  207: 'one-minus-dst-alpha',
  208: 'dst',
  209: 'one-minus-dst',
};
export type BlendLike = {
  transparent?: boolean;
  blending?: number;
  blendSrc?: number;
  blendDst?: number;
  blendSrcAlpha?: number | null;
  blendDstAlpha?: number | null;
  premultipliedAlpha?: boolean;
};
export const blendState = (m: BlendLike): GPUBlendState | undefined => {
  const b = m.blending ?? 1;
  if (b === 2)
    return {
      color: { srcFactor: 'src-alpha', dstFactor: 'one' },
      alpha: { srcFactor: 'one', dstFactor: 'one' },
    };
  if (b === 5) {
    const src = FACTOR[m.blendSrc ?? 204] ?? 'src-alpha';
    const dst = FACTOR[m.blendDst ?? 205] ?? 'one-minus-src-alpha';
    return {
      color: { srcFactor: src, dstFactor: dst },
      alpha: {
        srcFactor: FACTOR[m.blendSrcAlpha ?? -1] ?? src,
        dstFactor: FACTOR[m.blendDstAlpha ?? -1] ?? dst,
      },
    };
  }
  // three NormalBlending + premultipliedAlpha：颜色 One / OneMinusSrcAlpha
  if (m.transparent && m.premultipliedAlpha) {
    return {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    };
  }
  if (m.transparent) {
    return {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    };
  }
  return undefined;
};
