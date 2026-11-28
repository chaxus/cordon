/**
 * 粒子的数据和模拟。
 *
 * 每个粒子一组数（按字段分开的定长数组，活着的粒子紧挨着排在前 count 个，死了拿最后一个补上）。每帧：
 * - 受力：空气阻力（时间常数 1 / drag，把粒子往风速拉）加重力 fall（向下为正，烟往上浮就是负的）。两者合起来的末速是
 *   风速 − (0, fall / drag, 0)，速度按指数精确地往末速靠（不管 dt 多大都不会冲过头）；再加旋涡；
 * - 碰到地面（floorY）按 floor 处理：消失、弹起（竖直按恢复系数，水平按库仑摩擦）、或停在地上；
 * - 炽热的颗粒（ramp = Ember）按牛顿冷却从 temp0 往环境温度降，颜色和亮度按普朗克定律算（emberColor）。
 * 满了的时候挤掉寿命走得最多的那个（新的弹着点总看得到）。
 */

/**
 * 怎么画：朝相机的方片、沿速度拉长的条、贴着平面的平片、给定两端的线段（nx、ny、nz 是从一端到另一端的向量，
 * 粒子位置是中点；曳光、弹道上的水汽这样形状由调用方算好的东西）。
 */
export const Mode = { Billboard: 0, Streak: 1, Flat: 2, Segment: 3 } as const;
/** 落地以后：不管、消失、弹起、停住。 */
export const Floor = { None: 0, Die: 1, Bounce: 2, Rest: 3 } as const;
/** 颜色怎么变：不变、炽热颗粒冷却。 */
export const Ramp = { None: 0, Ember: 1 } as const;
/** 片元着色器按什么材质算光：散射的烟尘、液体（菲涅耳和高光）。 */
export const Kind = { Haze: 0, Liquid: 1 } as const;

const FLOAT_FIELDS = [
  'px',
  'py',
  'pz',
  'vx',
  'vy',
  'vz',
  'age',
  'life',
  'size0',
  'size1',
  'thin',
  'r',
  'g',
  'b',
  'a',
  'drag',
  'fall',
  'swirl',
  'rot',
  'spin',
  'floorY',
  'bounce',
  'temp0',
  'cool',
  'blur',
  'nx',
  'ny',
  'nz',
  'fadeIn',
] as const;
const BYTE_FIELDS = ['frame', 'mode', 'floor', 'ramp', 'kind'] as const;
type FloatField = (typeof FLOAT_FIELDS)[number];
type ByteField = (typeof BYTE_FIELDS)[number];

/** 默认的淡入时间（s）：一下子冒出来会闪。只有一两帧的闪光（枪口焰、撞击的闪光）设成 0。 */
export const FADE_IN_S = 0.05;
/** 重力加速度（m/s²）。 */
export const G = 9.81;
/** 炽热的东西冷到这个温度（K）以下，红光弱到看不见（只剩 2,000 K 时的百万分之一）。 */
export const VISIBLE_K = 900;
/**
 * 黑体发光的亮度刻度：参考温度（2,000 K）时的亮度。场景是线性的高动态范围，晒着太阳的地面约 1；2,000 K 黑体的亮度
 * 约 10⁵ cd/m²，晒着太阳的混凝土约 10⁴，取 60（冷到 1,500 K 时约和地面一样亮）。火花、枪口焰、火、爆炸都用它。
 */
export const RADIANCE = 60;
/** 环境温度（K）：炽热颗粒冷到这附近就不发光了。 */
export const AMBIENT_K = 300;
/** 弹起时的库仑摩擦系数（钢屑、砂粒在混凝土上约 0.4）。 */
const FRICTION = 0.4;

export class ParticleStore {
  readonly cap: number;
  count = 0;
  readonly f: Record<FloatField, Float32Array>;
  readonly u: Record<ByteField, Uint8Array>;

  constructor(cap: number) {
    this.cap = cap;
    this.f = Object.fromEntries(FLOAT_FIELDS.map((k) => [k, new Float32Array(cap)])) as Record<
      FloatField,
      Float32Array
    >;
    this.u = Object.fromEntries(BYTE_FIELDS.map((k) => [k, new Uint8Array(cap)])) as Record<
      ByteField,
      Uint8Array
    >;
  }

