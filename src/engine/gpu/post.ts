/**
 * Post chain:
 * half-res depth → SSAO (+ bilateral blur) → volumetric light (+ blur) → composite →
 * motion blur → 6-level dual-filter bloom + streak → metering / sun occlusion →
 * grade (ACES/AgX, flare, vignette…) → FXAA + sharpen + grain → canvas.
 */

import type { GpuTimer } from './gpu-timer';
import { mat4Invert, mat4Multiply } from './math';
import { postShader, POST_PASSES, type PostPassName, type PostTexKind } from './post-shaders';

/** Grade / volume look constants. */
const LOOK = {
  volSunScale: 0.85,
  volAmbient: 0.28,
  volSigma: 0.0034,
  volMaxDist: 170,
  volFarHaze: 0.42,
  volInteriorDust: 6,
  aoRadius: 0.9,
  aoIntensity: 1.6,
  aoStrength: 0.8,
  bloom: 0.065,
  bloomMix: 0.62,
  dirt: 0.1,
  streak: 0.03,
  streakThreshold: 2.2,
  flare: 0.16,
  key: 0.13,
  minExposure: 0.82,
  maxExposure: 2,
  agxMix: 0.25,
  // Halved chromatic aberration: tight vertical stripes (corrugation, fences) no longer get obvious red/blue fringes
  chromaticAberration: 0.00065,
  vignette: 0.24,
  // Local exposure (grade.wgsl localExposure): base distance from mid-gray; highlights × 0.75, shadows × 0.9; detail unchanged.
  // See docs/design-notes.md (UE default 1 / 1 is off)
  localHighlight: 0.75,
  localShadow: 0.9,
  localDetail: 1,
  grain: 0.02,
  sharpen: 0.3,
} as const;
const BLOOM_LEVELS = 6;
const U_FLOATS = 35 * 4;
const DIRT_SIZE: readonly [number, number] = [512, 288];

export type PostCamera = {
  near: number;
  far: number;
  /** WebGL projection (column-major). */
  projection: ArrayLike<number>;
  /** Camera world and view matrices (column-major). */
  world: ArrayLike<number>;
  view: ArrayLike<number>;
};
export type PostState = {
  exposure: number;
  ads: number;
  damage: number;
  flash: number;
  fade: number;
  lowHealth: number;
  saturation: number;
};
export type PostInputs = {
  color: GPUTextureView;
  depth: GPUTextureView;
  viewmodelDepth: GPUTextureView;
  /** CSM shadows (2d-array); volumetrics use level 1 (far cascade). */
  shadow: GPUTextureView;
  shadowMatrix: Float32Array;
  camera: PostCamera;
  sunDir: readonly [number, number, number];
  sunColor: readonly [number, number, number];
  sunIntensity: number;
  horizon: readonly [number, number, number];
  horizonAway: readonly [number, number, number];
  fog: readonly [number, number, number];
  interiorBox: {
    min: readonly [number, number, number];
    max: readonly [number, number, number];
  } | null;
  state: PostState;
  time: number;
  dt: number;
  thunder: number;
  target: GPUTextureView;
};

export type Post = {
  resize(width: number, height: number): void;
  setNoise(rgba: Uint8Array, size: number): void;
  encode(enc: GPUCommandEncoder, inputs: PostInputs): void;
  dispose(): void;
};

type Target = { texture: GPUTexture; view: GPUTextureView; width: number; height: number };
type Bound = GPUTextureView | Target;

const sampleType = (kind: PostTexKind): GPUTextureSampleType =>
  kind === 'depth' || kind === 'depthArray'
    ? 'depth'
    : kind === 'unfilterable'
      ? 'unfilterable-float'
      : 'float';

