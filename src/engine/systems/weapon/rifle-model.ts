/**
 * The first person's model for the rifle TR-4 Linesman: only geometry (grouped by material, coloured with vertex) and a scale,
 * Animation, hand positions, gun fire, shells, lenses are all read in this scale (RIFLE).
 *
 * Coordinate: Mi, gun point -z, y up; MANAGEMENT (u = 1.0) The modeling and the two enemy paths:
 * Straight upside-down, long slants on the hexagon Handguard, closed red dots on the arch, recoilers with side holes, short skeletons.
 */
import type { Marking } from './markings';
import {
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Shape,
  Path,
  Vector2,
  Vector3,
} from '../../three/binds';
import { merge, paint, type RGB } from './model-kit';

type P2 = readonly [number, number];

/** The scale: hand, animation, special effects, mirrors.*/
export const RIFLE = {
  name: 'TR-4 Linesman',
  /** Gunshot (backer front end).*/
  muzzle: [0, 0, -0.531],
  /** Casing out of the shell hole.*/
  eject: [0.023, 0.004, -0.028],
  /** Aim at the height of the Trial axis; turn it on to the eye while opening the mirror.*/
  sightY: 0.069,
  /** Aim windows ( Surveys, x, y).*/
  window: [
    [-0.016, 0.057],
    [0.016, 0.057],
    [0.016, 0.0772],
    [0.0122, 0.081],
    [-0.0122, 0.081],
    [-0.016, 0.0772],
  ],
  /** The location of the Magazine group (magazine geometry is based on it, down 0.212 m).*/
  magPos: [0, -0.02, -0.0665],
  /** The distance from which the Bolt sits behind the fire.*/
  boltTravel: 0.062,
  railTop: 0.0435,
  /** Hold the hand on the trigger.*/
  grip: [0, -0.1, 0.073],
  handguard: [0, 0, -0.255],
  /** Handguard's inner cut radius.*/
  handguardR: 0.021,
  /** Vertical CAPCUSE THE CLASS (the hand of Tohandguard is around it).*/
  foregrip: [0, -0.061, -0.28],
  /** Left-handing handle.*/
  handlePos: [-0.026, 0.007, -0.078],
} as const;

/**
 * The engraving on the gun (poster): [name, x, y, z, high, face]. The name is the grid Apparel; the position is on the surface of the model.
 * The fourth is the distance forward u (not z), the face 'L'/ 'R' towards the ∓x, 'T' up.
 */
export const RIFLE_MARKINGS: readonly Marking[] = [
  // Lower side of receiver, above Magazine well: model, plant name, calibre
  ['model', -0.0168, -0.0165, 0.078, 0.0085, 'L'],
  ['maker', -0.0168, -0.03, 0.083, 0.0028, 'L'],
  ['cal', -0.0168, -0.0335, 0.083, 0.0026, 'L'],
  ['model', 0.0168, -0.0165, 0.078, 0.0085, 'R'],
  // A plant sign on the right, behind the model.
  ['logo', 0.0168, -0.017, 0.05, 0.009, 'R'],
  // The slot around the slow machine.
  ['auto', -0.0168, -0.027, 0.0335, 0.0036, 'L'],
  ['semi', -0.0168, -0.0262, 0.049, 0.0036, 'L'],
  ['safe', -0.0168, -0.0362, 0.062, 0.0036, 'L'],
  ['auto', 0.0168, -0.027, 0.0335, 0.0036, 'R'],
  ['safe', 0.0168, -0.0362, 0.062, 0.0036, 'R'],
  // The plane left empty on handguard's side.
  ['rack', -0.0213, -0.002, 0.205, 0.016, 'L'],
  ['rack', 0.0213, -0.002, 0.205, 0.016, 'R'],
  // Upreceiver left panel, downreceiver right behind
  ['warn', -0.0221, 0.0185, -0.03, 0.0052, 'L'],
  ['warn', 0.0168, -0.026, -0.064, 0.006, 'R'],
  // Red dot mirrors on both sides.
  ['optic', -0.0207, 0.056, 0.021, 0.0024, 'L'],
  ['optic', 0.0207, 0.056, 0.021, 0.0024, 'R'],
  // The number of the gear top.
  ['r2', 0, 0.04365, -0.049, 0.003, 'T'],
  ['r4', 0, 0.04365, -0.029, 0.003, 'T'],
  ['r6', 0, 0.04365, 0.061, 0.003, 'T'],
  ['r8', 0, 0.04365, 0.081, 0.003, 'T'],
  ['r10', 0, 0.04365, 0.101, 0.003, 'T'],
  ['r12', 0, 0.04365, 0.121, 0.003, 'T'],
];

/** The geometry of each material Wider: ano Aluminium Anode Oxygen (receiver, handguard, guide), gun phosphorous steel (barrel, small parts), poly polymers (handheld, tort),
 * Plain dumb light (dark side of the hole, rubber), Bolt bo Investments (separate grid, seat when fired), Mag Magazine, round Magazine
 * Handle charging handle (separate grid, pulled while reloading). */
export type RifleGeometries = Record<
  'ano' | 'gun' | 'poly' | 'plain' | 'bolt' | 'mag' | 'round' | 'handle',
  BufferGeometry
>;

// ---------------------------------------------------------------------------------------------
// Geometric Tool

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1),
  FWD = new Vector3(0, 0, -1);

/** Place a local geometry into the coordinates of the gun with three axes and origin (the three axes are to form the right-hand band Improve the face without turning).*/
const place = (
  geo: BufferGeometry,
  ex: Vector3,
  ey: Vector3,
  ez: Vector3,
  origin: Vector3,
): BufferGeometry => geo.applyMatrix4(new Matrix4().makeBasis(ex, ey, ez).setPosition(origin));

const toShape = (outline: readonly P2[], holes: readonly (readonly P2[])[] = []): Shape => {
  const shape = new Shape(outline.map(([a, b]) => new Vector2(a, b)));
  for (const hole of holes) {
    shape.holes.push(new Path(hole.map(([a, b]) => new Vector2(a, b))));
  }
  return shape;
};

