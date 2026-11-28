/**
 * 码头地面（apron）：材质、uniform、标线贴图、地面的几张贴图。
 * 画法在 gpu/wgsl/water/apron.wgsl；高度场和积水在 world/apron-field.ts，细节贴图在 world/apron-maps.ts。
 *
 * 地面分区按码头的数据（world/quay.ts 的 QUAY）：陆侧那条岸桥轨道往陆地 APRON_BEYOND_RAIL 到岸线是现浇混凝土的码头前沿，
 * 再往陆地是铺面沥青。
 */
import {
  CanvasTexture,
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  RGBAFormat,
  RepeatWrapping,
  UnsignedByteType,
  Vector4,
} from '../three/binds';
import type { Texture } from 'three';
import { HEIGHT_MIN, HEIGHT_SPAN, PUDDLE_DEPTH, type FieldRect } from './apron-field';
import { paintYard } from './berth4-ground';
import { SHED } from './berth4-shed-kit';
import { YARD_LANES, YARD_STACKS } from './levels/berth4-yard';
import { QUAY } from './quay';

/**
 * 码头前沿的混凝土从陆侧那条岸桥轨道往陆地多铺多宽（m）：行走台车和门腿底梁外伸约 1.5 m，
 * 再留 3 m 放舱盖板、做绑扎的作业带，这一条要承重，和前沿一起现浇。
 */
const APRON_BEYOND_RAIL = 4.5;
/** 混凝土分仓的边长（m）：现浇码头面每 5 m 左右一道缩缝。 */
const BAY = 5;

/** 一张 RGBA8 数据贴图（不带颜色空间，线性取样；mips 为 false 时只有第 0 级：着色器总在第 0 级取样的贴图）。 */
export const dataTexture = (
  data: Uint8Array,
  w: number,
  h: number,
  opts: { repeat: boolean; mips: boolean; aniso?: number },
) => {
  const tex = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = opts.repeat ? RepeatWrapping : ClampToEdgeWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = opts.mips ? LinearMipmapLinearFilter : LinearFilter;
  tex.generateMipmaps = opts.mips;
  tex.anisotropy = opts.aniso ?? 1;
  tex.colorSpace = NoColorSpace;
  tex.needsUpdate = true;
  return tex;
};

/** 标线画在哪一块（世界 xz 的矩形）：码头前沿那段，Berth 4 再加上堆场的车道、箱块和库棚门前，各留 4 m。 */
export const paintedArea = (yard: boolean) => {
  const xs: number[] = [QUAY.rails[0] - APRON_BEYOND_RAIL, QUAY.x],
    zs: number[] = [QUAY.z0, QUAY.z1];
  if (yard) {
    for (const lane of Object.values(YARD_LANES))
      for (const [x, z] of [lane.from, lane.to]) {
        xs.push(x - lane.width, x + lane.width);
        zs.push(z - lane.width, z + lane.width);
      }
    // 箱块中心外放 8 m（一排 40 尺箱的半长），库棚四角
    for (const s of YARD_STACKS) {
      xs.push(s.at[0] - 8, s.at[0] + 8);
      zs.push(s.at[1] - 8, s.at[1] + 8);
    }
    xs.push(SHED.x0, SHED.x1);
    zs.push(SHED.z0, SHED.z1);
  }
  const x0 = Math.min(...xs) - 4,
    z0 = Math.min(...zs) - 4;
  return { x0, z0, w: Math.max(...xs) + 4 - x0, h: Math.max(...zs) + 4 - z0 };
};

/**
 * 码头前沿的标线（R 黄漆、G 白漆）：
 * - 每条岸桥轨道陆侧 1 m 一道 20 cm 宽的黄实线：行走台车压过来的危险区边界；
 * - 两条轨道之间 10 m 宽，分成三条 3.5 m 左右的集卡道，中间两道白虚线（画 4 m、空 6 m）；
 * - 胸墙内沿一道黄实线：胸墙上只能系缆、走人。
 */
