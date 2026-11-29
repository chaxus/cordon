/**
 * Procedural first-person model for the VX-9 Kestrel compact PDW / SMG.
 *
 * Same material-channel contract (`RifleGeometries`) and conventions as `rifle-model.ts`: metres, barrel toward -Z,
 * +Y up, maxZ < 0.17 m (VIEW_NEAR clearance). Helpers below work in u = -z (distance forward), as the rifle's do.
 *
 * Look: a short, high-bore, boxy polymer PDW. A slate-grey monolithic upper shell with a raked "beak" nose and
 * angular black wing inlays, black lower / grip / foregrip / stock, side-folding skeleton stock, compact reflex box.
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

type P2 = readonly [number, number];

export const SMG = {
  name: 'VX-9 Kestrel',
  muzzle: [0, 0, -0.372] as const,
  eject: [0.02, 0.005, -0.02] as const,
  sightY: 0.06,
  lensZ: -0.028,
  window: [
    [-0.013, 0.05],
    [0.013, 0.05],
    [0.013, 0.067],
    [0.0095, 0.07],
    [-0.0095, 0.07],
    [-0.013, 0.067],
  ] as readonly (readonly [number, number])[],
  magPos: [0, -0.022, -0.062] as const,
  magLen: 0.195,
  magUpper: 0.052,
  magHalf: 0.011,
  magRake: 0.09,
  boltTravel: 0.048,
  grip: [0, -0.092, 0.068] as const,
  foregrip: [-0.016, -0.056, -0.215] as const,
  handlePos: [-0.023, 0.012, -0.135] as const,
} as const;

/** Vertex tints, multiplied with each channel's dark base colour (create.ts); > 1 lightens. */
const T = {
  base: [1, 1, 1],
  /** Slate-grey polymer of the upper shell: the light half of the two-tone. */
  slate: [3.3, 3.45, 3.85],
  dim: [0.6, 0.6, 0.62],
  dark: [0.02, 0.02, 0.022],
  rubber: [0.06, 0.06, 0.062],
  steel: [0.75, 0.75, 0.78],
  bright: [4.5, 4.5, 4.7],
  edge: [5.2, 5.25, 5.5],
  red: [0.5, 0.05, 0.04],
  white: [0.62, 0.62, 0.6],
  brass: [1, 1, 1],
  copper: [1.3, 0.62, 0.38],
  witness: [0.12, 0.12, 0.13],
  rib: [1.3, 1.3, 1.35],
} as const satisfies Record<string, RGB>;

// ---------------------------------------------------------------------------------------------
// Geometry helpers (ported from rifle-model.ts, which keeps them private)

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1),
  FWD = new Vector3(0, 0, -1);

const place = (geo: BufferGeometry, ex: Vector3, ey: Vector3, ez: Vector3, origin: Vector3) =>
  geo.applyMatrix4(new Matrix4().makeBasis(ex, ey, ez).setPosition(origin));

const toShape = (outline: readonly P2[], holes: readonly (readonly P2[])[] = []): Shape => {
  const shape = new Shape(outline.map(([a, b]) => new Vector2(a, b)));
  for (const hole of holes) {
    shape.holes.push(new Path(hole.map(([a, b]) => new Vector2(a, b))));
  }
  return shape;
};

/** Extrude an outline to `depth` with a one-segment bevel; z in [0, depth]. */
const extrude = (
  outline: readonly P2[],
  depth: number,
  bevel: number,
  holes: readonly (readonly P2[])[] = [],
) => {
  const b = Math.min(bevel, depth / 3);
  const geo = new ExtrudeGeometry(toShape(outline, holes), {
    depth: Math.max(1e-5, depth - 2 * b),
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    // Without holes the bevel stays inside the outline; with holes it grows outward (holes shrink by b).
    bevelOffset: holes.length ? 0 : -b,
    bevelSegments: 1,
    curveSegments: 6,
  });
  return geo.translate(0, 0, b);
};

/** Side outline (u forward, y up) extruded along x from x0 to x1. */
const side = (
  outline: readonly P2[],
  x0: number,
  x1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, x1 - x0, bevel, holes), FWD, Y, X, new Vector3(x0, 0, 0));

/** Cross-section outline (x, y) extruded along the bore from u0 to u1. */
const section = (
  outline: readonly P2[],
  u0: number,
  u1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, u1 - u0, bevel, holes), X, Y, Z, new Vector3(0, 0, -u1));

/** Plan outline (x right, u forward) extruded vertically from y0 to y1. */
const plan = (
  outline: readonly P2[],
  y0: number,
  y1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, y1 - y0, bevel, holes), X, FWD, Y, new Vector3(0, y0, 0));