/** Squeeze the contours out of depth, with a small back angle; return geometry z in [0, depth].*/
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
    // The size of the angle is the same as the contours; the non-receipt of the lacquer (the cascading layer closes the hole together) and the rewinding of such items is small
    bevelOffset: holes.length ? 0 : -b,
    bevelSegments: 1,
    curveSegments: 6,
  });
  return geo.translate(0, 0, b);
};

/** 1/ The side contour (u forward, y up) follows x to x1 from x0.*/
const side = (
  outline: readonly P2[],
  x0: number,
  x1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, x1 - x0, bevel, holes), FWD, Y, X, new Vector3(x0, 0, 0));

/** Cross-section contour (x, y) squeezed from u0 to u1.*/
const section = (
  outline: readonly P2[],
  u0: number,
  u1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, u1 - u0, bevel, holes), X, Y, Z, new Vector3(0, 0, -u1));

/** Plan-view contour (x right, u forward) extruded vertically from y0 to y1. */
const plan = (
  outline: readonly P2[],
  y0: number,
  y1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, y1 - y0, bevel, holes), X, FWD, Y, new Vector3(0, y0, 0));

/** Recursive: The contours are [radio, u], orbiting the axis parallel to the barrel, through (x, Promote).*/
const lathe = (profile: readonly P2[], x = 0, y = 0, segments = 20) =>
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

/** Reverse square: Centre (x, y, u), size w (x), h (y), d (on the gun).*/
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

/** Short cylinder along x (pin, knob): center (x, y, u). */
const pin = (r: number, len: number, x: number, y: number, u: number, seg = 12) =>
  new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, -u);

/** A fine circle bar along the body of the gun (branded elastics, Legislative lines): from  Meanwhile to u1, the axis is (x, y).*/
const rodZ = (r: number, u0: number, u1: number, x: number, y: number, seg = 6) =>
  new CylinderGeometry(r, r, u1 - u0, seg).rotateX(Math.PI / 2).translate(x, y, -(u0 + u1) / 2);

/**
 * Runway holes (up u long len, wide w), center (cu, cv), can be tilted to tilt: take 20 directions around the center,
 * Each direction falls on the half circle close to it (two half-round hearts on long axes, distance of len – w).
 */
const slot = (cu: number, cv: number, len: number, w: number, tilt = 0): P2[] => {
  const r = w / 2,
    reach = Math.max(0, len / 2 - r),
    pts: P2[] = [];
  for (let k = 0; k < 20; k += 1) {
    const a = ((k + 0.5) / 20) * Math.PI * 2,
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

// ---------------------------------------------------------------------------------------------
// Model

/** vertex colour: The material gives the background colour, which is only darkened here; more than one is a sharpened metal edge.*/
const TONE = {
  base: [1, 1, 1],
  edge: [5.2, 5.25, 5.5],
  /** Handguard's tungsten ash coated: two colors with black receiver.*/
  grey: [4.4, 4.45, 4.7],
  dim: [0.55, 0.55, 0.57],
  dark: [0.02, 0.02, 0.022],
  rubber: [0.06, 0.06, 0.062],
  steel: [0.75, 0.75, 0.78],
  bright: [4.5, 4.5, 4.7],
  brass: [1, 1, 1],
  copper: [1.3, 0.62, 0.38],
} as const satisfies Record<string, RGB>;

/**
 * Up Regulator: An empty box - two sides of the wall (right wall with shell openings and left wall with Charging Handle slots), top and bottom.
 * The back end is a low tailboard, with the front end tilted; inside the left wall is a dark liner, which is Bolt and the dark side from the side of the shell.
 */
const upperReceiver = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const wall: P2[] = [
    [-0.097, -0.004],
    [0.1, -0.004],
    [0.1, 0.022],
    [0.09, 0.031],
    [-0.06, 0.031],
    [-0.075, 0.024],
    [-0.097, 0.024],
  ];
  ano.push(
    paint(side(wall, 0.0172, 0.0205, 0.0009, [slot(0.026, 0.0095, 0.054, 0.015)]), TONE.base),
  );
  ano.push(
    paint(side(wall, -0.0205, -0.0172, 0.0009, [slot(0.07, 0.0085, 0.05, 0.007)]), TONE.base),
  );
  // Top plate (guided on top) and bottomboard
  ano.push(
    paint(
      section(
        [
          [-0.0205, 0.028],
          [0.0205, 0.028],
          [0.0205, 0.0318],
          [0.0178, 0.0342],
          [-0.0178, 0.0342],
          [-0.0205, 0.0318],
        ],
        -0.062,
        0.092,
        0.0006,
      ),
      TONE.base,
    ),
  );
  ano.push(paint(block(0.0344, 0.003, 0.197, 0, -0.0025, 0.0015, 0.0004), TONE.base));
  // Two sides of the 7, the top plate is Paragraphs
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0008, -0.061, 0.091, sx * 0.0193, 0.0331), TONE.edge));
  }
  // On the top of the tailboard.
  ano.push(paint(block(0.041, 0.004, 0.037, 0, 0.022, -0.0795, 0.0008), TONE.base));
  plain.push(paint(block(0.001, 0.028, 0.064, -0.0166, 0.0125, 0.026, 0), TONE.dark));
  // On the side wall, a stretcher, a shell plate behind the shell mouth.
  for (const sx of [-1, 1]) {
    ano.push(paint(block(0.0022, 0.0036, 0.15, sx * 0.0211, 0.025, 0.01), TONE.base));
  }
  ano.push(paint(block(0.006, 0.01, 0.012, 0.0232, 0.014, -0.012, 0.0015), TONE.base));
  // A side plate on the left side, with a dark slit between the Charging Handle slot; three vertical dents on the side plate, one of the six-angle screws at each end
  ano.push(paint(block(0.0014, 0.011, 0.1, -0.0212, 0.0185, -0.03, 0.0005), TONE.base));
  // Three dark lines are cut off by engraving.
  for (const y of [0.0155, 0.0185, 0.0215]) {
    for (const [u, len] of [
      [-0.059, 0.022],
      [-0.005, 0.014],
    ] as const) {
      plain.push(paint(block(0.0004, 0.0011, len, -0.022, y, u, 0), TONE.dark));
    }
  }
  for (const u of [-0.075, 0.013]) {
    gun.push(paint(pin(0.0017, 0.0008, -0.0222, 0.0185, u, 6), TONE.bright));
  }
  ano.push(paint(block(0.0006, 0.0016, 0.1, -0.0219, 0.0123, -0.03, 0.0002), TONE.dark));
  // One piece at a time and a few screws on both sides.
  for (const sx of [-1, 1]) {
    ano.push(paint(block(0.0008, 0.0012, 0.17, sx * 0.0206, 0.004, 0.0, 0.0002), TONE.dark));
    for (const [y, u] of [
      [0.018, -0.085],
      [0.02, 0.088],
      [0.006, -0.085],
    ] as const) {
      gun.push(paint(pin(0.0026, 0.0014, sx * 0.0209, y, u, 6), TONE.bright));
    }
  }
  // A Translated Window at the Bottom of the Left Wall: Dark Undertow, two sharpened sides up and down, one hexagonal screw at each end.
  plain.push(paint(block(0.0004, 0.0062, 0.1, -0.0207, 0.0075, -0.018, 0), TONE.dark));
  for (const y of [0.0042, 0.0108]) {
    ano.push(paint(rodZ(0.0007, -0.068, 0.032, -0.0207, y), TONE.edge));
  }
  for (const u of [-0.074, 0.038]) {
    gun.push(paint(pin(0.0024, 0.0012, -0.0211, 0.0075, u, 6), TONE.bright));
  }
  // The screws of the front-end and the handguard interface
  gun.push(
    paint(
      lathe(
        [
          [0, 0.1],
          [0.019, 0.1],
          [0.0195, 0.101],
          [0.0195, 0.106],
          [0.019, 0.107],
          [0, 0.107],
        ],
        0,
        0.004,
        24,
      ),
      TONE.steel,
    ),
  );
};

