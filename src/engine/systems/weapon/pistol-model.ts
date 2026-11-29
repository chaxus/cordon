/**
 * Procedural first-person model for the P12 Sidearm, a compact striker-fired 9mm pistol.
 *
 * Uses `RifleGeometries` material channels:
 * - `bolt` holds the entire reciprocating steel slide (blows back on every shot and locks
 *   rearward on an empty magazine): core, side skins with cut serrations, ejection port,
 *   optic cover plate, three-dot sights, extractor;
 * - `handle` holds the left-side slide-stop lever;
 * - `mag` + `round` represent the removable angled grip magazine + top 9mm round.
 * The barrel (its hood fills the ejection port) stays in `gun`, so a locked-back slide exposes
 * the chamber and the barrel ahead of the slide, as on the real mechanism.
 *
 * Coordinates: metres, barrel toward −Z, +Y up; the grip and magazine share one raked axis.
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
  ShapeGeometry,
  Vector2,
  Vector3,
} from '../../three/binds';
import { merge, paint, type RGB } from './model-kit';
import type { RifleGeometries } from './rifle-model';

export const PISTOL = {
  name: 'P12 Sidearm',
  muzzle: [0, 0.006, -0.172] as const,
  eject: [0.015, 0.01, -0.032] as const,
  sightY: 0.028,
  magPos: [0, -0.028, 0.022] as const,
  magLen: 0.118,
  magUpper: 0.046,
  magHalf: 0.01,
  magRake: -0.26,
  boltTravel: 0.044,
  grip: [0, -0.078, 0.038] as const,
  foregrip: [-0.018, -0.062, 0.015] as const,
  handlePos: [-0.017, 0.004, -0.03] as const,
} as const;

type P2 = readonly [number, number];

/** 顶点色：材质底色都很暗，这里只乘明暗；白点、氚光点要乘很大才亮得起来。 */
const T = {
  slide: [1.0, 1.02, 1.1],
  slideEdge: [1.6, 1.62, 1.72],
  slideDark: [0.5, 0.5, 0.54],
  plate: [1.35, 1.37, 1.45],
  screw: [3.2, 3.2, 3.3],
  white: [15, 15, 14.5],
  tritium: [3, 26, 7],
  barrel: [2.7, 2.62, 2.5],
  steel: [0.85, 0.85, 0.9],
  blade: [2.4, 2.4, 2.5],
  frame: [1.55, 1.5, 1.36],
  frameDeep: [1.2, 1.16, 1.06],
  pin: [2.4, 2.4, 2.5],
  dark: [0.03, 0.03, 0.035],
  magBody: [2.3, 2.35, 2.5],
  magPad: [0.62, 0.62, 0.64],
  magHole: [0.06, 0.06, 0.06],
  brass: [1, 1, 1],
  copper: [1.3, 0.62, 0.38],
} as const satisfies Record<string, RGB>;

// ---------------------------------------------------------------------------------------------
// Geometry tools (rifle-model.ts conventions: u = distance forward = −z)

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1),
  FWD = new Vector3(0, 0, -1);

/** Grip / magazine frame: U up the grip, F toward the front strap, X × F = U. */
const U = new Vector3(0, Math.cos(PISTOL.magRake), Math.sin(PISTOL.magRake)),
  F = new Vector3(0, Math.sin(PISTOL.magRake), -Math.cos(PISTOL.magRake)),
  /** Grip axis reference; catalog.test.ts casts its hollow-well rays from 0.059 m below it. */
  G0 = new Vector3(0, -0.068, 0.032),
  /** Magazine group origin (geometry is local to PISTOL.magPos, on the grip axis). */
  MAG0 = new Vector3(0, 0, 0);

const place = (geo: BufferGeometry, ex: Vector3, ey: Vector3, ez: Vector3, origin: Vector3) =>
  geo.applyMatrix4(new Matrix4().makeBasis(ex, ey, ez).setPosition(origin));

const toShape = (outline: readonly P2[], holes: readonly (readonly P2[])[] = []): Shape => {
  const shape = new Shape(outline.map(([a, b]) => new Vector2(a, b)));
  for (const hole of holes) {
    shape.holes.push(new Path(hole.map(([a, b]) => new Vector2(a, b))));
  }
  return shape;
};

