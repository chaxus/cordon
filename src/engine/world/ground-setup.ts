/**
 * 地面的组装：码头地面、海面、雨、两个平面反射，积水查询，每帧推进水位。
 * world/ground.ts 的 createGround / showcaseGround 调这里。
 */
import { BoxGeometry, CylinderGeometry, DataTexture, Group, Mesh } from '../three/binds';
import type { Camera, Material, Object3D, PerspectiveCamera, WebGLRenderTarget } from 'three';
import type { CanvasRenderer, GameContext } from '../context';
import { cached } from '../core/bake-cache';
import { smoothstep } from '../core/prelude';
import { resolveLevelDef } from './levels';
import type { LevelTerrainDef } from './levels/types';
import { PUDDLE_DEPTH, createWater, fillMask, heightAt, type FieldOpts } from './apron-field';
import { makeDetailMaps } from './apron-maps';
import { buildApron, dataTexture, marksTexture, paintedArea } from './apron';
import { createMirror } from './mirror';
import { createRain } from './rain';
import { buildSea } from './sea';
import { QUAY } from './quay';

interface Box {
  min: { x: number; z: number };
  max: { x: number; z: number };
}
interface GroundHost {
  quality?: { tex?: number; planar?: number; rain?: number };
  scene: Object3D & { add(obj: Object3D): void; remove(obj: Object3D): void };
  mats: {
    get(name: string): Material;
    uniforms?: { wet?: { value: number } };
  };
  level?: { interiorBoxes?: Box[] };
  render?: {
    resolution?: { x: number; y: number };
    renderWorld: (camera: PerspectiveCamera, target: WebGLRenderTarget, slot?: number) => void;
    addPrePass?: (pass: (renderer: CanvasRenderer, sun: unknown, camera: Camera) => void) => void;
  };
  rng?: { fork?: () => () => number };
  camera?: Camera;
  events: { emit: (name: string, payload?: unknown) => void };
  ground?: unknown;
}

/** 这个模块的地址：生产构建里带内容哈希，作为高度贴图缓存的版本（core/bake-cache.ts）。 */
const MODULE_URL = import.meta.url;
/** 标线、喷字用的字体（index.html 里加载）：先用备用字体画，正式字体加载完再重画一遍。 */
const FONT = '"Big Shoulders Display", "Barlow Condensed", Impact, "Arial Narrow", sans-serif';
/** 高度贴图每像素多少米：积水坑一两米大，着色器三次插值取样，20 cm 一格边缘看不出方格（各画质一样，isPuddle 和画面对得上）。 */
const MASK_CELL = 0.2;
/** 地面平面在高度贴图外面再铺多宽（m）：站在场地边上往外看，30 m 外是远景的陆地（world/harbour-skyline.ts）或河岸的地面。 */
const APRON_MARGIN = 30;

type Rect = { x0: number; z0: number; w: number; h: number };
/** 高度贴图盖住的范围：关卡的场地往外 6 m，往海那边到岸线外 2 m。 */
const fieldRect = (t: LevelTerrainDef): Rect => {
  const x0 = t.min[0] - 6,
    z0 = t.min[1] - 6;
  return { x0, z0, w: t.quayX + 2 - x0, h: t.max[1] + 6 - z0 };
};
/** 地面平面（和它的平面反射）铺的范围：高度贴图往陆地、往两头再铺 APRON_MARGIN，往海那边到岸线为止。 */
const apronRect = (field: Rect, quayX: number): Rect => {
  const x0 = field.x0 - APRON_MARGIN,
    z0 = field.z0 - APRON_MARGIN;
  return { x0, z0, w: quayX - x0, h: field.h + 2 * APRON_MARGIN };
};

/** 地面的几张贴图：高度遮罩（按关卡缓存）、细节、标线（字体到了再重画）、黑图。 */
const groundTextures = (ctx: GroundHost, opts: FieldOpts, base: string) => {
  const hiRes = (ctx.quality?.tex ?? 512) >= 1_024,
    detailRes = hiRes ? 512 : 256,
    mask = cached(`${MODULE_URL}|mask|${base}|${MASK_CELL}`, () =>
      fillMask(MASK_CELL, opts, QUAY.rails),
    ),
    maps = cached(`${MODULE_URL}|detail|${detailRes}`, () => makeDetailMaps(detailRes)),
    painted = paintedArea(opts.yard),
    marks = marksTexture(painted, { yard: opts.yard, font: FONT, hiRes }),
    black = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  void document.fonts
    ?.load(`900 40px ${FONT}`)
    .then(marks.redraw)
    .catch(() => {
      // 字体加载失败就留着备用字体画的那一版
    });
  return {
    painted,
    textures: {
      mask: dataTexture(mask.data, mask.w, mask.h, { repeat: false, mips: false }),
      detail: dataTexture(maps.detail, detailRes, detailRes, { repeat: true, mips: true }),
      detailN: dataTexture(maps.normal, detailRes, detailRes, { repeat: true, mips: true }),
      marks: marks.tex,
      black,
    },
  };
};

