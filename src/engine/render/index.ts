/**
 * Cordon render entry — **WebGPU only**.
 *
 * No WebGL / Three.js runtime. The scene graph built by the game modules is drawn by `gpu/`.
 */

import type { GameContext } from '../context';
import {
  createGpuRenderer,
  isWebGpuAvailable,
  WebGpuUnavailableError,
  type GpuRenderer,
} from '../gpu';
import { probeGraphicsBackend } from './backend';
import { log } from '../core/log';
import { MAX_REFLECTIONS } from '../gpu/scene-draw';
import {
  makeBlueNoiseTexture,
  playerDims,
  qualityPresets,
  skyPalette,
  sunConfig,
} from '../core/prelude';
import { GameEvents } from '../core/events';
import { collectVisibleOwners, extractScene } from './extract';
import { createResourceTable } from './resources';
import { createLightPool } from './light-pool';
import type { CameraData, ResourceId } from '../gpu/render-list';
import { resolveLevelDef } from '../world/levels';
import { runVariations } from '../core/run-variations';
import type { LevelLightingDef, Vec3Tuple } from '../world/levels/types';
import {
  Color,
  PerspectiveCamera,
  PointLight,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
} from '../three/binds';

/** 旧 WebGL 版的相机参数（959ba11^ legacy-webgl-render.ts:188-193）。 */
const MAIN_NEAR = 0.08;
const MAIN_FAR = 900;
const VIEW_NEAR = 0.01;
const VIEW_FAR = 10;
/** 旧版天空 IBL 强度（render/post.ts envIntensityOutdoors）与视图模型补光（api.viewFill 默认）。 */
const ENV_INTENSITY_OUTDOORS = 2.4;
const VIEW_FILL = 1.35;
/** 完全阴天（overcast = 1）时太阳光、天光、地平线暖光各减掉多少，太阳光的颜色往中性灰拉多少；按截图调的。 */
const OVERCAST_SUN_CUT = 0.9;
const OVERCAST_ENV_CUT = 0.35;
const OVERCAST_GLOW_CUT = 0.65;
const OVERCAST_SUN_GREY = 0.7;
const OVERCAST_SUN_COLOR = new Color(0.82, 0.86, 0.9);

type RenderApi = {
  kind: 'webgpu';
  gpu: GpuRenderer;
  renderer: GpuRenderer['renderer'];
  scene: SceneRoot;
  camera: PerspectiveCamera;
  viewCamera: PerspectiveCamera;
  sun: { position: Vector3; target: { position: Vector3 }; castShadow: boolean };
  sunDir: Vector3;
  post: {
    damage: number;
    lowHealth: number;
    ads: number;
    flash: number;
    fade: number;
    saturation: number;
  };
  exposure: number;
  resolution: Vector2;
  interiorEnv: null;
  /** 短暂的点光源（light-pool.ts）：weapon、fx、enemies 用它打枪口火光和爆炸火光。 */
  lightPool: ReturnType<typeof createLightPool>;
  /** 程序化材质烘焙：返回登记到 GPU 的 shim 贴图（materials/index.ts 调用）。 */
  bakeSurface: (req: BakeSurfaceRequest) => { albedo: Texture; orm: Texture; normal: Texture };
  onLevelReady: () => void;
  /** 每帧主画面之前调用（旧版 addPrePass：平面反射在这里更新反射图）。 */
  addPrePass: (pass: PrePass) => void;
  /** 用 cam 把世界画进 target（旧版 renderWorld）；画好的 GPU 贴图登记为 target.texture。slot：渲染器的反射槽位（0 或 1）。 */
  renderWorld: (
    cam: PerspectiveCamera,
    target: { width: number; height: number; texture: Texture },
    slot?: number,
  ) => void;
  resize: () => void;
  frame: (dt: number) => void;
  stats: () => Record<string, unknown>;
  setQuality: (quality?: { msaa?: number; name?: string }) => void;
  dispose: () => void;
};