/** 轮廓挤出 depth，带一圈小倒角，z ∈ [0, depth]。有孔时外轮廓外扩 bevel、孔内缩 bevel。 */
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
    bevelOffset: holes.length ? 0 : -b,
    bevelSegments: 1,
    curveSegments: 4,
  });
  return geo.translate(0, 0, b);
};

/** Side profile (u forward, y up) extruded along x from x0 to x1. */
const side = (
  outline: readonly P2[],
  x0: number,
  x1: number,
  bevel = 0.0006,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, x1 - x0, bevel, holes), FWD, Y, X, new Vector3(x0, 0, 0));

/** Cross-section (x, y) extruded along the bore from u0 to u1. */
const section = (outline: readonly P2[], u0: number, u1: number, bevel = 0.0006) =>
  place(extrude(outline, u1 - u0, bevel), X, Y, Z, new Vector3(0, 0, -u1));

/** Plan outline (x, u) extruded upward from y0 to y1. */
const planY = (outline: readonly P2[], y0: number, y1: number, bevel: number) =>
  place(extrude(outline, y1 - y0, bevel), X, FWD, Y, new Vector3(0, y0, 0));

/** Grip cross-section (x, f) extruded up the grip axis from a0 to a1 (measured from `base`). */
const gripSection = (
  outline: readonly P2[],
  a0: number,
  a1: number,
  bevel: number,
  holes: readonly (readonly P2[])[] = [],
  base = G0,
) => place(extrude(outline, a1 - a0, bevel, holes), X, F, U, base.clone().addScaledVector(U, a0));

/** Grip side profile (f, a) extruded along x from x0 to x1. */
const gripSide = (outline: readonly P2[], x0: number, x1: number, bevel: number, base = G0) =>
  place(extrude(outline, x1 - x0, bevel), F, U, X, base.clone().addScaledVector(X, x0));

const gripPoint = (f: number, a: number, base = G0) =>
  base.clone().addScaledVector(F, f).addScaledVector(U, a);

/** Lathe profile [radius, distance along ey] around an axis through `origin`. */
const lathe = (profile: readonly P2[], ex: Vector3, ey: Vector3, origin: Vector3, segs: number) =>
  place(
    new LatheGeometry(
      profile.map(([r, u]) => new Vector2(r, u)),
      segs,
    ),
    ex,
    ey,
    new Vector3().crossVectors(ex, ey),
    origin,
  );

/** Flat polygon (single-sided) facing ex × ey. */
const flat = (pts: readonly P2[], ex: Vector3, ey: Vector3, origin: Vector3) =>
  place(new ShapeGeometry(toShape(pts), 1), ex, ey, new Vector3().crossVectors(ex, ey), origin);

const ring = (r: number, segs: number): P2[] =>
  Array.from({ length: segs }, (_, k) => {
    const a = (k / segs) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r] as P2;
  });

const disc = (r: number, segs: number, ex: Vector3, ey: Vector3, origin: Vector3) =>
  flat(ring(r, segs), ex, ey, origin);

/** Rounded rectangle (a across, b along) with radius r1 at the b1 end and r0 at the b0 end. */
const roundRect = (ha: number, b0: number, b1: number, r1: number, r0: number, segs = 3) => {
  const pts: P2[] = [];
  const corner = (ca: number, cb: number, r: number, start: number) => {
    for (let k = 0; k <= segs; k += 1) {
      const t = start + (k / segs) * (Math.PI / 2);
      pts.push([ca + Math.cos(t) * r, cb + Math.sin(t) * r]);
    }
  };
  corner(ha - r1, b1 - r1, r1, 0);
  corner(-ha + r1, b1 - r1, r1, Math.PI / 2);
  corner(-ha + r0, b0 + r0, r0, Math.PI);
  corner(ha - r0, b0 + r0, r0, Math.PI * 1.5);
  return pts;
};

const rect = (a0: number, b0: number, a1: number, b1: number): P2[] => [
  [a0, b0],
  [a1, b0],
  [a1, b1],
  [a0, b1],
];

