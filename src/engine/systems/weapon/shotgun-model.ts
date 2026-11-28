/**
 * Procedural first-person model for the M87 Breacher tactical pump-action shotgun.
 *
 * Uses `RifleGeometries` material channels:
 * - `handle` holds the sliding ribbed pump forend (travels along +Z on every pump cycle);
 * - `bolt` holds the steel breech bolt visible inside the right ejection port;
 * - `mag` + `round` represent a single 12-gauge shell fed into the bottom loading port during tube reload.
 */
import { BoxGeometry, BufferGeometry, CylinderGeometry } from '../../three/binds';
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

const C = {
  steel: [0.92, 0.94, 0.98] as RGB,
  steelDark: [0.68, 0.7, 0.74] as RGB,
  barrel: [0.85, 0.87, 0.9] as RGB,
  poly: [0.95, 0.95, 0.96] as RGB,
  polyRib: [0.76, 0.76, 0.78] as RGB,
  plain: [0.07, 0.07, 0.08] as RGB,
  shellRed: [0.78, 0.14, 0.12] as RGB,
  brass: [1.0, 0.86, 0.5] as RGB,
  fiberRed: [2.4, 0.35, 0.25] as RGB,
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
  return paint(g, color, 0.07);
};

const cylZ = (
  rTop: number,
  rBot: number,
  len: number,
  x: number,
  y: number,
  z: number,
  color: RGB,
  segs = 14,
): BufferGeometry => {
  const g = new CylinderGeometry(rTop, rBot, len, segs);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, color, 0.06);
};

