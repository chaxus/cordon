/**
 * 粒子系统：两层（受光的烟尘水滴、发光的火花）、最通用的四种特效（烟、扬尘、火花、水花）、武器特效
 * （曳光和水汽线 tracers.ts、敌人的枪口焰 muzzle.ts、弹壳 shells.ts）、弹着点（impacts.ts：弹孔 decals.ts、
 * 碎块 debris.ts）、爆炸（explosions.ts）和持续的烟火（emitters.ts）。
 * systems/fx.ts 的特效接口都转调这里。
 * 数值按真实的东西定，每个配方的注释写着依据。
 */
import { Group, Vector3 } from '../../three/binds';
import { createRng, sunConfig } from '../../core/prelude';
import { Frame, makeParticleAtlas } from './atlas';
import { createDebris, type DebrisBurst, type DebrisKind } from './debris';
import { createDecals, type DecalKind, type DecalOptions } from './decals';
import { createEmitters, type BorrowedLight, type EmitterKind } from './emitters';
import { createExplosions } from './explosions';
import { createImpacts } from './impacts';
import { createLayer } from './layer';
import { createMuzzle } from './muzzle';
import { createShells, type ShellDeps } from './shells';
import {
  Floor,
  G,
  Kind,
  Mode,
  ParticleStore,
  RADIANCE,
  Ramp,
  VISIBLE_K,
  emberColor,
} from './store';
import { createTracers, type TracerOptions } from './tracers';
import { between as betweenOf, coneDir } from './sample';

type Vec = { x: number; y: number; z: number };
type RGB = readonly [number, number, number];
interface Physics {
  raycast?: (
    origin: Vector3,
    dir: Vector3,
    dist: number,
  ) => { point: { y: number }; surface?: string } | null;
}
export interface SmokeOptions {
  size?: number;
  life?: number;
  /** 往上浮的加速度（m/s²），负的往下沉。 */
  rise?: number;
  rgb?: RGB;
  vel?: Vec | null;
  count?: number;
  /** 这团烟平均有多浓（0–1）。 */
  alpha?: number;
  /** 空气阻力（/s，速度往风速靠的快慢）；不给是 1（一团烟一秒左右跟上风）。 */
  drag?: number;
  /** 变稀的指数（浓度按半径的这个次方降）；不给是 1。烟尘多的浓烟取小一些，长大了还不透。 */
  thin?: number;
}

/** 两层各能放多少粒子：同时几十处弹着点、一两团爆炸烟也放得下。 */
const SMOKE_CAP = 1_600;
const GLOW_CAP = 1_000;
/** 相机的曝光时间（s）：拉长的火花、水滴按它算拖影长度（和雨丝一样，world/rain.ts）。 */
const SHUTTER = 1 / 30;
/** 火花：钢屑刚飞出来约 1,700–2,100 K（弹头、磨削撞钢），冷到 900 K 以下红光弱到看不见。 */
const SPARK_K = [1_700, 2_100] as const;
/**
 * 火花冷却的时间常数（s）：0.5–1 mm 的钢屑，1,800 K 上下主要靠辐射散热（换热系数 4εσT³ ≈ 1,000 W/m²K），
 * τ = ρ c d / (6 h) ≈ 0.3–0.7 s。
 */
const SPARK_COOL = [0.3, 0.7] as const;
/**
 * 一团烟起初的浓度要比它平均的浓度高：半径按 √t 长、浓度按 1 / 半径降，整个寿命里平均下来约是起初的 0.45，
 * 所以起初取平均浓度的 2.2 倍。
 */
const PUFF_PEAK = 2.2;

