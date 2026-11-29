import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from '../../three/binds';
import { buildSmgModel, SMG } from './smg-model';

const tris = (geo: BufferGeometry): number =>
  (geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0)) / 3;

describe('VX-9 Kestrel model', () => {
  const geos = buildSmgModel();

  it('stays inside the triangle budget', () => {
    const total = Object.values(geos).reduce((sum, g) => sum + tris(g), 0);
    expect(total).toBeGreaterThan(1500);
    expect(total).toBeLessThanOrEqual(6000);
  });

  it('keeps every channel finite and clear of the near plane', () => {
    const local = { mag: SMG.magPos, round: SMG.magPos } as Record<string, readonly number[]>;
    for (const [name, geo] of Object.entries(geos)) {
      const pos = geo.getAttribute('position')!;
      expect(pos.count).toBeGreaterThan(0);
      const dz = local[name]?.[2] ?? 0;
      for (let i = 0; i < pos.count; i += 1) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
        expect(pos.getZ(i) + dz).toBeLessThan(0.17);
      }
    }
  });

  it('ends the barrel at the muzzle anchor', () => {
    const pos = geos.gun.getAttribute('position')!;
    let minZ = 0;
    for (let i = 0; i < pos.count; i += 1) minZ = Math.min(minZ, pos.getZ(i));
    expect(minZ).toBeCloseTo(SMG.muzzle[2], 3);
  });
});
