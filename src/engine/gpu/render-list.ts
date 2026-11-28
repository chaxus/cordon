/**
 * 渲染数据接口：游戏每帧交给渲染器的全部内容，都是算好的数据。
 * 渲染器只读这里的类型，不读场景图、材质对象或 shim 类；场景图怎么变成 RenderList 由 render/extract.ts 负责。
 * 这条边界让渲染器可以搬进 Worker、换成别的实现（如 Rust + wgpu），游戏代码不用动。
 */

import type { CustomSpec } from './custom';

export type DrawVariant = 'static' | 'instanced' | 'skinned';
export type DrawShading = 'pbr' | 'unlit' | 'telegraph' | 'custom';
export type DrawBlend = 'opaque' | 'alpha' | 'additive';

/** 旧版室内探针强度（render/post.ts envIntensityIndoors）：室内材质与室内的视图模型共用。 */
export const ENV_INTENSITY_INDOORS = 1.25;

/** Surface.flags 的位，与 scene-shaders.ts 的 FLAG_* 一一对应。 */
export const SURFACE_FLAGS = {
  vertexColors: 1,
  unlit: 2,
  receiveShadow: 4,
  map: 8,
  normalMap: 16,
  roughMap: 32,
  metalMap: 64,
  aoMap: 128,
  doubleSided: 256,
  backSide: 512,
  interior: 1024,
  rifle: 2048,
} as const;

/** 着色参数，按 scene-shaders.ts 的 Obj 结构写进每个绘制项的 uniform 槽位。 */
export type Surface = {
  /** 线性 RGB + 不透明度（预警锥已乘 uGain）。 */
  color: readonly [number, number, number, number];
  /** 自发光，已乘 emissiveIntensity。 */
  emissive: readonly [number, number, number];
  roughness: number;
  metalness: number;
  flags: number;
  alphaTest: number;
  aoIntensity: number;
  /** 室内探针强度（userData.interior 材质用）。 */
  envIntensity: number;
  /** rifle 细节的种类与雨量（没有时为 0）。 */
  rifleKind: number;
  rifleRain: number;
  /** 贴图 UV 变换的前两行（3 + 3）与法线强度。 */
  uv: readonly [number, number, number, number, number, number];
  normalScale: readonly [number, number];
  /** 贴花补丁参数（16 个数，materials/index.ts 的 smoothstep uniform 与 defines）。 */
  decal: readonly number[];
};

/**
 * 资源 id：几何体、贴图和"同一个东西"的身份（材质、物体）都用数字表示，由提取那一侧分配（render/resources.ts）。
 * 几何体和贴图的内容随 ResourceUpdates 送来，对象被回收时 id 出现在 released 里。
 */
export type ResourceId = number;

/** 采样器参数（three 的 wrapS / wrapT 常量与各向异性）。 */
export type SamplerDesc = {
  wrapS?: number | undefined;
  wrapT?: number | undefined;
  anisotropy?: number | undefined;
};

/** 材质贴图；key 是缓存 bind group 用的身份（同一份材质同一个 key）。 */
export type SurfaceTextures = {
  key: ResourceId;
  map: ResourceId | null;
  normal: ResourceId | null;
  /** 粗糙度 / 金属度 / AO 共用的一张。 */
  orm: ResourceId | null;
  /** 第一张贴图的采样器（wrap、各向异性）；没有贴图时为 null。 */
  sampler: SamplerDesc | null;
};

/** 自定义着色器材质：规格、每帧的 uniform 来源与混合状态；key 是缓存 uniform 缓冲用的身份。 */
export type CustomDraw = {
  key: ResourceId;
  spec: CustomSpec;
  /** 按 spec.uniforms 的布局打包好的 uniform（提取时从材质复制出来，不引用材质对象）。 */
  uniformData: Float32Array;
  /** spec.textures 顺序的贴图；没有时为 null（渲染器给黑色）。 */
  textures: ReadonlyArray<ResourceId | null>;
  /** 每张贴图自己的采样器（反射图、遮罩是 clamp）；没有贴图的槽位为 {}。 */
  samplers: ReadonlyArray<SamplerDesc>;
  blend: GPUBlendState | undefined;
};