/**
 * 积水查询：此刻 (x, z) 的水深、是不是水洼、有多湿。和地面着色器（apron.wgsl）、雨的水花用同一个水位、同一个门槛；
 * 海上、室内、高度贴图以外都当没积水；全局湿度 wet 为 0（?wet=0）时地面是干的。
 */
const waterQueries = (
  ctx: GroundHost,
  opts: FieldOpts,
  water: { level: number },
  rainLevel: () => number,
) => {
  const wetG = () => ctx.mats.uniforms?.wet?.value ?? 1,
    indoors = (x: number, z: number) =>
      (ctx.level?.interiorBoxes ?? []).some(
        (b) => x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z,
      ),
    depth = (x: number, z: number) => {
      const r = opts.rect;
      if (
        x > opts.quayX ||
        indoors(x, z) ||
        x < r.x0 ||
        x > r.x0 + r.w ||
        z < r.z0 ||
        z > r.z0 + r.h ||
        wetG() <= 0
      )
        return -1;
      return water.level - heightAt(x, z, opts);
    };
  return {
    /** 积水深度（m，负数是比水面高多少）。 */
    puddleDepth: depth,
    /** 是不是水洼。 */
    isPuddle: (x: number, z: number) => depth(x, z) > PUDDLE_DEPTH,
    /** 有多湿（0–1，和地面着色器的 wet 一样算）：海上、水洼 1，室内 0，其余是雨淋湿的和水洼边上吸水的较大者。 */
    wetnessAt(x: number, z: number): number {
      if (x > opts.quayX) return 1;
      if (indoors(x, z)) return 0;
      const d = depth(x, z);
      if (d > PUDDLE_DEPTH) return 1;
      return wetG() * Math.max(0.8 * Math.min(1, rainLevel() * 2), smoothstep(-0.006, 0, d));
    },
  };
};

/** 建地面。返回的对象是 ctx.ground：积水查询、海面高度、雨量、反射开关、每帧的 update。 */
export const buildGround = async (raw: GameContext) => {
  const ctx = raw as unknown as GroundHost,
    level = resolveLevelDef(raw.params),
    { terrain } = level,
    harbour = level.base !== 'riverbank',
    opts: FieldOpts = {
      rect: fieldRect(terrain),
      quayX: terrain.quayX,
      yard: level.base === 'berth4',
    },
    plane = apronRect(opts.rect, terrain.quayX),
    { painted, textures } = groundTextures(ctx, opts, level.base),
    apron = buildApron(textures, opts.rect, painted, plane, ctx.mats.uniforms?.wet ?? { value: 1 }),
    sea = buildSea(raw, terrain, textures, { swell: harbour, ship: harbour }),
    rain = createRain(ctx, {
      mask: textures.mask,
      maskRect: opts.rect,
      water: apron.uniforms.uWater,
      quayX: terrain.quayX,
      groundY: terrain.groundY,
      seaY: terrain.seaY,
    }),
    water = createWater(rain.rainLevel),
    root = new Group();
  root.name = 'ground';
  root.add(apron.mesh, sea.mesh, sea.skirt, rain.streaks, rain.drips, rain.splash);
  ctx.scene.add(root);
  const mirrors = groundMirrors(ctx, root, terrain, plane, {
    meshes: { apron: apron.mesh, sea: sea.mesh },
    rain: [rain.streaks, rain.drips, rain.splash],
    uniforms: { apron: apron.uniforms, sea: sea.uniforms },
  });
  apron.uniforms.uWater.value.x = water.level;
  let time = 0;
  return {
    root,
    apron: apron.mesh,
    sea: sea.mesh,
    rain: rain.streaks,
    planar: mirrors.apron,
    reflectionTarget: mirrors.apron.target,
    reflectionCamera: mirrors.apron.camera,
    maskTexture: textures.mask,
    uniforms: apron.uniforms,
    ...waterQueries(ctx, opts, water, () => rain.rainLevel),
    seaHeight: (x: number, z: number) => sea.heightAt(x, z),
    setRain(value: number): void {
      rain.setRain(value);
    },
    get rainLevel() {
      return rain.rainLevel;
    },
    setReflections(enabled: boolean): void {
      mirrors.apron.enabled = enabled;
      mirrors.sea.enabled = enabled;
    },
    update(dt: number): void {
      time += dt;
      rain.update(dt);
      water.update(dt, rain.rainLevel);
      apron.uniforms.uTime.value = time % 600;
      apron.uniforms.uRain.value = rain.rainLevel;
      apron.uniforms.uWater.value.x = water.level;
      sea.update(dt, rain.rainLevel);
    },
  };
};

