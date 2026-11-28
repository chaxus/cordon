/**
 * 场景图对象 → 资源 id（gpu/render-list.ts ResourceId）。提取时给几何体、贴图、材质、物体分配 id，
 * 发现新的或被标记 needsUpdate 的几何体 / 贴图时打包内容，攒到 take() 一并交给渲染器；对象被回收后它的 id 进 released。
 *
 * 约定同 three：needsUpdate 由这里读取并清零（渲染器不再碰场景对象）；DataTexture 默认不翻转，其余图像默认翻转。
 */

import { SKIN_FLOATS, VERTEX_FLOATS } from '../gpu/geometry-cache';
import type { GeometryData, ResourceId, ResourceUpdates, TextureData } from '../gpu/render-list';
import type { AttrLike, GeometryLike, TextureLike } from './scene-shapes';

/** 归一化整数属性还原成 0..1 / -1..1（three 的 normalized 约定）。 */
const denormScale = (attr: AttrLike): number => {
  if (!attr.normalized) return 1;
  const a = attr.array;
  if (a instanceof Uint8Array || a instanceof Uint8ClampedArray) return 1 / 255;
  if (a instanceof Uint16Array) return 1 / 65535;
  if (a instanceof Int8Array) return 1 / 127;
  if (a instanceof Int16Array) return 1 / 32767;
  return 1;
};

const component = (attr: AttrLike, i: number, c: number): number => {
  if (c === 0) return attr.getX(i);
  if (c === 1) return attr.getY(i);
  if (c === 2) return attr.getZ(i);
  return attr.getW ? attr.getW(i) : 0;
};

const packVertices = (geo: GeometryLike, pos: AttrLike): Float32Array => {
  const n = geo.attributes['normal'];
  const uv = geo.attributes['uv'];
  const col = geo.attributes['color'];
  const out = new Float32Array(pos.count * VERTEX_FLOATS);
  const colScale = col ? denormScale(col) : 1;
  const nScale = n ? denormScale(n) : 1;
  for (let i = 0; i < pos.count; i += 1) {
    const o = i * VERTEX_FLOATS;
    out[o] = pos.getX(i);
    out[o + 1] = pos.getY(i);
    out[o + 2] = pos.getZ(i);
    if (n) {
      out[o + 3] = n.getX(i) * nScale;
      out[o + 4] = n.getY(i) * nScale;
      out[o + 5] = n.getZ(i) * nScale;
    }
    if (uv) {
      out[o + 6] = uv.getX(i);
      out[o + 7] = uv.getY(i);
    }
    if (col) {
      out[o + 8] = col.getX(i) * colScale;
      out[o + 9] = col.getY(i) * colScale;
      out[o + 10] = (col.itemSize > 2 ? col.getZ(i) : 1) * colScale;
    } else {
      out[o + 8] = 1;
      out[o + 9] = 1;
      out[o + 10] = 1;
    }
  }
  return out;
};

const packSkin = (geo: GeometryLike, count: number): Float32Array | null => {
  const si = geo.attributes['skinIndex'];
  const sw = geo.attributes['skinWeight'];
  if (!si || !sw) return null;
  const out = new Float32Array(count * SKIN_FLOATS);
  for (let i = 0; i < count; i += 1) {
    for (let c = 0; c < 4; c += 1) {
      out[i * SKIN_FLOATS + c] = component(si, i, c);
      out[i * SKIN_FLOATS + 4 + c] = component(sw, i, c) * denormScale(sw);
    }
  }
  return out;
};

const packIndex = (idx: AttrLike, vertices: number): Uint16Array | Uint32Array => {
  const wide = vertices > 65535 || idx.array instanceof Uint32Array;
  const arr = wide ? new Uint32Array(idx.count) : new Uint16Array(idx.count);
  for (let i = 0; i < idx.count; i += 1) arr[i] = idx.getX(i);
  return arr;
};

const STANDARD = new Set(['position', 'normal', 'uv', 'color', 'skinIndex', 'skinWeight']);
const packExtra = (geo: GeometryLike): GeometryData['extra'] => {
  const out: Array<GeometryData['extra'][number]> = [];
  for (const [name, attr] of Object.entries(geo.attributes)) {
    if (!attr || STANDARD.has(name) || attr.count === 0) continue;
    const data = new Float32Array(attr.count * attr.itemSize);
    const src = attr.array;
    const k = denormScale(attr);
    for (let i = 0; i < data.length; i += 1) data[i] = (src[i] as number) * k;
    out.push({
      name,
      data,
      itemSize: attr.itemSize,
      instanced: attr.isInstancedBufferAttribute === true,
      count: attr.count,
    });
  }
  return out;
};

/** 局部包围球：three 的手设包围球优先，否则取顶点包围盒中心与到它的最远距离（视锥剔除用）。 */
const sphereOf = (geo: GeometryLike, pos: AttrLike): GeometryData['sphere'] => {
  const bs = geo.boundingSphere;
  if (bs) return [bs.center.x, bs.center.y, bs.center.z, bs.radius];
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    z1 = -Infinity;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    cz = (z0 + z1) / 2;
  let r2 = 0;
  for (let i = 0; i < pos.count; i += 1) {
    const dx = pos.getX(i) - cx,
      dy = pos.getY(i) - cy,
      dz = pos.getZ(i) - cz;
    r2 = Math.max(r2, dx * dx + dy * dy + dz * dz);
  }
  return [cx, cy, cz, Math.sqrt(r2)];
};