/** Lower receiver: narrower than upper receiver, hollow magwell open below, trigger guard, trigger, mag release, bolt catch. */
const lowerReceiver = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const half = 0.0166;
  const wellHalf = 0.0124;
  const wellU0 = 0.0355;
  const wellU1 = 0.0975;
  const wellCenterU = (wellU0 + wellU1) / 2;
  const wellLen = wellU1 - wellU0;

  // Rear solid lower receiver (stops at the rear inner wall of the magwell)
  ano.push(
    paint(
      side(
        [
          [-0.092, -0.04],
          [-0.044, -0.04],
          [-0.04, -0.034],
          [0.034, -0.034],
          [0.03, -0.052],
          [wellU0, -0.052],
          [wellU0, -0.004],
          [-0.092, -0.004],
        ],
        -half,
        half,
        0.0011,
      ),
      TONE.base,
    ),
  );
  // Front magwell wall (slanted nose ahead of the open magwell cavity)
  ano.push(
    paint(
      side(
        [
          [wellU1, -0.052],
          [0.102, -0.052],
          [0.104, -0.038],
          [0.1, -0.004],
          [wellU1, -0.004],
        ],
        -half,
        half,
        0.0009,
      ),
      TONE.base,
    ),
  );
  // Left & right magwell side walls framing the hollow cavity (slight u-overlap into front/rear walls avoids seams)
  const magWall: P2[] = [
    [0.034, -0.052],
    [0.099, -0.052],
    [0.099, -0.004],
    [0.034, -0.004],
  ];
  ano.push(paint(side(magWall, -half, -wellHalf, 0.0007), TONE.base));
  ano.push(paint(side(magWall, wellHalf, half, 0.0007), TONE.base));

  // Flared beveled magwell lip collar extruded vertically around the open mouth
  const lipBevel = 0.0008;
  ano.push(
    paint(
      plan(
        [
          [-0.0185 + lipBevel, 0.03 + lipBevel],
          [0.0185 - lipBevel, 0.03 + lipBevel],
          [0.0185 - lipBevel, 0.104 - lipBevel],
          [-0.0185 + lipBevel, 0.104 - lipBevel],
        ],
        -0.056,
        -0.05,
        lipBevel,
        [
          [
            [-wellHalf - lipBevel, wellU0 - lipBevel],
            [-wellHalf - lipBevel, wellU1 + lipBevel],
            [wellHalf + lipBevel, wellU1 + lipBevel],
            [wellHalf + lipBevel, wellU0 - lipBevel],
          ],
        ],
      ),
      TONE.base,
    ),
  );
  // Carve: a whole bend
  const guard: P2[] = [];
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    guard.push([-0.046 + t * 0.078, -0.054 - 0.006 * Math.sin(t * Math.PI)]);
  }
  for (let i = 10; i >= 0; i -= 1) {
    const t = i / 10;
    guard.push([-0.046 + t * 0.078, -0.05 - 0.006 * Math.sin(t * Math.PI)]);
  }
  gun.push(paint(side(guard, -0.0055, 0.0055, 0.0006), TONE.steel));
  // Two poles in front and back of the collar are on the receiver.
  gun.push(paint(block(0.009, 0.014, 0.006, 0, -0.047, -0.044, 0.0008), TONE.steel));
  gun.push(paint(block(0.009, 0.012, 0.006, 0, -0.046, 0.031, 0.0008), TONE.steel));
  // Trigger: A budgetary blade
  gun.push(
    paint(
      side(
        [
          [-0.026, -0.034],
          [-0.02, -0.034],
          [-0.022, -0.042],
          [-0.027, -0.05],
          [-0.031, -0.049],
          [-0.027, -0.041],
        ],
        -0.0035,
        0.0035,
        0.0004,
      ),
      TONE.steel,
    ),
  );
  // Right side Magazine release button, left side silo hanger, receiver pins.
  gun.push(paint(pin(0.0042, 0.003, half + 0.0012, -0.014, 0.036, 14), TONE.steel));
  gun.push(paint(block(0.0026, 0.012, 0.02, -half - 0.0012, -0.02, 0.016, 0.0008), TONE.steel));
  gun.push(paint(pin(0.0022, 2 * half + 0.0012, 0, -0.03, -0.012, 10), TONE.bright));
  // Front pivot pin caps sit flush on outer magwell walls so no rod obstructs the hollow well
  for (const sx of [-1, 1]) {
    gun.push(paint(pin(0.0022, 0.0018, sx * (half + 0.0002), -0.024, 0.088, 10), TONE.bright));
  }
  // Recessed dark cavity ceiling & inner wall liners (4.9 cm deep inside the open magwell)
  plain.push(paint(block(wellHalf * 2, 0.002, wellLen, 0, -0.0065, wellCenterU, 0), TONE.dark));
  for (const sx of [-1, 1]) {
    plain.push(
      paint(
        block(0.0004, 0.043, wellLen, sx * (wellHalf - 0.0002), -0.028, wellCenterU, 0),
        TONE.dark,
      ),
    );
  }
  plain.push(paint(block(wellHalf * 2, 0.043, 0.0004, 0, -0.028, wellU0 + 0.0002, 0), TONE.dark));
  plain.push(paint(block(wellHalf * 2, 0.043, 0.0004, 0, -0.028, wellU1 - 0.0002, 0), TONE.dark));
  // A magazine stretching down in front of the collar releases the chip, a decomposition at the back end and a fast track Reliable.
  gun.push(
    paint(
      side(
        [
          [0.026, -0.052],
          [0.034, -0.052],
          [0.033, -0.062],
          [0.029, -0.063],
        ],
        -0.0045,
        0.0045,
        0.0006,
      ),
      TONE.steel,
    ),
  );
  for (const sx of [-1, 1]) {
    gun.push(paint(pin(0.0034, 0.0014, sx * (half + 0.0007), -0.009, -0.084, 16), TONE.steel));
    gun.push(paint(pin(0.002, 0.0016, sx * (half + 0.0009), -0.009, -0.084, 12), TONE.bright));
  }
  gun.push(paint(pin(0.0014, 0.0012, -half - 0.0006, -0.0485, 0.056, 8), TONE.bright));
  // And three times between upper and lower receivers of Line alone
  for (const sx of [-1, 1]) {
    const x = sx * (half + 0.0006);
    for (const u of [0.036, 0.099]) {
      ano.push(paint(block(0.0012, 0.017, 0.0028, x, -0.0435, u, 0.0003), TONE.base));
      ano.push(paint(block(0.0004, 0.017, 0.0008, x + sx * 0.0007, -0.0435, u, 0), TONE.edge));
    }
    ano.push(paint(block(0.0012, 0.0026, 0.066, x, -0.0505, 0.0675, 0.0003), TONE.base));
    for (const u of [0.052, 0.0675, 0.083]) {
      ano.push(paint(block(0.0009, 0.011, 0.0018, x, -0.0435, u, 0.0002), TONE.base));
    }
    plain.push(
      paint(block(0.0004, 0.001, 0.19, sx * (half + 0.0001), -0.0042, 0.004, 0), TONE.dark),
    );
  }
  // Afterwards, two 1.15-s Harmonized Prisms below Receiver (first paragraph defend)
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0008, -0.038, 0.033, sx * (half - 0.0003), -0.0338), TONE.edge));
    ano.push(paint(rodZ(0.0008, -0.09, -0.046, sx * (half - 0.0003), -0.0398), TONE.edge));
  }
  // Magazinemag well's lips Excluding
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0009, 0.031, 0.103, sx * 0.0185, -0.0562), TONE.edge));
  }
  // A dent in the back of the left side: dark panel, bumped border (branded on the side), four hexagonal screws
  {
    const x = -half - 0.0003,
      [ua, ub, ya, yb] = [-0.079, -0.046, -0.036, -0.014];
    plain.push(
      paint(block(0.0004, yb - ya, ub - ua, x, (ya + yb) / 2, (ua + ub) / 2, 0), TONE.dark),
    );
    for (const y of [ya, yb]) {
      ano.push(
        paint(
          block(0.0014, 0.0018, ub - ua + 0.0018, x - 0.0004, y, (ua + ub) / 2, 0.0003),
          TONE.base,
        ),
      );
      ano.push(paint(rodZ(0.0006, ua, ub, x - 0.0011, y), TONE.edge));
    }
    for (const u of [ua, ub]) {
      ano.push(
        paint(block(0.0014, yb - ya, 0.0018, x - 0.0004, (ya + yb) / 2, u, 0.0003), TONE.base),
      );
    }
    for (const u of [ua + 0.004, ub - 0.004]) {
      for (const y of [ya + 0.0035, yb - 0.0035]) {
        gun.push(paint(pin(0.0019, 0.001, x - 0.0006, y, u, 6), TONE.bright));
      }
    }
  }
  // Skeletons ( Common) on both sides and smooth crosses on the front edge of Magazine well
  for (const sx of [-1, 1]) {
    for (const [u, y, len] of [[-0.01, -0.021, 0.03]] as const) {
      plain.push(
        paint(
          side(
            slot(u, y, len, 0.0062),
            sx > 0 ? half - 0.0004 : -half - 0.0002,
            sx > 0 ? half + 0.0002 : -half + 0.0004,
            0,
          ),
          TONE.dark,
        ),
      );
    }
  }
  for (let i = 0; i < 5; i += 1) {
    ano.push(paint(block(0.035, 0.0014, 0.0022, 0, -0.04 - i * 0.0026, 0.1045, 0.0003), TONE.base));
  }
};

