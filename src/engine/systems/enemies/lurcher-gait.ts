/**
 * 扑击机的步态和腿 IK（敌人 AI 9d-1）。。
 *
 * 步态：一个相位时钟带着四条腿走对角小跑（左前和右后一组、右前和左后一组，差半个周期）。
 * - 每条腿在一个周期里先撑地 duty、再摆动 1 − duty。走得慢撑地久，四条腿有一段时间同时着地；跑起来 duty 降到一半。
 * - 步频按速度和步长定。转身也算速度：原地转身也要倒腾脚。
 * - 落脚点用 Raibert 的办法：摆完那一刻髋的中立位置，再往前放半个撑地时长 × 速度。这样撑地的中间正好在髋下面，走得稳。
 *   摆动的前 70% 里，落点跟着身体的速度和转向一直更新，急转、急停时脚跟得上。
 * - 摆动的水平轨迹用最小加加速度曲线（10s³ − 15s⁴ + 6s⁵，起止的速度和加速度都是 0），高度是 16s²(1 − s)² 的鼓包。
 * - 停下来以后，脚还没回到中立位置就慢慢倒腾到位；到位了、又正好四条腿都撑地，时钟就停下。
 *
 * 机身姿态：用四只脚的高度在机身坐标里拟合一个平面（最小二乘），平面的坡度就是俯仰和横滚，跟着地形走。
 *
 * 腿 IK：髋外展（绕前后轴）→ 大腿 → 小腿，三个关节，解析解，推导写在 solveLeg 里。
 * 伸到最直之前留一段软限位，膝盖不会在伸直的一瞬间"啪"地弹一下。
 */

interface Vec {
  x: number;
  y: number;
  z: number;
}

/** 腿的尺寸（weapon/enemy-models.ts 的 LURCHER_DIMS 就是这个形状）。 */
export interface LegDims {
  hipX: number;
  hipY: number;
  hipZ: number;
  l0: number;
  thighLen: number;
  shinLen: number;
  footX: number;
  footZ: readonly number[];
  side: readonly number[];
  fore: readonly number[];
  footR: number;
}

export interface LegAngles {
  abd: number;
  hip: number;
  knee: number;
  /** 髋到脚的距离占两节腿长之和的比例（伸得多直）。 */
  reach: number;
}

/** 软限位：伸到 SOFT_REACH 以上，按指数慢慢逼近最长，永远够不到完全伸直。 */
const SOFT_REACH = 0.94,
  FULL_REACH = 0.999;

/**
 * 三关节腿的解析 IK。(tx, ty, tz) 是脚相对外展关节的位置（机身坐标：x 向 side 那一侧为正、y 向上、z 向前），
 * side 是 ±1，l0 是外展关节到大腿根的横向距离，upper / lower 是两节腿长。
 *
 * 推导（骨骼的变换：外展绕 z 转 abd，再沿 x 平移 side·l0，大腿绕 x 转 hip，小腿在大腿末端绕 x 转 knee）：
 * - 绕 x 的转动不改 x 分量，所以把目标绕 z 转回 −abd 以后，x 分量必须正好是 side·l0。设目标在 xy 平面里的
 *   长度是 r、方向角是 φ，则 r·cos(φ − abd) = side·l0，abd = φ ± acos(side·l0 / r)；取让腿朝下（转回后 y 为负）的那个，
 *   abd = φ + acos(side·l0 / r)，转回后 y = −√(r² − l0²)。
 * - 剩下 yz 平面里的两节连杆够 (y, z)：距离 d，余弦定理给 cos(knee) = (d² − upper² − lower²) / (2·upper·lower)，
 *   膝盖往后弯取负的那个角；大腿的角是"目标在 yz 里的方向角"减去"大腿 + 小腿在 knee 下的方向角"。
 */
