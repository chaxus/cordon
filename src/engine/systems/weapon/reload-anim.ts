/**
 * 换弹动画：托护木那只手、弹匣、枪身三条轨道，每条是一串关键帧，用三次 Hermite 曲线连起来。
 *
 * 和"每段之间缓入缓出"的做法不同：中间的关键帧切线按前后两帧算（Catmull-Rom），手经过一个点时不停，
 * 一路连贯地走；只有标了 hold 的帧（抓住弹匣、压到位的一瞬）切线为 0，真的顿一下。
 *
 * 姿势用 6 个数表示：位置 xyz，加上相对静止姿势的旋转向量（轴 × 角度）。旋转向量可以逐分量插值，
 * 转角不大时（这里都小于 120°）和球面插值几乎一样，又能和位置共用一套曲线。
 */
import { Quaternion, Vector3 } from '../../three/binds';

/** 一个关键帧：时间（秒）、值、是否在这里停住。 */
export interface Key {
  t: number;
  v: readonly number[];
  hold?: boolean;
}

/** 弹匣在某一刻的归属：在枪里、在手里、正在掉。 */
export type MagState = 'gun' | 'hand' | 'drop';

/** 空弹匣掉落：开始时间、初速度、重力加速度、角速度（都在换弹倾斜后的枪坐标里，米 / 秒、弧度 / 秒）。 */
export interface MagDrop {
  t: number;
  v: readonly [number, number, number];
  g: readonly [number, number, number];
  spin: readonly [number, number, number];
}

/** 一次换弹的完整编排。时间都由动作的距离和手速算出来（见 lay）。 */
export interface ReloadPlan {
  /** 总时长（秒）。 */
  T: number;
  /** 手的轨道（6 维姿势，见文件头）。 */
  hand: readonly Key[];
  /** 枪身的轨道：位置偏移 xyz、旋转偏移 xyz（弧度，加在原本的姿势上）。 */
  rifle: readonly Key[];
  /** 弹匣归属的切换点：[时间, 状态]，按时间排好。 */
  mag: readonly (readonly [number, MagState])[];
  /** 事件时间：拔出、新弹匣入位、拍底、（空仓）松开拉机柄。 */
  cues: { magout: number; magin: number; tap: number; bolt?: number };
  /** 各事件时弹匣 / 手沿"往上插"方向的速度（米 / 秒，往上为正），create.ts 按动量折成枪的反冲。 */
  speeds: { magout: number; magin: number; tap: number };
  /** 弹匣口那发子弹重新出现的时间（手在画面外拿到新弹匣的时候）。 */
  fresh: number;
  /** 空仓：空弹匣怎么掉。 */
  drop?: MagDrop;
  /** 空仓：拉机柄。手勾住、拉到底（停住）、松手的时间，以及拉柄起点和拉到底时手的 z。 */
  rack?: { grab: number; pulled: number; release: number; z0: number; z1: number };
}

/**
 * 在关键帧之间做三次 Hermite 插值，结果写进 out。
 * 切线：hold 帧和首尾帧为 0；其他帧取前后两帧的差除以时间差（非均匀 Catmull-Rom）。
 */
export function sampleKeys(keys: readonly Key[], t: number, out: number[]): number[] {
  const n = keys.length,
    dim = keys[0]!.v.length;
  if (t <= keys[0]!.t) {
    return copyInto(keys[0]!.v, out, dim);
  }
  if (t >= keys[n - 1]!.t) {
    return copyInto(keys[n - 1]!.v, out, dim);
  }
  let i = 0;
  while (i < n - 2 && keys[i + 1]!.t <= t) {
    i += 1;
  }
  const a = keys[i]!,
    b = keys[i + 1]!,
    h = b.t - a.t,
    s = (t - a.t) / h,
    s2 = s * s,
    s3 = s2 * s,
    h00 = 2 * s3 - 3 * s2 + 1,
    h10 = s3 - 2 * s2 + s,
    h01 = -2 * s3 + 3 * s2,
    h11 = s3 - s2;
  for (let d = 0; d < dim; d += 1) {
    const ma = tangent(keys, i, d) * h,
      mb = tangent(keys, i + 1, d) * h;
    out[d] = h00 * a.v[d]! + h10 * ma + h01 * b.v[d]! + h11 * mb;
  }
  return out;
}

