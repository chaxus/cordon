/**
 * 弹道：每发子弹留一条水汽线，曳光弹再画一条发光的线。
 *
 * - 子弹按真实的速度飞（步枪弹出膛约 900 m/s），弹头到哪里由飞出去的时间算；
 * - 曳光：弹底的曳光剂（锶盐）出膛后一小段才烧旺，橙红色。一帧里弹头扫过一长段（900 m/s × 这一帧的时长），
 *   画面上就是这一段：同样的光摊在这一长段上，线的亮度是"火焰亮度 × 火焰长 / 扫过的长度"，前后帧首尾相接不留空；
 *   扫过以后的那段按残影（AFTERGLOW）指数变暗，人眼和相机都会留下这样一条拖尾，所以弹道 50 m 只飞两三帧也看得清；
 *   弹头上再画这一瞬间的火焰本身（原亮度，比天光下的地面亮上百倍，后期的辉光让它像真的曳光一样刺眼）；
 * - 水汽：子弹扰动潮湿的空气，弹道上留一条很淡的白线，受光、跟风飘、零点几秒里散开。每发都有。
 * 哪一发是曳光弹由开枪的一方定（弹匣、弹链怎么装），这里只管画。
 * 每帧把这一帧该画的线段放进粒子层：曳光是只活一帧的发光线段，水汽是弹头经过时铺下、自己慢慢散的受光线段。
 */
import { smoothstep } from '../../core/prelude';
import { EMBER_REF_K } from './layer';
import { Frame } from './atlas';
import { Kind, Mode, emberColor, type ParticleStore } from './store';

type Vec = { x: number; y: number; z: number };

export interface TracerOptions {
  /** 这一发是不是曳光弹；不给是（每发都画发光的线）。 */
  tracer?: boolean;
  /** 曳光火焰粗细的倍数（大口径的炮弹取大于 1）。 */
  width?: number;
  /** false：不留水汽线。 */
  trail?: boolean;
}

/** 弹头的速度（m/s）：5.56 mm 步枪弹出膛约 900–990 m/s，飞出几十米后约 900。 */
const MUZZLE_V = 900;
/** 残影衰减的时间常数（s）：人眼的余像和相机的拖影都在一两帧到零点一秒这个量级。 */
const AFTERGLOW = 0.1;
/** 残影画到原亮度的 e⁻⁴（约 2%）为止，再往后看不出来。 */
const AFTERGLOW_SPAN = 4 * AFTERGLOW;
/**
 * 曳光剂由发射药的燃气点着，出膛后要飞一小段才烧旺：1 m 内还看不到，5 m 外烧满。
 * （专门的"暗点火"曳光弹要飞一百多米才亮，是给夜视仪用的，步枪弹匣里的普通曳光弹不是这种。）
 */
const IGNITE = [1, 5] as const;
/**
 * 曳光火焰：锶盐的火焰约 2,200 K，偏红（锶的发射谱在 600–680 nm）；火焰从弹底往后拖约 0.3 m，半径约 1 cm；
 * 亮度按和火花一样的黑体刻度（参考温度时 60），曳光剂的火焰发射率取 0.8。
 */
const FLAME_K = 2_200;
const FLAME_RADIANCE = 60 * 0.8;
const FLAME_LEN = 0.3;
const FLAME_R = 0.01;
/** 锶的红：在黑体的颜色上再压绿和蓝。 */
const STRONTIUM = [1, 0.62, 0.45] as const;
/** 残影画成几段（每段亮度按它中点的时间算）。 */
const AFTERGLOW_PIECES = 6;
/** 亮度低于这个就不画了（场景里天光下的地面是 1）。 */
const INVISIBLE = 1e-3;
/**
 * 水汽线：弹头后面的湍流尾迹，从 1 cm 粗散到 8 cm，零点三秒里散掉；每段多长（m）、从多远开始（枪口的燃气先把这一截吹开）、
 * 画多远（m）、多浓（淡得几乎只在逆光、暗背景前看得出）、什么颜色（水汽的白，略暗于纯白的散射体）。
 */
const VAPOR = {
  step: 2.5,
  from: 1,
  reach: 30,
  alpha: 0.08,
  life: 0.3,
  r0: 0.01,
  r1: 0.08,
  tint: 0.85,
};
/** 只活一帧的线段的寿命：比任何一帧都短，下一次 step 就收走。 */
const ONE_FRAME = 1e-3;

const CAP = 64;

interface Round {
  from: Vec;
  dir: Vec;
  length: number;
  age: number;
  width: number;
  /** 水汽线已经铺到多远（m）。 */
  laid: number;
  tracer: boolean;
  trail: boolean;
}