/** Handle: Slashed polymer handles, side by side with a stripe-proof panel, bottom closing.*/
const grip = (poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const outline: P2[] = [
    [-0.046, -0.038],
    [-0.054, -0.07],
    [-0.062, -0.1],
    [-0.067, -0.124],
    [-0.074, -0.134],
    [-0.1, -0.134],
    [-0.104, -0.126],
    [-0.096, -0.094],
    [-0.09, -0.06],
    [-0.088, -0.04],
  ];
  poly.push(paint(side(outline, -0.0128, 0.0128, 0.0026), TONE.base, 0.05));
  // Skid panels: a thin piece on each side
  const panel: P2[] = [
    [-0.06, -0.058],
    [-0.067, -0.092],
    [-0.073, -0.118],
    [-0.093, -0.118],
    [-0.088, -0.092],
    [-0.084, -0.058],
  ];
  for (const sx of [-1, 1]) {
    plain.push(
      paint(
        side(panel, sx > 0 ? 0.0128 : -0.0136, sx > 0 ? 0.0136 : -0.0128, 0.0003),
        TONE.rubber,
        0.3,
      ),
    );
  }
  poly.push(paint(block(0.022, 0.004, 0.03, 0, -0.1355, -0.087, 0.0012), TONE.dim));
};

/** Short-bone cavity: a cheek-to-kiss cover on the buffer line and a rubber mattress on the floor (the last end of the whole gun is not even z 0.177).*/
const stock = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  gun.push(
    paint(
      lathe(
        [
          [0, -0.098],
          [0.0145, -0.098],
          [0.0145, -0.165],
          [0.012, -0.168],
          [0, -0.168],
        ],
        0,
        0.004,
        20,
      ),
      TONE.steel,
    ),
  );
  const frame: P2[] = [
    [-0.112, 0.03],
    [-0.168, 0.034],
    [-0.172, 0.03],
    [-0.172, -0.058],
    [-0.162, -0.062],
    [-0.15, -0.04],
    [-0.13, -0.022],
    [-0.112, -0.018],
  ];
  poly.push(
    paint(
      side(frame, -0.0115, 0.0115, 0.0022, [
        [
          [-0.14, -0.012],
          [-0.156, -0.012],
          [-0.162, -0.036],
          [-0.152, -0.036],
        ],
      ]),
      TONE.base,
      0.05,
    ),
  );
  plain.push(
    paint(
      side(
        [
          [-0.172, 0.032],
          [-0.175, 0.031],
          [-0.175, -0.059],
          [-0.172, -0.06],
        ],
        -0.0125,
        0.0125,
        0.0008,
      ),
      TONE.rubber,
    ),
  );
  gun.push(paint(pin(0.0035, 0.026, 0, -0.008, -0.12, 12), TONE.steel));
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? 0.0115 : -0.0127,
      x1 = sx > 0 ? 0.0127 : -0.0115;
    // On both sides: tungsten gray (and handguard), a sharpened ellipse on the top, two screws fixed
    poly.push(
      paint(
        side(
          [
            [-0.118, 0.01],
            [-0.164, 0.012],
            [-0.166, 0.029],
            [-0.12, 0.026],
          ],
          x0,
          x1,
          0.0006,
        ),
        TONE.grey,
        0.06,
      ),
    );
    for (const u of [-0.126, -0.156]) {
      gun.push(paint(pin(0.0019, 0.0008, sx * 0.0131, 0.019, u, 6), TONE.bright));
    }
    poly.push(paint(rodZ(0.0007, -0.164, -0.121, sx * 0.0126, 0.0272), TONE.edge));
    // A tungsten ash sideboard in the back, and a black one between the cheeks.
    poly.push(
      paint(
        side(
          [
            [-0.1635, -0.014],
            [-0.1695, -0.014],
            [-0.1695, -0.055],
            [-0.1645, -0.057],
          ],
          x0,
          x1,
          0.0006,
        ),
        TONE.grey,
        0.06,
      ),
    );
    // Put yourself under a belt.
    plain.push(
      paint(
        side(
          slot(-0.158, -0.047, 0.012, 0.005, 1.2),
          sx > 0 ? 0.0115 : -0.0119,
          sx > 0 ? 0.0119 : -0.0115,
          0,
        ),
        TONE.dark,
      ),
    );
  }
  // The crossline on the bottom rubber mat.
  for (let i = 0; i < 7; i += 1) {
    plain.push(
      paint(block(0.025, 0.0016, 0.0012, 0, 0.022 - i * 0.012, -0.1755, 0.0003), TONE.rubber),
    );
  }
};

