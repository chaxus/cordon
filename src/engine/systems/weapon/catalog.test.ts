import { describe, expect, it } from 'vitest';
import { Object3D, Vector3 } from '../../three/binds';
import { getWeaponDef, WEAPON_CATALOG } from './catalog';

const VIEW_NEAR = 0.01;

describe('multi-weapon catalog', () => {
  it('registers 4 distinct weapons across slots 1..4 with valid specs and ballistics', () => {
    expect(WEAPON_CATALOG).toHaveLength(4);
    const ids = new Set(WEAPON_CATALOG.map((w) => w.id));
    const slots = WEAPON_CATALOG.map((w) => w.slot);
    expect(ids.size).toBe(4);
    expect(slots).toEqual([1, 2, 3, 4]);
    expect(getWeaponDef('m87').ballistics.pellets).toBeGreaterThan(1);
    expect(getWeaponDef('unknown').id).toBe('tr4');
  });

  it('builds valid non-empty geometry channels for every weapon that clear VIEW_NEAR at idle and ADS', () => {
    const v = new Vector3();
    for (const def of WEAPON_CATALOG) {
      const geos = def.model.build();
      for (const key of [
        'ano',
        'gun',
        'poly',
        'plain',
        'bolt',
        'mag',
        'round',
        'handle',
      ] as const) {
        const pos = geos[key].getAttribute('position');
        expect(pos?.count ?? 0, `${def.id}.${key}`).toBeGreaterThan(0);
      }

      for (const [poseName, pose] of [
        ['idle', def.rig.idle],
        ['ads', def.rig.ads],
      ] as const) {
        const root = new Object3D();
        root.position.set(pose.p[0], pose.p[1], pose.p[2]);
        root.rotation.set(pose.r[0], pose.r[1], pose.r[2], 'YXZ');
        root.updateMatrixWorld(true);

        let minDepth = Infinity;
        for (const key of ['ano', 'gun', 'poly', 'plain', 'bolt', 'handle'] as const) {
          const pos = geos[key].getAttribute('position')!;
          for (let i = 0; i < pos.count; i += 1) {
            v.fromBufferAttribute(pos, i).applyMatrix4(root.matrixWorld);
            minDepth = Math.min(minDepth, -v.z);
          }
        }
        expect(minDepth, `${def.id}@${poseName}`).toBeGreaterThanOrEqual(VIEW_NEAR);
      }
    }
  });
});
