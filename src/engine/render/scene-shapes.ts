/**
 * 提取那一侧读取的场景对象形状（shim 的 BufferGeometry / BufferAttribute / Texture 的鸭子类型）。
 * 渲染器（gpu/）不读这些对象，只收 render/resources.ts 与 extract.ts 从它们算出的数据。
 */

export type AttrLike = {
  count: number;
  itemSize: number;
  normalized?: boolean;
  array: ArrayLike<number>;
  getX(i: number): number;
  getY(i: number): number;
  getZ(i: number): number;
  getW?(i: number): number;
  needsUpdate?: boolean;
  isInstancedBufferAttribute?: boolean;
};
export type GeometryLike = {
  attributes: Record<string, AttrLike | undefined>;
  index: AttrLike | null;
  /** InstancedBufferGeometry：画几份（默认 Infinity = 按实例属性的长度）。 */
  instanceCount?: number;
  /** three 的手设包围球（顶点着色器会移动顶点的网格用它），有就优先。 */
  boundingSphere?: { center: { x: number; y: number; z: number }; radius: number } | null;
};

export type TextureLike = {
  image?: unknown;
  needsUpdate?: boolean;
  flipY?: boolean;
  colorSpace?: string;
  wrapS?: number;
  wrapT?: number;
  generateMipmaps?: boolean;
  anisotropy?: number;
  offset?: { x: number; y: number };
  repeat?: { x: number; y: number };
  center?: { x: number; y: number };
  rotation?: number;
};

/** three Texture.updateMatrix(setUvTransform)：uv' = M · (uv, 1)，原地写出 6 个 float（零分配）。 */
export const writeUvTransformRows = (
  tex: TextureLike | null | undefined,
  out: [number, number, number, number, number, number],
): [number, number, number, number, number, number] => {
  if (!tex) {
    out[0] = 1;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    out[4] = 1;
    out[5] = 0;
    return out;
  }
  const ox = tex.offset?.x ?? 0;
  const oy = tex.offset?.y ?? 0;
  const rx = tex.repeat?.x ?? 1;
  const ry = tex.repeat?.y ?? 1;
  const cx = tex.center?.x ?? 0;
  const cy = tex.center?.y ?? 0;
  const r = tex.rotation ?? 0;
  const c = r === 0 ? 1 : Math.cos(r);
  const s = r === 0 ? 0 : Math.sin(r);
  out[0] = rx * c;
  out[1] = rx * s;
  out[2] = -rx * (c * cx + s * cy) + cx + ox;
  out[3] = -ry * s;
  out[4] = ry * c;
  out[5] = -ry * (-s * cx + c * cy) + cy + oy;
  return out;
};

/** three Texture.updateMatrix(setUvTransform)：uv' = M · (uv, 1)，按两行写出（6 个 float）。 */
export const uvTransformRows = (
  tex: TextureLike | null | undefined,
): [number, number, number, number, number, number] =>
  writeUvTransformRows(tex, [1, 0, 0, 0, 1, 0]);