export type SkinData = {
  key: ResourceId;
  bindMatrix: ArrayLike<number>;
  bindMatrixInverse: ArrayLike<number>;
  boneMatrices: Float32Array;
};

export type InstanceData = {
  key: ResourceId;
  matrices: Float32Array;
  colors: Float32Array | null;
  count: number;
};

export type RenderDraw = {
  /** 这个绘制项属于哪个物体（平面反射按它挑选物体）。 */
  owner: ResourceId;
  geometry: ResourceId;
  /** InstancedBufferGeometry.instanceCount（自定义材质按它限制实例数）；普通几何体为 undefined。 */
  geometryInstances: number | undefined;
  /** 元素区间（有索引时是索引下标，否则是顶点下标）；count 可为 Infinity 表示到末尾。 */
  start: number;
  count: number;
  variant: DrawVariant;
  shading: DrawShading;
  blend: DrawBlend;
  cull: GPUCullMode;
  depthWrite: boolean;
  depthBias: number;
  depthBiasSlope: number;
  castShadow: boolean;
  /** 阴影 pass 按 map 的 alpha 与 alphaTest 丢弃片元。 */
  shadowCutout: boolean;
  /** 画在手臂 / 枪那一层。 */
  viewmodel: boolean;
  renderOrder: number;
  /** false 时不做视锥剔除。 */
  frustumCulled: boolean;
  /** 世界矩阵，列主序 16 个数。 */
  world: ArrayLike<number>;
  surface: Surface;
  textures: SurfaceTextures;
  custom: CustomDraw | null;
  skin: SkinData | null;
  instances: InstanceData | null;
  /** 离散 LOD：距离超过 distance（米）时切换到低模几何（geometry 为 null 表示远距省略细节件）。 */
  lod?: { geometry: ResourceId | null; distance: number } | null;
};

export type PointLightItem = {
  x: number;
  y: number;
  z: number;
  range: number;
  r: number;
  g: number;
  b: number;
  decay: number;
};

export type RenderList = {
  draws: RenderDraw[];
  lights: PointLightItem[];
  /** 认不出、没画的对象，按类型计数（调试用）。 */
  skipped: Record<string, number>;
};

/** 几何体内容：按 geometry-cache.ts 的交错布局打包好的顶点、蒙皮属性、索引和非标准属性。 */
export type GeometryData = {
  id: ResourceId;
  /** VERTEX_FLOATS 个 float 一个顶点。 */
  vertex: Float32Array;
  /** SKIN_FLOATS 个 float 一个顶点；没有蒙皮属性时为 null。 */
  skin: Float32Array | null;
  index: Uint16Array | Uint32Array | null;
  hasNormal: boolean;
  /** 局部包围球 (cx, cy, cz, r)。 */
  sphere: readonly [number, number, number, number];
  extra: ReadonlyArray<{
    name: string;
    data: Float32Array;
    itemSize: number;
    instanced: boolean;
    count: number;
  }>;
};

/** 贴图内容：image 是可直接拷贝的外部图像（canvas、ImageBitmap、加载完的图片、ImageData）或 RGBA8 数据。 */
export type TextureData = {
  id: ResourceId;
  image:
    | GPUCopyExternalImageSource
    | { data: Uint8Array | Uint8ClampedArray; width: number; height: number };
  external: boolean;
  width: number;
  height: number;
  srgb: boolean;
  flipY: boolean;
  mips: boolean;
};

/** 两帧之间资源的变化：新出现或内容更新的几何体与贴图，以及被回收的 id（渲染器释放对应的 GPU 资源）。 */
export type ResourceUpdates = {
  geometries: GeometryData[];
  textures: TextureData[];
  released: ResourceId[];
};

/** 相机：列主序矩阵（world 为相机到世界，view 为它的逆）、GL 约定的投影矩阵（z ∈ [−1, 1]）与近远平面。 */
export type CameraData = {
  world: ArrayLike<number>;
  view: ArrayLike<number>;
  projection: ArrayLike<number>;
  near: number;
  far: number;
};

/** 一帧的输入：要画的东西与两台相机（视图模型沿用主相机的视图矩阵，只取它自己的投影）。 */
export type FrameInput = { list: RenderList; main: CameraData; viewmodel: CameraData };
