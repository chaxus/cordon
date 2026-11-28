/** 几何体内容（GeometryData，由 render/resources.ts 打包）→ GPU 缓冲，按资源 id 缓存。 */

import type { GeometryData, ResourceId } from './render-list';

/** 顶点交错布局：position 3 + normal 3 + uv 2 + color 3，共 11 个 float。缺的属性用 0 / 1 补齐。 */
export const VERTEX_FLOATS = 11;
/** 蒙皮属性：skinIndex 4 + skinWeight 4（索引转成 float）。 */
export const SKIN_FLOATS = 8;

/** 自定义材质用到的非标准属性（如 aSeed、aLamp）：每个一份 float32 缓冲。 */
export type ExtraAttribute = {
  buffer: GPUBuffer;
  itemSize: number;
  instanced: boolean;
  count: number;
};

export type GeometryGpu = {
  vertex: GPUBuffer;
  skin: GPUBuffer | null;
  index: GPUBuffer | null;
  indexFormat: GPUIndexFormat;
  /** 可绘制的元素数：有索引时是索引数，否则是顶点数。 */
  count: number;
  hasNormal: boolean;
  /** 局部包围球 (cx, cy, cz, r)（视锥剔除用）。 */
  sphere: readonly [number, number, number, number];
  extra: Map<string, ExtraAttribute>;
};

/** writeBuffer 要求字节数是 4 的倍数（奇数个 uint16 索引不满足），先补齐。 */
const upload = (device: GPUDevice, data: ArrayBufferView, usage: number): GPUBuffer => {
  const size = Math.max(4, Math.ceil(data.byteLength / 4) * 4);
  const buffer = device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
  let bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (bytes.byteLength !== size) {
    const padded = new Uint8Array(size);
    padded.set(bytes);
    bytes = padded;
  }
  device.queue.writeBuffer(buffer, 0, bytes as unknown as GPUAllowSharedBufferSource);
  return buffer;
};

export type GeometryCache = {
  /** 新建或更新一份几何体（大小不变的缓冲原地写入）。 */
  update(data: GeometryData): void;
  get(id: ResourceId): GeometryGpu | undefined;
  /** 释放 id 对应的缓冲（几何体被回收或清空）。 */
  drop(id: ResourceId): void;
  /** 当前缓存的 GPU 字节数（统计用）。 */
  bytes(): number;
  /** 释放全部缓存的 GPU 缓冲。 */
  dispose(): void;
};

export const createGeometryCache = (device: GPUDevice): GeometryCache => {
  const cache = new Map<ResourceId, GeometryGpu>();
  let totalBytes = 0;
  const sizeOf = (g: GeometryGpu): number => {
    let bytes = g.vertex.size + (g.skin?.size ?? 0) + (g.index?.size ?? 0);
    for (const e of g.extra.values()) bytes += e.buffer.size;
    return bytes;
  };

  /** 大小相同就写进旧缓冲（逐帧动画的几何，如手指弯曲），否则新建。 */
  const reuse = (
    old: GPUBuffer | null | undefined,
    data: ArrayBufferView,
    usage: number,
  ): GPUBuffer => {
    if (
      old &&
      old.size === Math.max(4, Math.ceil(data.byteLength / 4) * 4) &&
      data.byteLength % 4 === 0
    ) {
      device.queue.writeBuffer(old, 0, data as unknown as GPUAllowSharedBufferSource);
      return old;
    }
    old?.destroy();
    return upload(device, data, usage);
  };

  const buildExtra = (
    data: GeometryData,
    prev: GeometryGpu | undefined,
  ): Map<string, ExtraAttribute> => {
    const out = new Map<string, ExtraAttribute>();
    for (const e of data.extra) {
      const buffer = reuse(prev?.extra.get(e.name)?.buffer, e.data, GPUBufferUsage.VERTEX);
      out.set(e.name, { buffer, itemSize: e.itemSize, instanced: e.instanced, count: e.count });
    }
    for (const [name, e] of prev?.extra ?? []) if (!out.has(name)) e.buffer.destroy();
    return out;
  };

  const destroyEntry = (g: GeometryGpu): void => {
    g.vertex.destroy();
    g.skin?.destroy();
    g.index?.destroy();
    for (const e of g.extra.values()) e.buffer.destroy();
  };

  return {
    update(data) {
      const prev = cache.get(data.id);
      if (prev) totalBytes -= sizeOf(prev);
      const vertex = reuse(prev?.vertex, data.vertex, GPUBufferUsage.VERTEX);
      const skin = data.skin ? reuse(prev?.skin, data.skin, GPUBufferUsage.VERTEX) : null;
      if (!data.skin) prev?.skin?.destroy();
      const index = data.index ? reuse(prev?.index, data.index, GPUBufferUsage.INDEX) : null;
      if (!data.index) prev?.index?.destroy();
      const fresh: GeometryGpu = {
        vertex,
        skin,
        index,
        indexFormat: data.index instanceof Uint32Array ? 'uint32' : 'uint16',
        count: data.index ? data.index.length : data.vertex.length / VERTEX_FLOATS,
        hasNormal: data.hasNormal,
        sphere: data.sphere,
        extra: buildExtra(data, prev),
      };
      totalBytes += sizeOf(fresh);
      cache.set(data.id, fresh);
    },
    get: (id) => cache.get(id),
    drop(id) {
      const g = cache.get(id);
      if (!g) return;
      totalBytes -= sizeOf(g);
      destroyEntry(g);
      cache.delete(id);
    },
    bytes: () => totalBytes,
    dispose() {
      for (const g of cache.values()) destroyEntry(g);
      cache.clear();
      totalBytes = 0;
    },
  };
};
