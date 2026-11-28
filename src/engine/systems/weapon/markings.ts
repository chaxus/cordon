/**
 * Carvings on the gun (laser etching): Directed by a poster at the time of operation, with a small set of diamonds attached to the gun ' s surface.
 *
 * Atlas is automatically lined by labels (a row of rows of rows and lines of rows of rows); each label starts with a dark side (striped shadow), followed by a grey word.
 * In the end, the words were worn a little bit with hundreds of scratches. The location table of the sticker is in rifle-model.ts (RIFLE MARKINGS).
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

/** Paste: [label, x, y, forward distance u, high, face], face 'L' 58. / 'R' towards  Measures, 'T' up. */
export type Marking = readonly [string, number, number, number, number, 'L' | 'R' | 'T'];

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
/** A label: functions of grid height, width (returning pixel width), painting. */
type Label = { h: number; measure: (g: CanvasRenderingContext2D) => number; draw: Draw };

const ETCH = 'rgba(206, 210, 206, 0.95)';
const ETCH_RED = 'rgba(232, 86, 52, 0.96)';
const ETCH_SHADOW = 'rgba(0, 0, 0, 0.5)';
// Use all the fonts on the system and do not wait for web fonts to be loaded
const DISPLAY = '"Avenir Next Condensed", "DIN Condensed", "Arial Narrow", sans-serif';
const LABEL = '"DIN Alternate", "Helvetica Neue", Arial, sans-serif';
const MONO = '"SF Mono", Menlo, Consolas, monospace';
/** The distance staggered from the shadow to the right is measured by the proportion of the word. */
const DEPTH = 0.035;
/** Blank (pixels) on both sides of the grid. */
const MARGIN = 10;

/** One line of words: the width of the grid is measured by word; the painting is staggered to the dark side and then the writing. */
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

/** A few lines of small words (alert), left alignment, with a maximum width. */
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

/** Plant indicator: An arrow consisting of three slashes, placed in a rounded box. */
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

/** All labels. The font Estimate by the height upheld on the gun: 90 upper and lower, 24 to 36. */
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
/** Spacing between labels: The stickers are small on the screen, they are used to lower mipmap, and long enough not to see each other. */
const PAD = 16;

type Rect = readonly [number, number, number, number];

/** Lines are down: one row is changed and the top row label is up. Returns the grid and image height of each label (2 thorium). */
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

/** Recoverable pseudo-random (mulberry32). */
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
  // Scratch the word off.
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

/** Three directions on the face: the line, the "wide" direction of the sticker, the "high" direction (wide x high = the line of law, facing the outside). */
const FACES = {
  L: { n: [-1, 0, 0], w: [0, 0, 1], h: [0, 1, 0] },
  R: { n: [1, 0, 0], w: [0, 0, -1], h: [0, 1, 0] },
  T: { n: [0, 1, 0], w: [1, 0, 0], h: [0, 0, -1] },
} as const;

/** All ciphers are synthesized into a grid (transparent, unwritten depth, slightly moving forward without fighting with a gun). */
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