const paintQuay = (g: CanvasRenderingContext2D) => {
  const yellow = '#ff0000',
    white = '#00ff00',
    [r0, r1] = QUAY.rails,
    lane = (r1 - r0 - 2) / 3,
    line = (x: number, w: number, color: string, dash: number[] = []) => {
      g.strokeStyle = color;
      g.lineWidth = w;
      g.setLineDash(dash);
      g.beginPath();
      g.moveTo(x, QUAY.z0 + 0.5);
      g.lineTo(x, QUAY.z1 - 0.5);
      g.stroke();
    };
  line(r0 - 1, 0.2, yellow);
  line(r1 - 1, 0.2, yellow);
  for (const k of [1, 2]) line(r0 + 1 + lane * k, 0.12, white, [4, 6]);
  line(QUAY.x - 1.3, 0.1, yellow);
  g.setLineDash([]);
};

/** 标线贴图每米多少像素：线宽 10–20 cm，每米 28 像素时一道线 3–6 个像素，近处看边缘不糊。 */
const MARK_PX_PER_M = { high: 28, low: 14 } as const;
/** 画布最长边（浏览器和显卡都能放下的大小）。 */
const MARK_MAX_PX = 4_096;

/**
 * 标线贴图（每米 MARK_PX_PER_M 像素，对着 painted 那块）；Berth 4 再画堆场的（world/berth4-ground.ts 的 paintYard）。
 * redraw() 重画一遍（字体加载完以后调，喷字换成正式字体）。
 */
export const marksTexture = (
  painted: ReturnType<typeof paintedArea>,
  opts: { yard: boolean; font: string; hiRes: boolean },
) => {
  const canvas = document.createElement('canvas'),
    perM = Math.min(
      opts.hiRes ? MARK_PX_PER_M.high : MARK_PX_PER_M.low,
      MARK_MAX_PX / Math.max(painted.w, painted.h),
    );
  canvas.width = Math.ceil(painted.w * perM);
  canvas.height = Math.ceil(painted.h * perM);
  const tex = new CanvasTexture(canvas);
  const redraw = () => {
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(perM, 0, 0, perM, -painted.x0 * perM, -painted.z0 * perM);
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'butt';
    paintQuay(g);
    if (opts.yard) paintYard(g, opts.font);
    tex.needsUpdate = true;
  };
  tex.flipY = false;
  tex.colorSpace = NoColorSpace;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  redraw();
  return { tex, redraw };
};

export interface ApronTextures {
  mask: Texture;
  detail: Texture;
  detailN: Texture;
  marks: Texture;
  black: Texture;
}

/** 地面材质（gpu/water-specs.ts 的 apron 规格）。uWater 每帧写水位，uRain 写雨量。 */
export const buildApron = (
  textures: ApronTextures,
  field: FieldRect,
  marks: ReturnType<typeof paintedArea>,
  plane: FieldRect,
  wet: { value: number },
) => {
  const uniforms = {
      uTime: { value: 0 },
      uRain: { value: 0 },
      uWetG: wet,
      // 水位、高度贴图的起点和满格、算水洼的深度门槛（apron-field.ts）
      uWater: { value: new Vector4(0, HEIGHT_MIN, HEIGHT_SPAN, PUDDLE_DEPTH) },
      uMaskRect: { value: new Vector4(field.x0, field.z0, 1 / field.w, 1 / field.h) },
      uMarkRect: {
        value: new Vector4(marks.x0, marks.z0, 1 / marks.w, 1 / marks.h),
      },
      // 混凝土从哪里开始（x）、分仓边长
      uApronX: { value: QUAY.rails[0] - APRON_BEYOND_RAIL },
      uBay: { value: BAY },
      uMask: { value: textures.mask },
      uMarks: { value: textures.marks },
      uDetail: { value: textures.detail },
      uDetailN: { value: textures.detailN },
      uReflOn: { value: 0 },
      uReflLod: { value: 0 },
      uReflMatrix: { value: new Matrix4() },
      uRefl: { value: textures.black as Texture | null },
    },
    material = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  material.name = 'apron_wet';
  // 渲染器按这个标记选自定义 WGSL（render/extract.ts、gpu/water-specs.ts），按名字读 uniform
  material.userData['gpuSpec'] = 'apron';
  material.userData['shaderUniforms'] = uniforms;
  // 地面铺满 plane（world/ground-setup.ts 的 apronRect：场地外再留一圈，更远处是远景的陆地）
  const mesh = new Mesh(
    new PlaneGeometry(plane.w, plane.h, 1, 1)
      .rotateX(-Math.PI / 2)
      .translate(plane.x0 + plane.w / 2, 0, plane.z0 + plane.h / 2),
    material,
  );
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'apron';
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return { mesh, uniforms };
};
