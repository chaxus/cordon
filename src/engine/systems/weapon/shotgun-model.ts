/**
 * Procedural first-person model for the M87 Breacher: a short, heavy pump-action breaching shotgun.
 *
 * Silhouette: a tall slab-sided steel receiver, a fat oval pump with deep grooves, a slotted heat shield,
 * a toothed breaching standoff, a side saddle of shells and a stubby skeleton stock with a ribbed pad.
 *
 * Uses `RifleGeometries` material channels:
 * - `gun` phosphated steel (receiver, barrel, tube, sights, pins, brass shell heads via a strong tint);
 * - `ano` black coated parts (heat shield, side-saddle plate);
 * - `poly` polymer furniture (grip, stock, trigger guard, saddle strap);
 * - `plain` matte (dark cavities, rubber, coloured shell hulls, fiber insert);
 * - `handle` the sliding pump forend + action bars (travels along +Z by `boltTravel` on every pump cycle);
 * - `bolt` the breech bolt visible inside the right ejection port;
 * - `mag` + `round` a single 12-gauge shell fed into the bottom loading port during tube reload
 *   (local to `SHOTGUN.magPos`, hull forward / brass rearward).
 *
 * Coordinates: metres, barrel toward −Z, +Y up; `u` below is the distance forward (u = −z).
 */
import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Path,
  Shape,
  Vector2,
  Vector3,
} from '../../three/binds';
import { merge, paint, type RGB } from './model-kit';
import type { RifleGeometries } from './rifle-model';

export const SHOTGUN = {
  name: 'M87 Breacher',
  muzzle: [0, 0.008, -0.578] as const,
  eject: [0.022, 0.008, -0.035] as const,
  sightY: 0.048,
  magPos: [0, -0.032, -0.055] as const,
  boltTravel: 0.088,
  grip: [0, -0.095, 0.072] as const,
  foregrip: [-0.018, -0.044, -0.305] as const,
  handlePos: [-0.024, -0.018, -0.305] as const,
} as const;

type P2 = readonly [number, number];

// ---------------------------------------------------------------------------------------------
// Geometry helpers (same conventions as rifle-model.ts, whose copies are private to that file)

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1),
  FWD = new Vector3(0, 0, -1);

const place = (geo: BufferGeometry, ex: Vector3, ey: Vector3, ez: Vector3, o: Vector3) =>
  geo.applyMatrix4(new Matrix4().makeBasis(ex, ey, ez).setPosition(o));

const extrude = (
  outline: readonly P2[],
  depth: number,
  bevel: number,
  holes: readonly (readonly P2[])[] = [],
) => {
  const shape = new Shape(outline.map(([a, b]) => new Vector2(a, b)));
  for (const h of holes) shape.holes.push(new Path(h.map(([a, b]) => new Vector2(a, b))));
  const b = Math.min(bevel, depth / 3);
  const geo = new ExtrudeGeometry(shape, {
    depth: Math.max(1e-5, depth - 2 * b),
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: holes.length ? 0 : -b,
    bevelSegments: 1,
    curveSegments: 4,
  });
  return geo.translate(0, 0, b);
};

/** Side profile (u forward, y up) extruded across x0..x1. */
const side = (
  o: readonly P2[],
  x0: number,
  x1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(o, x1 - x0, bevel, holes), FWD, Y, X, new Vector3(x0, 0, 0));

/** Cross-section (x, y) extruded along the barrel from u0 to u1. */
const section = (
  o: readonly P2[],
  u0: number,
  u1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(o, u1 - u0, bevel, holes), X, Y, Z, new Vector3(0, 0, -u1));

/** Lathe of [radius, u] around an axis parallel to the barrel through (x, y); a profile in increasing u faces outward. */
const lathe = (profile: readonly P2[], x = 0, y = 0, segs = 16) =>
  place(
    new LatheGeometry(
      profile.map(([r, u]) => new Vector2(r, u)),
      segs,
    ),
    X,
    FWD,
    Y,
    new Vector3(x, y, 0),
  );

