/**
 * 探照机打出的弹：看得见的慢速能量弹，每帧往前飞一段，撞墙出弹着点，擦到玩家就扣血。
 *
 * LIFE、BODY（命中）、LOOK（外观）、光棒的 6 个侧面、EPS。外观在 9c 重做探照机时带对比图重定。
 *
 * 一发弹这一帧扫过的线段，和玩家身体（从腰到头的一根竖线段，粗 HIT_RADIUS）之间的最近距离小于身体的粗细，就算打中。
 * 弹画成一根拉长的光棒（一个实例化网格），长度随刚飞出去的距离长到 MAX_LEN。
 */
import {
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from '../../three/binds';
import type { Material } from 'three';
import { POOLS } from './tuning';

interface Bolt {
  active: boolean;
  life: number;
  len: number;
  pos: Vector3;
  dir: Vector3;
  from: Vector3;
}
interface Player {
  alive?: boolean;
  pos: Vector3;
  crouching?: boolean;
  damage(amount: number, from: Vector3): void;
}
interface WallHit {
  dist: number;
  point: Vector3;
  normal: Vector3;
  surface?: string;
}

/** 一发弹最多飞多久（s，再远就散了）。 */
const LIFE = 1.3;
/** 玩家身体：从脚往上多高到多高（m，站着、蹲着），粗多少（m，半径）。 */
const BODY = { from: 0.35, stand: 1.5, crouch: 1, radius: 0.36 } as const;
/** 光棒的粗细（m，尾、头）、最长（m）、最短（相对 1 m 的比例，刚出膛时不会缩成一个点）。 */
const LOOK = { tail: 0.016, head: 0.03, maxLen: 1.5, minScale: 0.2 } as const;

const EPS = 1e-9;

/**
 * 两条线段 p0–p1、q0–q1 之间最近距离的平方。按 Ericson《Real-Time Collision Detection》§5.1.9
 * ClosestPtSegmentSegment 的推导写的；EPS 是"线段退化成点 / 两线平行"的判定阈值。
 */
export const segmentGap2 = (p0: Vector3, p1: Vector3, q0: Vector3, q1: Vector3) => {
  const ux = p1.x - p0.x,
    uy = p1.y - p0.y,
    uz = p1.z - p0.z,
    vx = q1.x - q0.x,
    vy = q1.y - q0.y,
    vz = q1.z - q0.z,
    wx = p0.x - q0.x,
    wy = p0.y - q0.y,
    wz = p0.z - q0.z,
    a = ux * ux + uy * uy + uz * uz,
    b = ux * vx + uy * vy + uz * vz,
    c = vx * vx + vy * vy + vz * vz,
    d = ux * wx + uy * wy + uz * wz,
    e = vx * wx + vy * wy + vz * wz,
    clamp = (x: number) => Math.min(1, Math.max(0, x));
  let s = 0,
    t = 0;
  if (a <= EPS && c <= EPS) {
    s = t = 0;
  } else if (a <= EPS) {
    t = clamp(e / c);
  } else if (c <= EPS) {
    s = clamp(-d / a);
  } else {
    const den = a * c - b * b;
    // 先取 p 上的参数（两线平行时取 0），再求 q 上的，超出端点时回头重算 p 上的
    s = den > EPS ? clamp((b * e - c * d) / den) : 0;
    t = (b * s + e) / c;
    if (t < 0) {
      t = 0;
      s = clamp(-d / a);
    } else if (t > 1) {
      t = 1;
      s = clamp((b - d) / a);
    }
  }
  const gx = wx + ux * s - vx * t,
    gy = wy + uy * s - vy * t,
    gz = wz + uz * s - vz * t;
  return gx * gx + gy * gy + gz * gz;
};

export const createBolts = (deps: {
  material: Material;
  speed: number;
  damage: number;
  player: () => Player | null;
  raycast: (origin: Vector3, dir: Vector3, dist: number) => WallHit | null;
  /** 打在墙上、地上。 */
  impact: (hit: WallHit, dir: Vector3) => void;
}) => {
  const bolts: Bolt[] = Array.from({ length: POOLS.bolts }, () => ({
      active: false,
      life: 0,
      len: 0,
      pos: new Vector3(),
      dir: new Vector3(),
      from: new Vector3(),
    })),
    geo = new CylinderGeometry(LOOK.tail, LOOK.head, 1, 6, 1),
    end = new Vector3(),
    hipAt = new Vector3(),
    headAt = new Vector3(),
    spin = new Quaternion(),
    stretch = new Vector3(),
    matrix = new Matrix4(),
    alongZ = new Vector3(0, 0, 1);
  // 光棒沿 −z 从原点往后长（头在弹的位置上，尾巴拖在后面）
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, -0.5);
  const mesh = new InstancedMesh(geo, deps.material, POOLS.bolts);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);

  /** 这一帧弹从 b.pos 飞到 end，擦没擦到玩家。 */
  const grazes = (b: Bolt, p: Player) => {
    hipAt.set(p.pos.x, p.pos.y + BODY.from, p.pos.z);
    headAt.set(p.pos.x, p.pos.y + (p.crouching ? BODY.crouch : BODY.stand), p.pos.z);
    return segmentGap2(b.pos, end, hipAt, headAt) < BODY.radius * BODY.radius;
  };

  return {
    mesh,
    bolts,
    fire(origin: Vector3, dir: Vector3) {
      const b = bolts.find((x) => !x.active);
      if (!b) return;
      b.active = true;
      b.life = LIFE;
      b.len = 0;
      b.pos.copy(origin);
      b.from.copy(origin);
      b.dir.copy(dir);
    },
    update(dt: number) {
      const p = deps.player();
      let n = 0;
      for (const b of bolts) {
        if (!b.active) continue;
        const step = deps.speed * dt,
          wall = deps.raycast(b.pos, b.dir, step),
          travel = wall ? wall.dist : step;
        b.life -= dt;
        end.copy(b.pos).addScaledVector(b.dir, travel);
        if (p && p.alive !== false && grazes(b, p)) {
          p.damage(deps.damage, b.from);
          b.active = false;
          continue;
        }
        if (wall) {
          deps.impact(wall, b.dir);
          b.active = false;
          continue;
        }
        if (b.life <= 0) {
          b.active = false;
          continue;
        }
        b.pos.copy(end);
        b.len = Math.min(LOOK.maxLen, b.len + step);
        spin.setFromUnitVectors(alongZ, b.dir);
        stretch.set(1, 1, Math.max(LOOK.minScale, b.len));
        matrix.compose(b.pos, spin, stretch);
        mesh.setMatrixAt(n, matrix);
        n += 1;
      }
      if (n || mesh.count) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    clear() {
      for (const b of bolts) b.active = false;
      mesh.count = 0;
    },
  };
};