/** z–y authoring → u–y side profile. */
const zy = (pts: readonly P2[]): P2[] => pts.map(([z, y]) => [-z, y]);

/** Serration slot (parallelogram) in a u–y side profile, leaning forward at the top. */
const groove = (u: number, y0: number, y1: number, w: number, lean: number): P2[] => [
  [u - w / 2 - lean / 2, y0],
  [u + w / 2 - lean / 2, y0],
  [u + w / 2 + lean / 2, y1],
  [u - w / 2 + lean / 2, y1],
];

const pinX = (r: number, x0: number, x1: number, y: number, z: number, segs = 8) =>
  new CylinderGeometry(r, r, x1 - x0, segs).rotateZ(Math.PI / 2).translate((x0 + x1) / 2, y, z);

/**
 * Relief stippling: staggered rows of low diamond pyramids (4 faces, no base) on the face
 * spanned by ea, eb with outward normal en, centred on `centre`.
 */
const stipple = (
  centre: Vector3,
  ea: Vector3,
  eb: Vector3,
  en: Vector3,
  cols: number,
  rows: number,
  pitch: number,
  half: number,
  height: number,
): BufferGeometry => {
  const out: number[] = [];
  const n = new Vector3(),
    e2 = new Vector3();
  const push = (p: Vector3) => out.push(p.x, p.y, p.z);
  for (let r = 0; r < rows; r += 1) {
    const odd = r % 2 === 1;
    for (let c = 0; c < (odd ? cols - 1 : cols); c += 1) {
      const c0 = centre
        .clone()
        .addScaledVector(ea, (c + (odd ? 0.5 : 0) - (cols - 1) / 2) * pitch)
        .addScaledVector(eb, (r - (rows - 1) / 2) * pitch * 0.87);
      const apex = c0.clone().addScaledVector(en, height);
      const base = [
        c0.clone().addScaledVector(ea, half),
        c0.clone().addScaledVector(eb, half),
        c0.clone().addScaledVector(ea, -half),
        c0.clone().addScaledVector(eb, -half),
      ];
      for (let k = 0; k < 4; k += 1) {
        const a = base[k]!,
          b = base[(k + 1) % 4]!;
        n.subVectors(b, a).cross(e2.subVectors(apex, a));
        const [p, q] = n.dot(en) >= 0 ? [a, b] : [b, a];
        push(p);
        push(q);
        push(apex);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(out), 3));
  geo.computeVertexNormals();
  return geo;
};

// ---------------------------------------------------------------------------------------------
// Dimensions

/** Slide: half width, inner core half width, bottom, top, chamfer start on the side, top flat half width. */
const SL = { hw: 0.0125, core: 0.011, y0: -0.0065, y1: 0.0245, cy: 0.0185, top: 0.0094 };
/** Slide stations along the bore (u = −z): rear face, port rear / front, front face, nose. */
const SU = { rear: -0.053, portR: 0.0145, portF: 0.0515, front: 0.162, nose: 0.1665 };
/** Grip tube stations along U from G0: magwell flare bottom, tube bottom, tube top (meets frame). */
const GA = { flare: -0.06, bottom: -0.0505, top: 0.036 };
/** Frame half width. */
const FW = 0.0118;

// ---------------------------------------------------------------------------------------------
// Slide (`bolt`)

const slideCore = (): BufferGeometry[] => {
  const { core, y0, y1, cy, hw, top } = SL;
  const full: P2[] = [
    [-core, y0],
    [core, y0],
    [core, cy - 0.0013],
    [hw, cy],
    [top, y1],
    [-top, y1],
    [-hw, cy],
    [-core, cy - 0.0013],
  ];
  // Ejection-port band: left wall + floor only; the barrel hood fills the opening.
  const port: P2[] = [
    [-core, y0],
    [core, y0],
    [core, 0.0045],
    [-0.006, 0.0045],
    [-0.006, y1],
    [-top, y1],
    [-hw, cy],
    [-core, cy - 0.0013],
  ];
  const nose: P2[] = [
    [-0.0113, -0.0058],
    [0.0113, -0.0058],
    [0.0113, 0.0168],
    [0.0086, 0.0233],
    [-0.0086, 0.0233],
    [-0.0113, 0.0168],
  ];
  return [
    paint(section(full, SU.rear, SU.portR, 0.0006), T.slide),
    // Unbevelled and overlapping its neighbours, so the left wall reads as one piece.
    paint(section(port, SU.portR - 0.001, SU.portF + 0.001, 0), T.slide),
    paint(section(full, SU.portF, SU.front, 0.0006), T.slide),
    paint(section(nose, SU.front - 0.001, SU.nose, 0.0012), T.slide),
  ];
};

/** Side skin over the core: the serrations are slots through it, so they are real grooves. */
const slideSkin = (sx: 1 | -1): BufferGeometry => {
  const { y0, cy, hw, core } = SL;
  const yTop = cy - 0.0004;
  const outline: P2[] =
    sx > 0
      ? [
          [SU.rear, y0],
          [SU.front, y0],
          [SU.front, yTop],
          [SU.portF, yTop],
          [SU.portF, 0.0045],
          [SU.portR, 0.0045],
          [SU.portR, yTop],
          [SU.rear, yTop],
        ]
      : rect(SU.rear, y0, SU.front, yTop);
  const holes: P2[][] = [];
  for (let k = 0; k < 8; k += 1) {
    holes.push(groove(-0.0485 + k * 0.0029, -0.0028, 0.0158, 0.0016, 0.0026));
  }
  for (let k = 0; k < 6; k += 1) {
    holes.push(groove(0.1285 + k * 0.0029, -0.0028, 0.0158, 0.0016, 0.0026));
  }
  const b = 0; // sharp machined slot edges, a third of the wall triangles
  return paint(
    sx > 0 ? side(outline, core, hw, b, holes) : side(outline, -hw, -core, b, holes),
    T.slide,
  );
};

const sights = (): BufferGeometry[] => {
  const out: BufferGeometry[] = [];
  // Rear sight: square notch, two dots on the face toward the eye.
  const rear: P2[] = [
    [-0.0074, 0.0238],
    [0.0074, 0.0238],
    [0.0074, 0.031],
    [0.0064, 0.0318],
    [0.0017, 0.0318],
    [0.0017, 0.0268],
    [-0.0017, 0.0268],
    [-0.0017, 0.0318],
    [-0.0064, 0.0318],
    [-0.0074, 0.031],
  ];
  out.push(paint(section(rear, -0.0505, -0.0395, 0.0005), T.slideDark));
  const front: P2[] = [
    [-0.0019, 0.0238],
    [0.0019, 0.0238],
    [0.0019, 0.0304],
    [0.0012, 0.0313],
    [-0.0012, 0.0313],
    [-0.0019, 0.0304],
  ];
  out.push(paint(section(front, 0.1445, 0.1555, 0.0005), T.slideDark));
  const dot = (x: number, z: number) => {
    out.push(paint(disc(0.00125, 10, X, Y, new Vector3(x, PISTOL.sightY, z)), T.white, 0));
    out.push(
      paint(disc(0.00065, 8, X, Y, new Vector3(x, PISTOL.sightY, z + 0.00008)), T.tritium, 0),
    );
  };
  dot(-0.0043, 0.0506);
  dot(0.0043, 0.0506);
  dot(0, -0.1444);
  return out;
};

const slideDetails = (): BufferGeometry[] => {
  const out: BufferGeometry[] = [];
  // Optic-cut cover plate over a dark seam, two screws.
  out.push(
    paint(
      planY(
        roundRect(0.0082, -0.036, -0.004, 0.0018, 0.0018, 2),
        SL.y1 - 0.0004,
        SL.y1 + 0.0002,
        0,
      ),
      T.slideDark,
    ),
  );
  out.push(
    paint(
      planY(roundRect(0.0075, -0.0353, -0.0047, 0.0014, 0.0014, 2), SL.y1, SL.y1 + 0.0013, 0.0004),
      T.plate,
    ),
  );
  for (const u of [-0.032, -0.008]) {
    out.push(
      paint(
        new CylinderGeometry(0.0011, 0.0011, 0.0006, 6).translate(0, SL.y1 + 0.0014, -u),
        T.screw,
      ),
    );
  }
  // Extractor: raised claw plate behind the port on the right, with its pin.
  const ext = zy([
    [-0.0142, 0.0108],
    [0.006, 0.0112],
    [0.0085, 0.0138],
    [0.006, 0.0163],
    [-0.0142, 0.0163],
  ]);
  out.push(paint(side(ext, SL.hw - 0.0002, SL.hw + 0.0008, 0.0003), T.slideEdge));
  out.push(paint(pinX(0.0008, SL.hw, SL.hw + 0.0011, 0.0136, 0.0035, 6), T.screw));
  // Rear cover plate on the slide's back face.
  const back: P2[] = [
    [-0.0078, -0.0045],
    [0.0078, -0.0045],
    [0.0078, 0.0175],
    [0.0062, 0.0195],
    [-0.0062, 0.0195],
    [-0.0078, 0.0175],
  ];
  out.push(paint(section(back, SU.rear - 0.0009, SU.rear + 0.0004, 0.0003), T.steel));
  // Guide-rod hole in the front face.
  out.push(
    paint(disc(0.0032, 10, Y, X, new Vector3(0, -0.0025, -SU.nose - 0.00005)), T.slideDark, 0),
  );
  return out;
};

// ---------------------------------------------------------------------------------------------
// Barrel, guide rod, trigger

const barrel = (gun: BufferGeometry[], plain: BufferGeometry[], ano: BufferGeometry[]) => {
  const y = PISTOL.muzzle[1];
  gun.push(
    paint(
      lathe(
        [
          [0.0062, 0.046],
          [0.0068, 0.05],
          [0.0068, 0.058],
          [0.0064, 0.062],
          [0.0064, 0.1665],
          [0.006, 0.1702],
          [0.0042, 0.1702],
          [0.0039, 0.1685],
        ],
        X,
        FWD,
        new Vector3(0, y, 0),
        14,
      ),
      T.barrel,
      0.04,
    ),
  );
  plain.push(paint(disc(0.0041, 10, Y, X, new Vector3(0, y, -0.1684)), T.dark, 0));
  // Barrel hood filling the ejection port, top 1.3 mm under the slide top.
  const hood: P2[] = [
    [-0.0078, 0.0046],
    [0.0086, 0.0046],
    [0.0086, 0.0222],
    [0.0076, 0.0232],
    [-0.0068, 0.0232],
    [-0.0078, 0.0222],
  ];
  gun.push(paint(section(hood, 0.015, 0.0512, 0.0006), T.barrel, 0.04));
  // Chamber mouth (seen with the slide locked back) and loaded-chamber notch.
  plain.push(paint(disc(0.0049, 10, X, Y, new Vector3(0, y, -0.0149)), T.dark, 0));
  plain.push(
    paint(planY(roundRect(0.0011, 0.0156, 0.0196, 0.0008, 0.0008, 1), 0.0228, 0.0233, 0), T.dark),
  );
  // Guide rod: hidden in the slide, protrudes once the slide locks back.
  ano.push(
    paint(
      new CylinderGeometry(0.0031, 0.0031, 0.1, 10)
        .rotateX(Math.PI / 2)
        .translate(0, -0.0025, -0.1127),
      T.pin,
    ),
  );
};

const trigger = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  // Flat-faced shoe with a curved toe, recessed above the guard's floor.
  const shoe = zy([
    [-0.0205, -0.0172],
    [-0.0258, -0.0172],
    [-0.0264, -0.0245],
    [-0.0268, -0.0305],
    [-0.0262, -0.0352],
    [-0.0246, -0.0376],
    [-0.0228, -0.0374],
    [-0.0222, -0.0342],
    [-0.0208, -0.0272],
    [-0.0198, -0.0215],
  ]);
  gun.push(paint(side(shoe, -0.0031, 0.0031, 0.0007), T.steel));
  // Safety blade standing proud of the face out of a dark slot.
  const blade = zy([
    [-0.0258, -0.0252],
    [-0.0276, -0.0262],
    [-0.0281, -0.0318],
    [-0.0272, -0.0346],
    [-0.0257, -0.034],
  ]);
  gun.push(paint(side(blade, -0.0009, 0.0009, 0.0002), T.blade));
  plain.push(paint(side(zy(rect(-0.0271, -0.0352, -0.0256, -0.0248)), -0.0014, 0.0014, 0), T.dark));
};

