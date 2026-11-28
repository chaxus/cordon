/**
 * 持续的烟火：开了以后一直冒，直到停掉或者到时间。
 *
 * - steam：通风口、管道漏出的水汽，白，往上冲一点就散掉（水汽一离开管口就和冷空气混合、凝成雾、再蒸发）；
 * - smolder：烧过的残骸冒的细黑烟，偶尔崩出一颗火星；
 * - embers：往上飘的火星（还在烧的炭粒，被热空气带着打旋，烧完以后很快冷下去）；
 * - fire：一团火，上面带着烟，配一盏忽明忽暗的灯；
 * - drip：屋檐、管道往下滴的水，落到地上一圈涟漪。
 * 发射按时间累计（帧率高低都是一样多），scale 放大尺寸和数量。同时最多 CAP 个，满了挤掉最早开的。
 */
import { Frame } from './atlas';
import type { SmokeOptions } from './index';
import { layered } from '../../world/noise';
import {
  Floor,
  G,
  Kind,
  Mode,
  RADIANCE,
  Ramp,
  VISIBLE_K,
  emberColor,
  kelvinHex,
  type ParticleStore,
} from './store';
import { TAU, between } from './sample';

type Vec = { x: number; y: number; z: number };

export type EmitterKind = 'steam' | 'smolder' | 'embers' | 'fire' | 'drip';
export const EMITTER_KINDS: readonly EmitterKind[] = ['steam', 'smolder', 'embers', 'fire', 'drip'];
export const isEmitterKind = (kind: string): kind is EmitterKind =>
  (EMITTER_KINDS as readonly string[]).includes(kind);

/** 一盏借来的点光源（火用）：设颜色、亮度、照多远、位置，用完还回去。 */
export interface BorrowedLight {
  set(color: number, intensity: number, distance: number, pos: Vec): void;
  release(): void;
}

export interface EmitterDeps {
  smokeStore: ParticleStore;
  glow: ParticleStore;
  rand: () => number;
  smoke: (pos: Vec, o: SmokeOptions, floorY?: number) => void;
  floorBelow: (p: Vec) => number;
  /** 一圈涟漪（落水的水滴）。 */
  ripple: (pos: Vec, scale: number) => void;
  /** 借一盏常亮的点光源（没有空的返回 null）。 */
  light: () => BorrowedLight | null;
}

/** 外面拿到的把手：停掉、挪位置。 */
export interface EmitterHandle {
  readonly active: boolean;
  readonly pos: Vec;
  stop(): void;
  setPos(pos: Vec): void;
}

/** 同时最多开几个（每次贴地爆炸都开一个 smolder）。 */
const CAP = 32;
/**
 * 每种多久发一次（s，scale 为 1）：
 * - steam：每团冲出管口约 1.6 m/s，要连成一股，前后两团的间距不能超过一团的半径（约 0.15 m）：约 0.09 s 一团；
 * - smolder：残骸的细烟是一缕一缕的，0.35 s 一团就连得上（上升慢）；
 * - embers：一小堆火每秒崩出两三颗火星；
 * - fire：每次火焰的鼓动（见 puffHz）甩出五六团火，size 1 时约 0.07 s 一团；
 * - drip：屋檐、管道滴水约 1 s 一滴。
 */
const EVERY: Record<EmitterKind, number> = {
  steam: 0.09,
  smolder: 0.35,
  embers: 0.4,
  fire: 0.07,
  drip: 1,
};
/** 发射间隔最短多少（s）：scale 再大也不会一帧里发出成千上万团。 */
const MIN_EVERY = 0.005;
/** 火：火焰的温度（K，木头、油池火实测峰值约 1,100–1,400 K）、发射率（火焰薄，带碳黑）、底部直径（m，scale 1）。 */
const FLAME_K = 1_300;
const FLAME_EMISSIVITY = 0.6;
const FLAME_D = 0.3;
/**
 * 火焰的鼓动频率（Hz）：池火的火焰按 f ≈ 1.5 / √D 一鼓一鼓地往上甩（Cetegen 和 Ahmed 1993 年的经验式，
 * D 是火的直径，m）。火光的明暗跟着它变，再叠一点平滑的噪声（不是规则的正弦）。
 */
const puffHz = (diameter: number) => 1.5 / Math.sqrt(diameter);
/** 火光：亮度（size 1）、照多远（m）、明暗起伏的幅度（±）；灯放在火焰中段（火焰高约 2 倍底径，取一半）。 */
const FIRE_LIGHT = { intensity: 6, distance: 7, swing: 0.3 } as const;
/** 借不到灯时，每隔多久（s）再试一次（爆炸、枪口焰的灯熄了就空出来）。 */
const LIGHT_RETRY = 1;
/**
 * 火星：还在烧的炭粒保持约 1,000–1,200 K，烧 1–3 s（这期间按很慢的"冷却"近似它的明暗起伏），烧完以后冷得很快
 * （零点几毫米的炭粒，几十毫秒）。
 */
