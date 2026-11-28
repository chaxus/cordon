/**
 * 小刚体：弹壳、碎块这种几毫米到几厘米、从空中落到地上翻滚停住的东西。
 *
 * - 碰撞：每个物体当成沿自己长轴（本地 y）的胶囊，两头各一个球（半径可以不同），每个球碰到地面时在接触点按冲量算：
 *   法向按恢复系数弹回，切向按库仑摩擦（不超过 μ 倍法向冲量），冲量同时改变速度和角速度，
 *   所以落地时会翻着弹、落地后顺着长轴滚；两头粗细不一样，滚起来走的是一段弧；
 * - 转动惯量按绕长轴对称算（绕长轴、绕横轴两个值）。碎块不是真的对称，这里取它的近似，只影响翻滚的细节；
 * - 停住：贴着地、慢到一定程度一小会儿就不再算；扁的东西转到平躺（宽面朝下）；留在地上，过一阵沉下去消失；
 * - 只和脚下的地面碰（物理世界是一堆方块，地面高度用向下的射线取）。脚下的地面突然高出一截（滚到了箱子跟前），
 *   当成撞上箱子的侧面：水平速度按恢复系数弹回来，不跳上箱顶。
 * 活着的物体紧挨着排在前面，网格只画这么多个实例。
 */
