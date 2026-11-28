/**
 * 碎块：子弹、爆炸崩出来的混凝土渣、木刺、玻璃碴、外壳碎片、土块，按刚体落地、翻滚、停住（rigid.ts）。
 *
 * 两个网格：粗糙的（混凝土、木头、土、复合材料）和光滑的（玻璃）；每块有自己的大小（同一个单位大小的不规则六面体
 * 按三个方向缩放：木刺细长，玻璃碴、外壳碎片是薄片）、颜色和材料（恢复系数、摩擦）。落进水里的沉下去、水面溅一下。
 */
import {
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Vector3,
} from '../../three/binds';
import { hash01 } from '../../world/noise';
import { createRigid, type Body, type BodyShape, type Raycast } from './rigid';
import { TAU, coneDir, logBetween } from './sample';

type Vec = { x: number; y: number; z: number };
type RGB = readonly [number, number, number];

/** 每种碎块：三个方向的大小（m，y 是最长的那一边）、恢复系数、摩擦系数、滚动阻力、颜色、留多久（s）。 */
interface Kind {
  /** 长（y）的范围；宽（x）、厚（z）是长的几倍。 */
  length: readonly [number, number];
  width: number;
  thick: number;
  restitution: number;
  friction: number;
  rollDamp: number;
  rgb: RGB;
  glossy?: boolean;
  keep: number;
}

/**
 * 数值依据：混凝土渣几毫米到一厘米，混凝土块撞混凝土恢复系数约 0.3；木刺顺纹撕下来，长几厘米、宽几毫米；
 * 玻璃碴是薄片（3 mm 的平板玻璃），在硬地上恢复系数约 0.35、摩擦小；土块软，几乎不弹；
 * 巡检机器人的外壳是 2 mm 左右的复合材料板，碎片是薄片。滚动阻力按形状：块状的滚一下就停，薄片几乎不滚。
 */
export const DEBRIS = {
  concrete: {
    length: [0.004, 0.013],
    width: 0.8,
    thick: 0.6,
    restitution: 0.3,
    friction: 0.6,
    rollDamp: 4,
    rgb: [0.56, 0.55, 0.51],
    keep: 8,
  },
  wood: {
    length: [0.02, 0.06],
    width: 0.1,
    thick: 0.05,
    restitution: 0.25,
    friction: 0.5,
    rollDamp: 6,
    rgb: [0.62, 0.48, 0.3],
    keep: 8,
  },
  glass: {
    length: [0.006, 0.022],
    width: 0.7,
    thick: 0.15,
    restitution: 0.35,
    friction: 0.3,
    rollDamp: 8,
    rgb: [0.55, 0.62, 0.6],
    glossy: true,
    keep: 8,
  },
  dirt: {
    length: [0.004, 0.01],
    width: 0.8,
    thick: 0.7,
    restitution: 0.1,
    friction: 0.8,
    rollDamp: 6,
    rgb: [0.25, 0.19, 0.13],
    keep: 6,
  },
  composite: {
    length: [0.005, 0.014],
    width: 0.7,
    thick: 0.15,
    restitution: 0.3,
    friction: 0.45,
    rollDamp: 8,
    rgb: [0.82, 0.82, 0.78],
    keep: 8,
  },
  plastic: {
    length: [0.003, 0.007],
    width: 0.7,
    thick: 0.25,
    restitution: 0.35,
    friction: 0.45,
    rollDamp: 6,
    rgb: [0.4, 0.4, 0.42],
    keep: 6,
  },
} as const satisfies Record<string, Kind>;
export type DebrisKind = keyof typeof DEBRIS;

/** 崩一把碎块：多少块、速度范围（m/s，按对数均匀取）、锥的半顶角、颜色和大小（不给按这种碎块的）。 */
export interface DebrisBurst {
  count: number;
  speed: readonly [number, number];
  half?: number;
  rgb?: RGB | null;
  size?: readonly [number, number] | null;
}

const CAP_ROUGH = 200;
const CAP_GLOSSY = 60;

