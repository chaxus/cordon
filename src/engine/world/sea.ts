/**
 * 海面：网格、着色器要的 uniform、海面高度（接应艇跟着起伏）、码头岸壁往两头延伸的那段墙。
 * 浪本身在 world/sea-waves.ts，着色器在 gpu/wgsl/water/sea.wgsl。
 */
import {
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Sphere,
  Vector3,
  Vector4,
} from '../three/binds';
import type { Texture } from 'three';
import { skyPalette } from '../core/prelude';
import type { GameContext } from '../context';
import { PropBuilder, box, pose } from '../props/kit';
import { SKYLINE } from './harbour-skyline';
import { SHIP, WATERLINE, halfBreadth, sternU, stemU } from './cargo-ship-kit';
import {
  GATE,
  GRID,
  WAVE_SLOTS,
  WIND_DIR,
  WIND_SPEED,
  buildWaves,
  surfaceAt,
  type Wave,
} from './sea-waves';

/** 码头岸壁沿 z 的半长（world/quay.ts 那段之外由这里的墙接上）；着色器只在这一段画贴着岸壁的泡沫。 */
const WALL_HALF = 160;

/** 一条从 a 往 b 方向越来越疏的坐标（world/sea-waves.ts 的 GRID）。 */
const gradedAxis = (a: number, b: number, g: { first: number; grow: number; cap: number }) => {
  const out = [a],
    sign = Math.sign(b - a);
  let at = a,
    step = g.first;
  while ((b - at) * sign > 1e-3) {
    at = sign > 0 ? Math.min(b, at + step) : Math.max(b, at - step);
    out.push(at);
    step = Math.min(g.cap, step * g.grow);
  }
  return out;
};

/**
 * 海面网格：x 从岸线往海里、往陆地，z 从场地中间往两边，越远格子越大；四个方向都铺到远裁剪面，
 * 陆地以外看得到的海都盖住（陆地底下的那部分被陆地挡住）。
 */
