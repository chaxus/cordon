/**
 * 场景图绘制用的 WGSL：静态 / 实例化 / 蒙皮三种顶点入口共用一套 three r180 MeshStandardMaterial 光照（GGX），
 * 带贴图（map / normalMap / ORM）与 WebGL 版 materials/decals.ts applyDecalPatch 的移植（三平面、着色、湿润、宏观变化）。
 * 布局与 scene-draw.ts 的 FRAME / OBJ 写入一一对应，改一边必须改另一边。
 */

import commonWgsl from './wgsl/scene/common.wgsl?raw';
import objSingleWgsl from './wgsl/scene/obj-single.wgsl?raw';
import objStorageWgsl from './wgsl/scene/obj-storage.wgsl?raw';
import lightingWgsl from './wgsl/scene/lighting.wgsl?raw';
import drawWgsl from './wgsl/scene/draw.wgsl?raw';
import shadowWgsl from './wgsl/scene/shadow.wgsl?raw';

const COMMON = `\n${commonWgsl}`;

/**
 * 共享光照：帧绑定（第 0 组）、单个物体只读存储（第 1 组，供自定义材质 dynamic offset 使用）、three r180 物理 BRDF、IBL 采样、PCSS 太阳阴影。
 * 自定义材质（海面、湿地面…）使用；不含第 2 组材质绑定。
 */
export const SCENE_LIGHTING_WGSL: string = `\n${COMMON}\n${objSingleWgsl}\n${lightingWgsl}`;

/** 场景 PBR 着色器：第 1 组使用单一大 StorageBuffer（array<Obj>），static/skinned 通过 instance_index 索引。 */
export const SCENE_DRAW_SHADER: string = `\n${COMMON}\n${objStorageWgsl}\n${lightingWgsl}\n${drawWgsl}`;

/** 阴影着色器：第 1 组使用单一大 StorageBuffer（array<Obj>）。 */
export const SCENE_SHADOW_SHADER: string = `\n${COMMON}\n${objStorageWgsl}\n${shadowWgsl}`;