/** Rounded rectangle outline; r = 0 gives a plain rectangle. */
const rrect = (a0: number, a1: number, b0: number, b1: number, r: number): P2[] => {
  if (r <= 0) {
    return [
      [a0, b0],
      [a1, b0],
      [a1, b1],
      [a0, b1],
    ];
  }
  const pts: P2[] = [];
  const corners: readonly (readonly [number, number, number])[] = [
    [a1 - r, b0 + r, -Math.PI / 2],
    [a1 - r, b1 - r, 0],
    [a0 + r, b1 - r, Math.PI / 2],
    [a0 + r, b0 + r, Math.PI],
  ];
  for (const [ca, cb, start] of corners) {
    for (let k = 0; k <= 2; k += 1) {
      const t = start + (k / 2) * (Math.PI / 2);
      pts.push([ca + Math.cos(t) * r, cb + Math.sin(t) * r]);
    }
  }
  return pts;
};

/** Bevelled box centred at (x, y, u). */
const block = (w: number, h: number, d: number, x: number, y: number, u: number, bevel = 0.0006) =>
  section(rrect(x - w / 2, x + w / 2, y - h / 2, y + h / 2, 0), u - d / 2, u + d / 2, bevel);

/** Short cylinder along x (pin, screw, cross-bolt) centred at (x, y, u). */
const pin = (r: number, len: number, x: number, y: number, u: number, seg = 8) =>
  new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, -u);

/** Flat [a0, b0, a1, b1, ...] to outline points. */
const pts = (v: readonly number[]): P2[] =>
  Array.from({ length: v.length / 2 }, (_, k) => [v[2 * k]!, v[2 * k + 1]!] as P2);

const circle = (cx: number, cy: number, r: number, n: number): P2[] =>
  Array.from({ length: n }, (_, k) => {
    const t = (k / n) * Math.PI * 2;
    return [cx + Math.cos(t) * r, cy + Math.sin(t) * r] as P2;
  });

/** Swivel loop: a thin ring in the side plane centred at (u, y). */
const loop = (u: number, y: number) =>
  side(circle(u, y, 0.0058, 10), -0.0012, 0.0012, 0, [circle(u, y, 0.0036, 10)]);

/** Rotate a part around the barrel-parallel axis through (0, cy). */
const around = (geo: BufferGeometry, angle: number, cy: number) =>
  geo.translate(0, -cy, 0).rotateZ(angle).translate(0, cy, 0);

// ---------------------------------------------------------------------------------------------
// Finish: the vertex tint multiplies the dark material colour (create.ts), so > 1 brightens.
// `plain` is a white matte material: its tints are real colours.

const TONE = {
  steel: [1.55, 1.57, 1.66],
  barrel: [1.2, 1.2, 1.26],
  dark: [0.8, 0.8, 0.84],
  bright: [4.2, 4.2, 4.4],
  rail: [2.4, 2.4, 2.5],
  coat: [1.05, 1.07, 1.12],
  coatEdge: [3.0, 3.0, 3.1],
  poly: [1.0, 1.0, 1.02],
  brass: [13, 9.6, 4.6],
  hole: [0.018, 0.018, 0.02],
  rubber: [0.05, 0.05, 0.053],
  hullRed: [0.5, 0.06, 0.045],
  hullGreen: [0.1, 0.24, 0.1],
  hullOrange: [0.8, 0.3, 0.05],
  fiber: [1.0, 0.09, 0.05],
  safetyRed: [0.62, 0.05, 0.04],
  shell: [1, 1, 1],
} as const satisfies Record<string, RGB>;

/** Multiply the vertex colours of `geo` by `k(i)`. */
const tintBy = (geo: BufferGeometry, k: (i: number) => number) => {
  const col = geo.getAttribute('color');
  if (!col) return geo;
  const arr = col.array as Float32Array;
  for (let i = 0; i < col.count; i += 1) {
    const f = k(i);
    arr[i * 3] = arr[i * 3]! * f;
    arr[i * 3 + 1] = arr[i * 3 + 1]! * f;
    arr[i * 3 + 2] = arr[i * 3 + 2]! * f;
  }
  return geo;
};

/**
 * Paint plus wear: faces whose normal lies between the extrusion axis and the sides (bevels, lathe step corners)
 * are where steel gets handled and rubbed, so they are lifted by `edge`; a slow mottle breaks up big flats.
 */
