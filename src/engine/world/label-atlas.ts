/**
 * 关卡里喷涂文字的合图。
 *
 * 每段喷涂文字原本是一张小画布贴图、一个材质（材质库的 label，材质名 'label'），静态网格按材质合并时各占一次绘制。
 * 关卡搭好之后，这里把它们画进一张大图，网格的 uv 改到大图里各自的格子，都换成同一个材质：
 * - 大图从 512 × 512 起按像素数往上试，每个尺寸先按 3/4 分辨率放，放不下降到 1/2，再放不下换更大的，最大 2048 × 2048。
 * - 装箱用天际线（skyline）法：每块找当前轮廓上最低、最靠左能放下的位置，比按行排省地方。
 * - 每块周围留 4 px，把边上一圈像素往外抹开，远处取低一级 mipmap 时边上不会渗进别的字。
 * - 挂在 userData.noMerge 下的（会动、会换字的）不收；不到 4 张就不合（省不了几次绘制）。
 * - 字体异步加载：开局 10 秒、以及之后浏览器每报一次字体加载完的 3 秒里，看哪张源画布重画过，跟着重画合图。
 */
import type { BufferGeometry, Material, Object3D, Texture } from '../three/binds';
import { CanvasTexture, LinearMipmapLinearFilter, Mesh } from '../three/binds';

const LIMIT = 2048;
/** 能用的大图尺寸，按像素数从小到大（宽不小于高：喷涂的字都是横条）。 */
const SIZES: [number, number][] = [
  [512, 512],
  [1024, 512],
  [1024, 1024],
  [2048, 512],
  [2048, 1024],
  [2048, 2048],
];
const PAD = 4;
/** 字的最高保留分辨率：再高大图白占显存，近处也看不出。 */
const MAX_SCALE = 0.75;
const MIN_SOURCES = 4;
/** 换更大的图之前，字最多缩到这个分辨率。 */
const MIN_SCALE = 0.5;

type LabelMat = Material & { map: Texture };
type Source = { width: number; height: number } & CanvasImageSource;

interface Cell {
  mat: LabelMat;
  src: Source;
  meshes: Mesh[];
  w: number;
  h: number;
  x: number;
  y: number;
  drawn: number;
}

/** 合图的结果：count 合进去的贴图数（不合时为 0），update 每帧调用。 */
export interface LabelAtlas {
  count: number;
  material: Material | null;
  size?: [number, number];
  update(dt: number): void;
}

const skip: LabelAtlas = { count: 0, material: null, update() {} };

/** 天际线装箱：轮廓是一串 [x, 宽，顶] 段。放得下返回 true，并写好每块的 x、y。 */
const skyline = (cells: Cell[], W: number, H: number): boolean => {
  let line: [number, number, number][] = [[0, W, 0]];
  for (const c of [...cells].sort((a, b) => b.h - a.h || b.w - a.w)) {
    const w = c.w + 2 * PAD,
      h = c.h + 2 * PAD;
    let best = -1,
      bestY = Infinity;
    for (let i = 0; i < line.length; i += 1) {
      // 从第 i 段起往右铺 w 宽，下面最高的那段决定能放多低
      let span = 0,
        y = 0;
      for (let j = i; j < line.length && span < w; j += 1) {
        y = Math.max(y, line[j]![2]);
        span += line[j]![1];
      }
      if (span >= w && y + h <= H && y < bestY) {
        best = i;
        bestY = y;
      }
    }
    if (best < 0) {
      return false;
    }
    const x0 = line[best]![0];
    c.x = x0 + PAD;
    c.y = bestY + PAD;
    // 把被这块盖住的段换成一段新的顶
    const next: [number, number, number][] = [];
    for (const [sx, sw, sy] of line) {
      const s1 = sx + sw;
      if (s1 <= x0 || sx >= x0 + w) {
        next.push([sx, sw, sy]);
      } else {
        if (sx < x0) next.push([sx, x0 - sx, sy]);
        if (s1 > x0 + w) next.push([x0 + w, s1 - x0 - w, sy]);
      }
    }
    next.push([x0, w, bestY + h]);
    line = next.sort((a, b) => a[0] - b[0]);
  }
  return true;
};

/** 收集能合的文字网格，按材质分好。 */
const collect = (root: Object3D): Cell[] => {
  const byMat = new Map<LabelMat, Mesh[]>(),
    walk = (node: Object3D) => {
      if (node.userData['noMerge']) {
        return;
      }
      const mesh = node as Mesh,
        mat = mesh.material as LabelMat | undefined;
      if (mesh.isMesh && mat && !Array.isArray(mat) && mat.name === 'label') {
        const src = mat.map?.image as Source | undefined;
        if (src?.width && src.height) {
          byMat.set(mat, [...(byMat.get(mat) ?? []), mesh]);
        }
      }
      for (const child of node.children) {
        walk(child);
      }
    };
  walk(root);
  return [...byMat].map(([mat, meshes]) => {
    const src = mat.map.image as Source;
    return { mat, src, meshes, w: src.width, h: src.height, x: 0, y: 0, drawn: -1 };
  });
};