// ---------------------------------------------------------------------------------------------
// Frame (`poly`) and its controls

const frame = (
  poly: BufferGeometry[],
  gun: BufferGeometry[],
  plain: BufferGeometry[],
  ano: BufferGeometry[],
) => {
  // Lower edge over the grip sits just under the grip tube's top, so the tube seats into it.
  const backLow = gripPoint(-0.0245, GA.top - 0.0008),
    frontLow = gripPoint(0.0235, GA.top - 0.0008);
  const profile = zy([
    [-0.1492, -0.0065],
    [0.052, -0.0065],
    [0.0605, -0.0071],
    [0.0682, -0.0097],
    [0.0724, -0.0137],
    [0.0721, -0.0171],
    [0.0684, -0.0191],
    [0.0575, -0.0196],
    [0.0482, -0.0212],
    [backLow.z, backLow.y],
    [frontLow.z, frontLow.y],
    [-0.0016, -0.031],
    [-0.0042, -0.0222],
    [-0.0072, -0.0194],
    [-0.0525, -0.0194],
    [-0.0555, -0.0176],
    [-0.1455, -0.0176],
    [-0.1498, -0.0152],
    [-0.1502, -0.0088],
  ]);
  poly.push(paint(side(profile, -FW, FW, 0.0012), T.frame));

  // Trigger guard: narrow U, squared front, high undercut rear blending into the front strap.
  const guard = zy([
    [-0.054, -0.0162],
    [-0.0582, -0.0165],
    [-0.0586, -0.0452],
    [-0.0566, -0.0486],
    [-0.012, -0.0486],
    [-0.005, -0.0479],
    [0.0035, -0.0462],
    [0.003, -0.036],
    [0.0, -0.028],
    [-0.0046, -0.0215],
    [-0.0049, -0.031],
    [-0.0063, -0.0378],
    [-0.0093, -0.0418],
    [-0.0137, -0.0432],
    [-0.0506, -0.0432],
    [-0.0526, -0.0412],
    [-0.0526, -0.0186],
  ]);
  poly.push(paint(side(guard, -0.0058, 0.0058, 0.0013), T.frame));

  // Accessory rail under the dust cover: neck + slotted head.
  poly.push(
    paint(side(zy(rect(-0.1435, -0.0198, -0.066, -0.017)), -0.0082, 0.0082, 0.0004), T.frameDeep),
  );
  const head: P2[] = [
    [-0.1435, -0.0196],
    [-0.066, -0.0196],
    [-0.0665, -0.0236],
    [-0.0745, -0.0236],
  ];
  for (const zc of [-0.0815, -0.0965, -0.1115, -0.1265]) {
    head.push(
      [zc + 0.0019, -0.0236],
      [zc + 0.0019, -0.0208],
      [zc - 0.0019, -0.0208],
      [zc - 0.0019, -0.0236],
    );
  }
  head.push([-0.1428, -0.0236]);
  poly.push(paint(side(zy(head), -0.0099, 0.0099, 0.0005), T.frame));

  // Frame pins (trigger, locking block, striker housing) through both sides.
  for (const [y, z] of [
    [-0.0125, -0.0145],
    [-0.0102, -0.0405],
    [-0.0132, 0.0395],
  ] as const) {
    ano.push(paint(pinX(0.00125, -FW - 0.0003, FW + 0.0003, y, z, 8), T.pin));
  }

  // Takedown lever (left, ahead of the slide stop) and its slot through the frame.
  const takedown = zy([
    [-0.0695, -0.0148],
    [-0.0605, -0.0148],
    [-0.0592, -0.0127],
    [-0.0605, -0.0106],
    [-0.0695, -0.0106],
  ]);
  gun.push(paint(side(takedown, -FW - 0.0011, -FW + 0.0003, 0.0004), T.steel));
  plain.push(
    paint(side(zy(rect(-0.0715, -0.0093, -0.0575, -0.0088)), -FW - 0.0002, FW + 0.0002, 0), T.dark),
  );

  // Mag release: ribbed oval button at the guard / grip junction (left side).
  const button = roundRect(0.0042, -0.0335, -0.0255, 0.002, 0.002, 2).map(
    ([z, y]) => [z + 0.0038, y] as P2,
  );
  gun.push(paint(side(zy(button), -FW - 0.0016, -FW + 0.0004, 0.0004), T.steel));
  for (const z of [0.0018, 0.0038, 0.0058]) {
    gun.push(
      paint(
        side(
          zy(rect(z - 0.0004, -0.0322, z + 0.0004, -0.0268)),
          -FW - 0.0021,
          -FW - 0.0012,
          0.0002,
        ),
        T.blade,
      ),
    );
  }
};

