/**
 * Procedural first-person model for the VX-9 Kestrel compact PDW / SMG.
 *
 * Uses the same material-channel contract (`RifleGeometries`) and coordinate conventions as
 * `rifle-model.ts` (meters, barrel toward -Z, +Y up, maxZ < 0.17 m for VIEW_NEAR clearance).
 */
import { BoxGeometry, BufferGeometry, CylinderGeometry } from '../../three/binds';
import { merge, paint, type RGB } from './model-kit';
import type { RifleGeometries } from './rifle-model';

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

const C = {
  ano: [1.0, 1.0, 1.04] as RGB,
  anoDark: [0.78, 0.8, 0.84] as RGB,
  gun: [1.0, 0.98, 0.96] as RGB,
  gunDark: [0.72, 0.72, 0.76] as RGB,
  poly: [1.0, 1.0, 1.0] as RGB,
  polyAccent: [0.75, 0.78, 0.82] as RGB,
  plain: [0.08, 0.08, 0.09] as RGB,
  mag: [0.62, 0.64, 0.68] as RGB,
  brass: [1.0, 0.88, 0.56] as RGB,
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
  ry = 0,
  rz = 0,
): BufferGeometry => {
  const g = new BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return paint(g, color, 0.08);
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
  return paint(g, color, 0.07);
};

export function buildSmgModel(): RifleGeometries {
  const ano: BufferGeometry[] = [];
  const gun: BufferGeometry[] = [];
  const poly: BufferGeometry[] = [];
  const plain: BufferGeometry[] = [];

  // Compact monolithic upper receiver + top picatinny rail
  ano.push(box(0.032, 0.04, 0.27, 0, 0.008, -0.035, C.ano));
  ano.push(box(0.026, 0.01, 0.26, 0, 0.032, -0.035, C.anoDark));
  // Rail lugs
  for (let z = -0.26; z <= 0.08; z += 0.014) {
    ano.push(box(0.022, 0.004, 0.007, 0, 0.038, z, C.anoDark));
  }
  // Shrouded compact handguard
  ano.push(box(0.03, 0.036, 0.145, 0, 0.004, -0.242, C.ano));
  // Handguard side cooling ribs
  for (let z = -0.295; z <= -0.19; z += 0.024) {
    plain.push(box(0.0315, 0.007, 0.012, 0, 0.005, z, C.plain));
  }

  // Micro reflex optic hood aligned on SMG.sightY (0.060)
  ano.push(box(0.028, 0.008, 0.044, 0, 0.044, -0.028, C.anoDark));
  ano.push(box(0.0045, 0.026, 0.038, -0.0145, 0.06, -0.028, C.ano));
  ano.push(box(0.0045, 0.026, 0.038, 0.0145, 0.06, -0.028, C.ano));
  ano.push(box(0.033, 0.0045, 0.038, 0, 0.072, -0.028, C.ano));
  plain.push(box(0.024, 0.003, 0.036, 0, 0.049, -0.028, C.plain));

  // Short fluted barrel + linear compensator
  gun.push(cylZ(0.0085, 0.009, 0.16, 0, 0.001, -0.275, C.gun));
  gun.push(cylZ(0.012, 0.011, 0.042, 0, 0.001, -0.351, C.gunDark, 12));
  plain.push(cylZ(0.006, 0.006, 0.006, 0, 0.001, -0.371, C.plain, 10));

  // Polymer lower receiver (stops behind the hollow magwell) & hollow magwell housing
  poly.push(box(0.029, 0.03, 0.1335, 0, -0.024, 0.02325, C.poly));
  // Hollow 4-wall magwell framing open cavity x ∈ [-0.0112, +0.0112], z ∈ [-0.0785, -0.0475], y ∈ [-0.050, -0.012]
  poly.push(box(0.0053, 0.038, 0.041, -0.01385, -0.031, -0.063, C.polyAccent));
  poly.push(box(0.0053, 0.038, 0.041, 0.01385, -0.031, -0.063, C.polyAccent));
  poly.push(box(0.033, 0.038, 0.005, 0, -0.031, -0.081, C.polyAccent));
  poly.push(box(0.033, 0.038, 0.005, 0, -0.031, -0.045, C.polyAccent));
  // Open 4-piece flared bottom magwell lip collar
  poly.push(box(0.0068, 0.005, 0.044, -0.0146, -0.0505, -0.063, C.poly));
  poly.push(box(0.0068, 0.005, 0.044, 0.0146, -0.0505, -0.063, C.poly));
  poly.push(box(0.036, 0.005, 0.0065, 0, -0.0505, -0.08175, C.poly));
  poly.push(box(0.036, 0.005, 0.0065, 0, -0.0505, -0.04425, C.poly));
  // Recessed dark interior cavity ceiling & inner wall shadow liners
  plain.push(box(0.0224, 0.002, 0.031, 0, -0.013, -0.063, C.plain));
  plain.push(box(0.0005, 0.035, 0.031, -0.011, -0.03, -0.063, C.plain));
  plain.push(box(0.0005, 0.035, 0.031, 0.011, -0.03, -0.063, C.plain));
  plain.push(box(0.0224, 0.035, 0.0005, 0, -0.03, -0.0782, C.plain));
  plain.push(box(0.0224, 0.035, 0.0005, 0, -0.03, -0.0478, C.plain));
  // Pistol grip
  poly.push(box(0.026, 0.095, 0.038, 0, -0.078, 0.062, C.poly, 0.24));
  // Trigger guard + curved trigger
  poly.push(box(0.012, 0.005, 0.05, 0, -0.056, 0.012, C.poly));
  gun.push(box(0.004, 0.019, 0.006, 0, -0.043, 0.018, C.gunDark, 0.25));
  // Stubby angled foregrip under handguard
  poly.push(box(0.024, 0.055, 0.032, 0, -0.036, -0.225, C.polyAccent, -0.32));

  // Compact folding PDW skeleton stock (kept strictly <= +0.162 m to clear VIEW_NEAR)
  gun.push(box(0.024, 0.032, 0.018, 0, 0.004, 0.106, C.gunDark));
  gun.push(box(0.009, 0.011, 0.056, -0.008, 0.012, 0.134, C.gun));
  gun.push(box(0.009, 0.01, 0.056, -0.008, -0.012, 0.134, C.gun));
  poly.push(box(0.024, 0.054, 0.014, 0, -0.004, 0.158, C.poly));

  // Ejection port dark interior
  plain.push(box(0.006, 0.015, 0.046, 0.0145, 0.007, -0.02, C.plain));

  // Moving bolt carrier inside ejection port
  const bolt = box(0.008, 0.013, 0.044, 0.0125, 0.007, -0.02, C.gun);

  // Left-side non-reciprocating folding charging handle knob
  const handle = merge([
    box(0.016, 0.007, 0.011, -0.022, 0.012, -0.135, C.gun),
    cylZ(0.0055, 0.0055, 0.012, -0.03, 0.012, -0.135, C.gunDark, 10),
  ]);

  // Straight 9mm high-capacity stick magazine (local to SMG.magPos)
  const mag = merge([
    box(0.02, 0.185, 0.026, 0, -0.092, -0.008, C.mag, SMG.magRake),
    box(0.024, 0.014, 0.032, 0, -0.184, -0.017, C.poly, SMG.magRake),
  ]);

  // Top 9mm brass round seated at mag feed lips
  const round = cylZ(0.0045, 0.0045, 0.024, 0, -0.004, -0.002, C.brass, 10);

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