/** Top track: one base seat and one set of teeth (1 cm), stretching up to the front end of the Handguard.*/
const rail = (ano: BufferGeometry[]) => {
  ano.push(
    paint(
      section(
        [
          [-0.0098, 0.034],
          [0.0098, 0.034],
          [0.0106, 0.0395],
          [-0.0106, 0.0395],
        ],
        -0.06,
        0.397,
        0.0005,
      ),
      TONE.dim,
    ),
  );
  // It's a two-way street.
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0007, -0.058, 0.395, sx * 0.0104, 0.0393), TONE.edge));
  }
  // One block at each end of the track.
  for (const u of [-0.057, 0.394]) {
    ano.push(paint(block(0.0226, 0.0058, 0.006, 0, 0.0412, u, 0.0012), TONE.base));
  }
  for (let u = -0.049; u < 0.382; u += 0.01) {
    ano.push(paint(block(0.0212, 0.004, 0.0046, 0, 0.0415, u, 0.0006), TONE.base));
  }
};

/**
 * handguard: side towards the hexagonal tube, side of each panel with a long slant (empty cipher on the side), front end panel,
 * (b) Under a hand block; the tip of the top is covered by the base of the track.
 */
const handguard = (
  ano: BufferGeometry[],
  poly: BufferGeometry[],
  gun: BufferGeometry[],
  plain: BufferGeometry[],
) => {
  const r = RIFLE.handguardR,
    thick = 0.0028,
    halfW = r * Math.tan(Math.PI / 6) - 0.0004,
    u0 = 0.102,
    u1 = 0.396;
  for (let face = 0; face < 6; face += 1) {
    const ang = (face / 6) * Math.PI * 2,
      normal = new Vector3(Math.cos(ang), Math.sin(ang), 0),
      tangent = new Vector3(-Math.sin(ang), Math.cos(ang), 0),
      sideFace = face === 0 || face === 3,
      holes: P2[][] = [];
    for (let u = 0.128; u < u1 - 0.02; u += 0.036) {
      // The side panel leaves a plane in the typed position (between two slots, approximately u 0.18 Physical 255)
      if (sideFace && u > 0.165 && u < 0.245) {
        continue;
      }
      holes.push(slot(u, 0, 0.03, 0.0074, sideFace ? 0.35 : -0.35));
    }
    const plate = extrude(
      [
        [u0, -halfW],
        [u1, -halfW],
        [u1, halfW],
        [u0, halfW],
      ],
      thick,
      0.0005,
      holes,
    );
    ano.push(
      paint(
        place(plate, FWD, tangent, normal, normal.clone().multiplyScalar(r - thick)),
        TONE.grey,
      ),
    );
  }
  // Each of the six-point sides is sharpened.
  for (let k = 0; k < 6; k += 1) {
    const a = ((k + 0.5) / 6) * Math.PI * 2;
    if (Math.abs(a - Math.PI / 2) < 0.1) {
      continue;
    }
    const rr = r / Math.cos(Math.PI / 6) - 0.0006;
    ano.push(
      paint(rodZ(0.0009, u0 + 0.002, u1 - 0.002, Math.cos(a) * rr, Math.sin(a) * rr), TONE.edge),
    );
  }
  // A small track on the front left side (poster, position of laser) and a fast-discovery belt button on the front end
  ano.push(paint(block(0.0026, 0.0118, 0.072, -r - 0.0013, 0, 0.334, 0.0004), TONE.base));
  for (let u = 0.302; u < 0.368; u += 0.01) {
    ano.push(paint(block(0.0022, 0.0126, 0.0046, -r - 0.0036, 0, u, 0.0005), TONE.base));
  }
  gun.push(paint(pin(0.0046, 0.0034, -r - 0.0017, 0, 0.386, 18), TONE.steel));
  plain.push(paint(pin(0.0022, 0.0006, -r - 0.0035, 0, 0.386, 12), TONE.dark));
  // A dark liner inside the handguard: it looks like it's dark. It looks like a real hole.
  plain.push(
    paint(
      lathe(
        [
          [0.0176, u0 + 0.003],
          [0.0176, u1 - 0.003],
        ],
        0,
        0,
        6,
      ),
      TONE.dark,
    ),
  );
  // The stretch under the track. Put it on the hangguard.
  ano.push(
    paint(
      section(
        [
          [-0.008, 0.018],
          [0.008, 0.018],
          [0.008, 0.0345],
          [-0.008, 0.0345],
        ],
        u0,
        u1,
        0.0006,
      ),
      TONE.base,
    ),
  );
  // Front end plate: hexagonal shape, intermediate barrel
  const hex: P2[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6,
      rr = (r + 0.0006) / Math.cos(Math.PI / 6);
    hex.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const bore: P2[] = [];
  for (let i = 0; i < 12; i += 1) {
    const a = -(i / 12) * Math.PI * 2;
    bore.push([Math.cos(a) * 0.0085, Math.sin(a) * 0.0085]);
  }
  gun.push(paint(section(hex, u1 - 0.004, u1 + 0.002, 0.0008, [bore]), TONE.steel));
  gun.push(paint(section(hex, u0 - 0.002, u0 + 0.003, 0.0008, [bore]), TONE.steel));
  // Vertical forelock (the hand of Tohandguard holds it; the position is removed with the finger, see hand-model.ts):
  // An installation below The Handguard, a slightly open polymer handle, three tungsten-grey smoothing rings, and a steel cap on the bottom.
  ano.push(paint(block(0.016, 0.006, 0.032, 0, -0.0235, 0.28, 0.0012), TONE.base));
  poly.push(
    paint(
      new CylinderGeometry(0.0128, 0.0138, 0.07, 18).translate(...RIFLE.foregrip),
      TONE.base,
      0.05,
    ),
  );
  for (const y of [-0.047, -0.061, -0.075]) {
    poly.push(
      paint(
        new CylinderGeometry(0.0141, 0.0143, 0.0045, 18).translate(0, y, -0.28),
        TONE.grey,
        0.05,
      ),
    );
  }
  gun.push(
    paint(new CylinderGeometry(0.0146, 0.0146, 0.004, 18).translate(0, -0.0975, -0.28), TONE.steel),
  );
  // 49. Block: Handguard leans forward and leans forward.
  poly.push(
    paint(
      side(
        [
          [0.3, -0.018],
          [0.33, -0.018],
          [0.326, -0.034],
          [0.318, -0.036],
        ],
        -0.007,
        0.007,
        0.0015,
      ),
      TONE.base,
      0.05,
    ),
  );
};

/** Gun tube and retort: three vents on each side of the retort, front Coherence.*/
const barrel = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  gun.push(
    paint(
      lathe(
        [
          [0, 0.396],
          [0.0074, 0.396],
          [0.0074, 0.47],
          [0, 0.47],
        ],
        0,
        0,
        18,
      ),
      TONE.steel,
    ),
  );
  // Repressor: the shape of the hexagon, one circle of locks at the back, three rows of side holes, two holes on top, one crown at the front end
  gun.push(
    paint(
      lathe(
        [
          [0, 0.47],
          [0.0102, 0.47],
          [0.0108, 0.472],
          [0.0108, 0.477],
          [0.0098, 0.478],
          [0.0114, 0.48],
          [0.0118, 0.482],
          [0.0118, 0.526],
          [0.0108, 0.531],
          [0.0046, 0.531],
          [0, 0.528],
        ],
        0,
        0,
        6,
      ),
      TONE.steel,
    ),
  );
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      plain.push(
        paint(block(0.0018, 0.0074, 0.0058, sx * 0.0109, 0, 0.488 + i * 0.0115, 0), TONE.dark),
      );
    }
  }
  for (let i = 0; i < 2; i += 1) {
    plain.push(paint(block(0.0044, 0.0016, 0.0058, 0, 0.0106, 0.494 + i * 0.0115, 0), TONE.dark));
  }
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    plain.push(
      paint(
        block(0.0024, 0.0024, 0.003, Math.cos(a) * 0.0098, Math.sin(a) * 0.0098, 0.5295, 0),
        TONE.dark,
      ),
    );
  }
  plain.push(
    paint(
      lathe(
        [
          [0, 0.5306],
          [0.0036, 0.5306],
          [0, 0.5308],
        ],
        0,
        0,
        12,
      ),
      TONE.dark,
    ),
  );
};