/** Hollow raked grip: flared magwell, stippled side panels, stippled front strap, backstrap. */
const grip = (poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const b = 0.001;
  // With a hole the outline grows by b and the hole shrinks by b: final 27 × 46 mm outside, 19 × 33 mm well.
  const outline = roundRect(0.0125, -0.0225, 0.0215, 0.004, 0.007, 3);
  poly.push(
    paint(
      gripSection(outline, GA.bottom, GA.top, b, [rect(-0.0106, -0.0175, 0.0106, 0.0175)]),
      T.frame,
    ),
  );
  // Flared magwell lip: wider outside, a funnel step inside.
  const flare = roundRect(0.0141, -0.0252, 0.0237, 0.0045, 0.0075, 3);
  poly.push(
    paint(
      gripSection(flare, GA.flare, GA.bottom + 0.0015, b, [rect(-0.0128, -0.0205, 0.0128, 0.0205)]),
      T.frameDeep,
    ),
  );
  // Dark well roof, facing down the well, just under the frame's lower face.
  plain.push(
    paint(
      flat(rect(-0.017, -0.0098, 0.017, 0.0098), F, X, gripPoint(0, GA.top - 0.0012)),
      T.dark,
      0,
    ),
  );

  // Raised stippling panels on both grip sides.
  const panel: P2[] = [
    [-0.0155, -0.046],
    [0.0155, -0.046],
    [0.0155, 0.022],
    [0.011, 0.027],
    [-0.0155, 0.027],
  ];
  const gx = 0.0135;
  for (const sx of [-1, 1] as const) {
    poly.push(
      paint(
        sx > 0
          ? gripSide(panel, gx - 0.0002, gx + 0.0006, 0.0003)
          : gripSide(panel, -gx - 0.0006, -gx + 0.0002, 0.0003),
        T.frameDeep,
      ),
    );
    const face = gripPoint(0, -0.0095).addScaledVector(X, sx * (gx + 0.0006));
    poly.push(
      paint(
        stipple(face, F, U, X.clone().multiplyScalar(sx), 6, 13, 0.0049, 0.0018, 0.0006),
        T.frameDeep,
      ),
    );
  }
  // Front strap: straight (no finger grooves), stippled down its flat.
  poly.push(
    paint(stipple(gripPoint(0.0225, -0.0105), X, U, F, 3, 13, 0.0047, 0.0016, 0.0006), T.frameDeep),
  );
  // Backstrap insert.
  poly.push(
    paint(
      gripSection(roundRect(0.0078, -0.0247, -0.0215, 0.0008, 0.0012, 1), -0.047, 0.031, 0.0005),
      T.frameDeep,
    ),
  );
};