export const createParticles = (opts: {
  physics: Physics | undefined;
  wind: Vector3;
  /** 弹壳落地时（声音按它放）。 */
  onShellBounce?: ShellDeps['onBounce'];
  shellMaterial?: ShellDeps['material'];
  /** 相机位置（远处的弹着点少画一些、弹孔满了挤掉最远的）。 */
  camera?: () => Vec | null;
  /** 一下点光源的闪光（金属上的火花、电弧、爆炸）。 */
  flash?: (pos: Vec, color: number, intensity: number, distance: number, duration: number) => void;
  /** 借一盏常亮的点光源（火用）；没有空的返回 null。 */
  light?: () => BorrowedLight | null;
}) => {
  const rand = createRng(8_117),
    // 这个系统的随机数取区间（sample.ts 的 between 绑上自己的 rand）
    between = (a: number, b: number) => betweenOf(rand, a, b),
    smoke = new ParticleStore(SMOKE_CAP),
    glow = new ParticleStore(GLOW_CAP),
    atlas = makeParticleAtlas(),
    smokeLayer = createLayer('smoke', smoke, atlas),
    glowLayer = createLayer('glow', glow, atlas),
    root = new Group(),
    probe = new Vector3(),
    down = new Vector3(0, -1, 0),
    dir = new Vector3();
  root.name = 'particles';
  /** 物理世界的射线（弹壳、碎块量脚下的地面）。 */
  const raycast = (o: Vector3, d: Vector3, n: number) => opts.physics?.raycast?.(o, d, n) ?? null;
  root.add(smokeLayer.mesh, glowLayer.mesh);
  let time = 0;

  /** p 正下方 3 m 内的地面高；没有就当很低。 */
  const floorBelow = (p: Vec) => {
    probe.set(p.x, p.y + 0.1, p.z);
    try {
      return opts.physics?.raycast?.(probe, down, 3)?.point.y ?? -1e4;
    } catch {
      return -1e4;
    }
  };
  /** p（沿 n 挪开 8 cm，免得打到自己贴着的面）能不能被太阳照到。 */
  const sunVisible = (p: Vec, n: Vec) => {
    probe.set(p.x + n.x * 0.08, p.y + n.y * 0.08 + 0.05, p.z + n.z * 0.08);
    try {
      return !opts.physics?.raycast?.(probe, sunConfig.dir, 80);
    } catch {
      return true;
    }
  };
  /** 绕 axis（单位向量）、半顶角 halfAngle 的圆锥里均匀取一个方向（写进 dir）。 */
  const cone = (axis: Vec, halfAngle: number) => coneDir(axis, halfAngle, rand, dir);

  /** 烟：几团翻滚的烟，往上浮（rise）、跟着风走、一边转一边散开变淡。半径约 0.35 倍 size 起、长到 1.6 倍。 */
  const smokePuffs = (pos: Vec, o: SmokeOptions = {}, floorY = floorBelow(pos)) => {
    // 不给的按一团枪烟、弹着点扬起的烟：半径从约 0.3 m 长到 1.3 m，三秒散完，往上浮得慢，
    // 夹着尘土（混凝土粉和烟灰混着），是暖灰色
    const size = o.size ?? 0.8,
      life = o.life ?? 3,
      rgb = o.rgb ?? ([0.38, 0.37, 0.35] as const),
      f = smoke.f;
    for (let n = 0; n < (o.count ?? 2); n += 1) {
      const i = smoke.spawn(
        pos.x + between(-0.15, 0.15) * size,
        pos.y + between(-0.1, 0.15) * size,
        pos.z + between(-0.15, 0.15) * size,
        life * between(0.8, 1.2),
        0.35 * size,
      );
      f.vx[i] = o.vel?.x ?? 0;
      f.vy[i] = o.vel?.y ?? 0;
      f.vz[i] = o.vel?.z ?? 0;
      f.size1[i] = 1.6 * size * between(0.85, 1.15);
      // 变稀的指数 1：一团烟不是均匀的球，翻滚着往外长，中间的浓烟散得比均匀球（指数 2）慢得多
      f.thin[i] = o.thin ?? 1;
      [f.r[i], f.g[i], f.b[i]] = rgb;
      f.a[i] = Math.min(1, (o.alpha ?? 0.35) * PUFF_PEAK);
      f.fall[i] = -(o.rise ?? 0.5);
      f.drag[i] = o.drag ?? 1;
      f.swirl[i] = 0.6;
      f.rot[i] = rand() * 2 * Math.PI;
      // 一团半米的烟转一圈约十几秒（翻滚的线速度零点几米每秒除以半径）
      f.spin[i] = between(-0.4, 0.4);
      f.floorY[i] = floorY;
      smoke.u.frame[i] = Frame.Smoke + Math.floor(rand() * Frame.SmokeVariants);
    }
  };

  /**
   * 扬尘：从地面沿法线的锥里崩起一把细砂（约 0.1 mm）。按斯托克斯定律，这么大的砂粒速度弛豫时间约 0.08 s
   * （阻力 12 /s），末速 g / 12 ≈ 0.8 m/s：崩起来几十厘米就停住、往下沉、落地不动；再留一两团慢慢散开的尘雾。
   * scale 越大颗粒越多、越远；rgb 是尘的颜色。返回这一点照不照得到太阳。
   */
  const dust = (pos: Vec, normal: Vec, scale = 1, rgb: RGB = [0.4, 0.39, 0.37]) => {
    const floorY = floorBelow(pos),
      f = smoke.f,
      grains = Math.round(6 + 6 * scale);
    for (let n = 0; n < grains; n += 1) {
      const d = cone(normal, 0.9),
        speed = between(3, 8) * scale,
        tint = between(0.92, 1.08),
        i = smoke.spawn(
          pos.x + d.x * 0.01,
          pos.y + d.y * 0.01,
          pos.z + d.z * 0.01,
          between(0.6, 1.3),
          0.06 * scale,
        );
      f.vx[i] = d.x * speed;
      f.vy[i] = d.y * speed;
      f.vz[i] = d.z * speed;
      f.size1[i] = between(0.25, 0.4) * scale;
      f.thin[i] = 1;
      f.r[i] = rgb[0] * tint;
      f.g[i] = rgb[1] * tint;
      f.b[i] = rgb[2] * tint;
      f.a[i] = 0.85;
      f.drag[i] = 12;
      f.fall[i] = G;
      f.rot[i] = rand() * 2 * Math.PI;
      f.floorY[i] = floorY;
      smoke.u.floor[i] = Floor.Rest;
      smoke.u.frame[i] = Frame.Grit;
    }
    smokePuffs(
      pos,
      { size: 0.7 * scale, life: 3, rise: 0.1, rgb, count: 1 + Math.round(scale), alpha: 0.3 },
      floorY,
    );
    return sunVisible(pos, normal);
  };

  /**
   * 火花：钢屑从撞击点沿法线 60° 的锥里飞出，速度从 6 到 30 m/s 按对数均匀取（大多慢、少数很快）；
   * 受重力、落地弹起（恢复系数 0.35，库仑摩擦）；颜色和亮度按黑体随温度降（牛顿冷却，见 SPARK_COOL），
   * 寿命就是冷到 900 K 的时间。撞击点再闪一帧（约 3,000 K 的白光）。
   */
  const sparks = (pos: Vec, normal: Vec, count = 12) => {
    const floorY = floorBelow(pos),
      f = glow.f;
    for (let n = 0; n < count; n += 1) {
      const d = cone(normal, 1.05),
        speed = 6 * 5 ** rand(),
        t0 = between(SPARK_K[0], SPARK_K[1]),
        cool = between(SPARK_COOL[0], SPARK_COOL[1]),
        life = cool * Math.log((t0 - 300) / (VISIBLE_K - 300)),
        i = glow.spawn(pos.x, pos.y, pos.z, life, between(0.008, 0.015));
      f.vx[i] = d.x * speed;
      f.vy[i] = d.y * speed;
      f.vz[i] = d.z * speed;
      f.r[i] = f.g[i] = f.b[i] = RADIANCE;
      f.fall[i] = G;
      f.drag[i] = 0.4;
      f.temp0[i] = t0;
      f.cool[i] = cool;
      f.blur[i] = SHUTTER;
      f.floorY[i] = floorY;
      f.bounce[i] = 0.35;
      glow.u.mode[i] = Mode.Streak;
      glow.u.floor[i] = Floor.Bounce;
      glow.u.ramp[i] = Ramp.Ember;
      glow.u.frame[i] = Frame.Glow;
    }
    const flash = glow.spawn(pos.x, pos.y, pos.z, 1 / 60, 0.12),
      [r, g, b] = emberColor(3_000, 3_000);
    f.r[flash] = r * 8;
    f.g[flash] = g * 8;
    f.b[flash] = b * 8;
    glow.u.frame[flash] = Frame.Glow;
  };

  /** 一颗水珠：从 pos 沿 d 以 speed 飞出，落回水面就没了。 */
  const drop = (pos: Vec, d: Vec, speed: number, size: number) => {
    const f = smoke.f,
      i = smoke.spawn(pos.x, pos.y + 0.02, pos.z, 2, size);
    f.vx[i] = d.x * speed;
    f.vy[i] = d.y * speed;
    f.vz[i] = d.z * speed;
    f.r[i] = 0.75;
    f.g[i] = 0.8;
    f.b[i] = 0.82;
    f.a[i] = 0.9;
    f.fall[i] = G;
    f.drag[i] = 0.2;
    f.blur[i] = SHUTTER;
    f.floorY[i] = pos.y;
    smoke.u.mode[i] = Mode.Streak;
    smoke.u.floor[i] = Floor.Die;
    smoke.u.kind[i] = Kind.Liquid;
    smoke.u.frame[i] = Frame.Drop;
  };

  /** 涟漪：贴着水面从落点扩开到约 0.6 m（几厘米波长的水波，比雨点的涟漪传得远）。 */
  const ripple = (pos: Vec, scale: number) => {
    const f = smoke.f,
      i = smoke.spawn(pos.x, pos.y + 0.004, pos.z, 0.9, 0.06 * scale);
    f.size1[i] = 0.6 * scale;
    f.r[i] = 0.9;
    f.g[i] = 0.92;
    f.b[i] = 0.95;
    f.a[i] = 0.8;
    f.rot[i] = rand() * 2 * Math.PI;
    smoke.u.mode[i] = Mode.Flat;
    smoke.u.kind[i] = Kind.Liquid;
    smoke.u.frame[i] = Frame.Ripple;
  };

  /**
   * 水花：砸进水里溅起一圈水珠，沿竖直 40° 的锥飞出，初速按溅起的高度算（v = √(2gh)，h 5–35 cm × scale）；
   * 真的水珠只有几毫米，几米外不到一个像素，画成 1–2.6 cm（拖影和高光让人看到的就是这么大一点亮）。
   * jet 是子弹这样又小又快的东西入水：落点会弹起一柱水（沃辛顿射流），30 cm 到 1 m 高。
   */
  const splash = (pos: Vec, scale = 1, jet = false) => {
    const up = { x: 0, y: 1, z: 0 },
      drops = Math.round(6 + 10 * scale);
    for (let n = 0; n < drops; n += 1) {
      const speed = Math.sqrt(2 * G * between(0.05, 0.35) * scale);
      drop(pos, cone(up, 0.7), speed, between(0.01, 0.026) * Math.sqrt(scale));
    }
    if (jet)
      for (let n = 0; n < 8; n += 1)
        drop(pos, cone(up, 0.15), Math.sqrt(2 * G * between(0.3, 1)), between(0.02, 0.035));
    ripple(pos, scale);
    const mist = {
      size: 0.35 * scale,
      life: 0.8,
      rise: 0,
      rgb: [0.8, 0.82, 0.85] as const,
      count: 1,
      alpha: 0.12,
    };
    smokePuffs(pos, mist, pos.y);
  };

  const tracers = createTracers(glow, smoke),
    muzzle = createMuzzle(glow, between, (pos, vel, size) =>
      smokePuffs(pos, { size, life: 1.6, rise: 0.4, vel, count: 1, alpha: 0.2 }),
    ),
    shells = createShells({
      raycast,
      onBounce: opts.onShellBounce,
      material: opts.shellMaterial ?? null,
      // 刚打出来的弹壳一两百度，热空气带着一丝细烟往上走
      puff: (pos) =>
        smokePuffs(pos, { size: 0.08, life: 0.9, rise: 0.8, count: 1, alpha: 0.12 }, -1e4),
    });
  root.add(shells.mesh);
  const decals = createDecals(opts.camera ?? (() => null)),
    // 碎块掉进水里：溅起一点点水
    debris = createDebris(raycast, (pos) => splash(pos, 0.15)),
    burstDebris = (kind: DebrisKind, pos: Vec, toward: Vec, o: DebrisBurst) =>
      debris.burst(kind, pos, toward, { ...o, rand }),
    impacts = createImpacts({
      glow,
      rand,
      sparks,
      dust,
      smoke: (pos, o) => smokePuffs(pos, o),
      splash,
      decal: (pos, n, kind, d) => decals.add(pos, n, kind, { dir: d, rand }),
      debris: burstDebris,
      flash: opts.flash ?? (() => {}),
    });
  root.add(decals.mesh, ...debris.meshes);
  const emitters = createEmitters({
      smokeStore: smoke,
      glow,
      rand,
      smoke: smokePuffs,
      floorBelow,
      ripple,
      light: opts.light ?? (() => null),
    }),
    explosion = createExplosions({
      glow,
      rand,
      smoke: smokePuffs,
      sparks,
      debris: burstDebris,
      decal: (pos, n, kind, o) => decals.add(pos, n, kind, { ...o, rand }),
      floorBelow,
      flash: opts.flash ?? (() => {}),
      smolder: (pos, ttl, scale) => emitters.add(pos, 'smolder', ttl, scale),
    });

  return {
    root,
    smoke: smokePuffs,
    /** 一发子弹：从 from 飞到 to，每发一条水汽线、每几发一发曳光（tracers.ts）。 */
    tracer: (from: Vec, to: Vec, o?: TracerOptions) => tracers.fire(from, to, o),
    /** 枪口焰：枪口 pos、朝 dir（单位向量），scale 是枪的大小。 */
    muzzle,
    /** 抛一颗弹壳。 */
    shell: (pos: Vec, vel: Vec) => shells.eject(pos, vel, rand),
    /** 弹着点：p 处的表面法线 n、材料标签 surface、子弹方向 dir；enemy 是打中敌人的部位（impacts.ts）。 */
    impact: impacts.hit,
    /** 贴一个痕迹（弹孔、焦痕）；size 不给按这种痕迹的大小，shade 乘在颜色上，alpha 乘在覆盖度上。 */
    decal: (pos: Vec, n: Vec, kind: DecalKind, o: Omit<DecalOptions, 'rand'> = {}) =>
      decals.add(pos, n, kind, { ...o, rand }),
    /** 崩出一把碎块（debris.ts）。 */
    debris: burstDebris,
    /** 爆炸：size 是装药的倍数（explosions.ts）。 */
    explosion,
    /** 开一个持续的烟火（emitters.ts），返回能停掉、挪位置的把手。 */
    emitter: (pos: Vec, kind: EmitterKind, ttl = Infinity, scale = 1) =>
      emitters.add(pos, kind, ttl, scale),
    dust,
    sparks,
    splash,
    /** 推进 dt 秒、写实例数据。cam 是相机位置。 */
    update(dt: number, cam: Vec): void {
      time += dt;
      // 曳光这一帧的线段先生出来再 step：只活一帧的线段这样正好画一次
      tracers.update(dt);
      impacts.update(dt);
      emitters.update(dt);
      smoke.step(dt, opts.wind, time);
      glow.step(dt, opts.wind, time);
      shells.update(dt);
      debris.update(dt);
      smokeLayer.write(cam);
      glowLayer.write(cam);
    },
    clear(): void {
      smoke.clear();
      glow.clear();
      tracers.clear();
      shells.clear();
      debris.clear();
      impacts.clear();
      emitters.clear();
      decals.clear();
      smokeLayer.write({ x: 0, y: 0, z: 0 });
      glowLayer.write({ x: 0, y: 0, z: 0 });
    },
    stats: () => ({
      smoke: smoke.count,
      glow: glow.count,
      tracers: tracers.count,
      shells: shells.count,
      debris: debris.count,
      decals: decals.count,
    }),
  };
};