const finish = (geo: BufferGeometry, base: RGB, axis: 0 | 1 | 2, edge = 2.3, grain = 0.07) => {
  paint(geo, base, grain);
  const n = geo.getAttribute('normal'),
    p = geo.getAttribute('position');
  if (!n || !p) return geo;
  return tintBy(geo, (i) => {
    const c = Math.abs(axis === 0 ? n.getX(i) : axis === 1 ? n.getY(i) : n.getZ(i));
    const mottle =
      1 +
      0.1 * Math.sin(p.getX(i) * 61 + p.getZ(i) * 23) * Math.sin(p.getY(i) * 83 - p.getZ(i) * 37);
    return (c > 0.14 && c < 0.93 ? edge : 1) * mottle;
  });
};

// ---------------------------------------------------------------------------------------------
// Parts

/** Receiver half width. */
const W = 0.019;
/** Loading port half width (x); catalog.test.ts casts rays up this cavity. */
const PORT = 0.0115;

/** Steel receiver: two bevelled walls (the right one with the ejection port) around a core notched for the loading port. */
const receiver = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const top = 0.034,
    bot = -0.026;
  // The lower front steps back to u = 0.128 so the pump clears it at full travel.
  const wall: P2[] = [
    [-0.09, bot],
    [0.128, bot],
    [0.128, 0.002],
    [0.136, 0.005],
    [0.142, 0.009],
    [0.142, 0.027],
    [0.137, top],
    [-0.062, top],
    [-0.083, 0.031],
    [-0.09, 0.025],
  ];
  const core: P2[] = [
    [-0.09, bot],
    [0.022, bot],
    [0.022, -0.004],
    [0.088, -0.004],
    [0.088, bot],
    ...wall.slice(1),
  ];
  const ejection = rrect(0.003, 0.067, -0.0015, 0.0175, 0.003);
  gun.push(finish(side(wall, PORT, W, 0.0012, [ejection]), TONE.steel, 0, 2.4));
  gun.push(finish(side(wall, -W, -PORT, 0.0012), TONE.steel, 0, 2.4));
  gun.push(finish(side(core, -PORT - 0.0002, PORT + 0.0002, 0), TONE.steel, 0));
  // Raised top rib with anti-glare cross serrations
  gun.push(finish(block(0.012, 0.003, 0.17, 0, top + 0.0012, 0.05, 0.0007), TONE.steel, 2, 2.6));
  for (let i = 0; i < 12; i += 1) {
    plain.push(
      paint(block(0.0122, 0.0006, 0.0011, 0, top + 0.0027, -0.01 + i * 0.0105, 0), TONE.hole),
    );
  }
  // Dark interiors: ejection port backing, loading port roof and liners
  plain.push(paint(block(0.0008, 0.019, 0.064, PORT - 0.0002, 0.008, 0.035, 0), TONE.hole));
  plain.push(paint(block(0.023, 0.0012, 0.066, 0, -0.0048, 0.055, 0), TONE.hole));
  for (const sx of [-1, 1]) {
    plain.push(
      paint(block(0.0004, 0.019, 0.066, sx * (PORT - 0.0002), -0.0145, 0.055, 0), TONE.hole),
    );
  }
  plain.push(paint(block(0.023, 0.019, 0.0004, 0, -0.0145, 0.0878, 0), TONE.hole));
  plain.push(paint(block(0.023, 0.019, 0.0004, 0, -0.0145, 0.0222, 0), TONE.hole));
  // Spring-loaded shell lifter tongue deep in the loading port
  gun.push(
    paint(
      block(0.015, 0.0022, 0.044, 0, 0, 0, 0.0004).rotateX(-0.1).translate(0, -0.0095, -0.048),
      TONE.dark,
    ),
  );
  // Exposed trigger-group and hammer pins plus the front takedown screw, through both walls
  for (const [y, u] of pts([-0.017, -0.02, -0.017, -0.066, 0.012, -0.072, -0.012, 0.114])) {
    gun.push(paint(pin(0.0021, 2 * W + 0.0014, 0, y, u), TONE.bright, 0.1));
    for (const sx of [-1, 1]) {
      plain.push(paint(block(0.0003, 0.0028, 0.0006, sx * (W + 0.0007), y, u, 0), TONE.hole));
    }
  }
};