/** charging handle: a folding handle on the left side of receiver, with smooth teeth at the front edge (a single 733 grid, empty silo reload being pulled back with Authorities). Export*/
const chargingHandle = (gun: BufferGeometry[]) => {
  const [hx, hy, hz] = RIFLE.handlePos,
    u = -hz;
  gun.push(paint(block(0.009, 0.007, 0.016, hx + 0.0035, hy, u, 0.0012), TONE.steel));
  gun.push(paint(block(0.004, 0.005, 0.012, -0.0215, hy, u, 0.0008), TONE.steel));
  for (let i = 0; i < 4; i += 1) {
    gun.push(
      paint(
        block(0.0094, 0.0012, 0.0012, hx + 0.0035, hy - 0.0024 + i * 0.0016, u + 0.0082, 0.0002),
        TONE.bright,
      ),
    );
  }
};

/**
 * Red dots: a clamp on the track, a closed mirror on the arch on the handle, a circle of shades in the front, a right button, a left battery silo, a wind button on the top.
 * The mirror window is as big as RIFLE.window.
 */
const optic = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const top = RIFLE.railTop,
    arch: P2[] = [
      [-0.0205, 0.052],
      [0.0205, 0.052],
    ];
  for (let i = 0; i <= 10; i += 1) {
    const a = (i / 10) * Math.PI;
    arch.push([Math.cos(a) * 0.0205, 0.0705 + Math.sin(a) * 0.017]);
  }
  const glass = RIFLE.window.map(([x, y]) => [x, y] as const).reverse();
  ano.push(paint(section(arch, 0.006, 0.036, 0.0004, [glass]), TONE.base));
  // Mask: a slightly larger arch, a prior slope
  const hood = arch.map(([x, y]) => [x * 1.04, 0.052 + (y - 0.052) * 1.04] as const);
  ano.push(paint(section(hood, 0.036, 0.043, 0.0004, [glass]), TONE.base));
  // The bright side of the front line.
  gun.push(
    paint(
      section(
        hood.map(([x, y]) => [x * 1.005, 0.052 + (y - 0.052) * 1.005] as const),
        0.0425,
        0.044,
        0.0003,
        [glass.map(([x, y]) => [x * 1.06, 0.069 + (y - 0.069) * 1.06] as const)],
      ),
      TONE.steel,
    ),
  );
  // P Openings: Annexes of the lower and narrow gradients, one claw on the left and two inner hexagonal screws, and one on the right with a cross-crossing bolt with a hexagonal nut and a trigger
  ano.push(
    paint(
      section(
        [
          [-0.0158, top],
          [0.0158, top],
          [0.0142, top + 0.0086],
          [-0.0142, top + 0.0086],
        ],
        0.003,
        0.04,
        0.0006,
      ),
      TONE.base,
    ),
  );
  ano.push(paint(block(0.0036, 0.0062, 0.026, -0.0166, top + 0.0026, 0.0215, 0.0006), TONE.base));
  for (const u of [0.014, 0.029]) {
    gun.push(paint(pin(0.0019, 0.0012, -0.0186, top + 0.0028, u, 6), TONE.bright));
  }
  gun.push(paint(pin(0.0042, 0.0055, 0.0186, top + 0.0032, 0.0215, 6), TONE.steel));
  gun.push(paint(block(0.0022, 0.0034, 0.014, 0.0222, top + 0.0032, 0.0165, 0.0006), TONE.steel));
  // Control buttons and batteries.
  gun.push(paint(pin(0.0048, 0.004, 0.0225, 0.068, 0.02, 16), TONE.steel));
  gun.push(paint(pin(0.0058, 0.0045, -0.0228, 0.066, 0.02, 18), TONE.steel));
  gun.push(
    paint(new CylinderGeometry(0.0042, 0.0042, 0.004, 16).translate(0, 0.0892, -0.021), TONE.steel),
  );
  // The top wind listens to a roll, two screws on both sides of the mirror, a rubber collar on the back.
  for (let k = 0; k < 14; k += 1) {
    const a = (k / 14) * Math.PI * 2;
    gun.push(
      paint(
        block(
          0.0009,
          0.0036,
          0.0009,
          Math.cos(a) * 0.0044,
          0.0886,
          0.021 + Math.sin(a) * 0.0044,
          0,
        ),
        TONE.bright,
      ),
    );
  }
  for (const sx of [-1, 1]) {
    gun.push(paint(pin(0.0013, 0.0008, sx * 0.0207, 0.0625, 0.0095, 6), TONE.bright));
  }
  plain.push(
    paint(
      section(
        glass.map(([x, y]) => [x * 1.13, 0.069 + (y - 0.069) * 1.13] as const),
        0.0035,
        0.0062,
        0.0004,
        [glass.map(([x, y]) => [x * 1.04, 0.069 + (y - 0.069) * 1.04] as const)],
      ),
      TONE.rubber,
    ),
  );
  // A dark side behind the mirror, so the side of the window can see thick. degrees
  plain.push(
    paint(
      section(
        glass.map(([x, y]) => [x * 1.08, 0.069 + (y - 0.069) * 1.08] as const),
        0.0055,
        0.0062,
        0,
        [glass],
      ),
      TONE.dark,
    ),
  );
};

