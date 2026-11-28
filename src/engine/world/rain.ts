/**
 * 雨：相机周围的雨丝、离相机最近几栋房子的屋檐滴水、雨滴落到地面 / 海面 / 屋顶溅起的水花，还有雷。
 *
 * - 雨滴大小按 Marshall–Palmer 分布，下落速度按 Atlas 等人的收尾速度，雨丝长 = 速度 × 曝光时间（gpu/wgsl/custom/rain-shared.wgsl）；
 * - 风带着慢慢起伏的阵风，水平位移在这里每帧积分，阵风变化时雨滴不跳；
 * - 水花和雨丝用同一份种子：每处水花就是画出来的那颗雨滴落到地面、海面或屋顶的那一下；
 * - 室内（天窗下面除外）不下雨，地面、海面以下不画；
 * - 开局 10–25 s 打第一次雷，以后每 30–60 s 一次（GameEvents.Thunder，天空闪光在 render/index.ts、雷声在 systems/audio.ts），
 *   雨丝、滴水和水花跟着闪。
 * 雨量（setRain）平滑地变过去。
 */
import {
  AdditiveBlending,
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
} from '../three/binds';
import type { Camera, Texture } from 'three';
import { sunConfig, skyPalette } from '../core/prelude';
import { GameEvents } from '../core/events';

/** 一个室内范围（level.interiorBoxes 的一项）。 */
export interface RainBox {
  min?: { x: number; y?: number; z: number };
  max?: { x: number; y?: number; z: number };
  /** 双坡屋顶的檐口高（屋脊沿 x、在 z 方向正中，高 max.y）；没有就是平屋顶。 */
  eave?: number;
  /** 水从哪里滴下：离墙面多远（out）、多高（y）；没有就从屋面边上滴（离墙 5 cm、屋面高）。 */
  drip?: { out: number; y: number };
}
interface RainSkylight {
  x: number;
  z: number;
  w: number;
  d?: number;
}
interface RainHost {
  rng?: { fork?: () => () => number };
  quality?: { rain?: number };
  camera?: Camera;
  level?: { interiorBoxes?: ReadonlyArray<RainBox>; skylights?: RainSkylight[] };
  events: { emit: (name: string, payload?: unknown) => void };
}
/** 高度贴图和它盖住的范围、地面此刻的水位（world/apron-field.ts，和地面着色器共用一个 uniform），水花在水洼里更亮。 */
interface RainGround {
  mask: Texture;
  maskRect: { x0: number; z0: number; w: number; h: number };
  water: { value: Vector4 };
  /** 岸线 x（以外是海）、地面高、海面高。 */
  quayX: number;
  groundY: number;
  seaY: number;
}
type Uniforms = Record<string, { value: unknown }>;

/** 着色器的室内范围槽位（rain-shared.wgsl 的 BOX_SLOTS）；房子更多时挑离相机最近的几个。 */
const RAIN_BOX_SLOTS = 4;
/** 天窗的槽位（rain-shared.wgsl 的 SKY_SLOTS）。 */
const SKY_SLOTS = 8;
/**
 * 跟着相机的雨滴盒子（m）：水平 28 m 见方（半宽 14 m：4.5 mm 宽的雨丝在 14 m 外约 0.2 个像素，已经淡完；水花也只画到这么远）；
 * 高 14 m，相机上下各 7 m，往上盖过库棚的檐口，往下盖过海面。
 */
const RAIN_BOX = [28, 14, 28] as const;
/** 屋檐滴水点的个数。 */
const DRIP_COUNT = 300;
/** 雨量走向目标值的时间常数（s）。 */
const RAIN_EASE_S = 4;
/** 雨强（mm/h）换成着色器的雨量（0–1 对应 1–40 mm/h，rain-shared.wgsl 的 MAX_RATE）。 */
const rainLevelOf = (mmPerHour: number) => (mmPerHour - 1) / 39;
/** 开局的雨：25 mm/h，短时暴雨（游戏一开始就在下大雨）。 */
const START_LEVEL = rainLevelOf(25);
/** 平时的风（m/s，世界 x、z）：从东南往西北吹，约 2.6 m/s（蒲福 2 级，轻风）。 */
const WIND = [-2.4, 1.0] as const;
/** 雨的时间每 600 s 绕回一次：时间一直涨，f32 的精度会不够，雨会一顿一顿地动；绕回那一下所有雨滴换位置，在雨里看不出来。 */
const TIME_WRAP = 600;