function tangent(keys: readonly Key[], i: number, d: number): number {
  const k = keys[i]!;
  if (k.hold || i === 0 || i === keys.length - 1) {
    return 0;
  }
  const p = keys[i - 1]!,
    q = keys[i + 1]!;
  return (q.v[d]! - p.v[d]!) / (q.t - p.t);
}

function copyInto(v: readonly number[], out: number[], dim: number): number[] {
  for (let d = 0; d < dim; d += 1) {
    out[d] = v[d]!;
  }
  return out;
}

/** 某一刻弹匣归属哪里。 */
export function magStateAt(plan: ReloadPlan, t: number): MagState {
  let state: MagState = 'gun';
  for (const [at, s] of plan.mag) {
    if (t >= at) {
      state = s;
    }
  }
  return state;
}

const tmpAxis = new Vector3();

/** 四元数 → 相对 rest 的旋转向量（rest⁻¹·q 的轴 × 角度）。 */
export function rotationVector(rest: Quaternion, q: Quaternion): [number, number, number] {
  const rel = rest.clone().invert().multiply(q);
  if (rel.w < 0) {
    rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
  }
  const s = Math.hypot(rel.x, rel.y, rel.z);
  if (s < 1e-9) {
    return [0, 0, 0];
  }
  const angle = 2 * Math.atan2(s, rel.w);
  return [(rel.x / s) * angle, (rel.y / s) * angle, (rel.z / s) * angle];
}

/** 旋转向量 → 四元数（rest · exp(r)），写进 out。 */
export function fromRotationVector(
  rest: Quaternion,
  r: readonly number[],
  out: Quaternion,
): Quaternion {
  const angle = Math.hypot(r[0]!, r[1]!, r[2]!);
  if (angle < 1e-9) {
    return out.copy(rest);
  }
  tmpAxis.set(r[0]! / angle, r[1]! / angle, r[2]! / angle);
  return out.setFromAxisAngle(tmpAxis, angle).premultiply(rest);
}

/** 一个手部姿势：位置 + 朝向。 */
export interface HandPose {
  p: Vector3;
  q: Quaternion;
}

/** 手部姿势 → 6 维向量（旋转相对 rest）。 */
function poseVector(rest: Quaternion, pose: HandPose): number[] {
  return [pose.p.x, pose.p.y, pose.p.z, ...rotationVector(rest, pose.q)];
}

/** 绕 origin、沿 axis 转 angle：位置和朝向一起转（弹匣以弹匣井口为支点前后摆）。 */
function pivot(pose: HandPose, origin: Vector3, axis: Vector3, angle: number): HandPose {
  const turn = new Quaternion().setFromAxisAngle(axis, angle);
  return {
    p: pose.p.clone().sub(origin).applyQuaternion(turn).add(origin),
    q: turn.multiply(pose.q),
  };
}

function shift(pose: HandPose, ...moves: [Vector3, number][]): HandPose {
  const p = pose.p.clone();
  for (const [dir, d] of moves) {
    p.addScaledVector(dir, d);
  }
  return { p, q: pose.q.clone() };
}

/**
 * 手的平均速度（米 / 秒）：伸手、拿着弹匣大幅移动、对准插入、拍底、甩开；转腕的角速度（弧度 / 秒）；一段最短时间。
 * 按熟练射手的手速取（伸手 0.9 m/s 左右，对准插入时慢下来）。
 */
const SPEED = { reach: 0.9, carry: 1.25, fine: 0.4, slap: 1.4, flick: 1.2 } as const;
const TURN_RATE = 5;
const MIN_SEGMENT = 0.04;
/**
 * 停顿的单位（秒）：一拍约 0.08 s，是眼睛能看出"停了一下"的最短时间。各处停顿按动作写成拍数：
 * 确认抓住 / 勾住 1 拍，到位 / 拍底 / 拉到底半拍，在挂包里掏弹匣 3 拍。
 */
const BEAT = 0.08;

/** 一步：走到 to，用 speed 的速度；到了以后停 hold 秒；tag 记下到达时间（和 tag + '>' 离开时间）。 */
interface Step {
  to: HandPose;
  speed: number;
  hold?: number;
  tag?: string;
}