/** Revolve a [radius, u] profile around an axis parallel to the bore through (x, y). */
const lathe = (profile: readonly P2[], x = 0, y = 0, segments = 16) =>
  place(
    new LatheGeometry(
      profile.map(([r, u]) => new Vector2(r, u)),
      segments,
    ),
    X,
    FWD,
    Y,
    new Vector3(x, y, 0),
  );

/** Bevelled box: centre (x, y, u), size w (x), h (y), d (along the bore). */
const block = (w: number, h: number, d: number, x: number, y: number, u: number, bevel = 0.0006) =>
  section(
    [
      [x - w / 2, y - h / 2],
      [x + w / 2, y - h / 2],
      [x + w / 2, y + h / 2],
      [x - w / 2, y + h / 2],
    ],
    u - d / 2,
    u + d / 2,
    bevel,
  );

/** Short cylinder along x (pin, screw head, button): centre (x, y, u). */
const pin = (r: number, len: number, x: number, y: number, u: number, seg = 10) =>
  new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, -u);

/** Thin rod along the bore from u0 to u1 through (x, y): sharpened edges, hinge rods. */
const rodZ = (r: number, u0: number, u1: number, x: number, y: number, seg = 6) =>
  new CylinderGeometry(r, r, u1 - u0, seg).rotateX(Math.PI / 2).translate(x, y, -(u0 + u1) / 2);

/** Stadium outline (long axis along u, optionally tilted), centre (cu, cv). */
const slot = (cu: number, cv: number, len: number, w: number, tilt = 0, n = 16): P2[] => {
  const r = w / 2,
    reach = Math.max(0, len / 2 - r),
    pts: P2[] = [];
  for (let k = 0; k < n; k += 1) {
    const a = ((k + 0.5) / n) * Math.PI * 2,
      dx = Math.cos(a),
      dy = Math.sin(a),
      along = Math.sign(dx) * reach + dx * r,
      across = dy * r;
    pts.push([
      cu + along * Math.cos(tilt) - across * Math.sin(tilt),
      cv + along * Math.sin(tilt) + across * Math.cos(tilt),
    ]);
  }
  return pts;
};

/** x range of a skin `thick` thick standing on the side face at |x| = face, on side sx (-1 left, +1 right). */
const skin = (sx: number, face: number, thick: number): [number, number] =>
  sx > 0 ? [face, face + thick] : [-face - thick, -face];

/** A moulded line on a side face: a thin band from (u0, y0) to (u1, y1) on the face at x (sign = side). */
const line = (u0: number, y0: number, u1: number, y1: number, x: number, w = 0.0008) => {
  const len = Math.hypot(u1 - u0, y1 - y0),
    nu = (-(y1 - y0) / len) * (w / 2),
    ny = ((u1 - u0) / len) * (w / 2);
  const outline: P2[] = [
    [u0 - nu, y0 - ny],
    [u1 - nu, y1 - ny],
    [u1 + nu, y1 + ny],
    [u0 + nu, y0 + ny],
  ];
  return side(outline, ...skin(Math.sign(x), Math.abs(x), 0.0004), 0);
};

/** Three-sided relief pyramid standing on the side face at x = sx·face (one stippling bump). */
const bump = (sx: number, face: number, y: number, u: number, b: number, h: number) => {
  const z = -u,
    x0 = sx * face,
    apex = [x0 + sx * h, y, z] as const,
    corners = [0, 1, 2].map((k) => {
      const t = Math.PI / 2 + (k * 2 * Math.PI) / 3;
      return [x0, y + Math.sin(t) * b, z + Math.cos(t) * b] as const;
    });
  const pos: number[] = [];
  for (let k = 0; k < 3; k += 1) {
    const a = corners[k]!,
      c = corners[(k + 1) % 3]!;
    // Wind each face so its normal points away from the panel (+sx).
    const ey = [c[1] - a[1], apex[1] - a[1]],
      ez = [c[2] - a[2], apex[2] - a[2]],
      nx = ey[0]! * ez[1]! - ez[0]! * ey[1]!;
    const tri = nx * sx >= 0 ? [a, c, apex] : [c, a, apex];
    for (const p of tri) pos.push(p[0], p[1], p[2]);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.computeVertexNormals();
  return geo;
};

const inside = (pt: P2, poly: readonly P2[]): boolean => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [ui, yi] = poly[i]!,
      [uj, yj] = poly[j]!;
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((uj - ui) * (pt[1] - yi)) / (yj - yi) + ui) {
      hit = !hit;
    }
  }
  return hit;
};

// ---------------------------------------------------------------------------------------------
// Parts

const SHELL_HALF = 0.0165;
const LOWER_HALF = 0.0155;
/** Magwell cavity: matches the magazine (SMG.magPos, magHalf) with a little clearance. */
const WELL = { half: 0.0112, u0: 0.0475, u1: 0.0785, bottom: -0.05 } as const;