/** 码头地面（apron 那块平面）和海面各一个平面反射（world/mirror.ts）。 */
const groundMirrors = (
  ctx: GroundHost,
  root: Group,
  terrain: LevelTerrainDef,
  plane: Rect,
  parts: {
    meshes: { apron: Mesh; sea: Mesh };
    rain: Object3D[];
    uniforms: {
      apron: Parameters<typeof createMirror>[1];
      sea: Parameters<typeof createMirror>[1];
    };
  },
) => {
  const { meshes, rain: rainMeshes, uniforms } = parts,
    apron = createMirror(ctx, uniforms.apron, {
      name: 'planarReflection',
      slot: 0,
      planeY: terrain.groundY,
      scale: 1,
      area: { x0: plane.x0, x1: plane.x0 + plane.w, z0: plane.z0, z1: plane.z0 + plane.h },
      hide: [meshes.apron, meshes.sea, ...rainMeshes],
    }),
    // 海面的反射：浪把倒影打碎、看不出细节，分辨率取四成；相机朝向没大变时三帧画一次（会动的东西在倒影里最多晚两帧，约 33 ms）
    sea = createMirror(ctx, uniforms.sea, {
      name: 'seaReflection',
      slot: 1,
      planeY: terrain.seaY,
      scale: 0.4,
      every: 3,
      // 陆地上离岸 20 m 以外的东西映不到海面上（翻到水面下还在陆地底下）
      only: {
        scene: { traverseVisible: (fn) => (root.parent ?? root).traverseVisible(fn) },
        keep: (c, r) => c.x + r > terrain.quayX - 20,
      },
      area: { x0: terrain.quayX, x1: terrain.quayX + 880, z0: -880, z1: 880 },
      hide: [meshes.sea, meshes.apron, ...rainMeshes],
    });
  ctx.render?.addPrePass?.(apron.pass);
  ctx.render?.addPrePass?.(sea.pass);
  return { apron, sea };
};

/**
 * 地面的展示场景（?show=ground）：地面、海面、雨，加几样参照物（集装箱、油桶、路灯杆），站在码头前沿往堆场看。
 * 先拿掉场景里展示用的地板（showcase 外壳放的一块平板）。
 */
export const groundShowcase = async (raw: GameContext) => {
  const ctx = raw as unknown as GroundHost;
  const floor = ctx.scene.children.find((o) => (o as Mesh).isMesh && o.name === 'showcase-floor');
  if (floor) ctx.scene.remove(floor);
  ctx.ground = await buildGround(raw);
  const props = new Group(),
    add = (mesh: Mesh, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      props.add(mesh);
    };
  // 一只 40 尺箱、一只 20 尺箱（ISO 外形 12.19 / 6.06 × 2.44 × 2.59 m）、两只 200 L 油桶、一根路灯杆
  add(new Mesh(new BoxGeometry(12.19, 2.59, 2.44), ctx.mats.get('paint_blue')), -2, 1.295, 6);
  add(new Mesh(new BoxGeometry(6.06, 2.59, 2.44), ctx.mats.get('paint_red')), 6, 1.295, -3);
  add(new Mesh(new CylinderGeometry(0.29, 0.29, 0.88, 20), ctx.mats.get('steel_rust')), 9, 0.44, 4);
  add(
    new Mesh(new CylinderGeometry(0.29, 0.29, 0.88, 20), ctx.mats.get('plastic_blue')),
    9.7,
    0.44,
    4.5,
  );
  add(new Mesh(new CylinderGeometry(0.08, 0.1, 8, 10), ctx.mats.get('steel_galv')), 14, 4, 0);
  ctx.scene.add(props);
  return { cam: [QUAY.x - 3, 1.65, -4], target: [-10, 0.3, 4] };
};