const rainPick = [-1, -1, -1, -1];
const rainPickDist = [0, 0, 0, 0];
/** 离 (x, z) 最近的 4 个室内范围的下标，近的在前（相机站在里面的距离为 0），不够 4 个的槽位是 −1。返回的数组会被下次调用改写。 */
export const nearestRainBoxes = (
  boxes: ReadonlyArray<RainBox>,
  x: number,
  z: number,
): readonly number[] => {
  rainPick.fill(-1);
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (!box?.min || !box.max) continue;
    const dx = Math.max(box.min.x - x, 0, x - box.max.x),
      dz = Math.max(box.min.z - z, 0, z - box.max.z),
      d = dx * dx + dz * dz;
    let slot = RAIN_BOX_SLOTS;
    while (slot > 0 && ((rainPick[slot - 1] ?? -1) < 0 || d < (rainPickDist[slot - 1] ?? 0))) {
      slot -= 1;
    }
    if (slot >= RAIN_BOX_SLOTS) continue;
    for (let j = RAIN_BOX_SLOTS - 1; j > slot; j -= 1) {
      rainPick[j] = rainPick[j - 1] ?? -1;
      rainPickDist[j] = rainPickDist[j - 1] ?? 0;
    }
    rainPick[slot] = i;
    rainPickDist[slot] = d;
  }
  return rainPick;
};

/** count 组 0–1 的随机数（每组 4 个），作为每个实例的种子。 */
const randomSeeds = (count: number, rand: () => number) => {
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i += 1) seeds[i] = rand();
  return new InstancedBufferAttribute(seeds, 4);
};

/** 一个四边形（x −0.5..0.5，y 0..1）按 seeds 画多个实例。 */
const seededQuads = (seeds: InstancedBufferAttribute) => {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3),
  );
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  geo.setAttribute('aSeed', seeds);
  geo.instanceCount = seeds.count;
  geo.boundingSphere = new Sphere(new Vector3(), 1e5);
  return geo;
};

/** 加法混合、不写深度、不进阴影的一层。renderOrder：水花先画、滴水和雨丝后画（都是加法混合，顺序只为每帧一致）。 */
const rainLayer = (
  geo: InstancedBufferGeometry,
  uniforms: Uniforms,
  spec: string,
  order: number,
) => {
  const mat = new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      fog: false,
    }),
    mesh = new Mesh(geo, mat);
  mat.userData['gpuSpec'] = spec;
  mesh.name = spec;
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = mesh.receiveShadow = false;
  return mesh;
};

/**
 * 一次闪电：一道云地闪通常有 2–4 次回击，相隔几十到一百多毫秒，每次亮一下很快暗下去（人眼看到约 60 ms 的余辉）。
 * 返回打雷后 t 秒时雨的亮度。
 */
const lightning = (rand: () => number, power: number) => {
  const strokes: number[] = [0];
  const n = 2 + Math.floor(rand() * 3);
  for (let i = 1; i < n; i += 1) strokes.push(strokes[i - 1]! + 0.05 + rand() * 0.1);
  return (t: number) =>
    strokes.reduce(
      (sum, at, i) => (t < at ? sum : sum + power * 0.8 ** i * Math.exp(-(t - at) / 0.06)),
      0,
    ) * 0.5;
};

/** 阵风：平时风的倍数和偏转（弧度），几条不成整数比的正弦叠起来，几秒到几十秒起伏一次，峰值约平时的 1.4 倍。 */
const gust = (t: number) => ({
  scale:
    1 +
    0.22 * Math.sin(t * 0.23) +
    0.12 * Math.sin(t * 0.71 + 1.3) +
    0.06 * Math.sin(t * 1.9 + 0.4),
  turn: 0.18 * Math.sin(t * 0.13 + 2.1) + 0.06 * Math.sin(t * 0.57),
});

/** 三层共用的 uniform 和各自的网格。 */
const buildRain = (ground: RainGround, density: number, rand: () => number) => {
  const shared = {
      uTime: { value: 0 },
      uRain: { value: START_LEVEL },
      uFlash: { value: 0 },
      uBoxMin: { value: Array.from({ length: RAIN_BOX_SLOTS }, () => new Vector4()) },
      uBoxMax: { value: Array.from({ length: RAIN_BOX_SLOTS }, () => new Vector4()) },
      uSunDir: { value: sunConfig.dir.clone() },
      // g 0.87 的前向散射很尖：离太阳 20° 时只有峰值的二十分之一。乘 2.4，让 20° 上的雨丝在逆光里亮得发白，
      // 正对太阳的那几条过曝成亮线（对着截图定的）
      uSunCol: { value: sunConfig.color.clone().multiplyScalar(2.4) },
      // 雨滴还反射整片天空：取雾色的三成，背光时雨丝、水花在暗处也看得见（对着截图定的）
      uAmb: { value: skyPalette.fog.clone().multiplyScalar(0.3) },
      uGround: { value: new Vector3(ground.quayX, ground.groundY, ground.seaY) },
      uWind: { value: new Vector3(WIND[0], 0, WIND[1]) },
      uDrift: { value: new Vector2() },
      uBox: { value: new Vector3(...RAIN_BOX) },
    },
    sky = Array.from({ length: SKY_SLOTS }, () => new Vector4(0, 0, -1, -1)),
    drip = Array.from({ length: RAIN_BOX_SLOTS }, () => new Vector4()),
    { x0, z0, w, h } = ground.maskRect,
    // 雨丝和水花共用一份种子：同一下标是同一颗雨滴
    drops = randomSeeds(Math.round(9e3 * density), rand),
    streaks = rainLayer(seededQuads(drops), { ...shared, uSky: { value: sky } }, 'rain', 900),
    drips = rainLayer(
      seededQuads(randomSeeds(DRIP_COUNT, rand)),
      { ...shared, uDrip: { value: drip } },
      'rainDrip',
      895,
    ),
    splash = rainLayer(
      seededQuads(drops),
      {
        ...shared,
        uMask: { value: ground.mask },
        uMaskRect: { value: new Vector4(x0, z0, 1 / w, 1 / h) },
        uWater: ground.water,
      },
      'rainSplash',
      890,
    );
  return { shared, sky, drip, streaks, drips, splash };
};