/** 游戏模块往这里 add 根节点；每帧提取成 RenderList 交给渲染器（render/extract.ts）。 */
type SceneRoot = {
  add: (...objs: unknown[]) => void;
  remove: (...objs: unknown[]) => void;
  children: unknown[];
  background: unknown;
  environment: unknown;
  environmentIntensity: number;
  traverse: (fn: (obj: unknown) => void) => void;
};

type PrePass = (
  renderer: GpuRenderer['renderer'],
  scene: SceneRoot,
  camera: PerspectiveCamera,
) => void;

/** 相机对象 → 渲染器要的数据（调用前先 updateMatrixWorld）。 */
const cameraData = (cam: PerspectiveCamera): CameraData => ({
  world: cam.matrixWorld.elements,
  view: cam.matrixWorldInverse.elements,
  projection: cam.projectionMatrix.elements,
  near: cam.near,
  far: cam.far,
});

export type BakeSurfaceRequest = {
  surface: string;
  p: readonly number[];
  seed: number;
  size: number;
  bump: number;
  tile: readonly [number, number];
};

/**
 * 把关卡的光照写进 sunConfig、skyPalette（原地改）：粒子、远景、视图模型这些直接读它们的模块随后才创建，
 * 一起拿到新值。一页只跑一个关卡（换地图会重新载入），不用改回去。
 */
const applyLevelLighting = (lighting: LevelLightingDef | undefined): void => {
  if (!lighting) {
    return;
  }
  const set = (color: typeof sunConfig.color, value: Vec3Tuple | undefined): void => {
    if (value) {
      color.setRGB(value[0], value[1], value[2]);
    }
  };
  if (lighting.sunDir) {
    sunConfig.dir.set(...lighting.sunDir).normalize();
  }
  set(sunConfig.color, lighting.sunColor);
  if (lighting.sunIntensity !== undefined) {
    sunConfig.intensity = lighting.sunIntensity;
  }
  set(skyPalette.zenith, lighting.zenith);
  set(skyPalette.horizon, lighting.horizon);
  set(skyPalette.horizonAway, lighting.horizonAway);
  set(skyPalette.fog, lighting.fog);
};