/** Slide-stop lever (`handle`): pivot boss forward, ribbed thumb pad aft, astride the slide's lower edge. */
const slideStop = (): BufferGeometry => {
  const plate: P2[] = [];
  for (let k = 0; k <= 6; k += 1) {
    const t = Math.PI / 2 + (k / 6) * Math.PI;
    plate.push([0.0505 - Math.cos(t) * 0.0028, -0.0101 + Math.sin(t) * 0.0028]);
  }
  plate.push(
    [0.036, -0.0118],
    [0.0255, -0.0112],
    [0.0168, -0.0108],
    [0.0158, -0.0072],
    [0.0168, -0.0036],
    [0.0295, -0.004],
    [0.044, -0.0068],
  );
  const parts = [
    paint(side(plate, -FW - 0.0012, -FW + 0.0002, 0.0004), T.steel),
    paint(
      side(rect(0.0172, -0.0102, 0.0262, -0.0042), -FW - 0.0019, -FW - 0.0009, 0.0003),
      T.steel,
    ),
    paint(pinX(0.0016, -FW - 0.0016, -FW + 0.0002, -0.0101, -0.0505, 6), T.blade),
  ];
  for (const u of [0.0188, 0.0208, 0.0228]) {
    parts.push(
      paint(
        side(rect(u - 0.0004, -0.0099, u + 0.0004, -0.0045), -FW - 0.0023, -FW - 0.0017, 0),
        T.blade,
      ),
    );
  }
  return merge(parts);
};