/** Ghost-ring rear sight with protective ears, and a winged front post with a red fiber insert. */
const sights = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const y = SHOTGUN.sightY;
  gun.push(finish(block(0.026, 0.005, 0.028, 0, 0.0365, -0.05, 0.0008), TONE.steel, 2, 2.6));
  const ear = pts([
    -0.064, 0.035, -0.036, 0.035, -0.04, 0.045, -0.046, 0.057, -0.054, 0.057, -0.06, 0.046,
  ]);
  for (const x0 of [-0.0128, 0.0086]) {
    gun.push(finish(side(ear, x0, x0 + 0.0042, 0.0008), TONE.steel, 0, 2.8));
  }
  gun.push(
    finish(
      section(circle(0, y, 0.0058, 14), -0.0525, -0.0475, 0.0007, [circle(0, y, 0.0033, 14)]),
      TONE.steel,
      2,
      2.8,
    ),
  );
  gun.push(paint(block(0.0035, 0.004, 0.004, 0, 0.0405, -0.05, 0.0004), TONE.steel));
  // Front sight on the barrel just behind the standoff
  gun.push(finish(block(0.012, 0.006, 0.02, 0, 0.0215, 0.515, 0.0008), TONE.steel, 2, 2.4));
  const post: P2[] = [
    [0.508, 0.024],
    [0.522, 0.024],
    [0.52, 0.036],
    [0.5175, y],
    [0.5115, y],
    [0.51, 0.036],
  ];
  gun.push(finish(side(post, -0.00125, 0.00125, 0.0003), TONE.steel, 0, 2.6));
  plain.push(paint(block(0.0027, 0.0036, 0.004, 0, y - 0.0028, 0.5145, 0), TONE.fiber, 0.02));
  const wing = pts([
    0.506, 0.024, 0.524, 0.024, 0.522, 0.04, 0.518, 0.045, 0.511, 0.045, 0.507, 0.038,
  ]);
  for (const x0 of [-0.0066, 0.0046]) {
    gun.push(finish(side(wing, x0, x0 + 0.002, 0.0005), TONE.steel, 0, 2.6));
  }
};

/** Barrel and the toothed breaching standoff on its muzzle. */
const barrel = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const by = SHOTGUN.muzzle[1];
  gun.push(
    finish(
      lathe(
        pts([
          0.0145, 0.13, 0.0145, 0.148, 0.0136, 0.151, 0.0128, 0.152, 0.0128, 0.165, 0.0121, 0.17,
          0.0116, 0.2, 0.0116, 0.532,
        ]),
        0,
        by,
        16,
      ),
      TONE.barrel,
      2,
      2.2,
    ),
  );
  // Vented sleeve whose crown carries six breaching teeth; the bore sits recessed behind them.
  gun.push(
    finish(
      lathe(
        pts([
          0.0116, 0.528, 0.0142, 0.528, 0.0157, 0.531, 0.0157, 0.545, 0.0149, 0.547, 0.0157, 0.549,
          0.0157, 0.566, 0.0149, 0.569, 0.0097, 0.569, 0.0093, 0.556,
        ]),
        0,
        by,
        16,
      ),
      TONE.dark,
      2,
      3.4,
    ),
  );
  plain.push(paint(lathe(pts([0.0093, 0.5562, 0, 0.5562]), 0, by, 16), TONE.hole, 0));
  // Teeth end exactly on the muzzle plane (u = 0.578).
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const tooth = new CylinderGeometry(0.0005, 0.0026, 0.009, 4)
      .rotateX(-Math.PI / 2)
      .rotateZ(a + Math.PI / 4)
      .translate(Math.cos(a) * 0.0127, by + Math.sin(a) * 0.0127, -(0.569 + 0.0045));
    gun.push(finish(tooth, TONE.dark, 2, 3.8));
  }
  for (let k = 0; k < 3; k += 1) {
    const vent = block(0.0036, 0.0012, 0.011, 0, by + 0.0153, 0.5575, 0);
    plain.push(paint(around(vent, (k / 3) * Math.PI * 2, by), TONE.hole));
  }
};