/** 把一串动作排成关键帧：每段时长 = max(距离 / 速度, 转角 / 角速度, 最短时间)。 */
function lay(rest: Quaternion, start: HandPose, steps: readonly Step[]) {
  const keys: Key[] = [{ t: 0, v: poseVector(rest, start), hold: true }],
    at: Record<string, number> = {},
    mean: Record<string, number> = {};
  let t = 0,
    from = start;
  for (const step of steps) {
    const dist = from.p.distanceTo(step.to.p),
      angle = 2 * Math.acos(Math.min(1, Math.abs(from.q.dot(step.to.q)))),
      dur = Math.max(dist / step.speed, angle / TURN_RATE, MIN_SEGMENT);
    t += dur;
    keys.push({ t, v: poseVector(rest, step.to), hold: step.hold !== undefined });
    if (step.tag) {
      at[step.tag] = t;
      mean[step.tag] = dist / dur;
    }
    if (step.hold !== undefined) {
      t += step.hold;
      keys.push({ t, v: poseVector(rest, step.to), hold: true });
    }
    if (step.tag) {
      at[`${step.tag}>`] = t;
    }
    from = step.to;
  }
  const time = (tag: string): number => {
    const v = at[tag];
    if (v === undefined) {
      throw new Error(`[reload] no step '${tag}'`);
    }
    return v;
  };
  return { keys, time, speed: (tag: string) => mean[tag] ?? 0, end: t };
}

/** 编排用到的基准（由 create.ts 按步枪、手和相机算好传进来，都在枪的坐标里）。 */
export interface ReloadRig {
  /** 托前握把的静止姿势。 */
  rest: HandPose;
  /** 握住在位弹匣的姿势（弹匣在手里时，相对手的位置不变）。 */
  grip: HandPose;
  /** 勾住拉机柄的姿势。 */
  handle: HandPose;
  /** 弹匣井口（弹匣前后摆的支点）。 */
  well: Vector3;
  /** 弹匣拔出的方向（单位向量，朝下）和要拔出的距离（弹匣上段的直段长度，出了井口才能摆）。 */
  magAxis: Vector3;
  magPull: number;
  /** 弹匣下段的前倾角（弧度）：插新弹匣时按它前倾，前缘先进。 */
  magRake: number;
  /** 枪的左方（单位向量）：手从这一侧来去。 */
  left: Vector3;
  /** 画面外换弹匣的位置（胸前挂包）。 */
  pouch: Vector3;
  /** 拉机柄行程（米）。 */
  rackTravel: number;
  /** 枪身的两个展示姿势：把弹匣井转向镜头、把左侧转向镜头（rifle 轨道的 6 个数）。 */
  showWell: readonly number[];
  showLeft: readonly number[];
  /** 空弹匣掉落时，重力在倾斜后的枪坐标里的方向（单位向量）。 */
  down: Vector3;
}

const ZERO = [0, 0, 0, 0, 0, 0];
/** 手到挂包时手指往上翻的角度（弧度，约 50°）。 */
const POUCH_TURN = 0.9;
/** 空仓时按释放钮的时机：手去挂包路上的这个比例处。枪在这一刻翻到展示姿势、停住，空弹匣掉的时候枪不再转。 */
const RELEASE_SHARE = 0.45;