export const buildLabelAtlas = (root: Object3D): LabelAtlas => {
  if (typeof document === 'undefined') {
    return skip;
  }
  const cells = collect(root);
  if (cells.length < MIN_SOURCES) {
    return skip;
  }
  const full = cells.map((c) => [c.src.width, c.src.height] as const),
    fit = (scale: number, W: number, H: number) => {
      cells.forEach((c, i) => {
        c.w = Math.max(4, Math.round(full[i]![0] * scale));
        c.h = Math.max(4, Math.round(full[i]![1] * scale));
      });
      // 有一块比图还宽就换大图（不压扁字）
      return cells.every((c) => c.w + 2 * PAD <= W) && skyline(cells, W, H);
    };
  // 从小图试起（尺寸按像素数从小到大）：每个尺寸从 3/4 分辨率往下试到 1/2，放不下才换下一个；
  // 最大的图里还放不下就继续缩
  let W = 0,
    H = 0;
  search: {
    for (const [w, h] of SIZES) {
      for (let scale = MAX_SCALE; scale >= MIN_SCALE - 1e-6; scale *= 0.85) {
        if (fit(scale, w, h)) {
          [W, H] = [w, h];
          break search;
        }
      }
    }
    for (let scale = MIN_SCALE * 0.85; scale >= 0.2; scale *= 0.85) {
      if (fit(scale, LIMIT, LIMIT)) {
        [W, H] = [LIMIT, LIMIT];
        break search;
      }
    }
    return skip;
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  if (!g) {
    return skip;
  }
  g.imageSmoothingQuality = 'high';
  const paint = (c: Cell) => {
    const { src, x, y, w, h } = c,
      sw = src.width,
      sh = src.height;
    g.clearRect(x - PAD, y - PAD, w + 2 * PAD, h + 2 * PAD);
    g.drawImage(src, x, y, w, h);
    // 四条边各取 1 px 宽，拉伸到整个留白；四个角取角上的 1 px
    g.drawImage(src, 0, 0, 1, sh, x - PAD, y, PAD, h);
    g.drawImage(src, sw - 1, 0, 1, sh, x + w, y, PAD, h);
    g.drawImage(src, 0, 0, sw, 1, x, y - PAD, w, PAD);
    g.drawImage(src, 0, sh - 1, sw, 1, x, y + h, w, PAD);
    g.drawImage(src, 0, 0, 1, 1, x - PAD, y - PAD, PAD, PAD);
    g.drawImage(src, sw - 1, 0, 1, 1, x + w, y - PAD, PAD, PAD);
    g.drawImage(src, 0, sh - 1, 1, 1, x - PAD, y + h, PAD, PAD);
    g.drawImage(src, sw - 1, sh - 1, 1, 1, x + w, y + h, PAD, PAD);
    c.drawn = c.mat.map.version;
  };
  cells.forEach(paint);
  const texture = new CanvasTexture(canvas),
    proto = cells[0]!.mat;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  // 色彩空间和各向异性跟源贴图一致，材质的其余设置（透明、偏移、受光）照抄源材质
  texture.colorSpace = proto.map.colorSpace;
  texture.anisotropy = proto.map.anisotropy;
  const material = proto.clone() as LabelMat;
  material.name = 'label_atlas';
  material.map = texture;
  // 一个几何可能被几个网格共用：每个几何在每个格子里只改一份
  const moved = new Map<BufferGeometry, Map<Cell, BufferGeometry>>();
  for (const c of cells) {
    const u0 = c.x / W,
      du = c.w / W,
      // 画布 y 朝下、uv 的 v 朝上
      v0 = 1 - (c.y + c.h) / H,
      dv = c.h / H;
    for (const mesh of c.meshes) {
      const perCell = moved.get(mesh.geometry) ?? new Map<Cell, BufferGeometry>();
      moved.set(mesh.geometry, perCell);
      let geo = perCell.get(c);
      if (!geo) {
        geo = mesh.geometry.clone();
        const uv = geo.getAttribute('uv');
        if (uv) {
          for (let i = 0; i < uv.count; i += 1) {
            uv.setXY(i, u0 + uv.getX(i) * du, v0 + uv.getY(i) * dv);
          }
          uv.needsUpdate = true;
        }
        perCell.set(c, geo);
      }
      mesh.geometry = geo;
      mesh.material = material;
    }
  }
  // 源画布由材质库在字体加载完后再重画（它自己还会等一小会儿）：开局看 10 秒，之后每次浏览器报字体加载完再看 3 秒。
  // 开局的 10 秒过后撤掉监听，免得换关卡时旧合图被 document.fonts 一直拉着
  let watch = 10,
    life = 10;
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts,
    onFonts = () => {
      watch = Math.max(watch, 3);
    };
  fonts?.addEventListener('loadingdone', onFonts);
  return {
    count: cells.length,
    material,
    size: [W, H],
    update(dt: number) {
      const step = Math.min(dt || 0, 0.5);
      if (life > 0) {
        life -= step;
        if (life <= 0) {
          fonts?.removeEventListener('loadingdone', onFonts);
        }
      }
      if (watch <= 0) {
        return;
      }
      watch -= step;
      const stale = cells.filter((c) => c.mat.map.version !== c.drawn);
      if (stale.length) {
        stale.forEach(paint);
        texture.needsUpdate = true;
      }
    },
  };
};
