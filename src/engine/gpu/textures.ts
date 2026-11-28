/**
 * 贴图内容（TextureData，由 render/resources.ts 打包）→ GPUTexture，按资源 id 缓存；登记烘焙结果、生成 mip、缓存采样器。
 * 约定同 three：srgb 用 -srgb 格式（采样即得线性值），flipY 让图像底行对 v=0。
 */

import type { ResourceId, SamplerDesc, TextureData } from './render-list';
import mipWgsl from './wgsl/util/mip.wgsl?raw';

const REPEAT = 1000;
const MIRRORED = 1002;
const addressMode = (wrap: number | undefined): GPUAddressMode =>
  wrap === REPEAT ? 'repeat' : wrap === MIRRORED ? 'mirror-repeat' : 'clamp-to-edge';

const mipCount = (w: number, h: number): number => Math.floor(Math.log2(Math.max(w, h))) + 1;

/** 生成 mipmap：从上一级线性采样缩一半。 */
export const MIP_SHADER = mipWgsl;

export type TextureStore = {
  /** 登记已在 GPU 上的贴图（烘焙结果、平面反射图），之后按 id 取用；释放 id 时不销毁它。 */
  register(id: ResourceId, gpu: GPUTexture): void;
  /** 上传新的或更新的内容。 */
  update(data: TextureData): void;
  /** 可采样视图；还没有内容时返回 null。 */
  view(id: ResourceId): GPUTextureView | null;
  /** 释放 id 对应的贴图（上传的销毁，登记的只解除关联）。 */
  drop(id: ResourceId): void;
  sampler(desc: SamplerDesc): GPUSampler;
  white: GPUTextureView;
  black: GPUTextureView;
  flatNormal: GPUTextureView;
  /** 给已写好第 0 级的贴图补齐其余 mip；传 enc 时写入同一命令编码器而不额外 submit。 */
  generateMips(texture: GPUTexture, enc?: GPUCommandEncoder): void;
};

export const createTextureStore = (device: GPUDevice): TextureStore => {
  const entries = new Map<
    ResourceId,
    { texture: GPUTexture; view: GPUTextureView; owned: boolean }
  >();
  const samplers = new Map<string, GPUSampler>();
  const mipModule = device.createShaderModule({ code: MIP_SHADER });
  const mipPipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  const mipSampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const mipChainCache = new WeakMap<
    GPUTexture,
    Array<{ group: GPUBindGroup; dst: GPUTextureView }>
  >();

  const solid = (rgba: [number, number, number, number]): GPUTextureView => {
    const t = device.createTexture({
      size: [1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture({ texture: t }, new Uint8Array(rgba), { bytesPerRow: 4 }, [1, 1]);
    return t.createView();
  };

  const generateMips = (texture: GPUTexture, outerEnc?: GPUCommandEncoder): void => {
    if (texture.mipLevelCount <= 1) return;
    let pipeline = mipPipelines.get(texture.format);
    if (!pipeline) {
      pipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: mipModule, entryPoint: 'vs' },
        fragment: { module: mipModule, entryPoint: 'fs', targets: [{ format: texture.format }] },
        primitive: { topology: 'triangle-list' },
      });
      mipPipelines.set(texture.format, pipeline);
    }
    let chain = mipChainCache.get(texture);
    if (!chain) {
      chain = [];
      const layout = pipeline.getBindGroupLayout(0);
      for (let level = 1; level < texture.mipLevelCount; level += 1) {
        chain.push({
          group: device.createBindGroup({
            layout,
            entries: [
              {
                binding: 0,
                resource: texture.createView({ baseMipLevel: level - 1, mipLevelCount: 1 }),
              },
              { binding: 1, resource: mipSampler },
            ],
          }),
          dst: texture.createView({ baseMipLevel: level, mipLevelCount: 1 }),
        });
      }
      mipChainCache.set(texture, chain);
    }
    const enc = outerEnc ?? device.createCommandEncoder();
    for (let i = 0; i < chain.length; i += 1) {
      const step = chain[i]!;
      const pass = enc.beginRenderPass({
        colorAttachments: [
          {
            view: step.dst,
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, step.group);
      pass.draw(3);
      pass.end();
    }
    if (!outerEnc) device.queue.submit([enc.finish()]);
  };

  const formatOf = (d: TextureData): GPUTextureFormat =>
    d.srgb ? 'rgba8unorm-srgb' : 'rgba8unorm';
  const levelsOf = (d: TextureData): number => (d.mips ? mipCount(d.width, d.height) : 1);
  const create = (d: TextureData): GPUTexture =>
    device.createTexture({
      size: [d.width, d.height],
      format: formatOf(d),
      mipLevelCount: levelsOf(d),
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
  /** 把内容写进 texture 的第 0 级并补齐 mip。 */
  const write = (texture: GPUTexture, d: TextureData): void => {
    const { width, height } = d;
    if (d.external) {
      device.queue.copyExternalImageToTexture(
        { source: d.image as GPUCopyExternalImageSource, flipY: d.flipY },
        { texture, premultipliedAlpha: false },
        [width, height],
      );
    } else {
      const data = (d.image as { data: Uint8Array | Uint8ClampedArray }).data;
      let bytes: Uint8Array = new Uint8Array(data.buffer, data.byteOffset, width * height * 4);
      if (d.flipY) {
        const flipped = new Uint8Array(bytes.length);
        for (let y = 0; y < height; y += 1)
          flipped.set(
            bytes.subarray((height - 1 - y) * width * 4, (height - y) * width * 4),
            y * width * 4,
          );
        bytes = flipped;
      }
      device.queue.writeTexture(
        { texture },
        bytes as unknown as GPUAllowSharedBufferSource,
        { bytesPerRow: width * 4 },
        [width, height],
      );
    }
    generateMips(texture);
  };

  const drop = (id: ResourceId): void => {
    const e = entries.get(id);
    if (e?.owned) e.texture.destroy();
    entries.delete(id);
  };

  return {
    register(id, gpu) {
      drop(id);
      entries.set(id, { texture: gpu, view: gpu.createView(), owned: false });
    },
    update(data) {
      // 尺寸和格式不变（如重画的 canvas 贴花）就原地写：视图不变，引用它的 bind group 不用重建
      const e = entries.get(data.id);
      const t = e?.texture;
      if (
        e?.owned &&
        t &&
        t.width === data.width &&
        t.height === data.height &&
        t.format === formatOf(data) &&
        t.mipLevelCount === levelsOf(data)
      ) {
        write(t, data);
        return;
      }
      const texture = create(data);
      write(texture, data);
      drop(data.id);
      entries.set(data.id, { texture, view: texture.createView(), owned: true });
    },
    view: (id) => entries.get(id)?.view ?? null,
    drop,
    sampler(desc) {
      const u = addressMode(desc.wrapS);
      const v = addressMode(desc.wrapT);
      const aniso = Math.max(1, Math.min(16, Math.round(desc.anisotropy ?? 8)));
      const key = `${u}|${v}|${aniso}`;
      let s = samplers.get(key);
      if (!s) {
        s = device.createSampler({
          addressModeU: u,
          addressModeV: v,
          magFilter: 'linear',
          minFilter: 'linear',
          mipmapFilter: 'linear',
          maxAnisotropy: aniso,
        });
        samplers.set(key, s);
      }
      return s;
    },
    white: solid([255, 255, 255, 255]),
    black: solid([0, 0, 0, 255]),
    flatNormal: solid([128, 128, 255, 255]),
    generateMips,
  };
};
