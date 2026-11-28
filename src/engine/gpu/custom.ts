/**
 * 自定义材质桥：游戏里带自定义着色的材质（WebGL 版是 ShaderMaterial / onBeforeCompile 补丁：雨、溅水、粒子、闪烁灯、海鸥、海面、湿地面）
 * 各有一份 WGSL 规格（哪个材质用哪份由 render/extract.ts 认）。uniform 按名字从 material.uniforms（或材质的 userData.shaderUniforms）逐帧读，
 * 打包布局与 customHeader 生成的 WGSL 结构同出一份列表。
 */

export type UniformType = 'f32' | 'vec2' | 'vec3' | 'vec4' | 'mat4' | `vec4x${number}`;
export type AttributeFormat = 'float32' | 'float32x2' | 'float32x3' | 'float32x4';

export type CustomSpec = {
  key: string;
  /** uniform 名与类型；数组写 vec4xN（vec3 数组也按 vec4 存，着色器取 .xyz）。 */
  uniforms: ReadonlyArray<readonly [string, UniformType]>;
  /** 存贴图的 uniform 名；每张配一个按贴图自己的 wrap / 各向异性建的采样器 <名>Samp（three 的采样状态）。 */
  textures: ReadonlyArray<string>;
  /** 额外顶点 / 实例属性，依次占 location 4、5…（逐实例与否看几何体里的属性）。 */
  attributes: ReadonlyArray<readonly [string, AttributeFormat]>;
  /** 片元与顶点入口（vs_main / fs_main），可用 SCENE_LIGHTING_WGSL 与 customHeader 声明的一切。 */
  code: string;
  /** 投影：默认不投、不收（这些都是半透明或自发光效果）；湿地面 / 海面收阴影由着色器自己算。 */
};

const typeSize = (t: UniformType): number => {
  switch (t) {
    case 'f32':
      return 4;
    case 'vec2':
      return 8;
    case 'vec3':
      return 12;
    case 'vec4':
      return 16;
    case 'mat4':
      return 64;
    default:
      return 16 * Number(t.slice(5));
  }
};
const wgslType = (t: UniformType): string =>
  t === 'f32'
    ? 'f32'
    : t === 'vec2'
      ? 'vec2f'
      : t === 'vec3'
        ? 'vec3f'
        : t === 'vec4'
          ? 'vec4f'
          : t === 'mat4'
            ? 'mat4x4f'
            : `array<vec4f, ${Number(t.slice(5))}>`;

/** 每个成员 16 字节对齐：偏移（字节）与总大小。 */
export const uniformLayout = (
  uniforms: CustomSpec['uniforms'],
): { offsets: number[]; size: number } => {
  const offsets: number[] = [];
  let o = 0;
  for (const [, t] of uniforms) {
    o = Math.ceil(o / 16) * 16;
    offsets.push(o);
    o += typeSize(t);
  }
  return { offsets, size: Math.max(16, Math.ceil(o / 16) * 16) };
};

/** 自定义材质的完整着色器：公共光照 + 按规格生成的 uniform / 贴图声明 + 规格自己的 WGSL。 */
export const customShaderSource = (spec: CustomSpec, lighting: string): string =>
  `${lighting}\n${customHeader(spec)}\n${spec.code}`;

/** 第 2 组：binding 0 uniform，之后每张贴图占两个 binding（贴图、它的采样器 <名>Samp）。 */
export const customHeader = (spec: CustomSpec): string => {
  const members = spec.uniforms.map(([n, t]) => `  @align(16) ${n}: ${wgslType(t)},`).join('\n');
  const tex = spec.textures
    .map(
      (n, i) =>
        `@group(2) @binding(${1 + i * 2}) var ${n}: texture_2d<f32>;\n@group(2) @binding(${2 + i * 2}) var ${n}Samp: sampler;`,
    )
    .join('\n');
  return `struct CU {\n${members || '  @align(16) _pad: f32,'}\n};
@group(2) @binding(0) var<uniform> cu: CU;
${tex}
`;
};

type Value =
  | number
  | {
      x?: number;
      y?: number;
      z?: number;
      w?: number;
      r?: number;
      g?: number;
      b?: number;
      elements?: ArrayLike<number>;
    };
const writeValue = (out: Float32Array, at: number, t: UniformType, v: unknown): void => {
  if (v === undefined || v === null) return;
  if (t === 'f32') {
    out[at] = Number(v) || 0;
    return;
  }
  if (t === 'mat4') {
    const e = (v as { elements?: ArrayLike<number> }).elements;
    if (e) out.set(Array.from(e, Number), at);
    return;
  }
  if (t.startsWith('vec4x')) {
    const arr = v as unknown[];
    arr.forEach((item, i) => writeValue(out, at + i * 4, 'vec4', item));
    return;
  }
  const o = v as Exclude<Value, number>;
  const comps = [o.x ?? o.r ?? 0, o.y ?? o.g ?? 0, o.z ?? o.b ?? 0, o.w ?? 0];
  const n = t === 'vec2' ? 2 : t === 'vec3' ? 3 : 4;
  for (let i = 0; i < n; i += 1) out[at + i] = comps[i] as number;
};

export type UniformSource = Record<string, { value: unknown } | undefined>;

export const packUniforms = (spec: CustomSpec, src: UniformSource, out: Float32Array): void => {
  const { offsets } = uniformLayout(spec.uniforms);
  out.fill(0);
  spec.uniforms.forEach(([name, t], i) =>
    writeValue(out, (offsets[i] as number) / 4, t, src[name]?.value),
  );
};