/**
 * Upper shell: one slate polymer moulding from the stock hinge to a raked beak nose, split at x = 0 so the right
 * half carries the ejection port and the left the charging-handle slot; three feather vents on each side of the
 * handguard. A dark liner at x = 0 backs every opening.
 */
const upperShell = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const profile: P2[] = [
    [-0.095, -0.008],
    [0.14, -0.008],
    [0.152, -0.018],
    [0.288, -0.018],
    [0.298, -0.012],
    [0.304, 0.008],
    [0.314, 0.019],
    [0.309, 0.025],
    [0.2, 0.0275],
    [0.128, 0.03],
    [-0.082, 0.03],
    [-0.095, 0.02],
  ];
  const vents = [0.2, 0.224, 0.248].map((u) => slot(u, 0.008, 0.024, 0.0042, 0.5, 6));
  const port = slot(-SMG.eject[2], 0.0072, 0.046, 0.0145, 0, 12);
  const handleSlot = slot(0.112, SMG.handlePos[1], 0.074, 0.0055, 0, 8);
  poly.push(paint(side(profile, 0, SHELL_HALF, 0.0009, [port, ...vents]), T.slate, 0.05));
  poly.push(paint(side(profile, -SHELL_HALF, 0, 0.0009, [handleSlot, ...vents]), T.slate, 0.05));
  // Liners behind the openings
  plain.push(paint(block(0.0006, 0.02, 0.054, 0, 0.0075, 0.02, 0), T.dark));
  plain.push(paint(block(0.0006, 0.009, 0.08, 0, SMG.handlePos[1], 0.112, 0), T.dark));
  plain.push(paint(block(0.0006, 0.026, 0.09, 0, 0.008, 0.224, 0), T.dark));

  for (const sx of [-1, 1]) {
    const face = sx * SHELL_HALF;
    // Moulded parting line along the receiver and the seam where the handguard steps down
    plain.push(paint(line(-0.088, 0.0205, 0.122, 0.0205, face), T.dark));
    plain.push(paint(line(0.153, -0.0175, 0.159, 0.0272, face), T.dark));
    // Angular black wing inlay on the handguard: the dark half of the two-tone
    const wing: P2[] = [
      [0.152, -0.0165],
      [0.286, -0.0165],
      [0.296, -0.0105],
      [0.262, -0.006],
      [0.196, -0.0025],
      [0.164, -0.0045],
    ];
    poly.push(paint(side(wing, ...skin(sx, SHELL_HALF, 0.0008), 0.0003), T.base, 0.04));
    // Rear panel: a recessed rectangle of moulded lines, two screws
    for (const [u0, y0, u1, y1] of [
      [-0.084, 0.002, -0.03, 0.002],
      [-0.084, 0.016, -0.03, 0.016],
      [-0.084, 0.002, -0.084, 0.016],
      [-0.03, 0.002, -0.03, 0.016],
    ] as const) {
      plain.push(paint(line(u0, y0, u1, y1, face, 0.0007), T.dark));
    }
    for (const u of [-0.078, -0.036]) {
      gun.push(paint(pin(0.0016, 0.0008, face + sx * 0.0003, 0.009, u, 6), T.bright));
    }
    // Front sling QD socket: steel cup, dark bore
    gun.push(paint(pin(0.0044, 0.0024, face + sx * 0.0011, 0.004, 0.283, 8), T.steel));
    plain.push(paint(pin(0.0022, 0.0028, face + sx * 0.0012, 0.004, 0.283, 6), T.dark));
  }

  // Rear end cap of the shell
  poly.push(paint(block(0.031, 0.026, 0.008, 0, 0.009, -0.099, 0.0012), T.base));
  // Nose ring where the barrel leaves the beak
  gun.push(
    paint(
      lathe(
        [
          [0, 0.296],
          [0.0105, 0.296],
          [0.0108, 0.304],
          [0.0098, 0.307],
          [0, 0.307],
        ],
        0,
        0,
        10,
      ),
      T.steel,
    ),
  );
};

/** Ejection port dust cover hanging open below the port on its hinge rod. */
const dustCover = (gun: BufferGeometry[]) => {
  const hingeY = -0.0006,
    hingeX = SHELL_HALF + 0.0008,
    open = 0.32;
  const cover = block(0.0011, 0.0135, 0.044, 0, -0.00675, 0.02, 0.0004).rotateZ(open);
  gun.push(paint(cover.translate(hingeX, hingeY, 0), T.base));
  gun.push(paint(rodZ(0.0009, -0.004, 0.044, hingeX, hingeY), T.bright));
  // Ribs stamped into the cover
  for (const u of [0.006, 0.02, 0.034]) {
    gun.push(
      paint(
        block(0.0006, 0.0085, 0.0016, 0.0007, -0.0075, u, 0)
          .rotateZ(open)
          .translate(hingeX, hingeY, 0),
        T.steel,
      ),
    );
  }
};

