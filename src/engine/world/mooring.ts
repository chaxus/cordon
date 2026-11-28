/**
 * 接应艇的两根系船缆。
 * 每根缆从船上的系缆桩出发，越过浮筒，搭过码头边沿，套到岸上的系缆桩。船随浪起伏、摇摆，
 * 船上的点每帧按船的姿态重新算，缆绳的网格跟着改（几何不重建，只改顶点；渲染器每次重传都会重算包围球）。
 */
import type { Material, Object3D } from '../three/binds';
import { BufferAttribute, BufferGeometry, Mesh, Vector3 } from '../three/binds';
import { BOLLARD_ROPE } from '../props/structures/barriers';
import { QUAY } from './quay';
import { ROPE_R } from './rescue-boat';

type P3 = readonly [number, number, number];
/** 一根缆：船上的点（从系缆桩起，越过浮筒的几个点，船体局部坐标），岸上两点（码头边沿、系缆桩，世界坐标）。 */
export interface MooringLine {
  boat: readonly P3[];
  edge: P3;
  bollard: P3;
}

/** 一根缆在岸上的两点：码头边沿（缆从临水棱的角钢上搭过去）和系缆桩桩身上套缆的地方（接应艇、货轮的缆都用）。 */
export const quayEnds = (
  last: Vector3,
  bollardZ: number,
): Pick<MooringLine, 'edge' | 'bollard'> => {
  const bx = QUAY.bollardX,
    clear = QUAY.angle + 0.016,
    ex = QUAY.x + clear,
    ez = bollardZ + (last.z - bollardZ) * ((ex - bx) / (last.x - bx)),
    len = Math.hypot(ex - bx, ez - bollardZ),
    r = BOLLARD_ROPE.r;
  return {
    edge: [ex, QUAY.top + clear, ez],
    bollard: [bx + ((ex - bx) / len) * r, BOLLARD_ROPE.y, bollardZ + ((ez - bollardZ) / len) * r],
  };
};

const RING = 6;
/** 船上最后一点到码头边沿那一段分几节、垂多少（按长度的比例，缆是带一点松的）。 */
const SPAN = { steps: 12, sag: 0.035 };
/** 每根缆的点数：船上的、垂下那一段中间的、码头边沿和系缆桩。 */
const points = (line: MooringLine) => line.boat.length + SPAN.steps + 1;

/**
 * 下垂那一段（船上最后一点到码头边沿）上比例 t 处的点和缆的走向，和画出来的缆同一条垂线。
 * 船上的点按世界坐标算（船不动的时候用，比如货轮）。
 */
export const spanPoint = (line: MooringLine, t: number) => {
  const last = new Vector3(...line.boat.at(-1)!),
    edge = new Vector3(...line.edge),
    len = last.distanceTo(edge),
    p = last
      .clone()
      .lerp(edge, t)
      .add(new Vector3(0, -SPAN.sag * len * 4 * t * (1 - t), 0)),
    dir = edge
      .clone()
      .sub(last)
      .add(new Vector3(0, -SPAN.sag * len * 4 * (1 - 2 * t), 0))
      .normalize();
  return { p, dir };
};

/** 一根缆的中心线：船上的点 → 从最后一个点到码头边沿下垂的一段 → 码头边沿 → 系缆桩。 */
const centreLine = (onBoat: Vector3[], edge: Vector3, bollard: Vector3): Vector3[] => {
  const last = onBoat.at(-1)!,
    len = last.distanceTo(edge),
    pts = [...onBoat];
  for (let i = 1; i < SPAN.steps; i += 1) {
    const t = i / SPAN.steps;
    pts.push(
      last
        .clone()
        .lerp(edge, t)
        .add(new Vector3(0, -SPAN.sag * len * 4 * t * (1 - t), 0)),
    );
  }
  pts.push(edge, bollard);
  return pts;
};

/** 沿中心线扫圆管：每个点一圈 RING 个顶点，横截面垂直于相邻两点的方向。 */
const writeTube = (
  pts: Vector3[],
  pos: Float32Array,
  nrm: Float32Array,
  at: number,
  radius: number,
) => {
  const up = new Vector3(0, 1, 0),
    alt = new Vector3(1, 0, 0),
    side = new Vector3(),
    lift = new Vector3();
  pts.forEach((p, i) => {
    const dir = pts[Math.min(i + 1, pts.length - 1)]!.clone()
      .sub(pts[Math.max(i - 1, 0)]!)
      .normalize();
    side.crossVectors(dir, Math.abs(dir.y) > 0.95 ? alt : up).normalize();
    lift.crossVectors(side, dir);
    for (let k = 0; k < RING; k += 1) {
      const a = (k / RING) * Math.PI * 2,
        nx = side.x * Math.cos(a) + lift.x * Math.sin(a),
        ny = side.y * Math.cos(a) + lift.y * Math.sin(a),
        nz = side.z * Math.cos(a) + lift.z * Math.sin(a),
        o = (at + i * RING + k) * 3;
      pos[o] = p.x + nx * radius;
      pos[o + 1] = p.y + ny * radius;
      pos[o + 2] = p.z + nz * radius;
      nrm[o] = nx;
      nrm[o + 1] = ny;
      nrm[o + 2] = nz;
    }
  });
};

/** 每根缆的三角形：相邻两圈之间连成四边形。 */
const tubeIndex = (lines: readonly MooringLine[], starts: readonly number[]) => {
  const index: number[] = [];
  lines.forEach((line, l) => {
    for (let i = 0; i < points(line) - 1; i += 1) {
      for (let k = 0; k < RING; k += 1) {
        const a = (starts[l]! + i) * RING + k,
          b = (starts[l]! + i) * RING + ((k + 1) % RING);
        index.push(a, a + RING, b, b, a + RING, b + RING);
      }
    }
  });
  return index;
};

/** 建缆绳网格（世界坐标，挂在场景里不随船动的那一层）；update 传船体那一层，每帧调用。radius 是缆绳半径。 */
export const createMooring = (lines: readonly MooringLine[], mat: Material, radius = ROPE_R) => {
  const starts = lines.map((_, l) => lines.slice(0, l).reduce((n, line) => n + points(line), 0)),
    verts = lines.reduce((n, line) => n + points(line), 0) * RING,
    pos = new Float32Array(verts * 3),
    nrm = new Float32Array(verts * 3),
    geo = new BufferGeometry(),
    posAttr = new BufferAttribute(pos, 3),
    nrmAttr = new BufferAttribute(nrm, 3);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', nrmAttr);
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(verts * 2), 2));
  geo.setIndex(tubeIndex(lines, starts));
  const mesh = new Mesh(geo, mat);
  mesh.name = 'mooring';
  mesh.castShadow = false;
  const update = (hull: Object3D) => {
    // 父层（船的 root）这一帧刚挪过：连父层一起更新，船上的点才不落后一帧
    hull.updateWorldMatrix(true, false);
    lines.forEach((line, l) => {
      const onBoat = line.boat.map((p) => new Vector3(...p).applyMatrix4(hull.matrixWorld));
      writeTube(
        centreLine(onBoat, new Vector3(...line.edge), new Vector3(...line.bollard)),
        pos,
        nrm,
        starts[l]! * RING,
        radius,
      );
    });
    posAttr.needsUpdate = true;
    nrmAttr.needsUpdate = true;
  };
  return { mesh, update };
};