const isExternal = (img: unknown): img is GPUCopyExternalImageSource =>
  (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) ||
  (typeof OffscreenCanvas !== 'undefined' && img instanceof OffscreenCanvas) ||
  (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) ||
  (typeof HTMLImageElement !== 'undefined' &&
    img instanceof HTMLImageElement &&
    img.complete &&
    img.naturalWidth > 0) ||
  (typeof ImageData !== 'undefined' && img instanceof ImageData);

/** 能上传就给出内容；没有图像、尺寸为 0、不是 RGBA8 数据时返回 null（下一帧再试）。 */
const textureData = (id: ResourceId, tex: TextureLike): TextureData | null => {
  const img = tex.image as
    | {
        width?: number;
        height?: number;
        naturalWidth?: number;
        naturalHeight?: number;
        data?: unknown;
      }
    | null
    | undefined;
  if (!img) return null;
  const external = isExternal(img);
  const width = external ? img.naturalWidth || img.width : img.width;
  const height = external ? img.naturalHeight || img.height : img.height;
  if (!width || !height) return null;
  const common = {
    id,
    width,
    height,
    srgb: tex.colorSpace === 'srgb',
    mips: tex.generateMipmaps !== false,
  };
  if (external)
    return {
      ...common,
      image: img as GPUCopyExternalImageSource,
      external,
      flipY: tex.flipY !== false,
    };
  const data = img.data;
  if (
    !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
    data.length < width * height * 4
  )
    return null;
  return { ...common, image: { data, width, height }, external, flipY: tex.flipY === true };
};

export type ResourceTable = {
  /** 任意对象的身份 id（材质、物体）。 */
  id(obj: object): ResourceId;
  /** 几何体的 id；新的或内容有变时打包，等 take() 交出。 */
  geometry(geo: GeometryLike): ResourceId;
  /** 贴图的 id；还没上传过或标记了 needsUpdate 时打包。 */
  texture(tex: TextureLike): ResourceId;
  /** 取走攒下的变化（每份内容只交一次）。 */
  take(): ResourceUpdates;
};

export const createResourceTable = (): ResourceTable => {
  let next = 1;
  const ids = new WeakMap<object, ResourceId>();
  let released: ResourceId[] = [];
  const finalizer = new FinalizationRegistry<ResourceId>((id) => released.push(id));
  const id = (obj: object): ResourceId => {
    let v = ids.get(obj);
    if (v === undefined) {
      v = next;
      next += 1;
      ids.set(obj, v);
      finalizer.register(obj, v);
    }
    return v;
  };

  /** 每个已打包几何体上次用的 position / index 属性（换了属性对象也算内容有变）。 */
  const geoState = new Map<ResourceId, { position: unknown; index: unknown }>();
  const texUploaded = new Set<ResourceId>();
  let geometries = new Map<ResourceId, GeometryData>();
  let textures = new Map<ResourceId, TextureData>();

  const geometry = (geo: GeometryLike): ResourceId => {
    const gid = id(geo);
    const pos = geo.attributes['position'];
    const prev = geoState.get(gid);
    if (!pos || pos.count === 0) {
      // 内容被清空：让渲染器丢掉旧缓冲，之后有数据再重新打包
      if (prev) {
        geoState.delete(gid);
        geometries.delete(gid);
        released.push(gid);
      }
      return gid;
    }
    const attrs = Object.values(geo.attributes);
    const dirty =
      !prev ||
      geo.index?.needsUpdate === true ||
      attrs.some((a) => a?.needsUpdate === true) ||
      prev.position !== pos ||
      prev.index !== geo.index;
    if (!dirty) return gid;
    // 先被清空、同一批里又有了内容：撤回释放，否则渲染器会先建后删
    if (!prev && released.includes(gid)) released = released.filter((r) => r !== gid);
    geometries.set(gid, {
      id: gid,
      vertex: packVertices(geo, pos),
      skin: packSkin(geo, pos.count),
      index: geo.index ? packIndex(geo.index, pos.count) : null,
      hasNormal: geo.attributes['normal'] !== undefined,
      sphere: sphereOf(geo, pos),
      extra: packExtra(geo),
    });
    geoState.set(gid, { position: pos, index: geo.index });
    for (const a of attrs) if (a?.needsUpdate) a.needsUpdate = false;
    if (geo.index) geo.index.needsUpdate = false;
    return gid;
  };

  const texture = (tex: TextureLike): ResourceId => {
    const tid = id(tex);
    if (!texUploaded.has(tid) || tex.needsUpdate === true) {
      // 新图还没加载好时保留 needsUpdate，下一帧再试（第一次上传和之后换图都一样）
      const data = textureData(tid, tex);
      if (data) {
        textures.set(tid, data);
        texUploaded.add(tid);
        tex.needsUpdate = false;
      }
    }
    return tid;
  };

  return {
    id,
    geometry,
    texture,
    take() {
      const out: ResourceUpdates = {
        geometries: [...geometries.values()],
        textures: [...textures.values()],
        released,
      };
      for (const r of released) {
        geoState.delete(r);
        texUploaded.delete(r);
      }
      geometries = new Map();
      textures = new Map();
      released = [];
      return out;
    },
  };
};