/** Top rail: dovetail base and Picatinny-like teeth, skipped where the optic's clamp covers it. */
const rail = (ano: BufferGeometry[]) => {
  const u0 = -0.088,
    u1 = 0.125;
  ano.push(
    paint(
      section(
        [
          [-0.0085, 0.0296],
          [0.0085, 0.0296],
          [0.0085, 0.0322],
          [0.0106, 0.0344],
          [0.0106, 0.0358],
          [-0.0106, 0.0358],
          [-0.0106, 0.0344],
          [-0.0085, 0.0322],
        ],
        u0,
        u1,
        0.0004,
      ),
      T.base,
    ),
  );
  for (let u = u0 + 0.006; u < u1 - 0.003; u += 0.01) {
    if (u > -0.002 && u < 0.058) continue;
    ano.push(paint(block(0.0212, 0.003, 0.0052, 0, 0.0372, u, 0.0005), T.base));
  }
};

/** Compact reflex sight: angular box around SMG.window on a rail clamp, visor, buttons, battery cap, crossbolt. */
const optic = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const cy = SMG.sightY,
    glass = SMG.window.map(([x, y]) => [x, y] as P2).reverse(),
    scale = (pts: readonly P2[], k: number) =>
      pts.map(([x, y]) => [x * k, cy + (y - cy) * k] as P2);
  const body: P2[] = [
    [-0.0175, 0.0402],
    [0.0175, 0.0402],
    [0.0175, 0.07],
    [0.0125, 0.0768],
    [-0.0125, 0.0768],
    [-0.0175, 0.07],
  ];
  ano.push(paint(section(body, 0.012, 0.046, 0.0005, [glass]), T.base));
  // Front hood, a size up, with a bright cut edge
  ano.push(paint(section(scale(body, 1.05), 0.046, 0.053, 0.0004, [scale(glass, 1.02)]), T.base));
  gun.push(paint(section(scale(body, 1.055), 0.0525, 0.0538, 0, [scale(glass, 1.08)]), T.steel));
  // Angular visor over the front
  ano.push(
    paint(
      side(
        [
          [0.036, 0.0752],
          [0.06, 0.0752],
          [0.057, 0.0792],
          [0.036, 0.0792],
        ],
        -0.0128,
        0.0128,
        0.0005,
      ),
      T.base,
    ),
  );
  // Clamp base on the rail; throw lever on the left, crossbolt nut on the right
  ano.push(paint(block(0.031, 0.0046, 0.05, 0, 0.0404, 0.029, 0.0006), T.base));
  gun.push(
    paint(
      side(
        [
          [0.016, 0.0372],
          [0.044, 0.0392],
          [0.046, 0.0432],
          [0.018, 0.0424],
        ],
        -0.0186,
        -0.0152,
        0.0005,
      ),
      T.steel,
    ),
  );
  gun.push(paint(pin(0.0036, 0.004, 0.0172, 0.0388, 0.03, 6), T.steel));
  // Brightness buttons (left), battery cap (right), mounting screws
  for (const y of [0.0645, 0.0565]) {
    plain.push(paint(block(0.0018, 0.0052, 0.0072, -0.0184, y, 0.03, 0.0005), T.rubber));
  }
  gun.push(paint(pin(0.0052, 0.003, 0.0189, 0.058, 0.029, 10), T.steel));
  plain.push(paint(block(0.0004, 0.0062, 0.0008, 0.0205, 0.058, 0.029, 0), T.dark));
  // Rubber eye ring and a dark lip behind the glass so the window reads thick
  plain.push(paint(section(scale(glass, 1.12), 0.0095, 0.0125, 0, [scale(glass, 1.03)]), T.rubber));
  plain.push(paint(section(scale(glass, 1.06), 0.0118, 0.0124, 0, [glass]), T.dark));
};

/** Barrel and a slotted flash hider whose crown ends at SMG.muzzle. */
const barrel = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const tip = -SMG.muzzle[2];
  gun.push(
    paint(
      lathe(
        [
          [0, 0.12],
          [0.0072, 0.12],
          [0.0072, 0.343],
          [0, 0.343],
        ],
        0,
        0,
        14,
      ),
      T.steel,
    ),
  );
  gun.push(
    paint(
      lathe(
        [
          [0, 0.338],
          [0.0084, 0.338],
          [0.0088, 0.345],
          [0.0102, 0.3475],
          [0.0106, 0.35],
          [0.0106, tip - 0.0018],
          [0.0096, tip],
          [0.0052, tip],
          [0.0046, tip - 0.016],
          [0, tip - 0.016],
        ],
        0,
        0,
        10,
      ),
      T.steel,
    ),
  );
  // Prong slots open toward the crown, none underneath
  const slotLen = 0.0145,
    slotU = tip - slotLen / 2 - 0.0004;
  plain.push(paint(block(0.0026, 0.003, slotLen, 0, 0.0096, slotU, 0), T.dark));
  for (const sx of [-1, 1]) {
    plain.push(paint(block(0.003, 0.0026, slotLen, sx * 0.0096, 0, slotU, 0), T.dark));
    // Wrench flats on the hider's collar
    gun.push(paint(block(0.0008, 0.008, 0.004, sx * 0.0103, 0, 0.3515, 0.0002), T.bright));
  }
};