/** 按基准编出两种换弹：战术换弹（弹匣里还有子弹）和空仓换弹。 */
export function buildReloadPlans(rig: ReloadRig): { tactical: ReloadPlan; empty: ReloadPlan } {
  const { rest, grip, magAxis: down, left, well } = rig,
    xAxis = new Vector3(1, 0, 0),
    back = new Vector3(0, 0, 1),
    // 从弹匣下方偏左靠近
    approach = shift(grip, [down, rig.magPull * 0.8], [left, 0.03]),
    out = shift(grip, [down, rig.magPull]),
    // 从挂包里掏弹匣是手指朝上、前臂朝下：手到挂包时绕枪的横轴把手指往上翻，袖子沉到画面下面去
    pouch: HandPose = {
      p: rig.pouch.clone(),
      q: new Quaternion().setFromAxisAngle(xAxis, POUCH_TURN).multiply(out.q),
    },
    // 新弹匣前倾着上来，前缘先挂进井口，再绕井口往后摆正
    tip = pivot(shift(grip, [down, rig.magPull * 0.65]), well, xAxis, rig.magRake * 1.5),
    rock = pivot(shift(grip, [down, rig.magPull * 0.2]), well, xAxis, rig.magRake * 0.5),
    // 拍底前手掌往下收 5 cm 再拍上去
    heel = shift(grip, [down, 0.05]),
    clear = shift(grip, [left, 0.05], [down, 0.02]);
  const insert: Step[] = [
    { to: tip, speed: SPEED.carry },
    { to: rock, speed: SPEED.fine },
    { to: grip, speed: SPEED.fine, hold: BEAT / 2, tag: 'seat' },
    { to: heel, speed: SPEED.reach },
    { to: grip, speed: SPEED.slap, hold: BEAT / 2, tag: 'slap' },
  ];

  const tl = lay(rest.q, rest, [
    { to: approach, speed: SPEED.reach },
    { to: grip, speed: SPEED.fine, hold: BEAT, tag: 'grip' },
    // 出了井口才能往别处带：这一点停住（切线为 0），拔出的那一段是沿弹匣轴的直线
    { to: out, speed: SPEED.fine, hold: BEAT / 2, tag: 'out' },
    { to: pouch, speed: SPEED.carry, hold: BEAT * 3, tag: 'pouch' },
    ...insert,
    { to: clear, speed: SPEED.reach },
    { to: rest, speed: SPEED.reach, tag: 'rest' },
  ]);
  const tactical: ReloadPlan = {
    T: tl.end,
    hand: tl.keys,
    rifle: [
      { t: 0, v: ZERO },
      { t: tl.time('grip'), v: rig.showWell, hold: true },
      { t: tl.time('slap>'), v: rig.showWell, hold: true },
      { t: tl.end, v: ZERO },
    ],
    mag: [
      [tl.time('grip>'), 'hand'],
      [tl.time('seat'), 'gun'],
    ],
    cues: { magout: tl.time('grip>'), magin: tl.time('seat'), tap: tl.time('slap') },
    speeds: { magout: -tl.speed('out'), magin: tl.speed('seat'), tap: tl.speed('slap') },
    fresh: tl.time('pouch'),
  };

  // 空仓：空弹匣按下释放钮就自己掉；手直接去挂包拿新的，插好后去拉机柄
  const hook = shift(rig.handle, [left, 0.04], [down, 0.02]),
    pulled = shift(rig.handle, [back, rig.rackTravel]),
    flick = shift(pulled, [left, 0.05]);
  const te = lay(rest.q, rest, [
    { to: pouch, speed: SPEED.carry, hold: BEAT * 3, tag: 'pouch' },
    ...insert,
    { to: hook, speed: SPEED.reach },
    { to: rig.handle, speed: SPEED.fine, hold: BEAT, tag: 'handle' },
    { to: pulled, speed: SPEED.reach, hold: BEAT / 2, tag: 'pulled' },
    { to: flick, speed: SPEED.flick },
    { to: rest, speed: SPEED.reach, tag: 'rest' },
  ]);
  const gravity = 9.8,
    releaseAt = te.time('pouch') * RELEASE_SHARE;
  const empty: ReloadPlan = {
    T: te.end,
    hand: te.keys,
    rifle: [
      { t: 0, v: ZERO },
      { t: releaseAt, v: rig.showWell, hold: true },
      { t: te.time('slap>'), v: rig.showWell, hold: true },
      { t: te.time('handle'), v: rig.showLeft, hold: true },
      { t: te.time('pulled>'), v: rig.showLeft, hold: true },
      { t: te.end, v: ZERO },
    ],
    mag: [
      [releaseAt, 'drop'],
      // 手离开挂包时新弹匣才出现在手里（此前手在画面外）
      [te.time('pouch>'), 'hand'],
      [te.time('seat'), 'gun'],
    ],
    cues: {
      magout: releaseAt,
      magin: te.time('seat'),
      tap: te.time('slap'),
      bolt: te.time('pulled>'),
    },
    speeds: { magout: 0, magin: te.speed('seat'), tap: te.speed('slap') },
    fresh: te.time('pouch>'),
    // 弹匣靠自重滑出井口，释放钮的弹簧给一点往外的初速度；重心在前，掉的时候往前翻
    drop: {
      t: releaseAt,
      v: [down.x * 0.3, down.y * 0.3, down.z * 0.3],
      g: [rig.down.x * gravity, rig.down.y * gravity, rig.down.z * gravity],
      spin: [3, 0, 0],
    },
    rack: {
      grab: te.time('handle>'),
      pulled: te.time('pulled'),
      release: te.time('pulled>'),
      z0: rig.handle.p.z,
      z1: pulled.p.z,
    },
  };
  return { tactical, empty };
}