export const solveLeg = (
  out: LegAngles,
  tx: number,
  ty: number,
  tz: number,
  side: number,
  l0: number,
  upper: number,
  lower: number,
): LegAngles => {
  const r = Math.max(Math.hypot(tx, ty), l0 + 1e-4),
    abd = Math.atan2(ty, tx) + Math.acos((side * l0) / r),
    y = -Math.sqrt(Math.max(r * r - l0 * l0, 1e-8)),
    z = tz,
    full = upper + lower,
    rawD = Math.hypot(y, z),
    soft = SOFT_REACH * full,
    top = FULL_REACH * full,
    d = Math.max(
      Math.abs(upper - lower) + 0.02,
      rawD <= soft ? rawD : soft + (top - soft) * (1 - Math.exp(-(rawD - soft) / (top - soft))),
    ),
    cosKnee = Math.min(
      1,
      Math.max(-1, (d * d - upper * upper - lower * lower) / (2 * upper * lower)),
    ),
    knee = -Math.acos(cosKnee),
    // 大腿 + 小腿（knee 下）在 yz 里的向量：(−upper − lower·cos k, −lower·sin k)
    chainY = -upper - lower * Math.cos(knee),
    chainZ = -lower * Math.sin(knee),
    hip = Math.atan2(z, y) - Math.atan2(chainZ, chainY);
  out.abd = Math.atan2(Math.sin(abd), Math.cos(abd));
  out.hip = Math.atan2(Math.sin(hip), Math.cos(hip));
  out.knee = knee;
  out.reach = rawD / full;
  return out;
};

/** 正运动学：给定三个角，脚相对外展关节在哪（机身坐标）。solveLeg 的反函数，测试用。 */
export const legFoot = (
  angles: LegAngles,
  side: number,
  l0: number,
  upper: number,
  lower: number,
): Vec => {
  // 小腿末端在大腿坐标里，再转进外展坐标，再转进机身坐标
  const kc = Math.cos(angles.knee),
    ks = Math.sin(angles.knee),
    ly = -upper - lower * kc,
    lz = -lower * ks,
    hc = Math.cos(angles.hip),
    hs = Math.sin(angles.hip),
    y = ly * hc - lz * hs,
    z = ly * hs + lz * hc,
    x = side * l0,
    ac = Math.cos(angles.abd),
    as = Math.sin(angles.abd);
  return { x: x * ac - y * as, y: x * as + y * ac, z };
};

/** 步态的数。时间是秒、长度是米、速度是米每秒。 */
export const GAIT = {
  /** 每条腿的相位偏移（FL、FR、RL、RR）：对角两条一组，两组差半个周期。 */
  offsets: [0, 0.5, 0.5, 0],
  /**
   * 撑地占的比例：慢走 slow，速度到 fastAt 以上是 fast。fast 小于一半是带腾空的小跑：跑快时摆腿的时间长一些，
   * 脚的速度不至于快到一帧甩出去半米（4.5 m/s 稳定跑时一帧约 0.24 m）。
   */
  duty: { slow: 0.7, fast: 0.4, fastAt: 4 },
  /** 一步的长度：base + perSpeed × 速度，最长 max。 */
  stride: { base: 0.35, perSpeed: 0.13, max: 0.95 },
  /** 步频（每秒几个周期）的上下限。腿短（两节约 0.7 m），跑到 4.5 m/s 要将近 5 Hz 才跟得上。 */
  freq: { min: 1.3, max: 6 },
  /** 原地转身按多大的半径折算成速度。 */
  turnRadius: 0.5,
  /** 抬脚的高度：base + perSpeed × 速度，最高 max。 */
  lift: { base: 0.05, perSpeed: 0.022, max: 0.14 },
  /** 停下时脚离中立位置多近算站稳了。 */
  settle: 0.03,
  /** 低于这个折算速度算停着。 */
  still: 0.1,
  /** 摆动的前多少还在更新落点；落点每秒最多挪 retargetSpeed 米（速度突变时摆到一半的脚不跟着跳）。 */
  retarget: 0.7,
  retargetSpeed: 8,
  /** 小跑时机身每步上下颠多少（米，速度到 2 m/s 时到满）。 */
  bob: 0.012,
  /** 跑起来机身压低多少（米每 m/s，最多 max）：膝盖保持弯着，看着是蓄着力在跑，不是踩高跷。 */
  crouch: { perSpeed: 0.016, max: 0.07 },
  /** Raibert 往前放的那一截最多多长：步子大时不让脚伸到腿够不着的地方。 */
  maxLead: 0.22,
} as const;

/** 机身这一帧在世界里的运动。 */
export interface BodyMotion {
  x: number;
  y: number;
  z: number;
  yaw: number;
  velX: number;
  velZ: number;
  yawRate: number;
}

export interface GaitFoot {
  /** 脚现在在世界里的位置（撑地时不动）。 */
  p: Vec;
  from: Vec;
  to: Vec;
}