/** Lower receiver: black polymer, hollow magwell with a flared lip, angular trigger guard and nose. */
const lowerReceiver = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const { half, u0, u1, bottom } = WELL;
  poly.push(
    paint(
      side(
        [
          [-0.092, -0.026],
          [-0.075, -0.036],
          [0.036, -0.038],
          [0.042, bottom],
          [u0, bottom],
          [u0, -0.0072],
          [-0.092, -0.0072],
        ],
        -LOWER_HALF,
        LOWER_HALF,
        0.0011,
      ),
      T.base,
    ),
  );
  // Raked nose ahead of the well
  poly.push(
    paint(
      side(
        [
          [u1, bottom],
          [0.089, bottom],
          [0.097, -0.03],
          [0.106, -0.0072],
          [u1, -0.0072],
        ],
        -LOWER_HALF,
        LOWER_HALF,
        0.0009,
      ),
      T.base,
    ),
  );
  // Well side walls
  const wall: P2[] = [
    [u0 - 0.0015, bottom],
    [u1 + 0.0015, bottom],
    [u1 + 0.0015, -0.0072],
    [u0 - 0.0015, -0.0072],
  ];
  poly.push(paint(side(wall, -LOWER_HALF, -half, 0.0007), T.base));
  poly.push(paint(side(wall, half, LOWER_HALF, 0.0007), T.base));
  // Flared lip
  const lb = 0.0008;
  poly.push(
    paint(
      plan(
        [
          [-0.0178 + lb, u0 - 0.006 + lb],
          [0.0178 - lb, u0 - 0.006 + lb],
          [0.0178 - lb, u1 + 0.009 - lb],
          [-0.0178 + lb, u1 + 0.009 - lb],
        ],
        bottom - 0.0045,
        bottom + 0.001,
        lb,
        [
          [
            [-half - lb, u0 - lb],
            [-half - lb, u1 + lb],
            [half + lb, u1 + lb],
            [half + lb, u0 - lb],
          ],
        ],
      ),
      T.base,
    ),
  );
  // Dark cavity
  const wellU = (u0 + u1) / 2,
    wellLen = u1 - u0;
  plain.push(paint(block(half * 2, 0.002, wellLen, 0, -0.0085, wellU, 0), T.dark));
  for (const sx of [-1, 1]) {
    plain.push(paint(block(0.0004, 0.04, wellLen, sx * (half - 0.0002), -0.029, wellU, 0), T.dark));
  }
  plain.push(paint(block(half * 2, 0.04, 0.0004, 0, -0.029, u0 + 0.0002, 0), T.dark));
  plain.push(paint(block(half * 2, 0.04, 0.0004, 0, -0.029, u1 - 0.0002, 0), T.dark));

  // Trigger guard: one angular moulded loop
  poly.push(
    paint(
      side(
        [
          [-0.046, -0.034],
          [0.044, -0.034],
          [0.044, -0.042],
          [0.03, -0.0625],
          [-0.03, -0.0625],
          [-0.047, -0.052],
        ],
        -0.0055,
        0.0055,
        0.0009,
        [
          [
            [-0.034, -0.0398],
            [-0.039, -0.0498],
            [-0.026, -0.0572],
            [0.026, -0.0572],
            [0.037, -0.0418],
            [0.036, -0.0398],
          ],
        ],
      ),
      T.base,
    ),
  );
  // Trigger blade
  gun.push(
    paint(
      side(
        [
          [-0.0135, -0.033],
          [-0.0085, -0.033],
          [-0.0105, -0.043],
          [-0.0155, -0.0525],
          [-0.0195, -0.0515],
          [-0.0155, -0.043],
        ],
        -0.0032,
        0.0032,
        0.0004,
      ),
      T.steel,
    ),
  );

  for (const sx of [-1, 1]) {
    const face = sx * LOWER_HALF;
    // Ambidextrous selector: hub and a lever pointing forward-up, with fire / safe dots
    gun.push(paint(pin(0.0038, 0.0018, face + sx * 0.0009, -0.019, -0.03, 8), T.steel));
    gun.push(
      paint(
        side(
          [
            [-0.032, -0.0215],
            [-0.0145, -0.0165],
            [-0.0135, -0.0125],
            [-0.0145, -0.0115],
            [-0.032, -0.0165],
          ],
          ...skin(sx, LOWER_HALF + 0.0016, 0.0016),
          0.0004,
        ),
        T.steel,
      ),
    );
    plain.push(
      paint(block(0.0004, 0.0022, 0.0022, face + sx * 0.0002, -0.0115, -0.013, 0), T.white),
    );
    plain.push(paint(block(0.0004, 0.0022, 0.0022, face + sx * 0.0002, -0.026, -0.016, 0), T.red));
    // Ridged magazine release behind the well
    gun.push(paint(block(0.0022, 0.009, 0.008, face + sx * 0.001, -0.027, 0.04, 0.0006), T.steel));
    for (const y of [-0.0292, -0.0248]) {
      gun.push(paint(block(0.0006, 0.0009, 0.007, face + sx * 0.0023, y, 0.04, 0), T.bright));
    }
    // Takedown pins
    for (const u of [-0.08, 0.092]) {
      gun.push(paint(pin(0.0024, 0.001, face + sx * 0.0004, -0.013, u, 6), T.bright));
    }
    // Moulded line where the lower meets the shell
    plain.push(paint(line(-0.09, -0.0105, 0.104, -0.0105, face, 0.0006), T.dark));
  }
};

