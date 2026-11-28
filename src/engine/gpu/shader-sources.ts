/**
 * 渲染器会编译的每一个着色器的完整源码（按运行时同样的方式拼好）。
 * 用途：`?shadercheck=1` 时启动期一次性编译检查（renderer.ts），以及改动着色器组织方式时比对源码不变。
 */

import {
  BAKE_COPY_SHADER,
  BAKE_NORMAL_SHADER,
  BAKE_SURFACES,
  bakeSurfaceShader,
} from './bake-shaders';
import { customShaderSource } from './custom';
import { CUSTOM_SPECS } from './custom-specs';
import { POST_PASSES, postShader } from './post-shaders';
import DEPTH_RESOLVE_SHADER from './wgsl/util/depth-resolve.wgsl?raw';
import { SCENE_DRAW_SHADER, SCENE_LIGHTING_WGSL, SCENE_SHADOW_SHADER } from './scene-shaders';
import { PREFILTER_SHADER, SKY_ENV_SHADER, SKY_SHADER } from './sky-shaders';
import { MIP_SHADER } from './textures';

export type ShaderSource = { label: string; code: string };

export const allShaderSources = (useF16 = false): ShaderSource[] => [
  { label: 'scene-draw', code: SCENE_DRAW_SHADER },
  { label: 'scene-shadow', code: SCENE_SHADOW_SHADER },
  { label: 'sky', code: SKY_SHADER },
  { label: 'sky-env', code: SKY_ENV_SHADER },
  { label: 'sky-prefilter', code: PREFILTER_SHADER },
  { label: 'mip', code: MIP_SHADER },
  { label: 'depth-resolve', code: DEPTH_RESOLVE_SHADER },
  { label: 'bake-copy', code: BAKE_COPY_SHADER },
  { label: 'bake-normal', code: BAKE_NORMAL_SHADER },
  ...BAKE_SURFACES.map((surface) => ({
    label: `bake-${surface}`,
    code: bakeSurfaceShader(surface),
  })),
  ...Object.entries(POST_PASSES).map(([name, spec]) => ({
    label: `post-${name}`,
    code: postShader(spec, useF16),
  })),
  ...CUSTOM_SPECS.map((spec) => ({
    label: `custom-${spec.key}`,
    code: customShaderSource(spec, SCENE_LIGHTING_WGSL),
  })),
];
