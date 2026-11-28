/**
 * Procedural first-person model for the P12 Sidearm tactical 9mm pistol.
 *
 * Uses `RifleGeometries` material channels:
 * - `bolt` holds the entire reciprocating machined steel slide (blows back on every shot and
 *   locks rearward on empty magazine);
 * - `handle` holds the left-side slide-stop lever;
 * - `mag` + `round` represent the removable angled grip magazine + top 9mm brass round.
 */
import { BoxGeometry, BufferGeometry, CylinderGeometry } from '../../three/binds';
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

const C = {
  slide: [0.92, 0.94, 0.98] as RGB,
  slideDark: [0.7, 0.72, 0.76] as RGB,
  barrel: [0.82, 0.84, 0.88] as RGB,
  poly: [0.95, 0.95, 0.96] as RGB,
  polyGrip: [0.78, 0.78, 0.8] as RGB,
  plain: [0.07, 0.07, 0.08] as RGB,
  mag: [0.66, 0.68, 0.72] as RGB,
  brass: [1.0, 0.88, 0.54] as RGB,
  tritium: [0.35, 2.2, 0.55] as RGB,
};

const box = (
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: RGB,
  rx = 0,
): BufferGeometry => {
  const g = new BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return paint(g, color, 0.06);
};

const cylZ = (
  rTop: number,
  rBot: number,
  len: number,
  x: number,
  y: number,
  z: number,
  color: RGB,
  segs = 12,
): BufferGeometry => {
  const g = new CylinderGeometry(rTop, rBot, len, segs);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, color, 0.05);
};

export function buildPistolModel(): RifleGeometries {
  const ano: BufferGeometry[] = [];
  const gun: BufferGeometry[] = [];
  const poly: BufferGeometry[] = [];
  const plain: BufferGeometry[] = [];

  // Polymer lower frame, dust cover + underbarrel accessory rail
  poly.push(box(0.026, 0.02, 0.215, 0, -0.011, -0.052, C.poly));
  // Accessory rail notches under dust cover
  for (let z = -0.145; z <= -0.095; z += 0.014) {
    poly.push(box(0.022, 0.005, 0.007, 0, -0.023, z, C.polyGrip));
  }
  // Angled hollow stippled pistol grip + open flared magwell rim (cavity lx ∈ [-0.0098, 0.0098], lz ∈ [-0.016, 0.016])
  const gripBox = (
    w: number,
    h: number,
    d: number,
    lx: number,
    ly: number,
    lz: number,
    color: RGB,
  ): BufferGeometry => {
    const g = new BoxGeometry(w, h, d);
    g.translate(lx, ly, lz);
    g.rotateX(PISTOL.magRake);
    g.translate(0, -0.068, 0.032);
    return paint(g, color, 0.06);
  };
  // 4 hollow grip walls (left, right, frontstrap, backstrap)
  poly.push(gripBox(0.0037, 0.104, 0.044, -0.01165, 0, 0, C.polyGrip));
  poly.push(gripBox(0.0037, 0.104, 0.044, 0.01165, 0, 0, C.polyGrip));
  poly.push(gripBox(0.027, 0.104, 0.006, 0, 0, -0.019, C.polyGrip));
  poly.push(gripBox(0.027, 0.104, 0.006, 0, 0, 0.019, C.polyGrip));
  // 4 hollow flared magwell rim lips at bottom of grip
  poly.push(gripBox(0.0052, 0.012, 0.048, -0.0124, -0.0517, 0, C.poly));
  poly.push(gripBox(0.0052, 0.012, 0.048, 0.0124, -0.0517, 0, C.poly));
  poly.push(gripBox(0.03, 0.012, 0.008, 0, -0.0517, -0.02, C.poly));
  poly.push(gripBox(0.03, 0.012, 0.008, 0, -0.0517, 0.02, C.poly));
  // Recessed dark interior chute ceiling & side liners
  plain.push(gripBox(0.0196, 0.002, 0.032, 0, 0.04, 0, C.plain));
  plain.push(gripBox(0.0004, 0.088, 0.032, -0.0096, -0.004, 0, C.plain));
  plain.push(gripBox(0.0004, 0.088, 0.032, 0.0096, -0.004, 0, C.plain));
  plain.push(gripBox(0.0196, 0.088, 0.0004, 0, -0.004, -0.0158, C.plain));
  plain.push(gripBox(0.0196, 0.088, 0.0004, 0, -0.004, 0.0158, C.plain));
  // Beavertail tang
  poly.push(box(0.022, 0.012, 0.028, 0, -0.008, 0.056, C.poly));
  // Trigger guard & trigger shoe
  poly.push(box(0.012, 0.005, 0.048, 0, -0.044, -0.028, C.poly));
  poly.push(box(0.012, 0.028, 0.006, 0, -0.031, -0.051, C.poly));
  gun.push(box(0.0045, 0.018, 0.006, 0, -0.03, -0.018, C.slideDark, 0.22));

  // Fixed fluted barrel + dark bore
  gun.push(cylZ(0.0072, 0.0074, 0.15, 0, 0.006, -0.095, C.barrel, 14));
  plain.push(cylZ(0.0048, 0.0048, 0.006, 0, 0.006, -0.17, C.plain, 10));
  // Guide rod beneath barrel (visible when slide locks back)
  ano.push(cylZ(0.004, 0.004, 0.115, 0, -0.008, -0.098, C.slideDark, 10));

  // Reciprocating machined steel slide (`bolt` moves along +Z on blowback / slide-lock)
  const slideParts: BufferGeometry[] = [
    box(0.027, 0.026, 0.214, 0, 0.01, -0.054, C.slide),
    box(0.022, 0.005, 0.21, 0, 0.024, -0.054, C.slideDark),
    // Rear & front cocking serrations
    ...[-0.135, -0.126, -0.117, 0.015, 0.024, 0.033].map((z) =>
      box(0.0282, 0.018, 0.004, 0, 0.01, z, C.slideDark),
    ),
    // Rear iron sight notches + 2 green tritium dots aligned at PISTOL.sightY (0.028)
    box(0.007, 0.007, 0.012, -0.008, 0.028, 0.042, C.slideDark),
    box(0.007, 0.007, 0.012, 0.008, 0.028, 0.042, C.slideDark),
    box(0.0024, 0.0024, 0.002, -0.008, 0.0285, 0.0485, C.tritium),
    box(0.0024, 0.0024, 0.002, 0.008, 0.0285, 0.0485, C.tritium),
    // Front iron blade + bright green tritium dot
    box(0.0036, 0.0075, 0.012, 0, 0.0285, -0.15, C.slideDark),
    box(0.0024, 0.0024, 0.002, 0, 0.029, -0.1435, C.tritium),
  ];
  const bolt = merge(slideParts);

  // Left-side slide-stop lever (`handle`)
  const handle = box(0.005, 0.007, 0.028, -0.0155, 0.002, -0.028, C.slideDark);

  // Removable angled steel magazine (local to PISTOL.magPos, aligned with PISTOL.magRake)
  const mag = merge([
    box(0.018, 0.112, 0.03, 0, -0.056, 0.014, C.mag, PISTOL.magRake),
    box(0.024, 0.012, 0.038, 0, -0.114, 0.029, C.poly, PISTOL.magRake),
  ]);
  const round = cylZ(0.0044, 0.0044, 0.022, 0, -0.002, 0.002, C.brass, 10);

  return {
    ano: merge(ano),
    gun: merge(gun),
    poly: merge(poly),
    plain: merge(plain),
    bolt,
    mag,
    round,
    handle,
  };
}
