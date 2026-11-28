/**
 * 抛出来的弹壳：真实尺寸的 5.56 × 45 mm 弹壳，按刚体算落地、弹跳、滚动（rigid.ts）。
 *
 * - 形状：按 SAAMI 图纸的外轮廓车出来（底缘倒角、抽壳槽、略带锥度的壳体、肩、颈、口部倒角）；
 * - 碰撞：两头各一个球（底那头粗、颈那头细）连成的胶囊，滚起来走的是一段弧（和真的弹壳一样）；
 * - 刚打出来的弹壳有一两百度，最初半秒冒一点热气；
 * - 落地时通知一声（声音按它放），落到水里沉掉。
 */
import { LatheGeometry, MeshStandardMaterial, Vector2, Vector3 } from '../../three/binds';
import type { Material } from 'three';
import { createRigid, type Body, type BodyShape, type Raycast } from './rigid';

type Vec = { x: number; y: number; z: number };
export interface ShellDeps {
  raycast?: Raycast;
  /** 落地一下（够重的那几下）：位置（共用的向量，当场读）、地面材质。 */
  onBounce?: ((pos: Vector3, surface: string) => void) | undefined;
  /** 冒一点热气。 */
  puff?: (pos: Vec) => void;
  material?: Material | null;
}

/** 5.56 × 45 mm（SAAMI）：全长 44.7 mm，底缘直径 9.6 mm，颈外径 6.43 mm。 */
const LENGTH = 0.0447;
const BASE_R = 0.0048;
const NECK_R = 0.0032;
const TAU = 2 * Math.PI;
/** 黄铜撞混凝土：重重摔下时恢复系数约 0.4。 */
const RESTITUTION = 0.4;
/** 黄铜在混凝土上的摩擦系数。 */
const FRICTION = 0.35;
/** 滚动阻力：贴地时角速度和速度每秒衰减的比例（地面的粗糙和形变；滚一两秒停下）。 */
const ROLL_DAMP = 2;
/** 发出落地声音的最小撞击速度（m/s），每颗最多几下（后面的小跳听不出来）。 */
const SOUND_V = 0.6;
const SOUND_MAX = 3;
/** 停在地上多久后沉下去（s）。 */
const KEEP_S = 10;
/** 抛壳挺子撞在弹壳底缘一侧，弹壳主要绕横轴翻，每秒 8–14 圈；绕长轴只有一点。 */
const TUMBLE_REV = [8, 14] as const;
const ROLL_REV = 1;
/** 热气：头 0.4 s 每 0.2 s 冒一点（一丝热气，两团就连成一缕）。 */
const HOT_S = 0.4;
const PUFF_EVERY = 0.2;
/** 车床的分段数：4.5 cm 的东西近看也圆。 */
const LATHE_SEGMENTS = 16;
/** 没有场景材质时的黄铜：抛光过的弹壳黄铜（反射率约 0.9 / 0.7 / 0.4），粗糙度 0.25。 */
const BRASS = { color: 0xe6b366, roughness: 0.25 };
const CAP = 64;

/** 外轮廓（半径，离底的高度，mm），从底心到口部内沿，一路往上不折回。 */
const OUTLINE_MM: readonly (readonly [number, number])[] = [
  [0, 0],
  [4.5, 0],
  [4.8, 0.3],
  [4.8, 1.14],
  [4.1, 1.6],
  [4.1, 2.6],
  [4.79, 3.3],
  [4.5, 39.5],
  [3.22, 41.2],
  [3.22, 44.3],
  [3.0, 44.7],
  [2.85, 44.7],
];

/** 一颗弹壳的形状：两个球、绕长轴对称的转动惯量（质量取 1：绕长轴 ½r²，绕横轴 (3r² + L²) / 12）。 */
const SHAPE: BodyShape = {
  ends: [
    { y: -LENGTH / 2 + BASE_R, r: BASE_R },
    { y: LENGTH / 2 - NECK_R, r: NECK_R },
  ],
  inertiaAxis: 0.5 * BASE_R * BASE_R,
  inertiaCross: (3 * BASE_R * BASE_R + LENGTH * LENGTH) / 12,
  scale: { x: 1, y: 1, z: 1 },
  restitution: RESTITUTION,
  friction: FRICTION,
  rollDamp: ROLL_DAMP,
  keep: KEEP_S,
  // 沉一个直径
  sink: 2 * BASE_R,
};

export const createShells = (deps: ShellDeps) => {
  const geo = new LatheGeometry(
    OUTLINE_MM.map(([r, y]) => new Vector2(r / 1000, y / 1000 - LENGTH / 2)),
    LATHE_SEGMENTS,
  );
  geo.computeVertexNormals();
  const landed = new Vector3(),
    axis = new Vector3(),
    sound = (b: Body, speed: number) => {
      if (speed < SOUND_V || b.marks >= SOUND_MAX) return;
      b.marks += 1;
      deps.onBounce?.(landed.set(b.p.x, b.groundY, b.p.z), b.ground);
    },
    rigid = createRigid({
      name: 'weapon-shells',
      geometry: geo,
      material: deps.material ?? new MeshStandardMaterial({ ...BRASS, metalness: 1 }),
      cap: CAP,
      raycast: deps.raycast,
      hooks: {
        land(b, speed) {
          if (b.ground === 'water') {
            // 落进水里：响一声、沉下去
            sound(b, Math.max(speed, SOUND_V));
            return false;
          }
          sound(b, speed);
          return true;
        },
        fly(b, dt) {
          if (
            b.age < HOT_S &&
            Math.floor(b.age / PUFF_EVERY) !== Math.floor((b.age - dt) / PUFF_EVERY)
          )
            deps.puff?.(b.p);
        },
      },
    });

  const between = (rand: () => number, lo: number, hi: number) => lo + (hi - lo) * rand();

  return {
    mesh: rigid.mesh,
    /** 从 pos 以速度 vel 抛出一颗：朝向随机，绕横轴翻着飞。 */
    eject(pos: Vec, vel: Vec, rand: () => number) {
      const b = rigid.spawn(pos, vel, SHAPE);
      b.q.setFromAxisAngle(
        axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
        rand() * TAU,
      );
      // 横轴（弹壳自己的 x）上翻，长轴（y）上转一点，转到世界坐标
      const tumble = TAU * between(rand, TUMBLE_REV[0], TUMBLE_REV[1]) * (rand() < 0.5 ? -1 : 1);
      b.w.set(tumble, TAU * ROLL_REV * (rand() - 0.5), 0).applyQuaternion(b.q);
    },
    update: rigid.update,
    clear: rigid.clear,
    get count() {
      return rigid.count;
    },
  };
};