export function buildShotgunModel(): RifleGeometries {
  const ano: BufferGeometry[] = [];
  const gun: BufferGeometry[] = [];
  const poly: BufferGeometry[] = [];
  const plain: BufferGeometry[] = [];

  // Heavy slab-sided steel receiver split around the open bottom shell-loading port (x ∈ [-0.0115, 0.0115], z ∈ [-0.088, -0.022], y ∈ [-0.024, -0.004])
  ano.push(box(0.036, 0.032, 0.23, 0, 0.012, -0.025, C.steel));
  ano.push(box(0.036, 0.02, 0.052, 0, -0.014, -0.114, C.steel));
  ano.push(box(0.036, 0.02, 0.112, 0, -0.014, 0.034, C.steel));
  ano.push(box(0.0065, 0.02, 0.066, -0.01475, -0.014, -0.055, C.steel));
  ano.push(box(0.0065, 0.02, 0.066, 0.01475, -0.014, -0.055, C.steel));
  ano.push(box(0.028, 0.008, 0.19, 0, 0.03, -0.025, C.steelDark));

  // Ghost-ring rear sight & protective ears aligned on SHOTGUN.sightY (0.048)
  gun.push(box(0.004, 0.02, 0.014, -0.011, 0.044, 0.045, C.steelDark));
  gun.push(box(0.004, 0.02, 0.014, 0.011, 0.044, 0.045, C.steelDark));
  gun.push(box(0.024, 0.0035, 0.014, 0, 0.054, 0.045, C.steelDark));
  gun.push(box(0.024, 0.0035, 0.014, 0, 0.036, 0.045, C.steelDark));

  // Heavy upper 12-gauge barrel + underbarrel tubular magazine + barrel clamp
  gun.push(cylZ(0.0125, 0.0135, 0.43, 0, 0.008, -0.355, C.barrel, 16));
  // Toothed breacher muzzle brake
  gun.push(cylZ(0.015, 0.014, 0.034, 0, 0.008, -0.562, C.steelDark, 12));
  plain.push(cylZ(0.0095, 0.0095, 0.008, 0, 0.008, -0.577, C.plain, 12));
  // Tubular magazine beneath barrel
  gun.push(cylZ(0.0115, 0.0115, 0.39, 0, -0.018, -0.335, C.steelDark, 14));
  // Magazine tube end-cap + barrel clamp
  gun.push(cylZ(0.013, 0.013, 0.018, 0, -0.018, -0.532, C.steel, 12));
  gun.push(box(0.026, 0.042, 0.018, 0, -0.005, -0.495, C.steel));

  // Front ramp sight with bright red fiber-optic bead aligned on SHOTGUN.sightY (0.048)
  gun.push(box(0.007, 0.026, 0.024, 0, 0.028, -0.538, C.steelDark));
  poly.push(box(0.004, 0.0045, 0.016, 0, 0.044, -0.538, C.fiberRed));

  // Side saddle with 4 spare red 12-gauge shells on left receiver wall
  poly.push(box(0.008, 0.032, 0.115, -0.021, 0.0, -0.03, C.poly));
  for (let i = 0; i < 4; i += 1) {
    const z = -0.072 + i * 0.028;
    const shell = new CylinderGeometry(0.0075, 0.0075, 0.046, 10);
    shell.translate(-0.026, 0.002, z);
    poly.push(paint(shell, C.shellRed, 0.05));
    const head = new CylinderGeometry(0.0078, 0.0078, 0.01, 10);
    head.translate(-0.026, -0.018, z);
    gun.push(paint(head, C.brass, 0.04));
  }

  // Polymer pistol grip + compact tactical stock (maxZ <= +0.165 m)
  poly.push(box(0.028, 0.098, 0.04, 0, -0.078, 0.07, C.poly, 0.34));
  poly.push(box(0.014, 0.005, 0.055, 0, -0.046, 0.012, C.poly));
  gun.push(box(0.0045, 0.02, 0.007, 0, -0.035, 0.02, C.steelDark, 0.25));
  poly.push(box(0.03, 0.044, 0.075, 0, -0.008, 0.128, C.poly));
  plain.push(box(0.032, 0.054, 0.012, 0, -0.01, 0.163, C.plain));

  // Ejection port (right) & recessed hollow loading port (bottom) dark interiors + recessed shell carrier
  plain.push(box(0.007, 0.018, 0.068, 0.0165, 0.007, -0.035, C.plain));
  plain.push(box(0.023, 0.002, 0.066, 0, -0.005, -0.055, C.plain));
  plain.push(box(0.0004, 0.019, 0.066, -0.0113, -0.0145, -0.055, C.plain));
  plain.push(box(0.0004, 0.019, 0.066, 0.0113, -0.0145, -0.055, C.plain));
  plain.push(box(0.023, 0.019, 0.0004, 0, -0.0145, -0.0878, C.plain));
  plain.push(box(0.023, 0.019, 0.0004, 0, -0.0145, -0.0222, C.plain));
  // Recessed spring-loaded metallic shell lifter tongue visible deep inside the loading port
  gun.push(box(0.015, 0.0022, 0.044, 0, -0.0095, -0.048, C.steelDark, -0.1));

  // Breech bolt visible inside right ejection port
  const bolt = box(0.009, 0.015, 0.062, 0.014, 0.007, -0.035, C.steel);

  // Sliding ribbed pump forend (`handle` moves along +Z during pump action!)
  const pumpParts: BufferGeometry[] = [
    cylZ(0.022, 0.022, 0.175, 0, -0.018, -0.305, C.poly, 14),
    box(0.044, 0.022, 0.165, 0, -0.025, -0.305, C.poly),
  ];
  for (let z = -0.375; z <= -0.235; z += 0.018) {
    pumpParts.push(cylZ(0.0235, 0.0235, 0.008, 0, -0.018, z, C.polyRib, 14));
  }
  const handle = merge(pumpParts);

  // Single 12-gauge shell (local to SHOTGUN.magPos) animated during shell-by-shell tube reload
  const mag = cylZ(0.0082, 0.0082, 0.048, 0, 0, -0.008, C.shellRed, 12);
  const round = cylZ(0.0086, 0.0086, 0.013, 0, 0, 0.02, C.brass, 12);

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
