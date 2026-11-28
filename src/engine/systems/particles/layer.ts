/**
 * 粒子的一层：一个实例化的方片网格，每帧把 ParticleStore 里活着的粒子写成实例数据。
 * - smoke 层（gpu/wgsl/custom/particle-smoke.wgsl）：受光、预乘透明度，从远往近画（按到相机的距离排序）；
 * - glow 层（particle-glow.wgsl）：自己发光，加法混合，不用排序。
 * 每个实例四组数：aCenter（位置、半径）、aDir（拉长方向或平面法线、转角）、aTint（颜色、透明度）、
 * aMeta（图集格、画法、材质、地面高）。
 */
import {
  AddEquation,
  BufferAttribute,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector2,
} from '../../three/binds';
import type { Texture } from 'three';
import { ATLAS } from './atlas';
import { Mode, Ramp, mulEmberColorInto, type ParticleStore } from './store';

export type LayerKind = 'smoke' | 'glow';

/** 炽热颗粒亮度的参考温度（K）：这个温度的颗粒按 r、g、b 给的亮度发光，更热的更亮、更冷的暗得很快。 */
export const EMBER_REF_K = 2_000;
/** 最后 15% 的寿命淡出（淡入的时间每个粒子自己定，store.ts 的 fadeIn）。 */
const FADE_OUT = 0.15;
/** 画的顺序：在其他半透明东西（玻璃、弹孔）之后，烟层先画、发光层最后画（加法混合，不挡别的）。 */
const RENDER_ORDER: Record<LayerKind, number> = { smoke: 15, glow: 21 };

const quad = () => {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
};

const material = (kind: LayerKind, atlas: Texture) => {
  const m = new ShaderMaterial({
    uniforms: {
      uTex: { value: atlas },
      uAtlas: { value: new Vector2(ATLAS.cols, ATLAS.rows) },
      // 烟层在顶点里按阴影图算太阳光；发光的层不受光，不用算
      uShade: { value: kind === 'smoke' ? 1 : 0 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: kind === 'smoke' ? OneMinusSrcAlphaFactor : OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  });
  m.userData['gpuSpec'] = kind === 'smoke' ? 'particleSmoke' : 'particleGlow';
  return m;
};

/** 第 i 个粒子此刻画多大、多透明、什么颜色（写进 out：半径、r、g、b、a）。 */
const look = (store: ParticleStore, i: number, out: Float32Array) => {
  const f = store.f,
    age = f.age[i]!,
    t = age / f.life[i]!,
    // 半径按 √t 长（扩散：一团东西散开的半径随时间的平方根增长）
    size = f.size0[i]! + (f.size1[i]! - f.size0[i]!) * Math.sqrt(t),
    // 变稀：质量不变，摊开以后单位面积上的量按半径的 thin 次方降
    thin = Math.min(1, (f.size0[i]! / Math.max(size, 1e-4)) ** f.thin[i]!),
    fadeIn = f.fadeIn[i]!,
    ends = (fadeIn > 0 ? Math.min(1, age / fadeIn) : 1) * Math.min(1, (1 - t) / FADE_OUT);
  out[0] = size;
  out[1] = f.r[i]!;
  out[2] = f.g[i]!;
  out[3] = f.b[i]!;
  out[4] = Math.min(1, f.a[i]! * thin * ends);
  if (store.u.ramp[i] === Ramp.Ember) {
    mulEmberColorInto(store.temperature(i), EMBER_REF_K, out, 1);
  }
};

/** 拉长的条的方向和长度：速度 × 曝光时间（动态模糊），至少 1.5 倍半径；不动的时候竖着。 */
const streakAxis = (
  store: ParticleStore,
  i: number,
  size: number,
  out: Float32Array,
  o: number,
) => {
  const f = store.f,
    blur = f.blur[i]!,
    speed = Math.hypot(f.vx[i]!, f.vy[i]!, f.vz[i]!),
    len = Math.max(speed * blur, size * 1.5);
  if (speed < 1e-4) {
    out[o] = 0;
    out[o + 1] = len;
    out[o + 2] = 0;
    return;
  }
  out[o] = (f.vx[i]! / speed) * len;
  out[o + 1] = (f.vy[i]! / speed) * len;
  out[o + 2] = (f.vz[i]! / speed) * len;
};

/** 建一层。返回网格和 write（每帧把 store 写进去）。 */
export const createLayer = (kind: LayerKind, store: ParticleStore, atlas: Texture) => {
  const geo = quad(),
    attrs = (['aCenter', 'aDir', 'aTint', 'aMeta'] as const).map((n) => {
      const a = new InstancedBufferAttribute(new Float32Array(store.cap * 4), 4);
      a.setUsage(DynamicDrawUsage);
      geo.setAttribute(n, a);
      return a;
    }),
    [center, dir, tint, meta] = attrs.map((a) => a.array as Float32Array) as [
      Float32Array,
      Float32Array,
      Float32Array,
      Float32Array,
    ],
    mesh = new Mesh(geo, material(kind, atlas)),
    order = new Uint16Array(store.cap),
    depth = new Float32Array(store.cap),
    scratch = new Float32Array(5);
  mesh.name = `particles-${kind}`;
  mesh.renderOrder = RENDER_ORDER[kind];
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = mesh.receiveShadow = false;
  geo.instanceCount = 0;

  const put = (i: number, slot: number) => {
    const f = store.f,
      u = store.u,
      o = slot * 4;
    look(store, i, scratch);
    center[o] = f.px[i]!;
    center[o + 1] = f.py[i]!;
    center[o + 2] = f.pz[i]!;
    center[o + 3] = scratch[0]!;
    const mode = u.mode[i]!;
    if (mode === Mode.Streak) streakAxis(store, i, scratch[0]!, dir, o);
    else {
      dir[o] = f.nx[i]!;
      dir[o + 1] = f.ny[i]!;
      dir[o + 2] = f.nz[i]!;
    }
    dir[o + 3] = f.rot[i]!;
    tint[o] = scratch[1]!;
    tint[o + 1] = scratch[2]!;
    tint[o + 2] = scratch[3]!;
    tint[o + 3] = scratch[4]!;
    meta[o] = u.frame[i]!;
    // 线段在着色器里和拉长的条是一种画法，只是方向和长度由调用方给
    meta[o + 1] = mode === Mode.Segment ? Mode.Streak : mode;
    meta[o + 2] = u.kind[i]!;
    meta[o + 3] = f.floorY[i]!;
  };

  /** 把此刻的粒子写进实例数据。cam 是相机位置（smoke 层按它从远往近排）。 */
  const write = (cam: { x: number; y: number; z: number }) => {
    const n = store.count;
    if (kind === 'smoke') {
      const f = store.f;
      for (let i = 0; i < n; i += 1) {
        order[i] = i;
        depth[i] = (f.px[i]! - cam.x) ** 2 + (f.py[i]! - cam.y) ** 2 + (f.pz[i]! - cam.z) ** 2;
      }
      order.subarray(0, n).sort((a, b) => depth[b]! - depth[a]!);
      for (let s = 0; s < n; s += 1) put(order[s]!, s);
    } else {
      for (let i = 0; i < n; i += 1) put(i, i);
    }
    geo.instanceCount = n;
    mesh.visible = n > 0;
    if (n > 0)
      for (const a of attrs) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * 4);
        a.needsUpdate = true;
      }
  };
  return { mesh, write };
};