export interface GaitState {
  phase: number;
  swinging: boolean[];
  /** 摆动中的腿摆了多少（0..1）、这一步要摆多久（s，抬脚那一刻定下，之后速度怎么变都按它摆完）。 */
  swingS: number[];
  swingDur: number[];
}

export const createGait = (): GaitState => ({
  phase: 0,
  swinging: [false, false, false, false],
  swingS: [0, 0, 0, 0],
  swingDur: [0.2, 0.2, 0.2, 0.2],
});

/** 第 leg 条腿的中立落脚点：机身在 (x, z)、朝向 yaw 时，脚该站的地方（只算水平）。 */
export const neutralFoot = (
  out: Vec,
  leg: number,
  dims: LegDims,
  x: number,
  z: number,
  yaw: number,
): Vec => {
  const side = (dims.side[leg] ?? 1) * dims.footX,
    fore = dims.footZ[leg] ?? 0,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  out.x = x + side * c + fore * s;
  out.z = z - side * s + fore * c;
  return out;
};

const minimumJerk = (s: number) => s * s * s * (10 + s * (-15 + 6 * s));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const scratch: Vec = { x: 0, y: 0, z: 0 };

/** 这一刻的折算速度、撑地比例和步频（每帧调，写进同一个对象）。 */
const pace = { eff: 0, duty: 0, freq: 0 };
const cadence = (speed: number, yawRate: number) => {
  const eff = speed + Math.abs(yawRate) * GAIT.turnRadius,
    stride = Math.min(GAIT.stride.max, GAIT.stride.base + GAIT.stride.perSpeed * speed);
  pace.eff = eff;
  pace.duty = GAIT.duty.slow + (GAIT.duty.fast - GAIT.duty.slow) * clamp01(eff / GAIT.duty.fastAt);
  pace.freq = Math.min(GAIT.freq.max, Math.max(GAIT.freq.min, eff / stride));
  return pace;
};

/** 相位从 from 走到 to（可能绕过 1）时有没有越过 mark。 */
const crossed = (from: number, to: number, mark: number) =>
  to >= from ? from < mark && to >= mark : from < mark || to >= mark;

/**
 * 推进一帧步态：移动摆动中的脚、在该抬脚的时候抬、该落的时候落。ground(x, z, 参考高度) 给地面高度。
 * 返回这一帧落地的腿（第 i 位是第 i 条腿）。
 */