/** Magazine tube with knurled cap, barrel clamp and front sling swivel. */
const tube = (gun: BufferGeometry[]) => {
  const by = SHOTGUN.muzzle[1],
    ty = -0.018;
  gun.push(finish(lathe(pts([0.0115, 0.12, 0.0115, 0.516]), 0, ty, 16), TONE.barrel, 2));
  gun.push(
    finish(
      lathe(
        pts([
          0.0115, 0.515, 0.0129, 0.516, 0.0129, 0.522, 0.0121, 0.5235, 0.0129, 0.525, 0.0129, 0.54,
          0.0112, 0.544, 0, 0.545,
        ]),
        0,
        ty,
        12,
      ),
      TONE.steel,
      2,
      2.6,
    ),
  );
  // Clamp: a capsule band around barrel and tube, with a cross screw
  const clamp: P2[] = [];
  for (let k = 0; k <= 6; k += 1) {
    const t = (k / 6) * Math.PI;
    clamp.push([Math.cos(t) * 0.0146, by + Math.sin(t) * 0.0146]);
  }
  for (let k = 0; k <= 6; k += 1) {
    const t = Math.PI + (k / 6) * Math.PI;
    clamp.push([Math.cos(t) * 0.0146, ty + Math.sin(t) * 0.0146]);
  }
  gun.push(finish(section(clamp, 0.47, 0.486, 0.001), TONE.steel, 2, 2.6));
  gun.push(paint(pin(0.0024, 0.0322, 0, -0.005, 0.478), TONE.bright, 0.1));
  gun.push(paint(block(0.005, 0.005, 0.008, 0, ty - 0.0145, 0.536, 0.0005), TONE.steel));
  gun.push(finish(loop(0.536, ty - 0.0225), TONE.steel, 0, 1, 0.1));
};

/**
 * Slotted heat shield over the barrel: a partial cylinder (upper 200°, clear of the pump) built as a cell grid
 * with staggered long slots punched out; the outer skin plus walls around every slot and the border give it thickness.
 */
const heatShield = (ano: BufferGeometry[], gun: BufferGeometry[]) => {
  const cy = SHOTGUN.muzzle[1],
    rIn = 0.0146,
    rOut = 0.0158,
    u0 = 0.168,
    u1 = 0.462,
    a0 = (-10 * Math.PI) / 180,
    a1 = (190 * Math.PI) / 180,
    rows = 16,
    cols = 12,
    du = (u1 - u0) / rows,
    da = (a1 - a0) / cols;
  const hole = (i: number, j: number) =>
    i % 2 === 1 && i <= rows - 3 && j >= 1 && j <= cols - 2 && (j + (i >> 1)) % 2 === 0;
  const solid = (i: number, j: number) => i >= 0 && i < rows && j >= 0 && j < cols && !hole(i, j);
  const skin: number[] = [],
    skinN: number[] = [],
    walls: number[] = [],
    wallN: number[] = [];
  const P = (a: number, u: number, r: number) => [r * Math.cos(a), cy + r * Math.sin(a), -u];
  const quad = (pos: number[], nor: number[], pts: number[][], ns: number[][]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...pts[k]!);
      nor.push(...ns[k]!);
    }
  };
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < cols; j += 1) {
      if (!solid(i, j)) continue;
      const ua = u0 + i * du,
        ub = ua + du,
        aa = a0 + j * da,
        ab = aa + da,
        ra = [Math.cos(aa), Math.sin(aa), 0],
        rb = [Math.cos(ab), Math.sin(ab), 0];
      quad(
        skin,
        skinN,
        [P(aa, ua, rOut), P(aa, ub, rOut), P(ab, ub, rOut), P(ab, ua, rOut)],
        [ra, ra, rb, rb],
      );
      if (!solid(i, j + 1)) {
        const t = [-Math.sin(ab), Math.cos(ab), 0];
        quad(
          walls,
          wallN,
          [P(ab, ua, rIn), P(ab, ua, rOut), P(ab, ub, rOut), P(ab, ub, rIn)],
          [t, t, t, t],
        );
      }
      if (!solid(i, j - 1)) {
        const t = [Math.sin(aa), -Math.cos(aa), 0];
        quad(
          walls,
          wallN,
          [P(aa, ub, rIn), P(aa, ub, rOut), P(aa, ua, rOut), P(aa, ua, rIn)],
          [t, t, t, t],
        );
      }
      if (!solid(i + 1, j)) {
        const f = [0, 0, -1];
        quad(
          walls,
          wallN,
          [P(aa, ub, rIn), P(ab, ub, rIn), P(ab, ub, rOut), P(aa, ub, rOut)],
          [f, f, f, f],
        );
      }
      if (!solid(i - 1, j)) {
        const b = [0, 0, 1];
        quad(
          walls,
          wallN,
          [P(aa, ua, rOut), P(ab, ua, rOut), P(ab, ua, rIn), P(aa, ua, rIn)],
          [b, b, b, b],
        );
      }
    }
  }
  const mesh = (pos: number[], nor: number[]) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    return g;
  };
  ano.push(finish(mesh(skin, skinN), TONE.coat, 2, 1, 0.09));
  ano.push(paint(mesh(walls, wallN), TONE.coatEdge, 0.12));
  for (const u of [u0 + du / 2, u1 - du / 2]) {
    gun.push(paint(pin(0.0019, 2 * rOut + 0.001, 0, cy, u), TONE.bright, 0.1));
  }
};

