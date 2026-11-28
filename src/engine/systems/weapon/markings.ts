/**
 * 枪身上的刻字（激光蚀刻）：一张运行时画出来的贴图图集，加一组贴在枪身表面的小方片。
 *
 * 图集按标签自动排（一排排往下放，放不下换行）；每个标签先画一层暗边（刻痕的阴影），再画浅灰的字，
 * 最后用几百道细划痕把字磨旧一点。贴片的位置表在 rifle-model.ts（RIFLE_MARKINGS）。
 */
import {
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from '../../three/binds';

/** 贴片：[标签，x, y, 往前的距离 u, 高，面]，面 'L' / 'R' 朝 ∓x，'T' 朝上。 */
export type Marking = readonly [string, number, number, number, number, 'L' | 'R' | 'T'];

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
/** 一个标签：格子高度、量宽度的函数（返回像素宽）、画法。 */
type Label = { h: number; measure: (g: CanvasRenderingContext2D) => number; draw: Draw };

const ETCH = 'rgba(206, 210, 206, 0.95)';
const ETCH_RED = 'rgba(232, 86, 52, 0.96)';
const ETCH_SHADOW = 'rgba(0, 0, 0, 0.5)';
// 都用系统自带的字体，画图集时不用等网络字体加载
const DISPLAY = '"Avenir Next Condensed", "DIN Condensed", "Arial Narrow", sans-serif';
const LABEL = '"DIN Alternate", "Helvetica Neue", Arial, sans-serif';
const MONO = '"SF Mono", Menlo, Consolas, monospace';
/** 刻痕阴影往右下错开的距离，按字号的比例算。 */
const DEPTH = 0.035;
/** 格子两边留的空白（像素）。 */
const MARGIN = 10;

/** 一行字：格子宽度按字量出来；先错开画暗边，再画字。 */
const text = (s: string, size: number, font: string, color = ETCH, weight = 'normal'): Label => {
  const f = `${weight} ${size}px ${font}`;
  return {
    h: Math.ceil(size * 1.2),
    measure: (g) => {
      g.font = f;
      return Math.ceil(g.measureText(s).width) + MARGIN * 2;
    },
    draw: (g, w, h) => {
      g.font = f;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const d = Math.max(1, size * DEPTH);
      g.fillStyle = ETCH_SHADOW;
      g.fillText(s, w / 2 + d, h / 2 + d);
      g.fillStyle = color;
      g.fillText(s, w / 2, h / 2);
    },
  };
};

/** 几行小字（警示语），左对齐，宽度取最长一行。 */
const lines = (rows: readonly string[], size: number): Label => {
  const f = `${size}px ${LABEL}`,
    step = size * 1.35;
  return {
    h: Math.ceil(step * rows.length),
    measure: (g) => {
      g.font = f;
      return Math.ceil(Math.max(...rows.map((r) => g.measureText(r).width))) + MARGIN * 2;
    },
    draw: (g) => {
      g.font = f;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      const d = Math.max(1, size * DEPTH);
      rows.forEach((row, i) => {
        const y = step * (i + 0.5);
        g.fillStyle = ETCH_SHADOW;
        g.fillText(row, MARGIN + d, y + d);
        g.fillStyle = ETCH;
        g.fillText(row, MARGIN, y);
      });
    },
  };
};

/** 厂标：三道斜杠组成的箭头，套在一个圆角方框里。 */
const emblem = (s: number): Label => ({
  h: s,
  measure: () => s,
  draw: (g) => {
    for (const [color, d] of [
      [ETCH_SHADOW, s * DEPTH],
      [ETCH, 0],
    ] as const) {
      g.strokeStyle = color;
      g.fillStyle = color;
      g.lineWidth = s * 0.07;
      g.beginPath();
      g.roundRect(s * 0.08 + d, s * 0.08 + d, s * 0.84, s * 0.84, s * 0.16);
      g.stroke();
      for (let k = 0; k < 3; k += 1) {
        const x = s * (0.24 + k * 0.17) + d;
        g.beginPath();
        g.moveTo(x, s * 0.74 + d);
        g.lineTo(x + s * 0.12, s * 0.74 + d);
        g.lineTo(x + s * 0.26, s * 0.26 + d);
        g.lineTo(x + s * 0.14, s * 0.26 + d);
        g.closePath();
        g.fill();
      }
    }
  },
});

/** 所有标签。字号按贴片在枪上的高度挑：大字 90 上下，小字 24–36。 */
const LABELS: Record<string, Label> = {
  model: text('TR-4', 90, DISPLAY, ETCH, 'bold'),
  maker: text('LINESMAN ARMS · K-LINE', 34, LABEL, ETCH, '500'),
  cal: text('CAL 5.8×40 · SN TR-004217', 26, MONO),
  safe: text('S', 36, LABEL, ETCH, 'bold'),
  semi: text('1', 36, LABEL, ETCH, 'bold'),
  auto: text('A', 36, LABEL, ETCH_RED, 'bold'),
  rack: text('P9-07', 96, DISPLAY, 'rgba(226, 220, 196, 0.93)', 'bold'),
  warn: lines(['CLEAR CHAMBER BEFORE STOWAGE', 'CONTRACTED PERSONNEL ONLY', 'KL-REG 44/7'], 24),
  optic: text('HX-2 REFLEX', 44, LABEL, ETCH, '600'),
  logo: emblem(104),
  r2: text('T2', 28, MONO),
  r4: text('T4', 28, MONO),
  r6: text('T6', 28, MONO),
  r8: text('T8', 28, MONO),
  r10: text('T10', 28, MONO),
  r12: text('T12', 28, MONO),
};

const ATLAS_W = 1024;
/** 标签之间的间距：贴片在屏幕上很小、会用到低级 mipmap，间距要够大才不互相渗色。 */
const PAD = 16;

type Rect = readonly [number, number, number, number];

/** 一排排往下摆：放不下就换一排，排高取这一排最高的标签。返回每个标签的格子和图集高度（2 的幂）。 */
const pack = (g: CanvasRenderingContext2D): { rects: Record<string, Rect>; height: number } => {
  const rects: Record<string, Rect> = {};
  let x = PAD,
    y = PAD,
    rowH = 0;
  for (const [name, label] of Object.entries(LABELS)) {
    const w = Math.min(label.measure(g), ATLAS_W - PAD * 2);
    if (x + w + PAD > ATLAS_W) {
      x = PAD;
      y += rowH + PAD;
      rowH = 0;
    }
    rects[name] = [x, y, w, label.h];
    x += w + PAD;
    rowH = Math.max(rowH, label.h);
  }
  return { rects, height: 2 ** Math.ceil(Math.log2(y + rowH + PAD)) };
};

/** 可复现的伪随机（mulberry32）。 */
const prng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

const atlas = (): { tex: CanvasTexture; rects: Record<string, Rect>; height: number } => {
  const el = document.createElement('canvas');
  const g = el.getContext('2d')!;
  const { rects, height } = pack(g);
  el.width = ATLAS_W;
  el.height = height;
  for (const [name, label] of Object.entries(LABELS)) {
    const [x, y, w, h] = rects[name]!;
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    label.draw(g, w, h);
    g.restore();
  }
  // 磨旧：细划痕把字擦掉一点（擦的是透明度，露出底下的枪身）
  const rand = prng(4217);
  g.globalCompositeOperation = 'destination-out';
  g.lineCap = 'round';
  for (let i = 0; i < 900; i += 1) {
    const x = rand() * ATLAS_W,
      y = rand() * height,
      len = 4 + rand() * 26,
      a = (rand() - 0.5) * 0.9;
    g.strokeStyle = `rgba(0,0,0,${0.2 + rand() * 0.5})`;
    g.lineWidth = 0.6 + rand() * 1.2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  const tex = new CanvasTexture(el);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = LinearMipmapLinearFilter;
  return { tex, rects, height };
};

/** 面的三个方向：法线、贴片的"宽"方向、"高"方向（宽 × 高 = 法线，正面朝外）。 */
const FACES = {
  L: { n: [-1, 0, 0], w: [0, 0, 1], h: [0, 1, 0] },
  R: { n: [1, 0, 0], w: [0, 0, -1], h: [0, 1, 0] },
  T: { n: [0, 1, 0], w: [1, 0, 0], h: [0, 0, -1] },
} as const;

/** 所有刻字贴片合成一个网格（透明、不写深度、略往前偏移免得和枪身打架）。 */
export function buildMarkings(markings: readonly Marking[]): Mesh {
  const pos: number[] = [],
    uv: number[] = [],
    nrm: number[] = [],
    idx: number[] = [];
  const { tex, rects, height: atlasH } = atlas();
  for (const [name, x, y, u, height, face] of markings) {
    const rect = rects[name];
    if (!rect) {
      throw new Error(`[markings] no label '${name}'`);
    }
    const [ax, ay, aw, ah] = rect,
      width = (height * aw) / ah,
      { n, w, h } = FACES[face],
      c = [x, y, -u],
      base = pos.length / 3;
    for (const [sw, sh] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ] as const) {
      for (let k = 0; k < 3; k += 1) {
        pos.push(c[k]! + w[k]! * sw * width + h[k]! * sh * height);
        nrm.push(n[k]!);
      }
      uv.push((ax + (sw + 0.5) * aw) / ATLAS_W, 1 - (ay + (0.5 - sh) * ah) / atlasH);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = new MeshStandardMaterial({
    map: tex,
    transparent: true,
    roughness: 0.5,
    metalness: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: DoubleSide,
  });
  const mesh = new Mesh(geo, mat);
  mesh.renderOrder = 2;
  return mesh;
}