  /**
   * 新加一个粒子，其余字段是默认值（不受力、白色、不透明、朝相机）。调用方再按下标改字段（store.f.vx[i] = …）。
   * 满了就挤掉寿命走得最多的那个。
   */
  spawn(x: number, y: number, z: number, life: number, size: number): number {
    const i = this.count < this.cap ? this.count++ : this.mostSpent(),
      f = this.f;
    for (const k of FLOAT_FIELDS) f[k][i] = 0;
    for (const k of BYTE_FIELDS) this.u[k][i] = 0;
    f.px[i] = x;
    f.py[i] = y;
    f.pz[i] = z;
    f.life[i] = Math.max(life, 1e-3);
    f.size0[i] = f.size1[i] = size;
    f.r[i] = f.g[i] = f.b[i] = f.a[i] = 1;
    f.floorY[i] = -1e4;
    f.ny[i] = 1;
    f.fadeIn[i] = FADE_IN_S;
    return i;
  }

  /** 寿命走得最多（age / life 最大）的那个。 */
  private mostSpent() {
    let best = 0,
      most = -1;
    for (let i = 0; i < this.count; i += 1) {
      const spent = this.f.age[i]! / this.f.life[i]!;
      if (spent > most) {
        most = spent;
        best = i;
      }
    }
    return best;
  }

  /** 把最后一个粒子挪到 i（i 死了）。 */
  private kill(i: number) {
    const last = --this.count;
    if (i === last) return;
    for (const k of FLOAT_FIELDS) this.f[k][i] = this.f[k][last]!;
    for (const k of BYTE_FIELDS) this.u[k][i] = this.u[k][last]!;
  }

  clear() {
    this.count = 0;
  }

  /** 推进 dt 秒。wind 是此刻的风（m/s），time 是总时间（旋涡跟着慢慢变）。 */
  step(dt: number, wind: { x: number; y: number; z: number }, time: number) {
    const f = this.f;
    const ca = Math.sin(time * 0.31);
    const cb = Math.cos(time * 0.23);
    const cc = Math.sin(time * 0.17 + 1);
    for (let i = this.count - 1; i >= 0; i -= 1) {
      const was = f.age[i]!,
        life = f.life[i]!,
        age = was + dt;
      // 每个粒子至少画一次：只活一两帧的闪光在帧之间生出来，头一步就到寿命也留着画这一帧（按寿命的一半画）
      if (age >= life && was > 0) {
        this.kill(i);
        continue;
      }
      f.age[i] = was > 0 ? age : Math.min(age, 0.5 * life);
      this.move(i, dt, wind, ca, cb, cc);
      if (!this.land(i)) this.kill(i);
    }
  }

  /** 受力、移动、转。 */
  private move(
    i: number,
    dt: number,
    wind: { x: number; y: number; z: number },
    ca: number,
    cb: number,
    cc: number,
  ) {
    const f = this.f,
      drag = f.drag[i]!,
      decay = Math.exp(-drag * dt);
    let vx: number, vy: number, vz: number;
    if (drag > 1e-4) {
      // 末速 = 风速 − 重力 / 阻力；速度按 e^(−drag·dt) 精确地靠过去
      const ty = wind.y - f.fall[i]! / drag;
      vx = wind.x + (f.vx[i]! - wind.x) * decay;
      vy = ty + (f.vy[i]! - ty) * decay;
      vz = wind.z + (f.vz[i]! - wind.z) * decay;
    } else {
      vx = f.vx[i]!;
      vy = f.vy[i]! - f.fall[i]! * dt;
      vz = f.vz[i]!;
    }
    const sw = f.swirl[i]!;
    if (sw > 0) {
      // 旋涡：ABC 流（Arnold–Beltrami–Childress，无散度），零分配内联计算
      const k = 1.1;
      const sx = Math.sin(k * f.px[i]!);
      const cx = Math.cos(k * f.px[i]!);
      const sy = Math.sin(k * f.py[i]!);
      const cy = Math.cos(k * f.py[i]!);
      const sz = Math.sin(k * f.pz[i]!);
      const cz = Math.cos(k * f.pz[i]!);
      const swDt = sw * dt;
      vx += (ca * sz + cc * cy) * swDt;
      vy += (cb * sx + ca * cz) * swDt;
      vz += (cc * sy + cb * cx) * swDt;
    }
    f.px[i] = f.px[i]! + vx * dt;
    f.py[i] = f.py[i]! + vy * dt;
    f.pz[i] = f.pz[i]! + vz * dt;
    f.vx[i] = vx;
    f.vy[i] = vy;
    f.vz[i] = vz;
    f.rot[i] = f.rot[i]! + f.spin[i]! * dt;
  }