/** Polymer pistol grip with finger grooves and rubber panels, trigger guard, trigger and cross-bolt safety. */
const gripGroup = (gun: BufferGeometry[], poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const rake = 0.34,
    o: P2 = [-0.026, -0.024],
    d: P2 = [-Math.sin(rake), -Math.cos(rake)],
    n: P2 = [-Math.cos(rake), Math.sin(rake)];
  // s runs down the rake, t from the front strap back
  const g = (s: number, t: number): P2 => [o[0] + s * d[0] + t * n[0], o[1] + s * d[1] + t * n[1]];
  const outline: P2[] = [
    g(-0.003, 0),
    g(0.014, -0.0025),
    g(0.025, 0.0025),
    g(0.037, -0.0025),
    g(0.049, 0.0025),
    g(0.061, -0.0018),
    g(0.08, 0.0008),
    g(0.097, -0.0025),
    g(0.1, 0.002),
    g(0.1, 0.046),
    g(0.07, 0.047),
    g(0.035, 0.0445),
    g(0.012, 0.049),
    g(-0.003, 0.051),
  ];
  poly.push(finish(side(outline, -0.0145, 0.0145, 0.0022), TONE.poly, 0, 1.7));
  const panel: P2[] = [g(0.02, 0.008), g(0.088, 0.008), g(0.088, 0.039), g(0.02, 0.039)];
  for (const x0 of [-0.0154, 0.0142]) {
    plain.push(finish(side(panel, x0, x0 + 0.0012, 0.0004), TONE.rubber, 0, 1.6, 0.3));
  }
  const cap: P2[] = [g(0.094, 0.003), g(0.101, 0.003), g(0.101, 0.044), g(0.094, 0.044)];
  plain.push(finish(side(cap, -0.015, 0.015, 0.0006), TONE.rubber, 0, 1.4));
  const guard = pts([
    0.018, -0.0255, 0.017, -0.036, 0.011, -0.046, 0.0, -0.0505, -0.031, -0.0505, -0.031, -0.0255,
  ]);
  const guardHole = pts([
    -0.02, -0.029, -0.02, -0.0465, -0.0005, -0.0465, 0.008, -0.043, 0.0125, -0.0365, 0.0135, -0.029,
  ]);
  poly.push(finish(side(guard, -0.0058, 0.0058, 0.0012, [guardHole]), TONE.poly, 0, 1.8));
  const trigger = pts([
    -0.001, -0.028, 0.0045, -0.028, 0.0052, -0.034, 0.0042, -0.0395, 0.0012, -0.0435, -0.0022,
    -0.044, -0.0002, -0.0395, 0.0006, -0.034,
  ]);
  gun.push(finish(side(trigger, -0.0028, 0.0028, 0.0006), TONE.steel, 0, 2.6));
  // Cross-bolt safety through the guard's rear web, red band on the left (fire) side
  gun.push(paint(pin(0.0026, 0.0186, 0, -0.0335, -0.0255, 10), TONE.steel, 0.08));
  plain.push(paint(pin(0.00265, 0.0016, -0.0082, -0.0335, -0.0255, 10), TONE.safetyRed, 0.04));
};