export const createPost = (
  device: GPUDevice,
  swapFormat: GPUTextureFormat,
  timer: GpuTimer,
  /** Profiling: pass names or instance ids here are skipped (held by renderer.ts; ?skip= initial, setSkip at runtime). */
  skip: ReadonlySet<string>,
): Post => {
  const linS = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const nearS = device.createSampler({ magFilter: 'nearest', minFilter: 'nearest' });
  const repeatS = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
  });
  const uBuf = device.createBuffer({
    size: U_FLOATS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const uData = new Float32Array(U_FLOATS);

  type Pipe = { pipeline: GPURenderPipeline; layout: GPUBindGroupLayout; name: PostPassName };
  const pipes = new Map<string, Pipe>();
  const pipeFor = (name: PostPassName, format: GPUTextureFormat): Pipe => {
    const key = `${name}|${format}`;
    let p = pipes.get(key);
    if (p) return p;
    const spec = POST_PASSES[name];
    const entries: GPUBindGroupLayoutEntry[] = [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ...spec.textures.map(([, kind], i) => ({
        binding: 4 + i,
        visibility: GPUShaderStage.FRAGMENT,
        texture: {
          sampleType: sampleType(kind),
          viewDimension: kind === 'depthArray' ? ('2d-array' as const) : ('2d' as const),
        },
      })),
    ];
    if ('repeatSampler' in spec && spec.repeatSampler) {
      entries.push({
        binding: 4 + spec.textures.length,
        visibility: GPUShaderStage.FRAGMENT,
        sampler: { type: 'filtering' },
      });
    }
    const useF16 = device.features?.has('shader-f16') === true;
    const layout = device.createBindGroupLayout({ entries });
    const module = device.createShaderModule({
      label: `post-${name}`,
      code: postShader(spec, useF16),
    });
    const pipeline = device.createRenderPipeline({
      label: `post-${name}`,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'vs_main' },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
    p = { pipeline, layout, name };
    pipes.set(key, p);
    return p;
  };

  // Per pass instance: small uniform (pu) and bind group cache (reuse when input views unchanged)
  type Instance = { buf: GPUBuffer; views: GPUTextureView[]; group: GPUBindGroup | null };
  const instances = new Map<string, Instance>();
  const instance = (id: string): Instance => {
    let inst = instances.get(id);
    if (!inst) {
      inst = {
        buf: device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        }),
        views: [],
        group: null,
      };
      instances.set(id, inst);
    }
    return inst;
  };

  const viewOf = (b: Bound): GPUTextureView => ('view' in b ? b.view : b);
  // Per-pass params (up to 8 floats) share one staging buffer; copied after writeBuffer
  const paramScratch = new Float32Array(8);
  const run = (
    enc: GPUCommandEncoder,
    id: string,
    name: PostPassName,
    target: Target | { view: GPUTextureView; format: GPUTextureFormat },
    inputs: Bound[],
    params: readonly number[] = [],
  ): void => {
    if (skip.has(id) || skip.has(name)) return;
    const format = 'texture' in target ? target.texture.format : target.format;
    const pipe = pipeFor(name, format);
    const inst = instance(id);
    if (params.length) {
      paramScratch.fill(0);
      for (let i = 0; i < 8 && i < params.length; i += 1) paramScratch[i] = params[i]!;
      device.queue.writeBuffer(inst.buf, 0, paramScratch as unknown as GPUAllowSharedBufferSource);
    }
    const views = inputs.map(viewOf);
    if (
      !inst.group ||
      inst.views.length !== views.length ||
      inst.views.some((v, i) => v !== views[i])
    ) {
      const entries: GPUBindGroupEntry[] = [
        { binding: 0, resource: { buffer: uBuf } },
        { binding: 1, resource: linS },
        { binding: 2, resource: nearS },
        { binding: 3, resource: { buffer: inst.buf } },
        ...views.map((v, i) => ({ binding: 4 + i, resource: v })),
      ];
      if (name === 'dirt') entries.push({ binding: 4 + views.length, resource: repeatS });
      inst.group = device.createBindGroup({ layout: pipe.layout, entries });
      inst.views = views;
    }
    const pass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: target.view,
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
        },
      ],
      ...timer.pass(name),
    });
    pass.setPipeline(pipe.pipeline);
    pass.setBindGroup(0, inst.group);
    pass.draw(3);
    pass.end();
  };

  const makeTarget = (w: number, h: number, format: GPUTextureFormat): Target => {
    const texture = device.createTexture({
      size: [Math.max(1, w), Math.max(1, h)],
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    return { texture, view: texture.createView(), width: texture.width, height: texture.height };
  };

  let targets: Record<string, Target> | null = null;
  let down: Target[] = [];
  let up: Target[] = [];
  const adapt = [makeTarget(1, 1, 'rgba16float'), makeTarget(1, 1, 'rgba16float')] as const;
  let adaptIdx = 0;
  let dirt: Target | null = null;
  // Placeholder before dirt texture generation (new texture cleared to 0)
  const black = makeTarget(1, 1, 'rgba8unorm');
  let noise: GPUTexture | null = null;
  let full: [number, number] = [8, 8];
  let half: [number, number] = [4, 4];
  let prevViewProj: Float32Array | null = null;

  const destroyTargets = (): void => {
    for (const t of [...Object.values(targets ?? {}), ...down, ...up]) t.texture.destroy();
    targets = null;
    down = [];
    up = [];
  };

  const resize = (width: number, height: number): void => {
    const w = Math.max(8, Math.floor(width));
    const h = Math.max(8, Math.floor(height));
    if (targets && full[0] === w && full[1] === h) return;
    destroyTargets();
    full = [w, h];
    half = [Math.max(4, Math.ceil(w / 2)), Math.max(4, Math.ceil(h / 2))];
    targets = {
      depthHalf: makeTarget(half[0], half[1], 'r32float'),
      aoA: makeTarget(half[0], half[1], 'rgba8unorm'),
      aoB: makeTarget(half[0], half[1], 'rgba8unorm'),
      volA: makeTarget(half[0], half[1], 'rgba16float'),
      volB: makeTarget(half[0], half[1], 'rgba16float'),
      scene: makeTarget(w, h, 'rgba16float'),
      motion: makeTarget(w, h, 'rgba16float'),
      ldr: makeTarget(w, h, 'rgba8unorm'),
    };
    let [bw, bh] = half;
    for (let i = 0; i < BLOOM_LEVELS; i += 1) {
      down.push(makeTarget(bw, bh, 'rgba16float'));
      if (i < BLOOM_LEVELS - 1) up.push(makeTarget(bw, bh, 'rgba16float'));
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
    }
    targets['streakA'] = makeTarget(down[2]!.width, down[2]!.height, 'rgba16float');
    targets['local'] = makeTarget(down[2]!.width, down[2]!.height, 'rgba16float');
    targets['streakB'] = makeTarget(down[2]!.width, down[2]!.height, 'rgba16float');
    // Size changed — previous view-projection no longer matches pixels: skip one frame of motion blur (legacy targetsSized)
    prevViewProj = null;
  };

  const writeUniforms = (
    inp: PostInputs,
    sunUv: [number, number],
    sunOn: number,
    shutter: number,
  ): void => {
    const d = uData;
    const cam = inp.camera;
    const p = cam.projection;
    const tx = 1 / (p[0] as number);
    const ty = 1 / (p[5] as number);
    const s = inp.state;
    const box = inp.interiorBox;
    const sunK = inp.sunIntensity * LOOK.volSunScale;
    const ambK = LOOK.volAmbient * (1 + inp.thunder * 1.5);
    const viewProj = mat4Multiply(
      new Float32Array(16),
      Float32Array.from(p),
      Float32Array.from(cam.view),
    );
    d.set([s.exposure, LOOK.key, LOOK.minExposure, LOOK.maxExposure], 0);
    d.set([1, cam.near, cam.far, inp.time], 4);
    d.set([tx, ty, tx / ty, cam.far], 8);
    d.set([half[0], half[1], full[0], full[1]], 12);
    d.set(Array.from(cam.world, Number), 16);
    d.set(mat4Invert(new Float32Array(16), viewProj), 32);
    d.set(prevViewProj ?? viewProj, 48);
    d.set(inp.shadowMatrix, 64);
    d.set([cam.world[12] as number, cam.world[13] as number, cam.world[14] as number, 1], 80);
    d.set(
      [inp.sunColor[0] * sunK, inp.sunColor[1] * sunK, inp.sunColor[2] * sunK, LOOK.volMaxDist],
      84,
    );
    d.set([inp.fog[0] * ambK, inp.fog[1] * ambK, inp.fog[2] * ambK, LOOK.volSigma], 88);
    d.set([...inp.sunDir, LOOK.volFarHaze], 92);
    d.set([...inp.horizon, box ? LOOK.volInteriorDust : 0], 96);
    d.set([...inp.horizonAway, LOOK.aoRadius], 100);
    d.set([...(box ? box.min : [1e6, 1e6, 1e6]), LOOK.aoIntensity], 104);
    d.set([...(box ? box.max : [-1e6, -1e6, -1e6]), LOOK.aoStrength], 108);
    d.set([...inp.sunColor, 1], 112);
    d.set([1, sunUv[0], sunUv[1], sunOn], 116);
    d.set([LOOK.bloom, LOOK.dirt, LOOK.streak, LOOK.flare], 120);
    const c01 = (v: number): number => Math.min(1, Math.max(0, v || 0));
    d.set([LOOK.chromaticAberration, LOOK.vignette, c01(s.damage), c01(s.lowHealth)], 124);
    d.set(
      [c01(s.ads), c01(s.flash), c01(s.fade), Number.isFinite(s.saturation) ? s.saturation : 1],
      128,
    );
    d.set([LOOK.agxMix, shutter, LOOK.bloomMix, inp.thunder], 132);
    d.set([LOOK.grain, LOOK.sharpen, 1, 0], 136);
    device.queue.writeBuffer(uBuf, 0, d as unknown as GPUAllowSharedBufferSource);
    prevViewProj = viewProj;
  };

  /** Sun screen position and visibility weight (legacy renderFrame: forward · sun > 0.05, fade within 0.3 off-screen). */
  const sunScreen = (inp: PostInputs): { uv: [number, number]; on: number } => {
    const w = inp.camera.world;
    const pos = [0, 1, 2].map((i) => (w[12 + i] as number) + inp.sunDir[i]! * 500);
    const vp = mat4Multiply(
      new Float32Array(16),
      Float32Array.from(inp.camera.projection),
      Float32Array.from(inp.camera.view),
    );
    const cx = vp[0]! * pos[0]! + vp[4]! * pos[1]! + vp[8]! * pos[2]! + vp[12]!;
    const cy = vp[1]! * pos[0]! + vp[5]! * pos[1]! + vp[9]! * pos[2]! + vp[13]!;
    const cw = vp[3]! * pos[0]! + vp[7]! * pos[1]! + vp[11]! * pos[2]! + vp[15]!;
    const nx = cx / cw;
    const ny = cy / cw;
    const fwd = [-(w[8] as number), -(w[9] as number), -(w[10] as number)];
    const len = Math.hypot(fwd[0]!, fwd[1]!, fwd[2]!) || 1;
    const facing =
      (fwd[0]! * inp.sunDir[0] + fwd[1]! * inp.sunDir[1] + fwd[2]! * inp.sunDir[2]) / len > 0.05;
    const edge = Math.max(Math.abs(nx), Math.abs(ny));
    return {
      uv: [nx * 0.5 + 0.5, ny * 0.5 + 0.5],
      on: facing ? 1 - Math.min(1, Math.max(0, (edge - 1) / 0.3)) : 0,
    };
  };

  return {
    resize,
    setNoise(rgba, size) {
      noise?.destroy();
      noise = device.createTexture({
        size: [size, size],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      device.queue.writeTexture(
        { texture: noise },
        rgba as unknown as GPUAllowSharedBufferSource,
        { bytesPerRow: size * 4 },
        [size, size],
      );
      dirt?.texture.destroy();
      dirt = null;
    },
    encode(enc, inp) {
      if (!targets) return;
      const t = targets;
      const motionOn = prevViewProj !== null && inp.dt > 0;
      const shutter = Math.min(0.5, 1 / 190 / Math.max(inp.dt, 0.001));
      const sun = sunScreen(inp);
      writeUniforms(inp, sun.uv, sun.on, shutter);
      if (!dirt && noise) {
        dirt = makeTarget(DIRT_SIZE[0], DIRT_SIZE[1], 'rgba8unorm');
        run(enc, 'dirt', 'dirt', dirt, [noise.createView()]);
      }
      const [hw, hh] = half;
      run(enc, 'depthHalf', 'depthHalf', t['depthHalf']!, [inp.depth, inp.viewmodelDepth]);
      run(enc, 'ao', 'ao', t['aoA']!, [t['depthHalf']!]);
      run(enc, 'aoBlurH', 'blur', t['aoB']!, [t['aoA']!, t['depthHalf']!], [1 / hw, 0, 0.04]);
      run(enc, 'aoBlurV', 'blur', t['aoA']!, [t['aoB']!, t['depthHalf']!], [0, 1 / hh, 0.04]);
      run(enc, 'vol', 'vol', t['volA']!, [t['depthHalf']!, inp.shadow]);
      run(enc, 'volBlurH', 'blur', t['volB']!, [t['volA']!, t['depthHalf']!], [1 / hw, 0, 0.3]);
      run(enc, 'volBlurV', 'blur', t['volA']!, [t['volB']!, t['depthHalf']!], [0, 1 / hh, 0.3]);
      const adaptPrev = adapt[adaptIdx]!;
      run(enc, `composite${adaptIdx}`, 'composite', t['scene']!, [
        inp.color,
        inp.depth,
        inp.viewmodelDepth,
        t['depthHalf']!,
        t['aoA']!,
        t['volA']!,
        adaptPrev,
      ]);
      let scene: Target = t['scene']!;
      if (motionOn) {
        run(enc, 'motion', 'motion', t['motion']!, [t['scene']!, inp.depth, inp.viewmodelDepth]);
        scene = t['motion']!;
      }
      let src: Target = scene;
      for (let i = 0; i < BLOOM_LEVELS; i += 1) {
        run(
          enc,
          `down${i}`,
          'down',
          down[i]!,
          [src],
          [1 / src.width, 1 / src.height, i === 0 ? 1 : 0],
        );
        src = down[i]!;
      }
      let low: Target = down[BLOOM_LEVELS - 1]!;
      for (let i = BLOOM_LEVELS - 2; i >= 0; i -= 1) {
        run(enc, `up${i}`, 'up', up[i]!, [low, down[i]!], [1 / low.width, 1 / low.height]);
        low = up[i]!;
      }
      const sx = 1 / t['streakA']!.width;
      run(
        enc,
        `streakA${adaptIdx}`,
        'streak',
        t['streakA']!,
        [down[2]!, adaptPrev],
        [sx * 1.5, 0, LOOK.streakThreshold],
      );
      run(
        enc,
        `streakB${adaptIdx}`,
        'streak',
        t['streakB']!,
        [t['streakA']!, adaptPrev],
        [sx * 5, 0, 0],
      );
      // Manual exposure < 2: metering and sun-occlusion rates stay 1 (per-frame values).
      const adaptNext = adapt[1 - adaptIdx]!;
      run(
        enc,
        `adapt${adaptIdx}`,
        'adapt',
        adaptNext,
        [adaptPrev, down[BLOOM_LEVELS - 1]!, inp.depth, inp.viewmodelDepth],
        [1, 1],
      );
      adaptIdx = 1 - adaptIdx;
      run(enc, 'localLum', 'localLum', t['local']!, [down[2]!, down[BLOOM_LEVELS - 1]!]);
      run(
        enc,
        `grade${adaptIdx}`,
        'grade',
        t['ldr']!,
        [scene, up[0]!, down[1]!, t['streakB']!, dirt ?? black, adaptNext, t['local']!],
        [skip.has('localLum') ? 0 : 1, LOOK.localHighlight, LOOK.localShadow, LOOK.localDetail],
      );
      run(enc, 'final', 'final', { view: inp.target, format: swapFormat }, [t['ldr']!]);
    },
    dispose() {
      destroyTargets();
      adapt.forEach((a) => a.texture.destroy());
      dirt?.texture.destroy();
      black.texture.destroy();
      noise?.destroy();
      uBuf.destroy();
      instances.forEach((i) => i.buf.destroy());
    },
  };
};