import {
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from '../../three/binds';
import type { BufferGeometry, Material } from 'three';

type Vec = { x: number; y: number; z: number };
interface Hit {
  point: { y: number };
  surface?: string;
}
export type Raycast = ((origin: Vector3, dir: Vector3, dist: number) => Hit | null) | undefined;

const G = 9.81;
/** 撞得慢的时候（每秒几十厘米以下）不再弹：这么慢的小东西落地只是贴住。 */
const NO_BOUNCE_V = 0.4;
/**
 * 贴近地面时每帧分几步算（几米每秒、几毫米的球，碰撞的步长要够短）；离地面还远时一步就够
 * （只受重力，转得再快也只是转）。
 */
const SUBSTEPS = 6;
/** 算停住：贴着地、速度低于这个（m/s）、转速低于这个（rad/s），连续这么久（s）。 */
const REST_V = 0.05;
const REST_W = 8;
const REST_S = 0.3;
/** 沉下去要多久（s）；飞了这么久（s）还没停住就是掉出了地图。 */
const SINK_S = 0.4;
const LOST_S = 15;
/**
 * 地面射线：从物体上方多高开始（m）、往下多远（m）。贴近地面时横着挪过 RECAST_NEAR 就重新量（从箱子边上滚下去），
 * 在空中只在挪过 RECAST_FAR 时量（离地还远，地面高低差一点也碰不到；省掉飞行中每帧一次射线）。
 */
const CAST_LIFT = 0.15;
const CAST_REACH = 50;
const RECAST_NEAR = 0.1;
const RECAST_FAR = 2;
const UP = new Vector3(0, 1, 0);
/** 还没放东西的槽的形状（不会被算到）。 */
const EMPTY: BodyShape = {
  ends: [],
  inertiaAxis: 1,
  inertiaCross: 1,
  scale: { x: 1, y: 1, z: 1 },
  restitution: 0,
  friction: 0,
  rollDamp: 0,
  keep: 0,
  sink: 0,
};

/** 物体最长的那一截（离地多近时要细算、地面高出多少算撞上侧面）。 */
const reach = (s: BodyShape) => {
  let r = 0;
  for (const e of s.ends) r = Math.max(r, Math.abs(e.y) + e.r);
  return r;
};

/** 一个物体的形状和材料（生成时给）。 */
export interface BodyShape {
  /** 胶囊两头的球：球心在本地 y 上的位置、半径（m）。 */
  ends: readonly { y: number; r: number }[];
  /** 转动惯量 / 质量：绕长轴、绕横轴（m²）。 */
  inertiaAxis: number;
  inertiaCross: number;
  /** 画的时候的缩放（几何体是单位大小时用）。 */
  scale: Vec;
  /** 恢复系数、摩擦系数、滚动阻力（贴地时速度和角速度每秒衰减的比例）。 */
  restitution: number;
  friction: number;
  rollDamp: number;
  /** 停住后留多久（s）；沉下去多深（m）。 */
  keep: number;
  sink: number;
}

export interface Body {
  p: Vector3;
  v: Vector3;
  /** 角速度（世界坐标，rad/s）。 */
  w: Vector3;
  q: Quaternion;
  age: number;
  /** 慢下来多久了、停住以后多久了（s）。 */
  slow: number;
  settled: number;
  moving: boolean;
  groundY: number;
  ground: string;
  /** 上一次量地面时的位置。 */
  castX: number;
  castZ: number;
  /** 调用方记的数（弹壳记响过几下）。 */
  marks: number;
  shape: BodyShape;
  color: Color;
}

export interface RigidHooks {
  /** 这一帧里最重的一下落地（撞击速度 m/s，没碰到不叫）。返回 false 表示这个物体该消失（落进水里）。 */
  land?: (b: Body, speed: number) => boolean;
  /** 在动的物体每帧叫一下（冒热气之类）。 */
  fly?: (b: Body, dt: number) => void;
}

/**
 * 一组同一种几何体、同一种材质的小刚体（一个实例化网格）。满了挤掉最早的那个。
 */
export const createRigid = (opts: {
  name: string;
  geometry: BufferGeometry;
  material: Material;
  cap: number;
  raycast: Raycast;
  hooks?: RigidHooks;
  /** 每个实例有自己的颜色（碎块按材质上色）。 */
  colored?: boolean;
}) => {
  const { cap, hooks } = opts,
    mesh = new InstancedMesh(opts.geometry, opts.material, cap),
    bodies: Body[] = Array.from({ length: cap }, () => ({
      p: new Vector3(),
      v: new Vector3(),
      w: new Vector3(),
      q: new Quaternion(),
      age: 0,
      slow: 0,
      settled: 0,
      moving: true,
      groundY: 0,
      ground: 'concrete',
      castX: 0,
      castZ: 0,
      marks: 0,
      shape: EMPTY,
      color: new Color(1, 1, 1),
    })),
    down = new Vector3(0, -1, 0),
    origin = new Vector3(),
    axis = new Vector3(),
    arm = new Vector3(),
    tmp = new Vector3(),
    center = new Vector3(),
    vc = new Vector3(),
    tang = new Vector3(),
    scale = new Vector3(),
    spin = new Quaternion(),
    matrix = new Matrix4();
  mesh.name = opts.name;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  if (opts.colored) for (let i = 0; i < cap; i += 1) mesh.setColorAt(i, bodies[0]!.color);
  let count = 0,
    // 这一帧里正在算的那个最重的一下撞击速度
    hardest = 0;

  /**
   * 世界坐标的向量 x 乘逆转动惯量，写回 x：横向的分量除以横轴的惯量，
   * 沿长轴（axis，这一小步里物体的长轴方向）的分量除以长轴的惯量。
   */
  const invInertia = (s: BodyShape, x: Vector3) => {
    const along = x.dot(axis);
    return x
      .multiplyScalar(1 / s.inertiaCross)
      .addScaledVector(axis, along * (1 / s.inertiaAxis - 1 / s.inertiaCross));
  };
  /** 在 arm（接触点相对质心）处沿 dir 施一个冲量 j。 */
  const kick = (b: Body, dir: Vector3, j: number) => {
    b.v.addScaledVector(dir, j);
    b.w.add(invInertia(b.shape, tmp.copy(arm).cross(dir)).multiplyScalar(j));
  };
  /** 接触点沿 dir 的速度改变 1 要多大的冲量的倒数（有效质量的倒数）。 */
  const resistance = (b: Body, dir: Vector3) =>
    1 + dir.dot(invInertia(b.shape, tmp.copy(arm).cross(dir)).cross(arm));

  /** 量脚下的地面。moving：在动的物体重新量，地面突然高出一截时当成撞上了侧面。 */
  const castGround = (b: Body, moving: boolean) => {
    origin.set(b.p.x, b.p.y + CAST_LIFT, b.p.z);
    const hit = opts.raycast?.(origin, down, CAST_REACH) ?? null,
      y = hit ? hit.point.y : -Infinity;
    if (moving && y > b.groundY + reach(b.shape)) {
      // 撞上箱子侧面：退回去，水平速度反向乘恢复系数
      b.p.x = b.castX;
      b.p.z = b.castZ;
      b.v.x *= -b.shape.restitution;
      b.v.z *= -b.shape.restitution;
      return;
    }
    b.castX = b.p.x;
    b.castZ = b.p.z;
    b.groundY = y;
    b.ground = hit?.surface ?? 'concrete';
  };

  /** 一头的球碰地：推出地面，按冲量弹回、摩擦；记下撞击速度。返回这头是不是贴着地。 */
  const contact = (b: Body, end: { y: number; r: number }) => {
    const c = center.set(0, end.y, 0).applyQuaternion(b.q).add(b.p),
      depth = b.groundY + end.r - c.y;
    if (depth < 0) return depth > -1e-4;
    // 接触点（球的最低点）相对质心，在推出地面之前算
    arm.set(c.x - b.p.x, c.y - end.r - b.p.y, c.z - b.p.z);
    b.p.y += depth;
    vc.copy(b.w).cross(arm).add(b.v);
    const vn = vc.y;
    if (vn >= 0) return true;
    const e = -vn > NO_BOUNCE_V ? b.shape.restitution : 0,
      jn = (-(1 + e) * vn) / resistance(b, UP);
    kick(b, UP, jn);
    hardest = Math.max(hardest, -vn);
    // 摩擦：把接触点的切向速度减掉，最多 μ 倍法向冲量
    vc.copy(b.w).cross(arm).add(b.v);
    tang.set(vc.x, 0, vc.z);
    const vt = tang.length();
    if (vt > 1e-6) {
      tang.multiplyScalar(1 / vt);
      kick(b, tang, -Math.min(vt / resistance(b, tang), b.shape.friction * jn));
    }
    return true;
  };

  /** 算一小步，返回是不是贴着地。 */
  const step = (b: Body, h: number) => {
    b.v.y -= G * h;
    b.p.addScaledVector(b.v, h);
    // 转：dq = ½ ω q dt，再归一
    const o = b.w,
      q = b.q,
      { x, y, z, w } = q;
    q.set(
      x + 0.5 * h * (o.x * w + o.y * z - o.z * y),
      y + 0.5 * h * (o.y * w + o.z * x - o.x * z),
      z + 0.5 * h * (o.z * w + o.x * y - o.y * x),
      w - 0.5 * h * (o.x * x + o.y * y + o.z * z),
    ).normalize();
    axis.set(0, 1, 0).applyQuaternion(q);
    let touching = false;
    for (const end of b.shape.ends) touching = contact(b, end) || touching;
    if (touching) {
      const k = Math.exp(-b.shape.rollDamp * h);
      b.w.multiplyScalar(k);
      b.v.x *= k;
      b.v.z *= k;
    }
    return touching;
  };

  /**
   * 停住：不再算速度。扁的东西（宽、厚不一样）绕长轴转到薄的那一边朝上，贴着地平躺
   * （胶囊绕长轴是对称的，物理上分不出哪面朝下，停住时按真实的形状摆好）。
   */
  const settle = (b: Body) => {
    b.moving = false;
    b.v.set(0, 0, 0);
    b.w.set(0, 0, 0);
    const { x: sx, z: sz } = b.shape.scale;
    if (Math.abs(sx - sz) < 1e-6) return;
    axis.set(0, 1, 0).applyQuaternion(b.q);
    // 竖直方向去掉沿长轴的分量：薄的那一边要对着它
    const up = tang.set(0, 1, 0).addScaledVector(axis, -axis.y);
    if (up.lengthSq() < 1e-4) return;
    up.normalize();
    const thin = vc.set(sx < sz ? 1 : 0, 0, sx < sz ? 0 : 1).applyQuaternion(b.q);
    let turn = Math.atan2(axis.dot(center.copy(thin).cross(up)), thin.dot(up));
    // 朝上朝下都一样，转少的那边
    if (turn > Math.PI / 2) turn -= Math.PI;
    else if (turn < -Math.PI / 2) turn += Math.PI;
    b.q.premultiply(spin.setFromAxisAngle(axis, turn));
    b.p.y = b.groundY + Math.min(sx, sz) / 2;
  };

  /** 在动的一个推进 dt 秒。返回 false 是该消失了。 */
  const fly = (b: Body, dt: number) => {
    hardest = 0;
    // 这一帧里可能碰到地面：离地不到物体的长度加上这一帧往下掉的距离
    const near = b.p.y - b.groundY < reach(b.shape) + Math.max(0, -b.v.y) * dt + G * dt * dt,
      moved = Math.hypot(b.p.x - b.castX, b.p.z - b.castZ);
    if (moved > (near ? RECAST_NEAR : RECAST_FAR)) castGround(b, true);
    const steps = near ? SUBSTEPS : 1;
    let touching = false;
    for (let k = 0; k < steps; k += 1) touching = step(b, dt / steps) || touching;
    if (hardest > 0 && hooks?.land && !hooks.land(b, hardest)) return false;
    b.slow = touching && b.v.length() < REST_V && b.w.length() < REST_W ? b.slow + dt : 0;
    if (b.slow > REST_S) settle(b);
    hooks?.fly?.(b, dt);
    return b.age < LOST_S;
  };

  let dirty = false;

  const update = (dt: number) => {
    for (let i = count - 1; i >= 0; i -= 1) {
      const b = bodies[i]!;
      b.age += dt;
      let alive: boolean;
      if (b.moving) {
        dirty = true;
        alive = fly(b, dt);
      } else {
        b.settled += dt;
        if (b.settled > b.shape.keep) dirty = true;
        alive = b.settled < b.shape.keep + SINK_S;
      }
      if (!alive) {
        bodies[i] = bodies[--count]!;
        bodies[count] = b;
        dirty = true;
      }
    }
    mesh.count = count;
    mesh.visible = count > 0;
    if (!dirty) return;
    dirty = false;
    for (let i = 0; i < count; i += 1) {
      const b = bodies[i]!,
        // 停够了往地下沉（看起来是被雨水、灰盖住，不是缩小）
        sink = Math.max(0, b.settled - b.shape.keep) / SINK_S;
      tmp.copy(b.p);
      tmp.y -= sink * b.shape.sink;
      matrix.compose(tmp, b.q, scale.set(b.shape.scale.x, b.shape.scale.y, b.shape.scale.z));
      mesh.setMatrixAt(i, matrix);
      if (opts.colored) mesh.setColorAt(i, b.color);
    }
    if (count > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (opts.colored && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };

  return {
    mesh,
    /**
     * 放一个：位置、速度、朝向由调用方随后写进返回的物体（p、v、w、q）；shape 是它的形状和材料。
     * 满了挤掉最早的那个。
     */
    spawn(pos: Vec, vel: Vec, shape: BodyShape): Body {
      let b: Body;
      if (count < cap) b = bodies[count++]!;
      else {
        let oldest = 0;
        for (let k = 1; k < count; k += 1) if (bodies[k]!.age > bodies[oldest]!.age) oldest = k;
        b = bodies[oldest]!;
      }
      b.p.set(pos.x, pos.y, pos.z);
      b.v.set(vel.x, vel.y, vel.z);
      b.w.set(0, 0, 0);
      b.q.identity();
      b.age = b.slow = b.settled = 0;
      b.marks = 0;
      b.moving = true;
      b.shape = shape;
      b.color.setRGB(1, 1, 1);
      castGround(b, false);
      dirty = true;
      return b;
    },
    update,
    clear() {
      count = 0;
      dirty = true;
      update(0);
    },
    get count() {
      return count;
    },
  };
};
