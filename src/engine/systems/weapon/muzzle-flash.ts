/**
 * 枪口焰的几何：几组交叉的方片，aType 告诉着色器每片画什么（gpu/wgsl/custom/muzzle.wgsl）。
 * 按 TR-4 的制退器设计：火主要从两侧排气孔横着喷出去，上排两个斜孔喷出两股小的，
 * 往前只有一个短锥。
 * - 0 前锥：沿枪管往前的两片交叉方片；
 * - 1 / 1.2 两侧主火舌（左 / 右），每股两片交叉；
 * - 2 / 2.2 斜上方的小火舌（左 / 右）；
 * - 3 核心：枪口一团白热的光，三片互相垂直；
 * - 4 余热：枪管热了以后，开火时枪口外多一圈暗红的环（亮度由 uHeat 决定）。
 * 原点在枪口，−z 朝前。uniform 由 create.ts 设置：uSeed（每发的噪声）、uInt（亮度）、uJet（火舌长短）、uHeat。
 */
import {
  AdditiveBlending,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
} from '../../three/binds';

type V3 = readonly [number, number, number];

const scale = (v: V3, k: number): V3 => [v[0] * k, v[1] * k, v[2] * k];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: V3): V3 => scale(v, 1 / Math.hypot(v[0], v[1], v[2]));

export function buildMuzzleFlash(): Mesh {
  const pos: number[] = [],
    uv: number[] = [],
    kind: number[] = [],
    idx: number[] = [];
  /** 一片方片：中心 c，两条半边 a、b（uv 的 x 沿 a，y 沿 b，0..1）。 */
  const quad = (c: V3, a: V3, b: V3, type: number): void => {
    const base = pos.length / 3;
    for (const [sa, sb] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      pos.push(
        c[0] + a[0] * sa + b[0] * sb,
        c[1] + a[1] * sa + b[1] * sb,
        c[2] + a[2] * sa + b[2] * sb,
      );
      uv.push((sa + 1) / 2, (sb + 1) / 2);
      kind.push(type);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  /** 一股火：从 from 沿 dir 伸出 len，两片交叉（一片在含 dir 和水平横向的面里，一片转 90°），根部半宽 w。 */
  const jet = (from: V3, dir: V3, len: number, w: number, type: number): void => {
    const d = unit(dir),
      side = unit(Math.abs(d[1]) > 0.95 ? cross(d, [1, 0, 0]) : cross(d, [0, 1, 0])),
      up = cross(side, d),
      half = scale(d, len / 2),
      c: V3 = [from[0] + half[0], from[1] + half[1], from[2] + half[2]];
    quad(c, scale(side, w), half, type);
    quad(c, scale(up, w), half, type);
  };
  // 前锥
  jet([0, 0, 0], [0, 0, -1], 0.17, 0.042, 0);
  // 制退器侧孔在枪口后约 1 厘米：主火舌横着出去、稍往后；斜孔朝上 40°
  const back = 0.22,
    tilt = 0.7;
  for (const [s, t] of [
    [-1, 0],
    [1, 0.2],
  ] as const) {
    jet([s * 0.01, 0, 0.01], [s * Math.cos(back), 0, Math.sin(back)], 0.18, 0.036, 1 + t);
    jet(
      [s * 0.007, 0.007, 0.012],
      [s * Math.cos(tilt) * Math.cos(back), Math.sin(tilt), Math.sin(back) * 0.6],
      0.095,
      0.026,
      2 + t,
    );
  }
  // 核心：三片互相垂直
  const r = 0.04;
  quad([0, 0, -0.006], [r, 0, 0], [0, r, 0], 3);
  quad([0, 0, -0.006], [r, 0, 0], [0, 0, r], 3);
  quad([0, 0, -0.006], [0, r, 0], [0, 0, r], 3);
  // 余热
  quad([0, 0, 0.004], [0.022, 0, 0], [0, 0.022, 0], 4);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('aType', new Float32BufferAttribute(kind, 1));
  geo.setIndex(idx);
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: { uSeed: { value: 0 }, uInt: { value: 0 }, uHeat: { value: 0 }, uJet: { value: 1 } },
  });
  // 渲染器按这个标记选自定义 WGSL（render/extract.ts、gpu/custom-specs.ts）
  mat.userData['gpuSpec'] = 'muzzle';
  const mesh = new Mesh(geo, mat);
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  return mesh;
}