// ---------------------------------------------------------------------------------------------
// Magazine (`mag` + `round`)

const magazine = (): BufferGeometry => {
  const parts: BufferGeometry[] = [];
  // Steel body with a rounded front for the cartridge noses.
  parts.push(
    paint(
      gripSection(
        roundRect(0.009, -0.015, 0.015, 0.0035, 0.0015, 2),
        -0.1035,
        -0.004,
        0.0006,
        [],
        MAG0,
      ),
      T.magBody,
    ),
  );
  // Feed lips.
  for (const sx of [-1, 1]) {
    const lip = rect(
      Math.min(sx * 0.009, sx * 0.0058),
      -0.012,
      Math.max(sx * 0.009, sx * 0.0058),
      0.006,
    );
    parts.push(paint(gripSection(lip, -0.0045, -0.0018, 0.0003, [], MAG0), T.magBody));
  }
  // Witness holes down both sides.
  for (const sx of [-1, 1] as const) {
    for (let k = 0; k < 6; k += 1) {
      const p = gripPoint(-0.0095, -0.03 - k * 0.0115, MAG0).addScaledVector(X, sx * 0.00905);
      parts.push(paint(sx < 0 ? disc(0.0012, 8, U, F, p) : disc(0.0012, 8, F, U, p), T.magHole, 0));
    }
  }
  // Polymer base pad with a forward finger lip, seated just under the flared magwell.
  const pad: P2[] = [
    [-0.0185, -0.118],
    [0.0195, -0.118],
    [0.0222, -0.1176],
    [0.0242, -0.115],
    [0.0242, -0.1118],
    [0.0198, -0.1108],
    [0.0182, -0.1022],
    [-0.017, -0.1022],
    [-0.0186, -0.1045],
  ];
  parts.push(paint(gripSide(pad, -0.0118, 0.0118, 0.0012, MAG0), T.magPad));
  return merge(parts);
};