  /** 碰地面。返回 false 是该消失了。 */
  private land(i: number) {
    const f = this.f,
      floor = this.u.floor[i]!;
    if (floor === Floor.None || f.py[i]! >= f.floorY[i]!) return true;
    if (floor === Floor.Die) return false;
    f.py[i] = f.floorY[i]!;
    if (floor === Floor.Rest) {
      f.vx[i] = f.vy[i] = f.vz[i] = 0;
      return true;
    }
    const vn = f.vy[i]!;
    if (vn >= 0) return true;
    // 弹起：法向速度按恢复系数反向；切向速度被摩擦减掉 μ(1 + e)|vn|（库仑摩擦的冲量），减到 0 为止
    const e = f.bounce[i]!,
      vt = Math.hypot(f.vx[i]!, f.vz[i]!),
      keep = vt > 1e-5 ? Math.max(0, vt - FRICTION * (1 + e) * -vn) / vt : 0;
    f.vy[i] = -vn * e;
    f.vx[i] = f.vx[i]! * keep;
    f.vz[i] = f.vz[i]! * keep;
    return true;
  }

  /** 炽热颗粒此刻的温度（K）：牛顿冷却，时间常数 cool 秒。 */
  temperature(i: number) {
    const f = this.f;
    return (
      AMBIENT_K + (f.temp0[i]! - AMBIENT_K) * Math.exp(-f.age[i]! / Math.max(f.cool[i]!, 1e-3))
    );
  }
}

/** 普朗克定律：波长 nm、温度 K 处的光谱辐亮度（相对值，没乘常数）。 */
const planck = (nm: number, kelvin: number) => {
  const l = nm * 1e-9;
  return 1 / (l ** 5 * (Math.exp(1.4388e-2 / (l * kelvin)) - 1));
};
const L_R = 610e-9;
const L_G = 550e-9;
const L_B = 465e-9;
const INV_L5_R = 1 / L_R ** 5;
const INV_L5_G = 1 / L_G ** 5;
const INV_L5_B = 1 / L_B ** 5;
const C2_R = 1.4388e-2 / L_R;
const C2_G = 1.4388e-2 / L_G;
const C2_B = 1.4388e-2 / L_B;
const PLANCK_REF_2000 = planck(610, 2_000);

/** 零分配版本：把黑体色直接乘到 out[offset..offset+2] 上。 */
export const mulEmberColorInto = (
  kelvin: number,
  refK: number,
  out: Float32Array,
  offset: number,
): void => {
  const invRef = 1 / (refK === 2_000 ? PLANCK_REF_2000 : planck(610, refK));
  const invK = 1 / kelvin;
  out[offset]! *= (INV_L5_R / (Math.exp(C2_R * invK) - 1)) * invRef;
  out[offset + 1]! *= (INV_L5_G / (Math.exp(C2_G * invK) - 1)) * invRef;
  out[offset + 2]! *= (INV_L5_B / (Math.exp(C2_B * invK) - 1)) * invRef;
};

/**
 * 黑体的颜色：红 610 nm、绿 550 nm、蓝 465 nm 三个波长上的光谱辐亮度，除以参考温度 refK 在红色上的值。
 * 颜色和亮度一起由温度定：2,000 K 是亮橙，冷到 900 K 时红光只剩 2,000 K 的百万分之一（看不见了）。
 */
export const emberColor = (kelvin: number, refK: number): [number, number, number] => {
  const invRef = 1 / (refK === 2_000 ? PLANCK_REF_2000 : planck(610, refK));
  const invK = 1 / kelvin;
  return [
    (INV_L5_R / (Math.exp(C2_R * invK) - 1)) * invRef,
    (INV_L5_G / (Math.exp(C2_G * invK) - 1)) * invRef,
    (INV_L5_B / (Math.exp(C2_B * invK) - 1)) * invRef,
  ];
};
/** 黑体色（按最亮的通道归一）转成 0xRRGGBB（点光源的颜色）。 */
export const kelvinHex = (kelvin: number) => {
  const [r, g, b] = emberColor(kelvin, kelvin),
    k = 255 / Math.max(r, g, b);
  return (Math.round(r * k) << 16) | (Math.round(g * k) << 8) | Math.round(b * k);
};