export const stepGait = (
  gait: GaitState,
  feet: readonly GaitFoot[],
  body: BodyMotion,
  dims: LegDims,
  ground: (x: number, z: number, hint: number) => number,
  dt: number,
): number => {
  const speed = Math.hypot(body.velX, body.velZ),
    { eff, duty, freq } = cadence(speed, body.yawRate);
  let anySwing = false;
  for (let leg = 0; leg < 4; leg += 1) anySwing ||= gait.swinging[leg]!;
  if (eff < GAIT.still && !anySwing) {
    let settled = true,
      allStance = true;
    for (let leg = 0; leg < 4 && settled; leg += 1) {
      const foot = feet[leg]!;
      neutralFoot(scratch, leg, dims, body.x, body.z, body.yaw);
      settled = Math.hypot(foot.p.x - scratch.x, foot.p.z - scratch.z) < GAIT.settle;
      allStance &&= (gait.phase + GAIT.offsets[leg]!) % 1 < duty;
    }
    // 站稳了、而且四条腿都在撑地的那一段：不再倒腾
    if (settled && allStance) return 0;
  }
  const before = gait.phase;
  gait.phase = (gait.phase + freq * dt) % 1;
  const stanceTime = duty / freq,
    lift = Math.min(GAIT.lift.max, GAIT.lift.base + GAIT.lift.perSpeed * speed);
  let landed = 0;
  for (let leg = 0; leg < 4; leg += 1) {
    const foot = feet[leg]!,
      offset = GAIT.offsets[leg]!;
    // 相位刚越过撑地比例的那一帧抬脚；这一步摆多久此刻定下，之后按它摆完，速度突变也不会让脚瞬移
    if (!gait.swinging[leg] && crossed((before + offset) % 1, (gait.phase + offset) % 1, duty)) {
      gait.swinging[leg] = true;
      gait.swingS[leg] = 0;
      gait.swingDur[leg] = (1 - duty) / freq;
      foot.from.x = foot.p.x;
      foot.from.y = foot.p.y;
      foot.from.z = foot.p.z;
    }
    const fresh = gait.swinging[leg] && gait.swingS[leg] === 0;
    if (!gait.swinging[leg]) continue;
    const s = Math.min(1, gait.swingS[leg]! + dt / gait.swingDur[leg]!);
    gait.swingS[leg] = s;
    if (s <= GAIT.retarget) {
      const left = (1 - s) * gait.swingDur[leg]!,
        ahead = stanceTime / 2;
      neutralFoot(
        scratch,
        leg,
        dims,
        body.x + body.velX * left,
        body.z + body.velZ * left,
        body.yaw + body.yawRate * left,
      );
      const leadX = body.velX * ahead,
        leadZ = body.velZ * ahead,
        lead = Math.hypot(leadX, leadZ),
        cap = lead > GAIT.maxLead ? GAIT.maxLead / lead : 1,
        wantX = scratch.x + leadX * cap,
        wantZ = scratch.z + leadZ * cap,
        moveX = wantX - foot.to.x,
        moveZ = wantZ - foot.to.z,
        move = Math.hypot(moveX, moveZ),
        step = GAIT.retargetSpeed * dt,
        // 抬脚那一帧直接定落点（脚还在起点，不会跳）；之后的改动才限速
        k = fresh || move <= step ? 1 : step / move;
      foot.to.x += moveX * k;
      foot.to.z += moveZ * k;
      foot.to.y = ground(foot.to.x, foot.to.z, body.y + 0.6);
    }
    if (s >= 1) {
      gait.swinging[leg] = false;
      foot.p.x = foot.to.x;
      foot.p.y = foot.to.y;
      foot.p.z = foot.to.z;
      landed |= 1 << leg;
      continue;
    }
    const e = minimumJerk(s);
    foot.p.x = foot.from.x + (foot.to.x - foot.from.x) * e;
    foot.p.z = foot.from.z + (foot.to.z - foot.from.z) * e;
    foot.p.y = foot.from.y + (foot.to.y - foot.from.y) * e + lift * 16 * s * s * (1 - s) * (1 - s);
  }
  return landed;
};

/**
 * 机身该有的姿态：四只脚的高度在机身坐标（横向 side、前后 fore）里拟合平面 h = a + bs·side + bf·fore（最小二乘），
 * 前面高 → 抬头（俯仰为负），左边高 → 往右倒（横滚为正，和 rig 的转动方向一致）；height 是平面在机身中心的高度。
 * 坡度最多 maxSlope 弧度。写进 out（每帧每台都调，不新建对象）。
 */
export interface Attitude {
  pitch: number;
  roll: number;
  height: number;
}
export const supportAttitude = (
  out: Attitude,
  feet: readonly GaitFoot[],
  x: number,
  z: number,
  yaw: number,
  maxSlope = 0.3,
): Attitude => {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  // 法方程：Σ[1 u v]ᵀ[1 u v]·[a bs bf] = Σ[1 u v]ᵀh
  let n = 0,
    su = 0,
    sv = 0,
    suu = 0,
    svv = 0,
    suv = 0,
    sh = 0,
    suh = 0,
    svh = 0;
  for (const foot of feet) {
    const dx = foot.p.x - x,
      dz = foot.p.z - z,
      u = dx * c - dz * s,
      v = dx * s + dz * c,
      h = foot.p.y;
    n += 1;
    su += u;
    sv += v;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    sh += h;
    suh += u * h;
    svh += v * h;
  }
  // 去掉均值以后解 2×2
  const mu = su / n,
    mv = sv / n,
    mh = sh / n,
    cuu = suu / n - mu * mu,
    cvv = svv / n - mv * mv,
    cuv = suv / n - mu * mv,
    cuh = suh / n - mu * mh,
    cvh = svh / n - mv * mh,
    det = cuu * cvv - cuv * cuv;
  let bs = 0,
    bf = 0;
  if (Math.abs(det) > 1e-8) {
    bs = (cuh * cvv - cvh * cuv) / det;
    bf = (cvh * cuu - cuh * cuv) / det;
  }
  out.pitch = Math.max(-maxSlope, Math.min(maxSlope, -Math.atan(bf)));
  out.roll = Math.max(-maxSlope, Math.min(maxSlope, Math.atan(bs)));
  out.height = mh - bs * mu - bf * mv;
  return out;
};