const topRound = (): BufferGeometry => {
  const origin = gripPoint(-0.0138, -0.0015, MAG0);
  const brass = lathe(
    [
      [0, 0],
      [0.0047, 0],
      [0.0047, 0.0008],
      [0.0042, 0.0013],
      [0.0049, 0.0017],
      [0.0049, 0.019],
      [0, 0.019],
    ],
    X,
    F,
    origin,
    8,
  );
  const bullet = lathe(
    [
      [0.0045, 0.0188],
      [0.0045, 0.0222],
      [0.0034, 0.0268],
      [0.0014, 0.0292],
      [0, 0.0295],
    ],
    X,
    F,
    origin,
    8,
  );
  return merge([paint(brass, T.brass, 0.04), paint(bullet, T.copper, 0.04)]);
};

// ---------------------------------------------------------------------------------------------

export function buildPistolModel(): RifleGeometries {
  const ano: BufferGeometry[] = [];
  const gun: BufferGeometry[] = [];
  const poly: BufferGeometry[] = [];
  const plain: BufferGeometry[] = [];

  frame(poly, gun, plain, ano);
  grip(poly, plain);
  barrel(gun, plain, ano);
  trigger(gun, plain);

  return {
    ano: merge(ano),
    gun: merge(gun),
    poly: merge(poly),
    plain: merge(plain),
    bolt: merge([...slideCore(), slideSkin(1), slideSkin(-1), ...sights(), ...slideDetails()]),
    mag: magazine(),
    round: topRound(),
    handle: slideStop(),
  };
}