/** Pistol grip, raked back, with stippled side panels as relief geometry and a base cap. */
const grip = (poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const half = 0.0125;
  poly.push(
    paint(
      side(
        [
          [-0.041, -0.022],
          [-0.046, -0.05],
          [-0.051, -0.058],
          [-0.052, -0.072],
          [-0.057, -0.092],
          [-0.062, -0.116],
          [-0.069, -0.126],
          [-0.095, -0.126],
          [-0.099, -0.118],
          [-0.091, -0.086],
          [-0.085, -0.052],
          [-0.083, -0.022],
        ],
        -half,
        half,
        0.0024,
      ),
      T.base,
      0.05,
    ),
  );
  const panel: P2[] = [
    [-0.056, -0.054],
    [-0.059, -0.084],
    [-0.066, -0.11],
    [-0.087, -0.11],
    [-0.082, -0.084],
    [-0.078, -0.054],
  ];
  for (const sx of [-1, 1]) {
    plain.push(paint(side(panel, ...skin(sx, half - 0.0004, 0.0008), 0.0003), T.rubber, 0.3));
    let row = 0;
    for (let y = -0.057; y > -0.108; y -= 0.0045, row += 1) {
      for (let u = -0.09 + (row % 2) * 0.0023; u < -0.052; u += 0.0046) {
        if (inside([u + 0.0016, y], panel) && inside([u - 0.0016, y], panel)) {
          plain.push(paint(bump(sx, half + 0.0004, y, u, 0.0016, 0.0008), T.rubber, 0.4));
        }
      }
    }
  }
  // Base cap with a lanyard slot
  poly.push(paint(block(0.021, 0.004, 0.03, 0, -0.1275, -0.083, 0.0012), T.dim));
  plain.push(paint(block(0.012, 0.0006, 0.018, 0, -0.1297, -0.083, 0), T.dark));
};

/** Angled foregrip with three finger grooves, moulded into the handguard belly. */
const foregrip = (poly: BufferGeometry[]) => {
  const top: P2 = [0.248, -0.014],
    bot: P2 = [0.222, -0.066],
    outline: P2[] = [];
  for (let i = 0; i <= 9; i += 1) {
    const t = i / 9,
      groove = t > 0.08 && t < 0.95 ? 0.0026 * Math.sin(t * Math.PI * 3) ** 2 : 0;
    outline.push([top[0] + (bot[0] - top[0]) * t - groove, top[1] + (bot[1] - top[1]) * t]);
  }
  outline.push([0.216, -0.0705], [0.2, -0.069], [0.197, -0.064], [0.214, -0.014]);
  poly.push(paint(side(outline, -0.0115, 0.0115, 0.0022), T.base, 0.05));
  // Mount pad on the belly and a slate end cap
  poly.push(paint(block(0.026, 0.004, 0.05, 0, -0.0185, 0.222, 0.0012), T.base));
  poly.push(
    paint(
      side(
        [
          [0.2165, -0.0712],
          [0.199, -0.0698],
          [0.1985, -0.0732],
          [0.2155, -0.0745],
        ],
        -0.0105,
        0.0105,
        0.0008,
      ),
      T.slate,
    ),
  );
};