/**
 * 单位大小（−0.5..0.5）的不规则六面体：碎块的断面是几个大致平的面，角不方正。八个角各自沿三个方向挪开
 * 边长的两成以内（按角的编号取哈希），每个面拆成两个三角形，平着着色（棱角分明）。
 */
const CORNER_JITTER = 0.2;
const chunkGeometry = () => {
  const corner = (i: number) =>
      [0, 1, 2].map((k) => ((i >> k) & 1 ? 0.5 : -0.5) + CORNER_JITTER * (hash01(i, k, 977) - 0.5)),
    // 每个面四个角，从外面看逆时针
    faces = [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 1, 5, 4],
      [2, 6, 7, 3],
      [0, 4, 6, 2],
      [1, 3, 7, 5],
    ],
    pos: number[] = [];
  for (const [a, b, c, d] of faces)
    for (const i of [a!, b!, c!, a!, c!, d!]) pos.push(...corner(i));
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
};

export const createDebris = (raycast: Raycast, onWater?: (pos: Vec) => void) => {
  // 掉进水里的沉下去，水面上溅一下
  const hooks = {
      land: (b: Body) => {
        if (b.ground !== 'water') return true;
        onWater?.(b.p);
        return false;
      },
    },
    geo = chunkGeometry(),
    rough = createRigid({
      name: 'impact-debris',
      geometry: geo,
      // 断面粗糙，没有光泽
      material: new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 }),
      cap: CAP_ROUGH,
      raycast,
      hooks,
      colored: true,
    }),
    glossy = createRigid({
      name: 'impact-debris-glass',
      geometry: geo,
      material: new MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0 }),
      cap: CAP_GLOSSY,
      raycast,
      hooks,
      colored: true,
    }),
    axis = new Vector3(),
    dir = new Vector3();

  return {
    meshes: [rough.mesh, glossy.mesh],
    /**
     * 崩出 count 块 kind（选项见 DebrisBurst）：从 pos 沿 toward（单位向量）半顶角 half 的锥里飞出，速度在 speed 范围里按对数均匀取。
     * rgb、size（长的范围）不给就按这种碎块的。
     */
    burst(kind: DebrisKind, pos: Vec, toward: Vec, o: DebrisBurst & { rand: () => number }) {
      const k: Kind = DEBRIS[kind],
        rand = o.rand,
        set = k.glossy ? glossy : rough,
        [l0, l1] = o.size ?? k.length,
        rgb = o.rgb ?? k.rgb;
      for (let n = 0; n < o.count; n += 1) {
        const len = logBetween(rand, l0, l1),
          w = len * k.width * (0.7 + 0.6 * rand()),
          t = Math.max(0.0008, len * k.thick * (0.7 + 0.6 * rand())),
          // 胶囊：半径取薄的那一半，两头的球心离端面一个半径
          r = Math.max(0.0005, Math.min(w, t) / 2),
          tip = Math.max(0, len / 2 - r),
          shape: BodyShape = {
            ends: [
              { y: -tip, r },
              { y: tip, r },
            ],
            inertiaAxis: (w * w + t * t) / 12,
            inertiaCross: (len * len + (w * w + t * t) / 2) / 12,
            scale: { x: w, y: len, z: t },
            restitution: k.restitution,
            friction: k.friction,
            rollDamp: k.rollDamp,
            keep: k.keep * (0.8 + 0.4 * rand()),
            sink: 2 * r + len * 0.2,
          },
          d = coneDir(toward, o.half ?? 0.8, rand, dir),
          speed = logBetween(rand, o.speed[0], o.speed[1]),
          b = set.spawn(pos, { x: d.x * speed, y: d.y * speed, z: d.z * speed }, shape),
          tint = 0.85 + 0.3 * rand();
        b.q.setFromAxisAngle(
          axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
          rand() * TAU,
        );
        // 崩出来时翻得很快：每秒几圈到十几圈
        b.w.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(TAU * 20);
        b.color.setRGB(rgb[0] * tint, rgb[1] * tint, rgb[2] * tint);
      }
    },
    update(dt: number) {
      rough.update(dt);
      glossy.update(dt);
    },
    clear() {
      rough.clear();
      glossy.clear();
    },
    get count() {
      return rough.count + glossy.count;
    },
  };
};
