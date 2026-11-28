/**
 * Shared helpers for first-person models (rifle, hands): vertex colors and geometry merge.
 */
import { BufferAttribute, BufferGeometry } from '../../three/binds';

export type RGB = readonly [number, number, number];

/** Small deterministic noise 0..1 for vertex color variation so large flats do not look like plastic. */
const hash = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43_758.545_3;
  return s - Math.floor(s);
};

const vertexCount = (geo: BufferGeometry): number => geo.getAttribute('position')?.count ?? 0;

/** Paint vertex colors: base RGB times position-varying shade. */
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

/** Merge into one non-indexed geometry (position / normal / uv / color). */
export const merge = (parts: BufferGeometry[]): BufferGeometry => {
  const flat = parts.map((part) => (part.index ? part.toNonIndexed() : part));
  let count = 0;
  for (const part of flat) {
    count += vertexCount(part);
  }
  const out = {
    position: new Float32Array(count * 3),
    normal: new Float32Array(count * 3),
    uv: new Float32Array(count * 2),
    color: new Float32Array(count * 3),
  };
  let at = 0;
  for (const part of flat) {
    if (!part.getAttribute('normal')) {
      part.computeVertexNormals();
    }
    const n = vertexCount(part);
    for (const key of ['position', 'normal', 'color'] as const) {
      const attr = part.getAttribute(key);
      for (let i = 0; i < n; i += 1) {
        out[key][(at + i) * 3] = attr ? attr.getX(i) : 1;
        out[key][(at + i) * 3 + 1] = attr ? attr.getY(i) : 1;
        out[key][(at + i) * 3 + 2] = attr ? attr.getZ(i) : 1;
      }
    }
    const uv = part.getAttribute('uv');
    for (let i = 0; i < n; i += 1) {
      out.uv[(at + i) * 2] = uv ? uv.getX(i) : 0;
      out.uv[(at + i) * 2 + 1] = uv ? uv.getY(i) : 0;
    }
    at += n;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(out.position, 3));
  geo.setAttribute('normal', new BufferAttribute(out.normal, 3));
  geo.setAttribute('uv', new BufferAttribute(out.uv, 2));
  geo.setAttribute('color', new BufferAttribute(out.color, 3));
  geo.computeBoundingSphere();
  return geo;
};