/** Side-folding skeleton stock (shown extended): right-side hinge, angular frame, slate cheek riser, rubber pad. */
const stock = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  // Hinge block on the right rear corner and knuckles on a vertical pin
  poly.push(paint(block(0.009, 0.03, 0.014, 0.0128, 0.007, -0.106, 0.0012), T.base));
  for (const [y, tone] of [
    [0.0005, T.steel],
    [0.0135, T.steel],
  ] as const) {
    gun.push(
      paint(new CylinderGeometry(0.0046, 0.0046, 0.0115, 8).translate(0.0165, y, 0.106), tone),
    );
  }
  gun.push(
    paint(new CylinderGeometry(0.0019, 0.0019, 0.032, 8).translate(0.0165, 0.007, 0.106), T.bright),
  );
  // Yoke behind the hinge
  poly.push(paint(block(0.022, 0.03, 0.012, 0.002, 0.006, -0.117, 0.0012), T.base));
  // Frame with an angular lightening cut
  poly.push(
    paint(
      side(
        [
          [-0.11, 0.0235],
          [-0.152, 0.0265],
          [-0.159, 0.0215],
          [-0.159, -0.036],
          [-0.15, -0.04],
          [-0.134, -0.0245],
          [-0.11, -0.01],
        ],
        -0.0085,
        0.0085,
        0.0016,
        [
          [
            [-0.123, 0.0165],
            [-0.1505, 0.019],
            [-0.1505, -0.0295],
            [-0.141, -0.0195],
          ],
        ],
      ),
      T.base,
      0.05,
    ),
  );
  // Slate cheek riser on top
  poly.push(
    paint(
      side(
        [
          [-0.112, 0.0215],
          [-0.153, 0.0245],
          [-0.154, 0.0292],
          [-0.114, 0.0262],
        ],
        -0.0096,
        0.0096,
        0.0007,
      ),
      T.slate,
      0.05,
    ),
  );
  // Rubber buttpad, its rear face at z = 0.1645
  plain.push(
    paint(
      side(
        [
          [-0.1585, 0.0275],
          [-0.1645, 0.0265],
          [-0.1645, -0.0395],
          [-0.1585, -0.0415],
        ],
        -0.0115,
        0.0115,
        0.0008,
      ),
      T.rubber,
    ),
  );
  for (let i = 0; i < 6; i += 1) {
    plain.push(paint(block(0.021, 0.0008, 0.0004, 0, 0.019 - i * 0.0105, -0.1647, 0), T.dark));
  }
  for (const sx of [-1, 1]) {
    // Rear sling QD socket in the frame
    gun.push(paint(pin(0.0042, 0.0022, sx * 0.0094, -0.031, -0.152, 8), T.steel));
    plain.push(paint(pin(0.002, 0.0026, sx * 0.0095, -0.031, -0.152, 6), T.dark));
  }
};

/** Charging handle (left, moves on reload): stem in the slot and an angular folding paddle with grip grooves. */
const chargingHandle = (parts: BufferGeometry[]) => {
  const [hx, hy, hz] = SMG.handlePos,
    u = -hz;
  parts.push(paint(block(0.0085, 0.0048, 0.012, -0.0165, hy, u, 0.0006), T.steel));
  parts.push(
    paint(
      side(
        [
          [u - 0.008, hy - 0.0045],
          [u + 0.008, hy - 0.0038],
          [u + 0.0095, hy + 0.0042],
          [u - 0.006, hy + 0.0048],
        ],
        hx - 0.0085,
        hx + 0.002,
        0.0008,
      ),
      T.steel,
    ),
  );
  for (let i = 0; i < 4; i += 1) {
    parts.push(
      paint(block(0.0012, 0.0078, 0.0011, hx - 0.0088, hy, u - 0.0045 + i * 0.003, 0), T.bright),
    );
  }
};

/** Bolt carrier seen through the port: bevelled body, bright face, extractor and rear serrations. */
const bolt = (parts: BufferGeometry[]) => {
  const y = 0.0072;
  parts.push(paint(block(0.0072, 0.0122, 0.046, 0.0118, y, 0.02, 0.0007), T.bright));
  parts.push(paint(block(0.0026, 0.0028, 0.012, 0.0158, y + 0.0028, 0.036, 0.0003), T.steel));
  parts.push(paint(block(0.0074, 0.0052, 0.0016, 0.0118, y, 0.0435, 0.0003), T.steel));
  for (let i = 0; i < 4; i += 1) {
    parts.push(paint(block(0.0006, 0.0098, 0.0012, 0.0157, y, i * 0.0026, 0), T.steel));
  }
};