const seaGeometry = (quayX: number, seaY: number) => {
  const xs = [
      ...gradedAxis(quayX - 0.1, -880, GRID.land).toReversed(),
      ...gradedAxis(quayX - 0.1, quayX + 880, GRID.sea).slice(1),
    ],
    zHalf = gradedAxis(0, 880, GRID.z),
    zs = [
      ...zHalf
        .slice(1)
        .map((z) => -z)
        .toReversed(),
      ...zHalf,
    ],
    pos = new Float32Array(xs.length * zs.length * 3),
    index: number[] = [];
  zs.forEach((z, r) => xs.forEach((x, c) => pos.set([x, seaY, z], (r * xs.length + c) * 3)));
  for (let r = 0; r < zs.length - 1; r += 1)
    for (let c = 0; c < xs.length - 1; c += 1) {
      const a = r * xs.length + c,
        b = a + xs.length;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const normals = new Float32Array(pos.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setIndex(index);
  geo.boundingSphere = new Sphere(new Vector3(quayX, seaY, 0), 1_300);
  return geo;
};

/** 货轮吃水线的半宽：沿船长取 16 个站（船尾到船头），着色器按它画船边的泡沫（sea.wgsl 的 hullDistance）。 */
const hullStations = () => {
  const u0 = sternU(WATERLINE),
    u1 = stemU(WATERLINE),
    widths = Array.from({ length: 16 }, (_, i) =>
      halfBreadth(u0 + ((u1 - u0) * i) / 15, WATERLINE),
    );
  return {
    // (中线 x, 船尾的 z, 船头的 z, 有没有船)
    line: new Vector4(SHIP.x, SHIP.sternZ + u0, SHIP.sternZ + u1, 1),
    widths: [0, 4, 8, 12].map(
      (i) => new Vector4(widths[i], widths[i + 1], widths[i + 2], widths[i + 3]),
    ),
  };
};

/**
 * 码头岸壁往两头延伸的那段墙（码头本身那段岸壁在 world/quay.ts，比这段靠前一点，盖住这段）：
 * 混凝土墙面，潮间带一道长了藻的深绿色，再往上一道水痕。
 */
const quayWall = (ctx: GameContext, quayX: number, seaY: number) => {
  const b = new PropBuilder(ctx, 7_311),
    face = quayX - 0.12,
    wall = (y0: number, y1: number, rgb: [number, number, number], depth: number) =>
      b.add(
        'concrete_dirty',
        pose(box(depth, y1 - y0, 2 * WALL_HALF, 1), { p: [face - depth / 2, (y0 + y1) / 2, 0] }),
        rgb,
        { ground: 0 },
      );
  wall(seaY - 3, 0.02, [0.55, 0.55, 0.53], 0.6);
  // 潮间带：海面上下各 0.5 m 长着藻，往上 0.9 m 是浪打湿的水痕（都稍微凸出墙面，免得和墙面打架）
  wall(seaY - 0.5, seaY + 0.5, [0.16, 0.2, 0.13], 0.62);
  wall(seaY + 0.5, seaY + 1.4, [0.32, 0.33, 0.31], 0.615);
  const mesh = b.build([1, 4, 2 * WALL_HALF], []);
  mesh.name = 'quaySkirt';
  mesh.castShadow = false;
  return mesh;
};

/**
 * 海面上细节贴图的几层（sea.wgsl 按顺序用）：每层一个旋转角、多少米一块（贴图一块 = 几个波长 / 几团泡沫）、怎么漂。
 * 漂移的偏移在 CPU 上每帧推进、取小数部分传给着色器（uScroll），时间再长也不跳。
 * - 细波纹：波长约 0.4 m 的毛细重力波，一块贴图约 8 个波长，按这个波长的相速度 √(gλ/2π) 顺风走；
 * - 粗波纹：波长约 1.5 m，同上，转 37° 和细波纹错开；
 * - 风纹：阵风扫过水面的明暗（猫爪风），一块约 60 m，跟着风走、约风速的六成；
 * - 泡沫两层：泡沫团 2 m、8 m，随表层流漂，表层流约风速的 3%。
 */
const LAYERS = (() => {
  const phase = (lambda: number) => Math.sqrt((9.81 * lambda) / (2 * Math.PI));
  return [
    { turn: 0, tile: 3.2, speed: phase(0.4) },
    { turn: 37, tile: 12, speed: phase(1.5) },
    { turn: 0, tile: 60, speed: 0.6 * WIND_SPEED },
    { turn: 0, tile: 2, speed: 0.03 * WIND_SPEED },
    { turn: 0, tile: 8, speed: 0.03 * WIND_SPEED },
  ] as const;
})();

interface SeaTextures {
  detail: Texture;
  detailN: Texture;
  /** 还没有反射图时用的黑图。 */
  black: Texture;
}

/** 海面材质的 uniform（gpu/water-specs.ts 的 sea 规格）。 */
const seaUniforms = (
  waves: readonly Wave[],
  terrain: { quayX: number; seaY: number },
  textures: SeaTextures,
  opts: { swell: boolean; ship: boolean },
) => {
  const hull = hullStations(),
    { x, gap } = SKYLINE.breakwater;
  return {
    uWaveA: {
      value: Array.from({ length: WAVE_SLOTS }, (_, i) => {
        const w = waves[i];
        return w ? new Vector4(w.dir[0], w.dir[1], w.amp, w.k) : new Vector4();
      }),
    },
    uWaveB: {
      value: Array.from(
        { length: WAVE_SLOTS },
        (_, i) => new Vector4(0, 0, waves[i]?.q ?? 0, waves[i]?.group ?? 0),
      ),
    },
    uSwell: { value: opts.swell ? 1 : 0 },
    // 防波堤的 x、口门两端的 z、透浪往港里衰减的长度；口门透浪的其余常数（world/sea-waves.ts 的 GATE）
    uBreakwater: { value: new Vector4(x, gap[0], gap[1], GATE.decay) },
    uGate: { value: new Vector4(GATE.edge, GATE.soft, GATE.shadow, GATE.lit) },
    // 网格（world/sea-waves.ts 的 GRID）：海侧首格、增长、上限、陆侧首格；陆侧增长、上限、z 首格、z 增长
    uGrid: {
      value: [
        new Vector4(GRID.sea.first, GRID.sea.grow - 1, GRID.sea.cap, GRID.land.first),
        new Vector4(GRID.land.grow - 1, GRID.land.cap, GRID.z.first, GRID.z.grow - 1),
      ],
    },
    // 岸线 x、海面高（反射面）、岸壁沿 z 的半长
    uLevel: { value: new Vector4(terrain.quayX, terrain.seaY, WALL_HALF, 0) },
    uHull: { value: opts.ship ? hull.line : new Vector4() },
    uHullW: { value: hull.widths },
    // 细节贴图五层的缩放（1 / 一块多少米），粗波纹的旋转（cos、sin）；每层此刻的漂移偏移（每帧更新）
    uLayers: {
      value: [
        new Vector4(...LAYERS.slice(0, 4).map((l) => 1 / l.tile)),
        new Vector4(
          1 / LAYERS[4].tile,
          Math.cos((LAYERS[1].turn * Math.PI) / 180),
          Math.sin((LAYERS[1].turn * Math.PI) / 180),
          0,
        ),
      ],
    },
    uScroll: { value: [new Vector4(), new Vector4(), new Vector4()] },
    uRain: { value: 0 },
    uHorizon: { value: skyPalette.horizon.clone() },
    uHorizonAway: { value: skyPalette.horizonAway.clone() },
    uDetail: { value: textures.detail },
    uDetailN: { value: textures.detailN },
    uReflOn: { value: 0 },
    uReflLod: { value: 0 },
    uReflMatrix: { value: new Matrix4() },
    uRefl: { value: textures.black as Texture | null },
  };
};

/** time 秒时第 i 层细节贴图的 uv 偏移（只留小数部分）。 */
const scrollOf = (i: number, time: number): [number, number] => {
  const l = LAYERS[i]!,
    a = (l.turn * Math.PI) / 180,
    // 贴图坐标转了 turn 度，风向也要转进同一个坐标里
    dx = WIND_DIR[0] * Math.cos(a) + WIND_DIR[1] * Math.sin(a),
    dz = -WIND_DIR[0] * Math.sin(a) + WIND_DIR[1] * Math.cos(a),
    d = (l.speed * time) / l.tile,
    frac = (v: number) => v - Math.floor(v);
  return [frac(-dx * d), frac(-dz * d)];
};

/** 建海面。update(dt) 每帧推进浪；heightAt 是某点此刻的海面高。 */
export const buildSea = (
  ctx: GameContext,
  terrain: { quayX: number; seaY: number },
  textures: SeaTextures,
  opts: { swell: boolean; ship: boolean },
) => {
  const waves = buildWaves(opts.swell),
    uniforms = seaUniforms(waves, terrain, textures, opts),
    material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0 });
  material.name = 'sea';
  material.userData['gpuSpec'] = 'sea';
  material.userData['shaderUniforms'] = uniforms;
  const mesh = new Mesh(seaGeometry(terrain.quayX, terrain.seaY), material);
  mesh.name = 'sea';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  const surface = { swell: opts.swell, quayX: terrain.quayX },
    scroll = uniforms.uScroll.value;
  let time = 0;
  return {
    mesh,
    skirt: quayWall(ctx, terrain.quayX, terrain.seaY),
    uniforms,
    update(dt: number, rain: number): void {
      time += dt;
      // 浪的相位、贴图的漂移都在这里推进、取模，着色器只拿 0–2π 的相位和 0–1 的偏移
      waves.forEach((w, i) => {
        uniforms.uWaveB.value[i]!.x = (w.phase - w.omega * time) % (2 * Math.PI);
      });
      const at = LAYERS.map((_, i) => scrollOf(i, time));
      scroll[0]!.set(at[0]![0], at[0]![1], at[1]![0], at[1]![1]);
      scroll[1]!.set(at[2]![0], at[2]![1], at[3]![0], at[3]![1]);
      scroll[2]!.set(at[4]![0], at[4]![1], 0, 0);
      uniforms.uRain.value = rain;
    },
    heightAt: (x: number, z: number) => terrain.seaY + surfaceAt(waves, x, z, time, surface)[1],
  };
};