export const createTracers = (glow: ParticleStore, haze: ParticleStore) => {
  const pool: Round[] = Array.from({ length: CAP }, () => ({
      from: { x: 0, y: 0, z: 0 },
      dir: { x: 0, y: 0, z: 0 },
      length: 0,
      age: 0,
      width: 1,
      laid: 0,
      tracer: false,
      trail: true,
    })),
    flame = emberColor(FLAME_K, EMBER_REF_K).map((c, k) => c * STRONTIUM[k]! * FLAME_RADIANCE);
  let count = 0;

  /** 一段线段：沿弹道从 a 到 b（m）。 */
  const segment = (store: ParticleStore, r: Round, a: number, b: number, life: number) => {
    const mid = (a + b) / 2,
      len = b - a,
      f = store.f,
      j = store.spawn(
        r.from.x + r.dir.x * mid,
        r.from.y + r.dir.y * mid,
        r.from.z + r.dir.z * mid,
        life,
        FLAME_R,
      );
    f.nx[j] = r.dir.x * len;
    f.ny[j] = r.dir.y * len;
    f.nz[j] = r.dir.z * len;
    f.fadeIn[j] = 0;
    store.u.mode[j] = Mode.Segment;
    store.u.frame[j] = Frame.Line;
    return j;
  };

  /** 弹头经过的地方铺上水汽。 */
  const layVapor = (r: Round, head: number) => {
    const end = Math.min(head, r.length, VAPOR.reach),
      f = haze.f;
    while (r.laid < end) {
      const a = r.laid,
        b = Math.min(a + VAPOR.step, end),
        j = segment(haze, r, a, b, VAPOR.life);
      r.laid = b;
      f.size0[j] = VAPOR.r0;
      f.size1[j] = VAPOR.r1;
      f.thin[j] = 1;
      f.r[j] = f.g[j] = f.b[j] = VAPOR.tint;
      f.a[j] = VAPOR.alpha;
      f.drag[j] = 1;
      haze.u.kind[j] = Kind.Haze;
    }
  };

  /** 曳光剂在弹道 s（m）处烧到几成。 */
  const ignited = (s: number) => smoothstep(IGNITE[0], IGNITE[1], s);

  /** 一段只活一帧的曳光：level 是火焰亮度的倍数。 */
  const flameSegment = (r: Round, a: number, b: number, level: number) => {
    if (level < INVISIBLE || b <= a) return;
    const f = glow.f,
      j = segment(glow, r, a, b, ONE_FRAME);
    f.size0[j] = f.size1[j] = FLAME_R * r.width;
    f.r[j] = flame[0]! * level;
    f.g[j] = flame[1]! * level;
    f.b[j] = flame[2]! * level;
  };

  /**
   * 一发曳光此刻要画的：这一帧扫过的那段（整段一样亮）、更早扫过的那段（按残影分几段变暗）、
   * 还在飞的话弹头上的火焰。frame 是这一帧的时长。
   */
  const drawTracer = (r: Round, frame: number) => {
    const t = r.age,
      head = Math.min(MUZZLE_V * t, r.length),
      sweepFrom = Math.max(0, Math.min(MUZZLE_V * (t - frame), r.length)),
      // 同样的光摊开在这一帧扫过的长度上
      line = (FLAME_LEN / Math.max(MUZZLE_V * frame, FLAME_LEN)) * r.width;
    flameSegment(r, sweepFrom, head, line * ignited((sweepFrom + head) / 2));
    const tail = Math.max(IGNITE[0], MUZZLE_V * (t - frame - AFTERGLOW_SPAN));
    if (sweepFrom > tail) {
      const step = (sweepFrom - tail) / AFTERGLOW_PIECES;
      for (let k = 0; k < AFTERGLOW_PIECES; k += 1) {
        const a = tail + k * step,
          mid = a + step / 2,
          // 这一点被扫过以后又过了多久
          since = t - frame - mid / MUZZLE_V;
        flameSegment(r, a, a + step, line * ignited(mid) * Math.exp(-since / AFTERGLOW));
      }
    }
    if (MUZZLE_V * t < r.length)
      flameSegment(r, Math.max(0, head - FLAME_LEN), head, ignited(head) * r.width);
  };

  return {
    /** 打一发：从 from 飞到 to（打中的点，或者射程的尽头）。 */
    fire(from: Vec, to: Vec, o: TracerOptions = {}) {
      const dx = to.x - from.x,
        dy = to.y - from.y,
        dz = to.z - from.z,
        d = Math.hypot(dx, dy, dz);
      if (!(d > 0.05)) return;
      // 满了挤掉最早打出去的那发（残影快没了）
      let i = 0;
      if (count < CAP) i = count++;
      else for (let k = 1; k < count; k += 1) if (pool[k]!.age > pool[i]!.age) i = k;
      const r = pool[i]!;
      r.from.x = from.x;
      r.from.y = from.y;
      r.from.z = from.z;
      r.dir.x = dx / d;
      r.dir.y = dy / d;
      r.dir.z = dz / d;
      r.length = d;
      r.age = 0;
      r.laid = VAPOR.from;
      r.width = Math.max(0.25, o.width ?? 1);
      r.tracer = o.tracer ?? true;
      r.trail = o.trail ?? true;
    },
    /** 推进 dt 秒，把这一帧的线段放进两个粒子层（在粒子层 step 之前调用，只活一帧的线段正好画一次）。 */
    update(dt: number) {
      // 暂停的帧（dt 为 0）不画：只活一帧的线段要等下一次 step 才收走，会叠在一起
      if (!(dt > 0)) return;
      for (let i = count - 1; i >= 0; i -= 1) {
        const r = pool[i]!;
        r.age += dt;
        if (r.trail) layVapor(r, MUZZLE_V * r.age);
        if (r.tracer) drawTracer(r, dt);
        // 弹头到了、残影也淡完了：和最后一发换个位置
        if (r.age - r.length / MUZZLE_V > AFTERGLOW_SPAN) {
          pool[i] = pool[--count]!;
          pool[count] = r;
        }
      }
    },
    clear() {
      count = 0;
    },
    get count() {
      return count;
    },
  };
};