/**
 * Bolt: Illicit cylinders, a 95-percent front-end head and six closed-locked cones, from the top, guided air keys and cam, and right Participants.
 * At a static time, the end of the barrel; at the time of the fire, the whole block followed the +z seat at RIFLE.boltTravel.
 */
const BOLT_Y = 0.006;
const bolt = (parts: BufferGeometry[]) => {
  const alongZ = (r: number, len: number, u: number, seg = 18) =>
    new CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).translate(0, BOLT_Y, -u);
  parts.push(paint(alongZ(0.0108, 0.1, -0.002), TONE.bright));
  parts.push(paint(alongZ(0.0074, 0.014, 0.055), TONE.bright));
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2;
    parts.push(
      paint(
        block(
          0.0032,
          0.0032,
          0.004,
          Math.cos(a) * 0.0082,
          BOLT_Y + Math.sin(a) * 0.0082,
          0.06,
          0.0004,
        ),
        TONE.steel,
      ),
    );
  }
  parts.push(paint(block(0.0062, 0.0058, 0.042, 0, BOLT_Y + 0.0128, 0.006, 0.0008), TONE.steel));
  parts.push(
    paint(
      new CylinderGeometry(0.0026, 0.0026, 0.008, 10).translate(0, BOLT_Y + 0.011, -0.03),
      TONE.steel,
    ),
  );
  parts.push(paint(block(0.0026, 0.0034, 0.016, 0.0102, BOLT_Y + 0.002, 0.05, 0.0004), TONE.steel));
};