/** 把离相机最近几栋房子的室内范围、滴水点和天窗写进 uniform。 */
const syncInteriors = (
  ctx: RainHost,
  u: { boxMin: Vector4[]; boxMax: Vector4[]; drip: Vector4[]; sky: Vector4[] },
) => {
  const boxes = ctx.level?.interiorBoxes ?? [],
    cam = ctx.camera?.position,
    picked = nearestRainBoxes(boxes, cam?.x ?? 0, cam?.z ?? 0);
  for (let i = 0; i < RAIN_BOX_SLOTS; i += 1) {
    const box = boxes[picked[i] ?? -1];
    if (box?.min && box.max) {
      const top = box.max.y ?? 0;
      u.boxMin[i]!.set(box.min.x, box.min.y ?? 0, box.min.z, box.eave ?? 0);
      u.boxMax[i]!.set(box.max.x, top, box.max.z, 0);
      u.drip[i]!.set(box.drip?.out ?? 0.05, box.drip?.y ?? box.eave ?? top, 0, 0);
    } else {
      u.boxMin[i]!.set(0, 0, 0, 0);
      u.boxMax[i]!.set(0, 0, 0, 0);
    }
  }
  const skylights = ctx.level?.skylights ?? [];
  for (let i = 0; i < SKY_SLOTS; i += 1) {
    const s = skylights[i];
    if (s && s.w > 0) u.sky[i]!.set(s.x, s.z, s.w / 2, (s.d || s.w) / 2);
    else u.sky[i]!.set(0, 0, -1, -1);
  }
};

/** 建雨。streaks、drips、splash 三个网格加进场景；update 每帧调。 */
export const createRain = (ctx: RainHost, ground: RainGround) => {
  const rand = ctx.rng?.fork ? ctx.rng.fork() : Math.random,
    // 画质给的雨丝密度（boot.ts 按天气乘过，0–1.6）
    density = Math.min(1.6, Math.max(0, ctx.quality?.rain ?? 1)),
    { shared, sky, drip, streaks, drips, splash } = buildRain(ground, density, rand),
    boxMin = shared.uBoxMin.value,
    boxMax = shared.uBoxMax.value;
  let level = START_LEVEL,
    target = START_LEVEL,
    time = 0,
    driftX = 0,
    driftZ = 0,
    thunderIn = 10 + rand() * 15,
    flashT = 99,
    flash = (_t: number) => 0;

  const blowWind = (dt: number) => {
    const { scale, turn } = gust(time),
      c = Math.cos(turn),
      s = Math.sin(turn),
      wx = (WIND[0] * c - WIND[1] * s) * scale,
      wz = (WIND[0] * s + WIND[1] * c) * scale;
    shared.uWind.value.set(wx, 0, wz);
    // 着色器按盒子大小取周期，取模不改变画面，免得位移越积越大丢精度
    driftX = (driftX + wx * dt) % RAIN_BOX[0];
    driftZ = (driftZ + wz * dt) % RAIN_BOX[2];
    shared.uDrift.value.set(driftX, driftZ);
  };
  const thunder = (dt: number) => {
    thunderIn -= dt;
    flashT += dt;
    if (thunderIn <= 0) {
      thunderIn = 30 + rand() * 30;
      // 远雷多、近雷少
      const power = 0.25 + 0.75 * rand() ** 2;
      flash = lightning(rand, power);
      flashT = 0;
      ctx.events.emit(GameEvents.Thunder, { intensity: power });
    }
    shared.uFlash.value = flash(flashT) * level;
  };

  return {
    streaks,
    drips,
    splash,
    /** 雨量目标（0–1），当前雨量按 RAIN_EASE_S 的时间常数平滑地走过去。 */
    setRain(value: number): void {
      target = Math.min(1, Math.max(0, value));
    },
    get rainLevel() {
      return level;
    },
    update(dt: number): void {
      time += dt;
      level += (target - level) * Math.min(1, dt / RAIN_EASE_S);
      shared.uTime.value = time % TIME_WRAP;
      shared.uRain.value = level;
      streaks.visible = drips.visible = splash.visible = level > 0.01;
      syncInteriors(ctx, { boxMin, boxMax, drip, sky });
      blowWind(dt);
      thunder(dt);
    },
  };
};
