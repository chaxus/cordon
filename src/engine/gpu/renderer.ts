/**
 * WebGPU-only Cordon renderer：绘制游戏模块搭出的场景图（level / backdrop / ground / props / 敌人 / 视图模型）。
 * 每帧：收集场景 → 2 级 CSM 阴影 → 天空 + 世界 HDR → 视图模型（独立深度）→ 后处理链（post.ts）。
 */

import { toWebGpuProjection } from './camera-matrices';
import { requestWebGpuDevice, WebGpuUnavailableError, isWebGpuAvailable } from './device';
import { createGpuTimer, percentile } from './gpu-timer';
import { createRefreshEstimate, dynResStep } from './dyn-res';
import { mat4Identity, mat4LookAt, mat4Multiply, mat4Ortho, vec3, type Mat4 } from './math';
import {
  ENV_INTENSITY_INDOORS,
  type CameraData,
  type FrameInput,
  type RenderList,
  type ResourceId,
  type ResourceUpdates,
} from './render-list';
import { allShaderSources } from './shader-sources';
import { MAX_REFLECTIONS, createSceneDraw, type LightingSetup, type ViewSetup } from './scene-draw';
import { createPost } from './post';
import { createTextureStore, type TextureStore } from './textures';
import { createBaker, type Baker } from './baker';
import { createSky, CUBE_FACES } from './sky';
import depthResolveWgsl from './wgsl/util/depth-resolve.wgsl?raw';

export type GpuRestoreStatus = {
  readonly backend: 'webgpu';
  readonly adapterInfo: string;
  readonly threeRuntime: false;
  readonly webglRuntime: false;
  readonly pendingModules: readonly string[];
};

export type GpuPostState = {
  damage: number;
  lowHealth: number;
  ads: number;
  flash: number;
  fade: number;
  saturation: number;
  exposure: number;
};

/** 太阳、天空调色（core/prelude sunConfig / skyPalette）与环境光强度，全部为线性值。 */
export type GpuLighting = {
  sunDir: readonly [number, number, number];
  sunColor: readonly [number, number, number];
  sunIntensity: number;
  zenith: readonly [number, number, number];
  horizon: readonly [number, number, number];
  horizonAway: readonly [number, number, number];
  /** 雾色（skyPalette.fog）：体积光的环境散射。 */
  fog: readonly [number, number, number];
  /** 闪电方向（天空 uFlashDir）。 */
  flashDir: readonly [number, number, number];
  /** scene.environmentIntensity（旧版 envIntensityOutdoors）。 */
  envIntensity: number;
  /** 视图模型的环境光倍数（旧版 api.viewFill）。 */
  viewFill: number;
  /** 天空的天气和色调（gpu/sky.ts SkyParams），不写用默认（天空不变）。 */
  skyWeather?: readonly [number, number, number];
  skyTint?: readonly [number, number, number];
};

export type GpuQualityOptions = {
  volSteps?: number;
  motionBlur?: boolean;
  bloom?: boolean;
  planarOn?: boolean;
};

export type GpuBox = {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
};

export type GpuRenderer = {
  readonly kind: 'webgpu';
  readonly device: GPUDevice;
  readonly canvas: HTMLCanvasElement;
  readonly status: GpuRestoreStatus;
  /** 设置光照；天空参数变了会重新捕获环境图（setSkyNoise 之后调用）。 */
  setLighting: (lighting: GpuLighting) => void;
  /** 天空云层的噪声贴图（core/prelude makeBlueNoiseTexture 的 RGBA 数据）。 */
  setSkyNoise: (rgba: Uint8Array, size: number) => void;
  /**
   * 室内探针（旧版 captureInteriorProbe）：在室内盒中心拍一张场景立方体图并预过滤，
   * 给 userData.interior 材质，相机在盒内时也给视图模型。传 null 清除。
   */
  /** 资源变化（render/resources.ts 的 take()）：在 frame / setInteriorBox 之前交给渲染器。 */
  updateResources: (updates: ResourceUpdates) => void;
  setInteriorBox: (box: GpuBox | null, list: RenderList | null) => void;
  /** 设置全部室内盒（第一个用于室内探针烘焙，全部用于相机室内判定、体积光室内灰尘与 SSR 排除）。 */
  setInteriorBoxes: (boxes: readonly GpuBox[], list: RenderList | null) => void;
  /**
   * 用给定相机把世界（天空 + 场景，不含视图模型）画进一张带 mip 的 rgba16float 贴图（旧版 renderWorld，平面反射用）。
   * 尺寸不变时复用同一张；还没画过一帧（没有光照 / 阴影设置）时返回 null。
   * owners：这一刻可见、要进反射的物体（RenderDraw.owner），绘制推迟到下一次 frame()。
   * slot：第几个反射（0 到 MAX_REFLECTIONS − 1，各有一张贴图），同一帧可以各画一个。
   */
  renderWorld: (
    camera: CameraData,
    owners: ReadonlySet<ResourceId>,
    width: number,
    height: number,
    slot?: number,
  ) => GPUTexture | null;
  /** 闪电强度（天空 uFlash）与方向（uFlashDir，不重新捕获环境图）。 */
  setSkyFlash: (intensity: number, dir?: readonly [number, number, number]) => void;
  /** 资源 id → GPU 贴图（烘焙结果、平面反射图在这里按 id 登记）。 */
  textures: TextureStore;
  /** 程序化材质烘焙（materials 模块经 render.bakeSurface 调用）。 */
  baker: Baker;
  postState: GpuPostState;
  resize: () => void;
  /** 主画面 MSAA 采样数（质量档的 msaa；WebGPU 只支持 1 / 4，≥ 4 开 4×，否则关）。 */
  setMsaa: (samples: number) => void;
  /** 更新与质量档联动的后处理选项（体积光步数、运动模糊、Bloom、平面反射状态）。 */
  setQualityOptions: (opts: GpuQualityOptions) => void;
  /**
   * 测开销用：跳过这些 pass（渲染器的 shadow / reflection / sky / world / viewmodel，后处理的 pass 名或实例 id），
   * 画面会不对；空数组恢复。URL 的 ?skip= 是初值。成对交替测量见 docs/performance-roadmap.md。
   */
  setSkip: (names: readonly string[]) => void;
  /** 动态分辨率到底仍超 26 ms 时调用；返回 true 表示已降质量档。 */
  onQualityFloor: (handler: ((avgMs: number) => boolean) | null) => void;
  /** GPU 设备意外丢失（驱动重置、显卡掉线）时调用一次；之后不再提交任何 GPU 工作。dispose() 自己销毁设备时不调用。 */
  onDeviceLost: (handler: ((reason: string) => void) | null) => void;
  /** 场景与后处理的内部渲染尺寸（像素预算 × 动态分辨率后的画布尺寸）。 */
  renderSize: () => readonly [number, number];
  frame: (dt: number, input: FrameInput) => void;
  stats: () => Record<string, unknown>;
  dispose: () => void;
  renderer: {
    domElement: HTMLCanvasElement;
    getDrawingBufferSize: <T extends { set: (w: number, h: number) => T }>(out: T) => T;
    /** 与 three 的 WebGLRenderer.setAnimationLoop 同语义：传回调则每帧调用，传 null 停止。boot 用它驱动主循环。 */
    setAnimationLoop: (callback: ((time: number) => void) | null) => void;
  };
};