/**
 * Magazine (based on the Magazine group and a total of 0.212 m): 6 cm vertically in the previous paragraph and 0.2 Rad (direct, not arc) in the next part.
 * An ellipse on both sides of the next paragraph holds the face and two horizontal slides, against a residual window on the upper side of the right, and against a tilted bottom of the lower part.
 */
export const MAG = { len: 0.212, upper: 0.06, rake: 0.2, half: 0.0112, depth: 0.03 } as const;
const magazine = (parts: BufferGeometry[]) => {
  const d = MAG.depth,
    lowerLen = MAG.len - MAG.upper,
    /** The local geometry of the following paragraph (the original point is at the fold, extending to -y) to the Magazine coordinates.*/
    tilt = (geo: BufferGeometry) => geo.rotateX(MAG.rake).translate(0, -MAG.upper, 0);
  parts.push(
    paint(
      side(
        [
          [-d, -MAG.upper - 0.004],
          [d, -MAG.upper - 0.004],
          [d, 0.002],
          [-d, 0.002],
        ],
        -MAG.half,
        MAG.half,
        0.0016,
      ),
      TONE.base,
      0.06,
    ),
  );
  parts.push(
    paint(
      tilt(
        side(
          [
            [-d, -lowerLen],
            [d, -lowerLen],
            [d, 0.008],
            [-d, 0.008],
          ],
          -MAG.half,
          MAG.half,
          0.0016,
        ),
      ),
      TONE.base,
      0.06,
    ),
  );
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? MAG.half : -MAG.half - 0.0012,
      x1 = sx > 0 ? MAG.half + 0.0012 : -MAG.half;
    // Ellipse Holder
    const oval: P2[] = [];
    for (let k = 0; k < 20; k += 1) {
      const a = (k / 20) * Math.PI * 2;
      oval.push([Math.cos(a) * 0.022, -0.07 + Math.sin(a) * 0.034]);
    }
    parts.push(paint(tilt(side(oval, x0, x1, 0.0005)), TONE.base, 0.1));
    for (const y of [-0.122, -0.132]) {
      parts.push(
        paint(
          tilt(
            side(
              [
                [-0.026, y - 0.0016],
                [0.026, y - 0.0016],
                [0.026, y + 0.0016],
                [-0.026, y + 0.0016],
              ],
              x0,
              x1,
              0.0004,
            ),
          ),
          TONE.base,
          0.1,
        ),
      );
    }
  }
  // Left bullet window on the right: a dark slit on the side where Magazine exposed receiver
  parts.push(
    paint(
      side(
        [
          [-0.004, -0.058],
          [0.0, -0.058],
          [0.0, -0.036],
          [-0.004, -0.036],
        ],
        MAG.half - 0.0002,
        MAG.half + 0.0004,
        0,
      ),
      TONE.dark,
    ),
  );
  // Threadboard: Tilt over the next paragraph, one more pull at the front end Hands.
  parts.push(
    paint(
      tilt(
        side(
          [
            [-d - 0.004, -lowerLen - 0.009],
            [d + 0.011, -lowerLen - 0.009],
            [d + 0.014, -lowerLen - 0.004],
            [d + 0.008, -lowerLen + 0.002],
            [-d - 0.004, -lowerLen + 0.002],
          ],
          -MAG.half - 0.0022,
          MAG.half + 0.0022,
          0.0014,
        ),
      ),
      TONE.dim,
    ),
  );
  // Shots: 2 lips rolled in
  for (const sx of [-1, 1]) {
    parts.push(
      paint(
        section(
          [
            [sx * MAG.half, 0.0],
            [sx * 0.0064, 0.0],
            [sx * 0.0064, 0.0036],
            [sx * 0.0078, 0.0058],
            [sx * MAG.half, 0.0058],
          ] as P2[],
          -0.026,
          0.022,
          0.0005,
        ),
        TONE.base,
      ),
    );
  }
};

/**
 * The bullet in Magazine ' s mouth: casing by size (baseline, shell tank, cone, shoulder, neck) and pointy warheads (lined ovaries).
 * Only when Magazine was on the gun and reload with the new Magazine.
 */
const cartridgeProfile = (): { brass: P2[]; copper: P2[] } => {
  const base = -0.019,
    rim = 0.0048,
    groove = 0.0039,
    body0 = 0.0048,
    body1 = 0.0045,
    shoulder = 0.012,
    neckR = 0.0032,
    neckEnd = 0.0172,
    tip = 0.0335,
    bulletR = 0.0029;
  const brass: P2[] = [
    [0, base],
    [rim, base],
    [rim, base + 0.0012],
    [groove, base + 0.0016],
    [groove, base + 0.0028],
    [body0, base + 0.0034],
    [body1, shoulder - 0.0035],
    [neckR, shoulder],
    [neckR, neckEnd],
  ];
  // Cutted: Radius R's arc received a tip from the bullet R at the neck
  const len = tip - neckEnd,
    R = (bulletR ** 2 + len ** 2) / (2 * bulletR),
    copper: P2[] = [];
  for (let k = 0; k <= 8; k += 1) {
    const t = (k / 8) * len,
      r = Math.max(0, Math.sqrt(Math.max(0, R * R - t * t)) - (R - bulletR));
    copper.push([r, neckEnd + t]);
  }
  return { brass, copper };
};
const round = (parts: BufferGeometry[]) => {
  const { brass, copper } = cartridgeProfile();
  parts.push(paint(lathe(brass, 0, 0.005, 14), TONE.brass));
  parts.push(paint(lathe(copper, 0, 0.005, 14), TONE.copper));
};

/** Geometry of the whole gun (new units every call).*/
export function buildRifleModel(): RifleGeometries {
  const ano: BufferGeometry[] = [],
    gun: BufferGeometry[] = [],
    poly: BufferGeometry[] = [],
    plain: BufferGeometry[] = [],
    boltParts: BufferGeometry[] = [],
    magParts: BufferGeometry[] = [],
    roundParts: BufferGeometry[] = [],
    handleParts: BufferGeometry[] = [];
  upperReceiver(ano, gun, plain);
  lowerReceiver(ano, gun, plain);
  grip(poly, plain);
  stock(poly, gun, plain);
  rail(ano);
  handguard(ano, poly, gun, plain);
  barrel(gun, plain);
  chargingHandle(handleParts);
  optic(ano, gun, plain);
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
