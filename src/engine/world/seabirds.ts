/**
 * 海鸥：一个网格画所有的鸟，飞行在着色器里算（gpu/wgsl/custom/seabirds.wgsl）。
 * 一只鸟按银鸥的身段：翼展 1.5 m，身长 0.6 m，翅膀分内翼、外翼两段（外翼尖往后掠）。
 */
import { createRng } from '../core/prelude';
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
} from '../three/binds';

/** 翼根和肘离身子中线多远（拼进着色器，见 SEABIRD_WGSL）。 */
const ROOT = 0.07;
const ELBOW = 0.42;

/** 一只鸟的三角形（局部 x 朝前、y 朝上、z 沿翼展），左右翼对称。 */
const half: ReadonlyArray<readonly [number, number, number]> = [
  // 内翼：翼根到肘
  [0.08, 0, ROOT],
  [-0.09, 0, ROOT],
  [0.05, 0.01, ELBOW],
  [-0.09, 0, ROOT],
  [-0.11, 0.01, ELBOW],
  [0.05, 0.01, ELBOW],
  // 外翼：肘到翼尖，翼尖往后掠
  [0.05, 0.01, ELBOW],
  [-0.11, 0.01, ELBOW],
  [-0.2, 0, 0.76],
];
const body: ReadonlyArray<readonly [number, number, number]> = [
  // 身子：头到尾的菱形，尾巴一小片
  [0.3, 0.02, 0],
  [0, 0.04, 0.05],
  [0, 0.04, -0.05],
  [0, 0.04, 0.05],
  [-0.24, 0.02, 0],
  [0, 0.04, -0.05],
  [-0.2, 0.02, 0],
  [-0.32, 0.02, 0.07],
  [-0.32, 0.02, -0.07],
];
const BIRD = [...body, ...half, ...half.map(([x, y, z]) => [x, y, -z] as const)];

/** 航线绕中心在 x 方向走 ±半径、z 方向 ±0.6 半径、上下 ±0.12 半径（拼进着色器，见 SEABIRD_WGSL）。 */
export const PATH_SHAPE = { x: 1, z: 0.6, y: 0.12 };

/** 着色器（gpu/wgsl/custom/seabirds.wgsl）用的形状常数，由 gpu/custom-specs.ts 拼在着色器源码前面：只有这一份。 */
export const SEABIRD_WGSL = `const ROOT: f32 = ${ROOT};
const ELBOW: f32 = ${ELBOW};
const PATH: vec3f = vec3f(${PATH_SHAPE.x}, ${PATH_SHAPE.y}, ${PATH_SHAPE.z});
`;

/**
 * 三群鸟：航线中心的范围 [x0, x1, y0, y1, z0, z1]、半径范围、几只。范围留出了航线摆动和半个翼展，
 * 让鸟碰不到货轮（world/cargo-ship-berth.ts 的 shipEnvelope）和两台吊机（world/quay-crane.ts 的 craneEnvelope），seabirds.test.ts 核对：
 * 一群在吊机北边的水面上低飞，一群在货轮东边的开阔水面上，一群在吊机顶以上的码头上空盘旋。
 */
export const FLOCKS: ReadonlyArray<{
  box: readonly number[];
  radius: readonly [number, number];
  count: number;
}> = [
  { box: [50, 72, 8, 14, 16, 40], radius: [6, 10], count: 4 },
  { box: [67, 81, 10, 18, -40, -18], radius: [8, 14], count: 4 },
  { box: [5, 30, 40, 46, 12, 25], radius: [12, 20], count: 4 },
];

/** 建海鸥网格；uTime 是共用的时间（和灯批次同一个）。 */
export const buildSeabirds = (uTime: { value: number }): Mesh => {
  const rand = createRng(7_303),
    pos: number[] = [],
    path: number[] = [],
    flight: number[] = [],
    between = (a: number, b: number) => a + (b - a) * rand();
  for (const { box, radius, count } of FLOCKS) {
    for (let i = 0; i < count; i += 1) {
      const r = between(...radius),
        // 角速度按 7–10 m/s 的平均航速换算（海鸥巡航的速度）；椭圆一圈的周长约是 2π × 0.8 r
        omega = (between(7, 10) / (0.8 * r)) * (rand() < 0.5 ? -1 : 1),
        bird = [between(box[0]!, box[1]!), between(box[2]!, box[3]!), between(box[4]!, box[5]!), r],
        wings = [omega, rand() * Math.PI * 2, between(10, 14), between(0.18, 0.32)];
      for (const [x, y, z] of BIRD) {
        pos.push(x, y, z);
        path.push(...bird);
        flight.push(...wings);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('aPath', new Float32BufferAttribute(path, 4));
  geo.setAttribute('aFlight', new Float32BufferAttribute(flight, 4));
  const mat = new MeshBasicMaterial({
    color: new Color(0.25, 0.26, 0.27),
    side: DoubleSide,
    fog: false,
  });
  mat.userData['gpuSpec'] = 'seabirds';
  mat.userData['shaderUniforms'] = { uTime };
  const mesh = new Mesh(geo, mat);
  // 位置在着色器里才算出来，包围盒不准：不做视锥剔除（systems/perf.ts 认 noCull）
  mesh.frustumCulled = false;
  mesh.userData['noCull'] = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = 'seabirds';
  return mesh;
};