/** rAF 驱动的动画循环；同一时刻只保留一个回调，重复设置会替换旧的。 */
const createAnimationLoop = (): ((callback: ((time: number) => void) | null) => void) => {
  let handle = 0;
  return (callback) => {
    if (handle) {
      cancelAnimationFrame(handle);
      handle = 0;
    }
    if (!callback) {
      return;
    }
    const tick = (time: number): void => {
      handle = requestAnimationFrame(tick);
      callback(time);
    };
    handle = requestAnimationFrame(tick);
  };
};

/** 多重采样深度的第 0 个样本写进单采样深度（后处理读它）。 */
export const DEPTH_RESOLVE_SHADER = depthResolveWgsl;

/** 待补的画面部分（render/WEBGPU.md）；M0–M5 已全部补齐。 */
const PENDING_RESTORE: readonly string[] = [];

const SHADOW_SIZE = 2048;
const CASCADE_COUNT = 2;
/** 近级方框半宽 20 m；分界取 16 m，混合区（×0.85–×1.15）落在近级方框内。 */
const CASCADE_SPLIT = 16;
const CASCADE_NEAR_HALF = 20;
const CASCADE_FAR_HALF = 60;
const SHADOW_DISTANCE = 150;

/** 渲染器只读每帧交给它的数据（FrameInput），不读场景图；场景图与提取在 render/。 */
export const createGpuRenderer = async (canvas: HTMLCanvasElement): Promise<GpuRenderer> => {
  const { device, adapterInfo } = await requestWebGpuDevice();
  let disposed = false;
  let lost = false;
  let onLost: ((reason: string) => void) | null = null;
  void device.lost.then((info) => {
    if (disposed) return;
    lost = true;
    const reason = info.message || info.reason || 'unknown';
    console.error(`[gpu] device lost: ${reason}`);
    onLost?.(reason);
  });
  // 校验错误只打前几条：同一个错误每帧都会再报一次
  let uncaptured = 0;
  device.addEventListener('uncapturederror', (event) => {
    uncaptured += 1;
    if (uncaptured <= 5) console.error(`[gpu] ${(event as GPUUncapturedErrorEvent).error.message}`);
  });
  // ?shadercheck=1：启动时把全部着色器（shader-sources.ts）编译一遍，错误进 __stats().shaderCheck，e2e 断言为空。
  // 平时按需编译的自定义材质也在里面，不用等它们真的出现在画面里
  const shaderCheck =
    typeof location !== 'undefined' && /[?&]shadercheck=1\b/.test(location.search)
      ? { done: false, modules: 0, errors: [] as string[] }
      : null;
  if (shaderCheck) {
    const useF16 = device.features?.has('shader-f16') === true;
    void (async () => {
      for (const { label, code } of allShaderSources(useF16)) {
        const info = await device.createShaderModule({ label, code }).getCompilationInfo();
        shaderCheck.modules += 1;
        for (const m of info.messages) {
          if (m.type === 'error')
            shaderCheck.errors.push(`${label}:${m.lineNum}:${m.linePos} ${m.message}`);
        }
      }
      shaderCheck.done = true;
    })();
  }
  const setAnimationLoop = createAnimationLoop();
  const context = canvas.getContext('webgpu');
  if (!context) {
    throw new WebGpuUnavailableError('canvas.getContext("webgpu") returned null');
  }
  const swapFormat = navigator.gpu.getPreferredCanvasFormat();
  const hdrFormat: GPUTextureFormat = 'rgba16float';
  const configure = (w: number, h: number): void => {
    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);
    context.configure({
      device,
      format: swapFormat,
      alphaMode: 'opaque',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
  };
  configure(
    Math.max(2, canvas.clientWidth || window.innerWidth || 1280),
    Math.max(2, canvas.clientHeight || window.innerHeight || 720),
  );

  const shadowMap = device.createTexture({
    size: { width: SHADOW_SIZE, height: SHADOW_SIZE, depthOrArrayLayers: CASCADE_COUNT },
    format: 'depth32float',
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST,
  });
  const shadowLayers = [0, 1].map((layer) =>
    shadowMap.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1 }),
  );
  const staticShadowMap = device.createTexture({
    size: { width: SHADOW_SIZE, height: SHADOW_SIZE, depthOrArrayLayers: CASCADE_COUNT },
    format: 'depth32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  const staticShadowLayers = [0, 1].map((layer) =>
    staticShadowMap.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1 }),
  );
  const textures = createTextureStore(device);
  const sky = createSky(device, hdrFormat, 'depth24plus');
  let envTexture: GPUTexture | null = null;
  const sceneDraw = createSceneDraw(device, {
    hdrFormat,
    textures,
    shadowView: shadowMap.createView({ dimension: '2d-array', arrayLayerCount: CASCADE_COUNT }),
  });

  const gpuTimer = createGpuTimer(device);
  // 测各 pass 的 GPU 开销用（?skip=shadow,reflection,…，见 docs/performance-roadmap.md）：跳过的 pass 不执行，画面会不对
  const skipPasses = new Set(
    typeof location !== 'undefined'
      ? (new URLSearchParams(location.search).get('skip') ?? '').split(',').filter(Boolean)
      : [],
  );
  const post = createPost(device, swapFormat, gpuTimer, skipPasses);
  const shadowArrayView = shadowMap.createView({
    dimension: '2d-array',
    arrayLayerCount: CASCADE_COUNT,
  });

  const makeDepth = (w: number, h: number): GPUTexture =>
    device.createTexture({
      size: { width: w, height: h },
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  const makeColor = (w: number, h: number): GPUTexture =>
    device.createTexture({
      size: { width: w, height: h },
      format: hdrFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  // 主画面 4× MSAA（旧版 high 档 msaa: 4）：世界与视图模型画进多重采样目标，颜色在视图模型 pass 末尾解析，
  // 深度用一个全屏 pass 取第 0 个样本写回单采样深度图（后处理按它算 AO / 体积光 / 运动模糊）
  // 质量档 msaa ≥ 4 时开（WebGPU 只有 1 / 4 两档；medium 的 2 走 FXAA）
  let SAMPLES = 4;
  const makeMsaa = (w: number, h: number, format: GPUTextureFormat, sampled: boolean): GPUTexture =>
    device.createTexture({
      size: { width: w, height: h },
      format,
      sampleCount: SAMPLES,
      usage: sampled
        ? GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        : GPUTextureUsage.RENDER_ATTACHMENT,
    });
  const depthResolveModule = device.createShaderModule({
    label: 'depth-resolve',
    code: DEPTH_RESOLVE_SHADER,
  });
  const depthResolvePipeline = device.createRenderPipeline({
    label: 'depth-resolve',
    layout: 'auto',
    vertex: { module: depthResolveModule, entryPoint: 'vs' },
    fragment: { module: depthResolveModule, entryPoint: 'fs', targets: [] },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'always' },
  });
  const resolveDepth = (
    enc: GPUCommandEncoder,
    group: GPUBindGroup,
    target: GPUTextureView,
  ): void => {
    const pass = enc.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view: target,
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
      ...gpuTimer.pass('depthResolve'),
    });
    pass.setPipeline(depthResolvePipeline);
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
  };
  // 内部渲染尺寸：画布像素 × 动态分辨率，再限制总像素（旧版 high 档 230 万像素，render/index.ts resize）；
  // 场景与后处理按它画，最后一个 pass（FXAA）放大到画布
  const PIXEL_BUDGET = 2.3e6;
  const dyn = {
    scale: 1,
    acc: 0,
    gpu: [] as number[],
    n: 0,
    settle: 3.5,
    upWait: 4,
    upDelay: 4,
    floorHits: 0,
  };
  const refresh = createRefreshEstimate();
  // 分辨率到底仍慢时由上层降质量档（返回 true 表示降了）
  let onFloor: ((avgMs: number) => boolean) | null = null;
  const internalSize = (): [number, number] => {
    let s = dyn.scale;
    const pixels = canvas.width * canvas.height * s * s;
    if (pixels > PIXEL_BUDGET) s *= Math.sqrt(PIXEL_BUDGET / pixels);
    return [
      Math.max(16, Math.round(canvas.width * s)),
      Math.max(16, Math.round(canvas.height * s)),
    ];
  };
  let renderSize = internalSize();
  post.resize(renderSize[0], renderSize[1]);
  let depthTex = makeDepth(renderSize[0], renderSize[1]);
  let viewmodelDepth = makeDepth(renderSize[0], renderSize[1]);
  let colorTarget = makeColor(renderSize[0], renderSize[1]);
  const makeMsaaSet = (
    w: number,
    h: number,
  ): { color: GPUTexture; depth: GPUTexture; vmDepth: GPUTexture } | null =>
    SAMPLES > 1
      ? {
          color: makeMsaa(w, h, hdrFormat, false),
          depth: makeMsaa(w, h, 'depth24plus', true),
          vmDepth: makeMsaa(w, h, 'depth24plus', true),
        }
      : null;
  let msaa = makeMsaaSet(renderSize[0], renderSize[1]);
  let targetsDirty = false;
  // 后处理按视图身份缓存 bind group：视图随贴图一起建，不每帧新建
  const makeViews = () => {
    const base = {
      color: colorTarget.createView(),
      depth: depthTex.createView(),
      viewmodelDepth: viewmodelDepth.createView(),
    };
    if (!msaa) return { ...base, ms: null };
    const msaaDepth = msaa.depth.createView();
    const msaaVmDepth = msaa.vmDepth.createView();
    const group = (v: GPUTextureView): GPUBindGroup =>
      device.createBindGroup({
        layout: depthResolvePipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: v }],
      });
    return {
      ...base,
      ms: {
        color: msaa.color.createView(),
        depth: msaaDepth,
        vmDepth: msaaVmDepth,
        resolveWorld: group(msaaDepth),
        resolveVm: group(msaaVmDepth),
      },
    };
  };
  let views = makeViews();

  let lighting: GpuLighting = {
    sunDir: [0.916, 0.225, 0.331],
    sunColor: [1, 0.72, 0.42],
    sunIntensity: 9,
    zenith: [0.055, 0.085, 0.13],
    horizon: [0.95, 0.55, 0.28],
    horizonAway: [0.16, 0.22, 0.3],
    fog: [0.42, 0.47, 0.52],
    flashDir: [-0.5, 0.5, -0.7],
    envIntensity: 2.4,
    viewFill: 1.35,
  };
  let interiorBox: GpuBox | null = null;
  let interiorBoxes: readonly GpuBox[] = [];
  let qualityOpts: Required<GpuQualityOptions> = {
    volSteps: 24,
    motionBlur: true,
    bloom: true,
    planarOn: true,
  };
  const shadowNeedsCopy: [boolean, boolean] = [true, true];
  const shadowHadDynamic: [boolean, boolean] = [false, false];
  let interiorTexture: GPUTexture | null = null;
  const envViews = (): void => {
    sceneDraw.setEnvironment(
      envTexture ? envTexture.createView({ dimension: 'cube' }) : null,
      interiorTexture ? interiorTexture.createView({ dimension: 'cube' }) : null,
    );
  };
  const applySky = (): void => {
    sky.setParams({
      sunDir: lighting.sunDir,
      sunColor: lighting.sunColor,
      zenith: lighting.zenith,
      horizon: lighting.horizon,
      horizonAway: lighting.horizonAway,
      flashDir: lighting.flashDir,
      ...(lighting.skyWeather ? { weather: lighting.skyWeather } : {}),
      ...(lighting.skyTint ? { tint: lighting.skyTint } : {}),
    });
    envTexture?.destroy();
    envTexture = sky.captureEnvironment();
    envViews();
  };
  const postState: GpuPostState = {
    damage: 0,
    lowHealth: 0,
    ads: 0,
    flash: 0,
    fade: 0,
    saturation: 1,
    exposure: 1.05,
  };

  const lightView = mat4Identity();
  const lightProj = mat4Identity();
  const lvp0 = mat4Identity();
  const lvp1 = mat4Identity();
  const fitCascade = (out: Mat4, center: readonly [number, number, number], half: number): void => {
    const [sx, sy, sz] = lighting.sunDir;
    const eye = vec3(
      center[0] + sx * SHADOW_DISTANCE,
      center[1] + sy * SHADOW_DISTANCE,
      center[2] + sz * SHADOW_DISTANCE,
    );
    mat4LookAt(lightView, eye, vec3(center[0], center[1], center[2]), vec3(0, 1, 0));
    mat4Ortho(lightProj, -half, half, -half, half, 1, SHADOW_DISTANCE * 2);
    mat4Multiply(out, lightProj, lightView);
    // 按阴影图纹素对齐：世界原点落在整纹素上，相机移动时阴影边缘不闪（太阳方向固定，旋转不变）
    const texels = SHADOW_SIZE / 2;
    out[12] = Math.round((out[12] as number) * texels) / texels;
    out[13] = Math.round((out[13] as number) * texels) / texels;
  };
  // 远级（±60 m）隔帧重画：它的矩阵只在重画那帧更新，和图里的内容始终对得上；拍探针会覆盖阴影图，之后强制重画
  let shadowTick = 0;
  let farDirty = true;

  const viewProj = { world: new Float32Array(16), viewmodel: new Float32Array(16) };
  let time = 0;
  let thunder = 0;

  const resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round((canvas.clientWidth || window.innerWidth) * dpr));
    const h = Math.max(2, Math.round((canvas.clientHeight || window.innerHeight) * dpr));
    if (w !== canvas.width || h !== canvas.height) configure(w, h);
    const [rw, rh] = internalSize();
    if (rw === renderSize[0] && rh === renderSize[1] && !targetsDirty) return;
    targetsDirty = false;
    renderSize = [rw, rh];
    depthTex.destroy();
    viewmodelDepth.destroy();
    colorTarget.destroy();
    Object.values(msaa ?? {}).forEach((t) => t.destroy());
    depthTex = makeDepth(rw, rh);
    viewmodelDepth = makeDepth(rw, rh);
    colorTarget = makeColor(rw, rh);
    msaa = makeMsaaSet(rw, rh);
    views = makeViews();
    post.resize(rw, rh);
  };
  /**
   * 动态分辨率：约每 45 帧取一次平均，判断见 dyn-res.ts（有 GPU 计时时按显示器刷新间隔的预算，没有时用旧版
   * updateDynRes 按帧间隔的阈值）。降了以后升的等待翻倍（最多 60 s）；改动后先稳 1 s 再测。最低 0.6。
   */
  const updateDynamicResolution = (dtSeconds: number): void => {
    const ms = dtSeconds * 1000;
    if (!(ms > 0) || ms > 1500) return;
    // 刷新率只从 GPU 不是瓶颈的帧里估（dyn-res.ts createRefreshEstimate）
    const gpuNow = gpuTimer.latestMs();
    if (gpuNow === null || gpuNow < ms * 0.85) refresh.sample(ms);
    if (noDynRes) return;
    dyn.settle -= dtSeconds;
    dyn.upWait -= dtSeconds;
    if (dyn.settle > 0) {
      dyn.acc = 0;
      dyn.gpu.length = 0;
      dyn.n = 0;
      return;
    }
    dyn.acc += ms;
    if (gpuNow !== null) dyn.gpu.push(gpuNow);
    dyn.n += 1;
    if (dyn.n < 45 && dyn.acc < 900) return;
    const avg = dyn.acc / dyn.n;
    const gpuMid = dyn.gpu.length
      ? percentile(
          dyn.gpu.sort((a, b) => a - b),
          0.5,
        )
      : NaN;
    dyn.acc = 0;
    dyn.gpu.length = 0;
    dyn.n = 0;
    const budgetMs = Number.isFinite(gpuMid) ? refresh.ms() : undefined;
    const step = dynResStep({ scale: dyn.scale, frameMs: avg, gpuMs: gpuMid, budgetMs });
    let next = step.next;
    if (step.down) {
      dyn.upDelay = Math.min(60, dyn.upDelay * 2);
      dyn.upWait = dyn.upDelay;
    } else if (step.canUp && next < 1 && dyn.upWait <= 0) {
      next = Math.round(Math.min(1, next + 0.1) * 10) / 10;
      dyn.upWait = 2;
    } else if (step.canUp && next >= 1) {
      dyn.upDelay = 4;
    }
    // 旧版：最低分辨率下连续两次平均帧间隔 > 26 ms，降一档质量，分辨率回 0.8 再看（按玩家看到的帧间隔，不按 GPU）
    if (dyn.scale <= 0.6 && avg > 26) {
      dyn.floorHits += 1;
      if (dyn.floorHits >= 2 && onFloor?.(avg)) {
        dyn.floorHits = 0;
        dyn.scale = 0.8;
        dyn.settle = 2;
        dyn.upDelay = 4;
        resize();
        return;
      }
    } else {
      dyn.floorHits = 0;
    }
    if (next !== dyn.scale) {
      dyn.scale = next;
      dyn.settle = 1;
      resize();
    }
  };
  // 截图 / 对比时关掉（?dynres=0，同旧版）
  const noDynRes = typeof location !== 'undefined' && /[?&]dynres=0\b/.test(location.search);

  const PROBE_SIZE = 128;
  const PROBE_NEAR = 0.15;
  const PROBE_FAR = 300;
  const captureInterior = (list: RenderList | null): void => {
    interiorTexture?.destroy();
    interiorTexture = null;
    // 先解绑旧探针：拍摄时的 bind group 不能引用已销毁的贴图
    envViews();
    const box = interiorBox;
    if (!box || !list) return;
    // 旧版：盒中心，离地 min(2.4, 高 × 0.4)
    const eye: [number, number, number] = [
      (box.min[0] + box.max[0]) / 2,
      box.min[1] + Math.min(2.4, (box.max[1] - box.min[1]) * 0.4),
      (box.min[2] + box.max[2]) / 2,
    ];
    const collected = list;
    const n = PROBE_NEAR;
    const f = PROBE_FAR;
    const proj = new Float32Array([
      1,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      f / (n - f),
      -1,
      0,
      0,
      (n * f) / (n - f),
      0,
    ]);
    fitCascade(lvp0, eye, CASCADE_NEAR_HALF);
    fitCascade(lvp1, eye, CASCADE_FAR_HALF);
    farDirty = true;
    const setup: LightingSetup = {
      sunDir: lighting.sunDir,
      sunColor: lighting.sunColor,
      sunIntensity: lighting.sunIntensity,
      envIntensity: lighting.envIntensity,
      viewmodelEnvIntensity: lighting.envIntensity,
      viewmodelInterior: false,
      capturingInterior: true,
      lvp0,
      lvp1,
      cascadeSplit: CASCADE_SPLIT,
      shadowExtent: [CASCADE_NEAR_HALF * 2, CASCADE_FAR_HALF * 2, SHADOW_DISTANCE * 2 - 1],
      time,
    };
    const raw = device.createTexture({
      size: [PROBE_SIZE, PROBE_SIZE, 6],
      format: hdrFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const depth = makeDepth(PROBE_SIZE, PROBE_SIZE);
    sceneDraw.setMirrored(true);
    try {
      CUBE_FACES.forEach(([r, u, fw], face) => {
        const dot = (a: number[], b: readonly number[]): number =>
          a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
        const view = new Float32Array([
          r[0]!,
          u[0]!,
          -fw[0]!,
          0,
          r[1]!,
          u[1]!,
          -fw[1]!,
          0,
          r[2]!,
          u[2]!,
          -fw[2]!,
          0,
          -dot(r, eye),
          -dot(u, eye),
          dot(fw, eye),
          1,
        ]);
        const vs = { view, proj, camPos: eye, height: PROBE_SIZE };
        sceneDraw.prepare(collected, vs, vs, setup);
        const enc = device.createCommandEncoder();
        if (face === 0) {
          for (const cascade of [0, 1] as const) {
            const sp = enc.beginRenderPass({
              colorAttachments: [],
              depthStencilAttachment: {
                view: shadowLayers[cascade]!,
                depthClearValue: 1,
                depthLoadOp: 'clear',
                depthStoreOp: 'store',
              },
            });
            sceneDraw.encodeShadow(sp, cascade);
            sp.end();
          }
          sceneDraw.invalidateShadowCache();
        }
        const pass = enc.beginRenderPass({
          colorAttachments: [
            {
              view: raw.createView({ dimension: '2d', baseArrayLayer: face, arrayLayerCount: 1 }),
              clearValue: { r: 0, g: 0, b: 0, a: 1 },
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
          depthStencilAttachment: {
            view: depth.createView(),
            depthClearValue: 1,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
        });
        sky.encodeEnvFace(pass, face);
        sceneDraw.encodeWorld(pass);
        pass.end();
        device.queue.submit([enc.finish()]);
      });
    } finally {
      sceneDraw.setMirrored(false);
    }
    interiorTexture = sky.prefilter(raw);
    void device.queue.onSubmittedWorkDone().then(() => {
      raw.destroy();
      depth.destroy();
    });
    envViews();
  };
  let lastSetup: LightingSetup | null = null;
  type WorldTarget = {
    color: GPUTexture;
    colorMip0: GPUTextureView;
    depth: GPUTexture;
    depthView: GPUTextureView;
  };
  type PendingReflection = {
    view: ViewSetup;
    world: Float32Array;
    projGL: Float32Array;
    objects: ReadonlySet<ResourceId>;
  };
  const worldTargets: (WorldTarget | null)[] = Array.from({ length: MAX_REFLECTIONS }, () => null);
  const pendingReflections: (PendingReflection | null)[] = Array.from(
    { length: MAX_REFLECTIONS },
    () => null,
  );
  const worldTargetOf = (slot: number, w: number, h: number): WorldTarget => {
    const old = worldTargets[slot];
    if (old && old.color.width === w && old.color.height === h) return old;
    old?.color.destroy();
    old?.depth.destroy();
    const color = device.createTexture({
      label: `render-world-${slot}`,
      size: [w, h],
      format: hdrFormat,
      mipLevelCount: Math.floor(Math.log2(Math.max(w, h))) + 1,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const depth = makeDepth(w, h);
    const made: WorldTarget = {
      color,
      colorMip0: color.createView({ baseMipLevel: 0, mipLevelCount: 1 }),
      depth,
      depthView: depth.createView(),
    };
    worldTargets[slot] = made;
    return made;
  };
  const renderWorld = (
    cam: CameraData,
    objects: ReadonlySet<ResourceId>,
    width: number,
    height: number,
    slot = 0,
  ): GPUTexture | null => {
    if (!lastSetup || slot < 0 || slot >= MAX_REFLECTIONS) return null;
    const target = worldTargetOf(
      slot,
      Math.max(1, Math.round(width)),
      Math.max(1, Math.round(height)),
    );
    // 预处理在 frame() 之前跑，调用方已提取出此刻可见的物体（预处理已藏起反射面自身）。
    // 真正的绘制推迟到 frame() 里主画面 prepare 之后，复用同一批物体数据，不再整套 prepare 一遍
    pendingReflections[slot] = {
      view: {
        view: Float32Array.from(cam.view),
        proj: toWebGpuProjection(cam.projection),
        camPos: positionOf(cam),
        height: target.color.height,
      },
      world: Float32Array.from(cam.world),
      projGL: Float32Array.from(cam.projection),
      objects,
    };
    return target.color;
  };
  const cameraInside = (p: readonly [number, number, number]): boolean => {
    if (!interiorTexture) return false;
    const boxes = interiorBoxes.length ? interiorBoxes : interiorBox ? [interiorBox] : [];
    for (let i = 0; i < boxes.length; i += 1) {
      const b = boxes[i]!;
      if (
        p[0] > b.min[0] &&
        p[0] < b.max[0] &&
        p[2] > b.min[2] &&
        p[2] < b.max[2] &&
        p[1] < b.max[1]
      ) {
        return true;
      }
    }
    return false;
  };

  let lastFrameAt = 0;
  // 渲染器每帧 CPU 耗时（毫秒，指数平滑）：提取场景、准备每帧数据、编码与提交
  const cpu = { prepare: 0, encode: 0, acquire: 0, submit: 0 };
  // 取画布贴图会在 GPU 跟不上时等待（交换链背压），单独计时：它大说明瓶颈在 GPU
  let acquireMs = 0;
  const canvasView = (): GPUTextureView => {
    const t = performance.now();
    const view = context.getCurrentTexture().createView();
    acquireMs = performance.now() - t;
    cpu.acquire = smooth(cpu.acquire, acquireMs);
    return view;
  };
  const smooth = (prev: number, v: number): number => (prev ? prev * 0.9 + v * 0.1 : v);
  let writes = 0;
  const queueWrite = device.queue.writeBuffer.bind(device.queue);
  // 只为统计每帧 writeBuffer 次数（性能路线阶段 0），行为不变
  device.queue.writeBuffer = ((...args: Parameters<GPUQueue['writeBuffer']>) => {
    writes += 1;
    return queueWrite(...args);
  }) as GPUQueue['writeBuffer'];
  let frameWrites = 0;
  let encodeStart = 0;
  const positionOf = (cam: CameraData): [number, number, number] => [
    cam.world[12] as number,
    cam.world[13] as number,
    cam.world[14] as number,
  ];
  const frame = (dt: number, input: FrameInput): void => {
    if (lost) return;
    time += dt;
    const now = performance.now();
    if (lastFrameAt) updateDynamicResolution((now - lastFrameAt) / 1000);
    lastFrameAt = now;
    resize();
    const { list: collected, main: mainCamera, viewmodel: viewCamera } = input;
    const t1 = performance.now();
    writes = 0;
    const camPos = positionOf(mainCamera);
    const view = Float32Array.from(mainCamera.view);
    toWebGpuProjection(mainCamera.projection, viewProj.world);
    toWebGpuProjection(viewCamera.projection, viewProj.viewmodel);
    fitCascade(lvp0, camPos, CASCADE_NEAR_HALF);
    shadowTick += 1;
    const drawFar = farDirty || shadowTick % 2 === 0;
    if (drawFar) {
      fitCascade(lvp1, camPos, CASCADE_FAR_HALF);
      farDirty = false;
    }
    const setup: LightingSetup = {
      sunDir: lighting.sunDir,
      sunColor: lighting.sunColor,
      sunIntensity: lighting.sunIntensity,
      envIntensity: lighting.envIntensity,
      // 旧版：室内时视图模型换室内探针，强度 × envIntensityIndoors / envIntensityOutdoors，再 × viewFill
      viewmodelEnvIntensity:
        (cameraInside(camPos) ? ENV_INTENSITY_INDOORS : lighting.envIntensity) * lighting.viewFill,
      viewmodelInterior: cameraInside(camPos),
      lvp0,
      lvp1,
      cascadeSplit: CASCADE_SPLIT,
      shadowExtent: [CASCADE_NEAR_HALF * 2, CASCADE_FAR_HALF * 2, SHADOW_DISTANCE * 2 - 1],
      time,
    };
    lastSetup = setup;
    sceneDraw.prepare(
      collected,
      { view, proj: viewProj.world, camPos, height: renderSize[1] },
      { view, proj: viewProj.viewmodel, camPos, height: renderSize[1] },
      setup,
      pendingReflections.map((r) => r?.view ?? null),
    );
    encodeStart = performance.now();
    cpu.prepare = smooth(cpu.prepare, encodeStart - t1);

    const enc = device.createCommandEncoder();
    gpuTimer.begin();
    for (const cascade of [0, 1] as const) {
      if ((cascade === 1 && !drawFar) || skipPasses.has('shadow')) continue;
      const lvp = cascade === 0 ? lvp0 : lvp1;
      let staticRebaked = false;
      if (!sceneDraw.shadowStaticMatches(cascade, lvp)) {
        const staticPass = enc.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: {
            view: staticShadowLayers[cascade]!,
            depthClearValue: 1,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
          ...gpuTimer.pass('shadow'),
        });
        sceneDraw.encodeShadow(staticPass, cascade, 'static');
        staticPass.end();
        sceneDraw.markShadowStaticBaked(cascade, lvp);
        staticRebaked = true;
      }
      const hasDyn = sceneDraw.hasDynamicShadow(cascade);
      // 静态未变、且本帧与上一帧都没有动态投影体时，shadowMap 与 staticShadowMap 已完全一致，跳过 16 MB 贴图拷贝
      if (staticRebaked || hasDyn || shadowHadDynamic[cascade] || shadowNeedsCopy[cascade]) {
        enc.copyTextureToTexture(
          { texture: staticShadowMap, origin: { x: 0, y: 0, z: cascade } },
          { texture: shadowMap, origin: { x: 0, y: 0, z: cascade } },
          { width: SHADOW_SIZE, height: SHADOW_SIZE, depthOrArrayLayers: 1 },
        );
        shadowNeedsCopy[cascade] = false;
      }
      if (hasDyn) {
        const dynPass = enc.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: {
            view: shadowLayers[cascade]!,
            depthLoadOp: 'load',
            depthStoreOp: 'store',
          },
          ...gpuTimer.pass('shadow'),
        });
        sceneDraw.encodeShadow(dynPass, cascade, 'dynamic');
        dynPass.end();
      }
      shadowHadDynamic[cascade] = hasDyn;
    }
    sky.setTime(time);
    for (let slot = 0; slot < MAX_REFLECTIONS; slot += 1) {
      const refl = pendingReflections[slot];
      const target = worldTargets[slot];
      pendingReflections[slot] = null;
      if (!refl || !target || skipPasses.has('reflection')) continue;
      // 平面反射：每个槽位使用独立天空 uniform 槽（slot + 1）并在同一命令编码器里补齐 mip，整帧只提交一次
      const skySlot: 1 | 2 = slot === 0 ? 1 : 2;
      sky.update(refl.world, refl.projGL, skySlot);
      const rp = enc.beginRenderPass({
        colorAttachments: [
          {
            view: target.colorMip0,
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: target.depthView,
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
        ...gpuTimer.pass('reflection'),
      });
      sceneDraw.setSampleCount(1);
      sceneDraw.encodeWorld(rp, refl.objects, slot, () => sky.encode(rp, skySlot, 1));
      rp.end();
      textures.generateMips(target.color, enc);
    }
    sky.update(mainCamera.world, mainCamera.projection, 0);
    const ms = views.ms;
    // 没有 viewmodel 绘制（标题页 / 过场 / 结算等）时直接由 world pass 完成 MSAA resolve，
    // 避免空的 viewmodel pass 在 Apple Metal 下不触发 resolveTarget 导致整帧底色发黑（只剩深度雾）。
    const hasViewmodel = !skipPasses.has('viewmodel') && collected.draws.some((d) => d.viewmodel);
    const world = enc.beginRenderPass({
      colorAttachments: [
        {
          view: ms ? ms.color : views.color,
          ...(ms && !hasViewmodel ? { resolveTarget: views.color } : {}),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: ms && !hasViewmodel ? 'discard' : 'store',
        },
      ],
      depthStencilAttachment: {
        view: ms ? ms.depth : views.depth,
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
      ...gpuTimer.pass('world'),
    });
    sceneDraw.setSampleCount(SAMPLES);
    const drawSky = !skipPasses.has('sky');
    if (!skipPasses.has('world')) {
      // 天空在不透明几何之后、半透明之前画（depthCompare: less-equal），走 Early-Z 省掉被遮挡像素的云层采样
      sceneDraw.encodeWorld(
        world,
        undefined,
        0,
        drawSky ? () => sky.encode(world, 0, SAMPLES) : undefined,
      );
    } else if (drawSky) {
      sky.encode(world, 0, SAMPLES);
    }
    world.end();
    if (hasViewmodel) {
      const vm = enc.beginRenderPass({
        colorAttachments: [
          ms
            ? { view: ms.color, resolveTarget: views.color, loadOp: 'load', storeOp: 'discard' }
            : { view: views.color, loadOp: 'load', storeOp: 'store' },
        ],
        depthStencilAttachment: {
          view: ms ? ms.vmDepth : views.viewmodelDepth,
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
        ...gpuTimer.pass('viewmodel'),
      });
      sceneDraw.encodeViewmodel(vm);
      vm.end();
    } else {
      // 无 viewmodel 时仍将单采样 viewmodelDepth 清为 1，避免切回标题/结算页残留上一帧枪模深度。
      const vmClear = enc.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: {
          view: views.viewmodelDepth,
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      });
      vmClear.end();
    }
    if (ms) {
      resolveDepth(enc, ms.resolveWorld, views.depth);
      if (hasViewmodel) resolveDepth(enc, ms.resolveVm, views.viewmodelDepth);
    }
    sceneDraw.setSampleCount(1);

    post.encode(enc, {
      color: views.color,
      depth: views.depth,
      viewmodelDepth: views.viewmodelDepth,
      shadow: shadowArrayView,
      shadowMatrix: lvp1,
      camera: {
        near: mainCamera.near,
        far: mainCamera.far,
        projection: mainCamera.projection,
        world: mainCamera.world,
        view: mainCamera.view,
      },
      sunDir: lighting.sunDir,
      sunColor: lighting.sunColor,
      sunIntensity: lighting.sunIntensity,
      horizon: lighting.horizon,
      horizonAway: lighting.horizonAway,
      fog: lighting.fog,
      interiorBox,
      interiorBoxes,
      volSteps: qualityOpts.volSteps,
      motionBlur: qualityOpts.motionBlur,
      bloom: qualityOpts.bloom,
      planarOn: qualityOpts.planarOn,
      state: postState,
      time,
      dt,
      thunder,
      target: canvasView(),
    });
    gpuTimer.end(enc);
    const submitStart = performance.now();
    device.queue.submit([enc.finish()]);
    gpuTimer.afterSubmit();
    const end = performance.now();
    cpu.submit = smooth(cpu.submit, end - submitStart);
    cpu.encode = smooth(cpu.encode, submitStart - encodeStart - acquireMs);
    frameWrites = writes;
  };

  const status: GpuRestoreStatus = {
    backend: 'webgpu',
    adapterInfo,
    threeRuntime: false,
    webglRuntime: false,
    pendingModules: PENDING_RESTORE,
  };

  const baker = createBaker(device, textures);

  return {
    kind: 'webgpu',
    device,
    canvas,
    status,
    setLighting: (next) => {
      lighting = next;
      applySky();
    },
    setSkyNoise: (rgba, size) => {
      sky.setNoise(rgba, size);
      post.setNoise(rgba, size);
      applySky();
    },
    renderWorld,
    updateResources: (updates) => sceneDraw.applyUpdates(updates),
    setInteriorBox: (box, list) => {
      interiorBox = box;
      interiorBoxes = box ? [box] : [];
      shadowNeedsCopy[0] = true;
      shadowNeedsCopy[1] = true;
      captureInterior(list);
    },
    setInteriorBoxes: (boxes, list) => {
      interiorBoxes = boxes;
      interiorBox = boxes[0] ?? null;
      shadowNeedsCopy[0] = true;
      shadowNeedsCopy[1] = true;
      captureInterior(list);
    },
    setQualityOptions: (opts) => {
      qualityOpts = {
        volSteps: opts.volSteps ?? qualityOpts.volSteps,
        motionBlur: opts.motionBlur ?? qualityOpts.motionBlur,
        bloom: opts.bloom ?? qualityOpts.bloom,
        planarOn: opts.planarOn ?? qualityOpts.planarOn,
      };
    },
    setSkyFlash: (intensity, dir) => {
      thunder = intensity;
      sky.setFlash(intensity, dir);
    },
    textures,
    baker,
    postState,
    resize,
    renderSize: () => renderSize,
    onQualityFloor: (handler) => {
      onFloor = handler;
    },
    onDeviceLost: (handler) => {
      onLost = handler;
    },
    setSkip: (names) => {
      skipPasses.clear();
      names.forEach((n) => skipPasses.add(n));
    },
    setMsaa: (n) => {
      const next = n >= 4 ? 4 : 1;
      if (next === SAMPLES) return;
      SAMPLES = next;
      targetsDirty = true;
      resize();
    },
    frame,
    stats: () => {
      const s = sceneDraw.stats();
      return {
        backend: 'webgpu',
        // Top-level so `render.stats()` spreads it and boot's bench panel can
        // read `stats().adapterInfo` without digging into `status` / `restore`.
        adapterInfo,
        calls: s.draws,
        allDraws: s.allDraws,
        commands: s.commands,
        pipelineChanges: s.pipelineChanges,
        bundleHit: s.bundleHit,
        bundleDraws: s.bundleDraws,
        shadowCacheHits: s.shadowCacheHits,
        writeBuffers: frameWrites,
        cpuMs: {
          prepare: +cpu.prepare.toFixed(2),
          encode: +cpu.encode.toFixed(2),
          acquire: +cpu.acquire.toFixed(2),
          submit: +cpu.submit.toFixed(2),
        },
        tris: s.tris,
        meshes: s.items,
        pointLights: s.lights,
        geometryMB: +(s.geometryBytes / 1048576).toFixed(1),
        skipped: s.skipped,
        custom: s.custom,
        renderScale: +(renderSize[0] / canvas.width).toFixed(2),
        gpuMs: gpuTimer.stats(),
        frameBudgetMs: refresh.ms() ?? null,
        ...(shaderCheck ? { shaderCheck } : {}),
        renderSize,
        cascades: CASCADE_COUNT,
        environment: envTexture ? 'sky' : 'none',
        interiorProbe: interiorTexture !== null,
      };
    },
    dispose: (): void => {
      disposed = true;
      device.queue.writeBuffer = queueWrite;
      setAnimationLoop(null);
      sceneDraw.dispose();
      baker.dispose();
      sky.dispose();
      post.dispose();
      gpuTimer.dispose();
      envTexture?.destroy();
      interiorTexture?.destroy();
      worldTargets.forEach((t) => {
        t?.color.destroy();
        t?.depth.destroy();
      });
      depthTex.destroy();
      viewmodelDepth.destroy();
      colorTarget.destroy();
      Object.values(msaa ?? {}).forEach((t) => t.destroy());
      shadowMap.destroy();
      staticShadowMap.destroy();
      device.destroy();
    },
    renderer: {
      domElement: canvas,
      getDrawingBufferSize: <T extends { set: (w: number, h: number) => T }>(out: T) =>
        out.set(canvas.width, canvas.height),
      setAnimationLoop,
    },
  };
};

export { isWebGpuAvailable, WebGpuUnavailableError };
