/**
 * 第一人称模型（步枪、手）共用的小工具：给几何体写顶点色、合并成一个几何。
 */
import { BufferAttribute, BufferGeometry } from '../../three/binds';

export type RGB = readonly [number, number, number];

/** 小的确定性噪声（0..1），给顶点色一点不均匀，免得大面看起来像塑料。 */
const hash = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43_758.545_3;
  return s - Math.floor(s);
};

/** 给几何体写顶点色：基色乘一点按位置变化的明暗。 */
export const paint = (geo: BufferGeometry, color: RGB, grain = 0.08): BufferGeometry => {
  const pos = geo.getAttribute('position');
  if (!pos) {
    return geo;
  }
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const shade =
      1 -
      grain / 2 +
      grain *
        hash(
          Math.round(pos.getX(i) * 90),
          Math.round(pos.getY(i) * 90),
          Math.round(pos.getZ(i) * 90),
        );
    colors[i * 3] = color[0] * shade;
    colors[i * 3 + 1] = color[1] * shade;
    colors[i * 3 + 2] = color[2] * shade;
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  return geo;
};

export { merge } from '../../core/geometry-merge';