/** Stubby skeleton stock, ribbed rubber recoil pad and rear sling swivel. */
const stock = (gun: BufferGeometry[], poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const outline = pts([
    -0.084, -0.026, -0.084, 0.026, -0.1, 0.0266, -0.1575, 0.0232, -0.1575, -0.047, -0.14, -0.0487,
    -0.112, -0.046, -0.09, -0.041, -0.078, -0.037, -0.072, -0.026,
  ]);
  const cutout = rrect(-0.142, -0.099, -0.0325, -0.0105, 0.0065);
  poly.push(finish(side(outline, -0.0165, 0.0165, 0.0025, [cutout]), TONE.poly, 0, 1.7));
  // Recoil pad: an inset core plus five ribs, the last closing the butt (maxZ stays < 0.17)
  const padOutline = (inset: number): P2[] => {
    const x = 0.0172 - inset,
      y0 = -0.0485 + inset,
      y1 = 0.0245 - inset,
      c = 0.0045;
    return [
      [-x + c, y0],
      [x - c, y0],
      [x, y0 + c],
      [x, y1 - c],
      [x - c, y1],
      [-x + c, y1],
      [-x, y1 - c],
      [-x, y0 + c],
    ];
  };
  plain.push(paint(section(padOutline(0.0014), -0.1672, -0.1575, 0), TONE.rubber, 0.2));
  for (let k = 0; k < 5; k += 1) {
    const ub = -0.1581 - k * 0.002;
    plain.push(paint(section(padOutline(0), ub - 0.0014, ub, 0), [0.07, 0.07, 0.074], 0.2));
  }
  gun.push(paint(block(0.006, 0.005, 0.009, 0, -0.0505, -0.138, 0.0005), TONE.steel));
  gun.push(finish(loop(-0.138, -0.0585), TONE.steel, 0, 1, 0.1));
};

/**
 * 12-gauge shell profile: brass head (rim, tapered head) at low u and a crimped plastic hull ahead of it;
 * u runs from the brass base (-0.0265) to the crimp (0.0325), which is z 0.0265 .. -0.0325 when unrotated.
 */
const shellProfile = (r: number): { brass: P2[]; hull: P2[] } => {
  const hr = r * 0.955;
  return {
    brass: [
      [0, -0.0265],
      [r + 0.0007, -0.0265],
      [r + 0.0007, -0.0246],
      [r, -0.0132],
    ],
    hull: [
      [hr, -0.0134],
      [hr, 0.029],
      [hr * 0.62, 0.0322],
      [0, 0.0322],
    ],
  };
};

/** Side saddle on the left wall: coated plate, five lathed shells (brass up) and a polymer retaining strap. */
const sideSaddle = (
  ano: BufferGeometry[],
  gun: BufferGeometry[],
  poly: BufferGeometry[],
  plain: BufferGeometry[],
) => {
  const plateX = -W - 0.0032;
  ano.push(
    finish(side(rrect(-0.006, 0.112, -0.025, 0.031, 0.004), plateX, -W, 0.0008), TONE.coat, 0, 2.6),
  );
  for (const u of [0.006, 0.1]) {
    gun.push(paint(pin(0.0024, 0.0012, plateX - 0.0005, 0.024, u), TONE.bright, 0.1));
  }
  const r = 0.0088,
    sx = plateX - r,
    hulls = [TONE.hullRed, TONE.hullRed, TONE.hullRed, TONE.hullGreen, TONE.hullOrange];
  const { brass, hull } = shellProfile(r);
  hulls.forEach((tone, i) => {
    const u = 0.0085 + i * 0.0215;
    const stand = (geo: BufferGeometry) => geo.rotateX(-Math.PI / 2).translate(sx, 0.0025, -u);
    gun.push(finish(stand(lathe(brass, 0, 0, 10)), TONE.brass, 1, 1.25, 0.06));
    plain.push(finish(stand(lathe(hull, 0, 0, 10)), tone, 1, 1, 0.1));
  });
  const front = plateX - 2 * r;
  poly.push(
    finish(
      side(rrect(-0.006, 0.112, -0.007, 0.004, 0.0015), front - 0.0016, front, 0.0005),
      TONE.poly,
      0,
      1.8,
    ),
  );
  for (const u of [-0.0045, 0.1105]) {
    poly.push(
      paint(
        block(2 * r + 0.0016, 0.011, 0.003, plateX - r - 0.0008, -0.0015, u, 0.0005),
        TONE.poly,
      ),
    );
  }
};