const EMBER_K = [1_000, 1_200] as const;
const EMBER_BURN = [1, 3] as const;

interface Emitter extends EmitterHandle {
  active: boolean;
  kind: EmitterKind;
  pos: Vec;
  age: number;
  ttl: number;
  scale: number;
  due: number;
  floorY: number;
  lamp: BorrowedLight | null;
  retry: number;
  seed: number;
  /** 还没落地的水滴：什么时候落地（按这个发射器的 age）、落在哪。 */
  landing: { at: number; x: number; y: number; z: number }[];
}

export const createEmitters = (deps: EmitterDeps) => {
  const { glow, rand } = deps,
    span = (a: number, b: number) => between(rand, a, b),
    live: Emitter[] = [],
    fireHex = kelvinHex(FLAME_K),
    flame = emberColor(FLAME_K, 2_000).map((c) => c * RADIANCE * FLAME_EMISSIVITY);

  /** 一颗往上飘的火星：带着热气流往上，打旋，烧完就暗下去。 */
  const ember = (p: Vec, s: number) => {
    const f = glow.f,
      burn = span(EMBER_BURN[0], EMBER_BURN[1]),
      t0 = span(EMBER_K[0], EMBER_K[1]),
      i = glow.spawn(p.x + span(-0.08, 0.08) * s, p.y, p.z + span(-0.08, 0.08) * s, burn, 0.005);
    f.vx[i] = span(-0.15, 0.15);
    f.vy[i] = span(0.6, 1.6);
    f.vz[i] = span(-0.15, 0.15);
    // 炭粒很轻，被热气流托着上浮
    f.fall[i] = -1;
    f.drag[i] = 1.5;
    f.swirl[i] = 1.5;
    f.r[i] = f.g[i] = f.b[i] = RADIANCE;
    f.temp0[i] = t0;
    // 烧的这段时间温度大致不变：取一个比寿命长得多的时间常数，寿命到头时也只降到 VISIBLE_K 上下
    f.cool[i] = burn / Math.log((t0 - 300) / (VISIBLE_K - 300));
    f.blur[i] = 1 / 30;
    glow.u.mode[i] = Mode.Streak;
    glow.u.ramp[i] = Ramp.Ember;
    glow.u.frame[i] = Frame.Glow;
  };

  /** 一团火焰：烟团的轮廓，往上蹿、变小、变暗（火焰的尖往上收）。 */
  const lobe = (p: Vec, s: number) => {
    const f = glow.f,
      a = rand() * TAU,
      out = 0.4 * FLAME_D * s * Math.sqrt(rand()),
      i = glow.spawn(
        p.x + Math.cos(a) * out,
        p.y + 0.05,
        p.z + Math.sin(a) * out,
        span(0.3, 0.5),
        0.7 * FLAME_D * s,
      );
    f.size1[i] = 0.25 * FLAME_D * s;
    f.vy[i] = span(0.8, 1.6);
    f.fall[i] = -5;
    f.drag[i] = 2;
    f.swirl[i] = 1;
    const t = span(0.95, 1.08);
    f.r[i] = flame[0]! * t;
    f.g[i] = flame[1]! * t;
    f.b[i] = flame[2]! * t;
    f.rot[i] = rand() * TAU;
    f.spin[i] = span(-3, 3);
    glow.u.frame[i] = Frame.Smoke + Math.floor(rand() * Frame.SmokeVariants);
  };

  /** 一颗水滴从发射器落到地面，落地时间按自由落体算，记下到时候在哪画涟漪；脚下没有地面就不滴。 */
  const drop = (e: Emitter) => {
    if (e.floorY < -1e3) return;
    const s = deps.smokeStore,
      f = s.f,
      h = Math.max(0.05, e.pos.y - e.floorY),
      fall = Math.sqrt((2 * h) / G),
      i = s.spawn(e.pos.x, e.pos.y, e.pos.z, fall + 0.1, 0.004 * e.scale);
    f.fall[i] = G;
    f.blur[i] = 1 / 30;
    f.r[i] = 0.75;
    f.g[i] = 0.8;
    f.b[i] = 0.82;
    f.a[i] = 0.9;
    f.floorY[i] = e.floorY;
    s.u.mode[i] = Mode.Streak;
    s.u.floor[i] = Floor.Die;
    s.u.kind[i] = Kind.Liquid;
    s.u.frame[i] = Frame.Drop;
    e.landing.push({ at: e.age + fall, x: e.pos.x, y: e.floorY, z: e.pos.z });
  };

  /** 按种类发一次。 */
  const emit = (e: Emitter) => {
    const s = e.scale,
      p = e.pos;
    switch (e.kind) {
      case 'steam':
        deps.smoke(
          { x: p.x, y: p.y, z: p.z },
          {
            size: 0.4 * s,
            life: span(1, 1.6),
            rise: 1,
            rgb: [0.85, 0.86, 0.88],
            count: 1,
            alpha: 0.25,
            vel: { x: span(-0.1, 0.1), y: span(1.2, 2), z: span(-0.1, 0.1) },
          },
          e.floorY,
        );
        return;
      case 'smolder':
        deps.smoke(
          { x: p.x, y: p.y, z: p.z },
          {
            size: 0.45 * s,
            life: span(2.5, 4),
            rise: 0.8,
            rgb: [0.1, 0.095, 0.09],
            count: 1,
            alpha: 0.5,
            vel: { x: 0, y: 0.4, z: 0 },
          },
          e.floorY,
        );
        if (rand() < 0.2) ember(p, s);
        return;
      case 'embers':
        ember(p, s);
        return;
      case 'fire':
        lobe(p, s);
        // 火焰上面带着烟（每四团火一团烟），偶尔崩出一颗火星
        if (rand() < 0.25)
          deps.smoke(
            { x: p.x, y: p.y + 1.5 * FLAME_D * s, z: p.z },
            {
              size: 0.4 * s,
              life: span(2, 3),
              rise: 1.2,
              rgb: [0.2, 0.19, 0.18],
              count: 1,
              alpha: 0.35,
            },
            e.floorY,
          );
        if (rand() < 0.1) ember({ x: p.x, y: p.y + FLAME_D * s, z: p.z }, s);
        return;
      case 'drip':
        drop(e);
        return;
    }
  };

  const stopAt = (e: Emitter) => {
    e.active = false;
    e.lamp?.release();
    e.lamp = null;
    const k = live.indexOf(e);
    if (k >= 0) live.splice(k, 1);
  };

  /** 火的灯：亮度跟着火焰的鼓动起伏（鼓动频率加一点平滑噪声）。 */
  const lightUp = (e: Emitter, dt: number) => {
    if (!e.lamp && (e.retry -= dt) <= 0) {
      e.lamp = deps.light();
      e.retry = LIGHT_RETRY;
    }
    if (!e.lamp) return;
    const hz = puffHz(FLAME_D * e.scale),
      beat = 0.5 * Math.sin(TAU * hz * e.age) + layered(e.age * hz * 1.7, e.seed, 77, 2),
      level = 1 + FIRE_LIGHT.swing * Math.max(-1, Math.min(1, beat));
    e.lamp.set(fireHex, FIRE_LIGHT.intensity * e.scale * level, FIRE_LIGHT.distance * e.scale, {
      x: e.pos.x,
      y: e.pos.y + FLAME_D * e.scale,
      z: e.pos.z,
    });
  };

  return {
    /** 在 pos 开一个 kind，ttl 秒后自己停（不给或不是正数就一直冒），scale 放大尺寸和数量（不是正数按 1）。 */
    add(pos: Vec, kind: EmitterKind, ttl = Infinity, scale = 1): EmitterHandle {
      if (live.length >= CAP) stopAt(live[0]!);
      const e: Emitter = {
        active: true,
        kind,
        pos: { x: pos.x, y: pos.y, z: pos.z },
        age: 0,
        ttl: ttl > 0 ? ttl : Infinity,
        scale: scale > 0 && Number.isFinite(scale) ? scale : 1,
        due: 0,
        floorY: deps.floorBelow(pos),
        lamp: null,
        retry: 0,
        seed: Math.floor(rand() * 1e6),
        landing: [],
        stop: () => stopAt(e),
        setPos: (p: Vec) => {
          e.pos.x = p.x;
          e.pos.y = p.y;
          e.pos.z = p.z;
          e.floorY = deps.floorBelow(p);
        },
      };
      live.push(e);
      return e;
    },
    update(dt: number) {
      for (let k = live.length - 1; k >= 0; k -= 1) {
        const e = live[k]!;
        e.age += dt;
        if (e.age > e.ttl) {
          stopAt(e);
          continue;
        }
        // 数量和大小一起按 scale 放大：发射间隔除以 scale
        const every = Math.max(MIN_EVERY, EVERY[e.kind] / e.scale);
        while (e.due <= e.age) {
          emit(e);
          e.due += every * span(0.6, 1.4);
        }
        while (e.landing.length > 0 && e.landing[0]!.at <= e.age)
          deps.ripple(e.landing.shift()!, 0.25);
        if (e.kind === 'fire') lightUp(e, dt);
      }
    },
    clear() {
      while (live.length > 0) stopAt(live[live.length - 1]!);
    },
    get count() {
      return live.length;
    },
  };
};