async function createRender(raw: GameContext): Promise<RenderApi> {
  const params = raw.params ?? {};
  const levelLighting = resolveLevelDef(params).lighting;
  applyLevelLighting(levelLighting);
  // 这一局的天气：阴天时太阳光被云挡掉大半，天光也暗一些（天空本身在 gpu/sky.ts 里变）
  const { cloudCover, overcast } = runVariations.mood;
  sunConfig.intensity *= 1 - OVERCAST_SUN_CUT * overcast;
  // 云下的光没有落日那种暖色：往中性灰拉
  sunConfig.color.lerp(OVERCAST_SUN_COLOR, OVERCAST_SUN_GREY * overcast);
  // 地平线的暖光也给体积雾的逆光用（gpu/wgsl/post/vol.wgsl）：阴天时一起压暗，雾里不再透出太阳
  skyPalette.horizon.multiplyScalar(1 - OVERCAST_GLOW_CUT * overcast);
  const canvas = document.getElementById('view');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new WebGpuUnavailableError('Missing #view canvas for WebGPU renderer');
  }
  if (!isWebGpuAvailable()) {
    throw new WebGpuUnavailableError(
      'WebGPU is required. Cordon has no WebGL2 / Three.js runtime graphics path.',
    );
  }

  const report = await probeGraphicsBackend({
    params: params as Record<string, string | undefined>,
  });
  log.info(
    `[render] backend=webgpu (only) adapter=${report.webgpu.adapter ? 'yes' : 'no'} migration=${report.migration}; open=${report.openBlockers}`,
  );

  const gpu = await createGpuRenderer(canvas);
  const children: unknown[] = [];
  const scene: SceneRoot = {
    children,
    background: null,
    environment: null,
    environmentIntensity: 1,
    add: (...objs) => {
      for (const o of objs) if (!children.includes(o)) children.push(o);
    },
    remove: (...objs) => {
      for (const o of objs) {
        const i = children.indexOf(o);
        if (i >= 0) children.splice(i, 1);
      }
    },
    traverse: (fn) => {
      const visit = (o: unknown): void => {
        fn(o);
        for (const c of (o as { children?: unknown[] }).children ?? []) visit(c);
      };
      children.forEach(visit);
    },
  };
  // 提取的 CPU 耗时（指数平滑，进 __stats().cpuMs.extract）
  let extractMs = 0;
  const aspect = canvas.width / Math.max(1, canvas.height);
  const camera = new PerspectiveCamera(playerDims.fov, aspect, MAIN_NEAR, MAIN_FAR);
  camera.rotation.order = 'YXZ';
  // 视图模型（手臂 / 枪）：自己的 fov 与近远平面，视图矩阵沿用主相机
  const viewCamera = new PerspectiveCamera(playerDims.viewFov, aspect, VIEW_NEAR, VIEW_FAR);
  const syncQualityToGpu = (
    q:
      | {
          msaa?: number;
          volSteps?: number;
          motionBlur?: boolean;
          bloom?: boolean;
          planar?: number;
        }
      | undefined,
  ): void => {
    gpu.setMsaa(q?.msaa ?? 4);
    gpu.setQualityOptions({
      volSteps: q?.volSteps ?? 24,
      motionBlur: q?.motionBlur ?? true,
      bloom: q?.bloom ?? true,
      planarOn: (q?.planar ?? 0) > 0,
    });
  };
  // 质量档的 MSAA 与后处理档位（high / ultra 4×，low 关）
  syncQualityToGpu(raw.quality);
  let qualityName = (raw.quality as { name?: string } | undefined)?.name;
  // 旧版自动降档：ultra → high → medium → low，并通知游戏（quality:auto）
  const dropTo: Record<string, keyof typeof qualityPresets> = {
    ultra: 'high',
    high: 'medium',
    medium: 'low',
  };
  gpu.onQualityFloor((avgMs: number): boolean => {
    const name = qualityName ? dropTo[qualityName] : undefined;
    const preset = name ? qualityPresets[name] : undefined;
    if (!name || !preset) return false;
    console.info(
      `[render] frame time ${avgMs.toFixed(0)} ms at minimum scale: dropping quality to ${String(name)}`,
    );
    api.setQuality({ ...preset });
    raw.events?.emit?.(GameEvents.QualityAuto, { name });
    return true;
  });
  const rgb = (c: { r: number; g: number; b: number }): [number, number, number] => [c.r, c.g, c.b];
  const noise = makeBlueNoiseTexture().image as { data: Uint8Array; width: number };
  gpu.setSkyNoise(noise.data, noise.width);
  const flashDir = new Vector3(-0.5, 0.5, -0.7).normalize();
  gpu.setLighting({
    sunDir: [sunConfig.dir.x, sunConfig.dir.y, sunConfig.dir.z],
    sunColor: rgb(sunConfig.color),
    sunIntensity: sunConfig.intensity,
    zenith: rgb(skyPalette.zenith),
    horizon: rgb(skyPalette.horizon),
    horizonAway: rgb(skyPalette.horizonAway),
    fog: rgb(skyPalette.fog),
    flashDir: [flashDir.x, flashDir.y, flashDir.z],
    envIntensity:
      (levelLighting?.envIntensity ?? ENV_INTENSITY_OUTDOORS) * (1 - OVERCAST_ENV_CUT * overcast),
    viewFill: levelLighting?.viewFill ?? VIEW_FILL,
    skyWeather: [cloudCover, overcast, levelLighting?.skyWarmth ?? 1],
    skyTint: levelLighting?.skyTint ?? [1, 1, 1],
  });
  // 枪口火光、爆炸火光用的 6 盏点光（迁移前就有，WebGPU 版漏了）。先于关卡加进场景，
  // 所以点光超过 16 盏时这几盏排在前面，不会被关卡的灯挤掉
  const poolLights: PointLight[] = [];
  for (let i = 0; i < 6; i += 1) {
    const light = new PointLight(0xffffff, 0, 12, 2);
    poolLights.push(light);
    scene.add(light);
  }
  const lightPool = createLightPool(poolLights);
  // 旧版雷电：天空云层里的片状闪光（render/index.ts thunder，345d959）
  const thunder = { t: 99, power: 0, value: 0 };
  raw.events?.on?.(GameEvents.Thunder, (payload: unknown): void => {
    const ev = payload as { intensity?: number } | undefined;
    thunder.t = 0;
    thunder.power = Math.min(1, ev?.intensity || 0.6);
    const angle = Math.PI * (0.55 + Math.random() * 0.9);
    const d = new Vector3(
      Math.cos(angle),
      0.35 + Math.random() * 0.3,
      Math.sin(angle) * (Math.random() < 0.5 ? -1 : 1),
    ).normalize();
    gpu.setSkyFlash(0, [d.x, d.y, d.z]);
  });
  const sun = {
    position: new Vector3(40, 60, 20),
    target: { position: new Vector3(0, 0, 0) },
    castShadow: false,
  };

  let lastCanvas: [number, number] = [0, 0];
  const prePasses: PrePass[] = [];
  let prePassFailed = false;
  const resources = createResourceTable();
  const registered = new WeakMap<object, GPUTexture>();
  const reflOwners = Array.from({ length: MAX_REFLECTIONS }, () => new Set<ResourceId>());
  const api: RenderApi = {
    kind: 'webgpu',
    lightPool,
    gpu,
    renderer: gpu.renderer,
    scene,
    camera,
    viewCamera,
    sun,
    sunDir: sunConfig.dir.clone(),
    post: gpu.postState,
    exposure: levelLighting?.exposure ?? gpu.postState.exposure,
    resolution: new Vector2(canvas.width, canvas.height),
    interiorEnv: null,
    bakeSurface: (req) => {
      const baked = gpu.baker.bake(req);
      const wrap = (gpuTex: GPUTexture, srgb: boolean): Texture => {
        const t = new Texture();
        t.wrapS = RepeatWrapping;
        t.wrapT = RepeatWrapping;
        t.anisotropy = 8;
        t.repeat.set(1 / req.tile[0], 1 / req.tile[1]);
        if (srgb) t.colorSpace = SRGBColorSpace;
        gpu.textures.register(resources.id(t), gpuTex);
        return t;
      };
      return {
        albedo: wrap(baked.albedo, true),
        orm: wrap(baked.orm, false),
        normal: wrap(baked.normal, false),
      };
    },
    onLevelReady: (): void => {
      const rawBoxes =
        (raw.level as { interiorBoxes?: { min: Vector3; max: Vector3 }[] } | undefined)
          ?.interiorBoxes ?? [];
      const boxes = rawBoxes.map((b) => ({
        min: [b.min.x, b.min.y, b.min.z] as readonly [number, number, number],
        max: [b.max.x, b.max.y, b.max.z] as readonly [number, number, number],
      }));
      try {
        const list = boxes.length > 0 ? extractScene(children, resources) : null;
        gpu.updateResources(resources.take());
        gpu.setInteriorBoxes(boxes, list);
      } catch (err: unknown) {
        log.error(
          `[render] interior probe failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      const pending = gpu.status.pendingModules;
      log.info(
        `[render] WebGPU scene graph${pending.length ? `; pending: ${pending.join('; ')}` : ''}`,
      );
    },
    resize: (): void => {
      gpu.resize();
      // 内部渲染尺寸（旧版同样把 resolution 设成 hdr 目标的尺寸；平面反射按它定大小）
      const [rw, rh] = gpu.renderSize();
      api.resolution.set(rw, rh);
      lastCanvas = [canvas.width, canvas.height];
      camera.aspect = canvas.width / Math.max(1, canvas.height);
      camera.updateProjectionMatrix();
      viewCamera.aspect = camera.aspect;
      viewCamera.updateProjectionMatrix();
    },
    addPrePass: (pass): void => {
      prePasses.push(pass);
    },
    renderWorld: (cam, target, slot = 0): void => {
      if (slot < 0 || slot >= MAX_REFLECTIONS) {
        log.warn(`[render] reflection slot ${slot} out of range (0–${MAX_REFLECTIONS - 1})`);
        return;
      }
      // 此刻可见、要进反射的物体（预处理已藏起反射面自身），轻量遍历不再做全量提取
      cam.updateMatrixWorld();
      const owners = collectVisibleOwners(children, resources, reflOwners[slot]!);
      const tex = gpu.renderWorld(cameraData(cam), owners, target.width, target.height, slot);
      if (tex && registered.get(target.texture) !== tex) {
        gpu.textures.register(resources.id(target.texture), tex);
        registered.set(target.texture, tex);
      }
    },
    frame: (dt: number): void => {
      // 窗口 / 全屏尺寸变化时相机宽高比跟上（hud 的 resize 监听不调用 api.resize）
      gpu.resize();
      const [rw, rh] = gpu.renderSize();
      if (
        canvas.width !== lastCanvas[0] ||
        canvas.height !== lastCanvas[1] ||
        rw !== api.resolution.x ||
        rh !== api.resolution.y
      ) {
        api.resize();
      }
      camera.updateMatrixWorld();
      for (const pass of prePasses) {
        try {
          pass(gpu.renderer, scene, camera);
        } catch (err: unknown) {
          if (!prePassFailed)
            log.error(
              `[render] pre-pass threw: ${err instanceof Error ? err.message : String(err)}`,
            );
          prePassFailed = true;
        }
      }
      gpu.postState.exposure = api.exposure;
      gpu.postState.ads = api.post.ads;
      gpu.postState.damage = api.post.damage;
      gpu.postState.flash = api.post.flash;
      gpu.postState.fade = api.post.fade;
      gpu.postState.lowHealth = api.post.lowHealth;
      gpu.postState.saturation = api.post.saturation;
      thunder.t += dt;
      thunder.value =
        thunder.t < 0.9
          ? thunder.power *
            Math.exp(-thunder.t * 5) *
            (0.55 + 0.45 * Math.sin(thunder.t * 47) * Math.sin(thunder.t * 13 + 1)) *
            0.35
          : 0;
      gpu.setSkyFlash(Math.max(0, thunder.value));
      const t0 = performance.now();
      const list = extractScene([...children, camera], resources);
      const t = performance.now() - t0;
      extractMs = extractMs ? extractMs * 0.9 + t * 0.1 : t;
      gpu.updateResources(resources.take());
      gpu.frame(dt, { list, main: cameraData(camera), viewmodel: cameraData(viewCamera) });
      // 画完这一帧再衰减：刚打的闪光至少按峰值画一帧，帧率低时也看得见
      lightPool.update(dt);
    },
    stats: () => {
      const s = gpu.stats();
      return {
        ...s,
        cpuMs: { extract: +extractMs.toFixed(2), ...(s['cpuMs'] as Record<string, number>) },
        geos: 0,
        tex: 0,
        programs: 2,
        restore: gpu.status,
      };
    },
    setQuality: (quality?: {
      msaa?: number;
      name?: string;
      volSteps?: number;
      motionBlur?: boolean;
      bloom?: boolean;
      planar?: number;
    }): void => {
      // 同旧版 ctx.quality = quality：HUD 调了这里就不再自己写，雨、反射、贴图档都读 ctx.quality
      if (quality) (raw as { quality?: unknown }).quality = { ...quality };
      qualityName = quality?.name ?? qualityName;
      syncQualityToGpu(
        (quality ?? raw.quality) as
          | {
              msaa?: number;
              volSteps?: number;
              motionBlur?: boolean;
              bloom?: boolean;
              planar?: number;
            }
          | undefined,
      );
      api.resize();
    },
    dispose: (): void => {
      gpu.dispose();
    },
  };

  api.resize();
  return api;
}

const renderModule = {};
export { createRender, renderModule };