/** Oval pump forend around the magazine tube: flared lips and seven deep grooves; action bars run back into the receiver. */
const pump = (): BufferGeometry => {
  const ri = 0.0118,
    ty = -0.018,
    ridge = 0.0227,
    groove = 0.0181,
    lip = 0.0243,
    sx = 1.12,
    sy = 0.96;
  const prof: P2[] = [
    [ri, 0.223],
    [0.0205, 0.223],
    [0.0233, 0.2245],
    [lip, 0.2282],
    [lip, 0.237],
    [ridge - 0.0006, 0.2405],
  ];
  for (let k = 0; k < 7; k += 1) {
    const s = 0.242 + k * 0.0181;
    prof.push([ridge, s + 0.002], [ridge, s + 0.009], [groove, s + 0.0112], [groove, s + 0.0158]);
  }
  prof.push(
    [ridge - 0.0006, 0.3705],
    [lip, 0.374],
    [lip, 0.3825],
    [0.0233, 0.3858],
    [0.0205, 0.387],
    [ri, 0.387],
  );
  const body = paint(lathe(prof, 0, 0, 12).scale(sx, sy, 1).translate(0, ty, 0), TONE.poly, 0.1);
  // Ridge tops and lips rubbed lighter, groove floors in shadow
  const pos = body.getAttribute('position');
  if (pos) {
    tintBy(body, (i) => {
      const rr = Math.hypot(pos.getX(i) / sx, (pos.getY(i) - ty) / sy);
      const t = Math.min(1, Math.max(0, (rr - groove) / (lip - groove)));
      return 0.42 + t * t * 1.5;
    });
  }
  const parts = [body];
  for (const s of [-1, 1]) {
    parts.push(
      finish(block(0.0016, 0.0036, 0.104, s * 0.0124, -0.0075, 0.172, 0.0003), TONE.rail, 2, 1.6),
    );
  }
  return merge(parts);
};

/** Breech bolt seen through the ejection port, with extractor claw and a firing-pin channel. */
const bolt = (): BufferGeometry =>
  merge([
    finish(block(0.0085, 0.0145, 0.06, 0.0145, 0.008, 0.035, 0.0008), TONE.steel, 2, 2.8),
    paint(block(0.0018, 0.004, 0.012, 0.0183, 0.0128, 0.058, 0.0003), TONE.bright, 0.1),
    paint(block(0.0004, 0.0016, 0.044, 0.0188, 0.0035, 0.03, 0), TONE.dark, 0.05),
  ]);

export function buildShotgunModel(): RifleGeometries {
  const ano: BufferGeometry[] = [],
    gun: BufferGeometry[] = [],
    poly: BufferGeometry[] = [],
    plain: BufferGeometry[] = [];
  receiver(gun, plain);
  sights(gun, plain);
  barrel(gun, plain);
  tube(gun);
  heatShield(ano, gun);
  gripGroup(gun, poly, plain);
  stock(gun, poly, plain);
  sideSaddle(ano, gun, poly, plain);

  // Loading shell local to SHOTGUN.magPos: hull forward (z down to -0.0325), brass rearward (z up to 0.0265).
  const { brass, hull } = shellProfile(0.0083);
  return {
    ano: merge(ano),
    gun: merge(gun),
    poly: merge(poly),
    plain: merge(plain),
    bolt: bolt(),
    mag: paint(lathe(hull, 0, 0, 12), TONE.shell, 0.06),
    round: paint(lathe(brass, 0, 0, 12), TONE.shell, 0.04),
    handle: pump(),
  };
}