/** Stick magazine (local to SMG.magPos): straight upper, raked lower with grip ribs, witness holes, angular floorplate. */
const magazine = (parts: BufferGeometry[]) => {
  const d = 0.013,
    half = SMG.magHalf,
    upper = SMG.magUpper,
    lowerLen = SMG.magLen - upper,
    tilt = (geo: BufferGeometry) => geo.rotateX(SMG.magRake).translate(0, -upper, 0);
  parts.push(
    paint(
      side(
        [
          [-d, -upper - 0.004],
          [d, -upper - 0.004],
          [d, 0.002],
          [-d, 0.002],
        ],
        -half,
        half,
        0.0014,
      ),
      T.base,
      0.06,
    ),
  );
  parts.push(
    paint(
      tilt(
        side(
          [
            [-d, -lowerLen + 0.006],
            [d, -lowerLen + 0.006],
            [d, 0.008],
            [-d, 0.008],
          ],
          -half,
          half,
          0.0014,
        ),
      ),
      T.base,
      0.06,
    ),
  );
  for (const sx of [-1, 1]) {
    const [x0, x1] = skin(sx, half, 0.0011);
    for (let i = 0; i < 4; i += 1) {
      const y = -0.062 - i * 0.014;
      parts.push(
        paint(
          tilt(
            side(
              [
                [-0.004, y - 0.0016],
                [0.0115, y - 0.0016],
                [0.0115, y + 0.0016],
                [-0.004, y + 0.0016],
              ],
              x0,
              x1,
              0.0004,
            ),
          ),
          T.rib,
          0.08,
        ),
      );
    }
    // Witness holes up the rear edge
    for (let i = 0; i < 4; i += 1) {
      parts.push(
        paint(
          tilt(pin(0.0014, 0.0006, sx * (half + 0.0002), -0.01 - i * 0.01, -0.008, 5)),
          T.witness,
        ),
      );
    }
  }
  // Floorplate with a forward toe to pull on
  parts.push(
    paint(
      tilt(
        side(
          [
            [-d - 0.003, -lowerLen - 0.002],
            [d + 0.008, -lowerLen - 0.002],
            [d + 0.0105, -lowerLen + 0.0035],
            [d + 0.004, -lowerLen + 0.0085],
            [-d - 0.003, -lowerLen + 0.0085],
          ],
          -half - 0.0018,
          half + 0.0018,
          0.0012,
        ),
      ),
      T.dim,
    ),
  );
  // Feed lips
  for (const sx of [-1, 1]) {
    const lip: P2[] = [
      [sx * half, 0.0],
      [sx * 0.0052, 0.0],
      [sx * 0.0052, 0.003],
      [sx * 0.0064, 0.005],
      [sx * half, 0.005],
    ];
    parts.push(paint(section(sx > 0 ? lip.reverse() : lip, -0.012, 0.011, 0.0004), T.base));
  }
};

/** 9 mm cartridge at the feed lips: straight brass case and a round-nose copper bullet. */
const round = (parts: BufferGeometry[]) => {
  const base = -0.0105,
    caseEnd = 0.0045,
    tip = 0.0135,
    r = 0.0049,
    br = 0.0045,
    brass: P2[] = [
      [0, base],
      [r, base],
      [r, base + 0.0009],
      [0.0042, base + 0.0013],
      [0.0042, base + 0.0021],
      [r, base + 0.0026],
      [r, caseEnd],
    ],
    copper: P2[] = [[br, caseEnd]];
  for (let k = 1; k <= 4; k += 1) {
    const a = (k / 4) * (Math.PI / 2);
    copper.push([
      k === 4 ? 0 : br * Math.cos(a),
      caseEnd + 0.0035 + (tip - caseEnd - 0.0035) * Math.sin(a),
    ]);
  }
  parts.push(paint(lathe(brass, 0, -0.0045, 10), T.brass));
  parts.push(paint(lathe(copper, 0, -0.0045, 10), T.copper));
};

export function buildSmgModel(): RifleGeometries {
  const ano: BufferGeometry[] = [],
    gun: BufferGeometry[] = [],
    poly: BufferGeometry[] = [],
    plain: BufferGeometry[] = [],
    boltParts: BufferGeometry[] = [],
    magParts: BufferGeometry[] = [],
    roundParts: BufferGeometry[] = [],
    handleParts: BufferGeometry[] = [];
  upperShell(poly, gun, plain);
  dustCover(gun);
  rail(ano);
  optic(ano, gun, plain);
  barrel(gun, plain);
  lowerReceiver(poly, gun, plain);
  grip(poly, plain);
  foregrip(poly);
  stock(poly, gun, plain);
  chargingHandle(handleParts);
  bolt(boltParts);
  magazine(magParts);
  round(roundParts);
  return {
    ano: merge(ano),
    gun: merge(gun),
    poly: merge(poly),
    plain: merge(plain),
    bolt: merge(boltParts),
    mag: merge(magParts),
    round: merge(roundParts),
    handle: merge(handleParts),
  };
}
