import { describe, expect, it } from 'vitest';
import type { Material } from 'three';
import { BoxGeometry, MeshBasicMaterial, PlaneGeometry } from '../../three/binds';
import { attachRig, RigBuilder } from './rig';

describe('RigBuilder', () => {
  it('骨骼的世界位置是一路父骨骼的偏移加起来', () => {
    const rig = new RigBuilder();
    rig.bone('root', '', 0, 1, 0);
    rig.bone('arm', 'root', 0.5, 0, 0);
    const hand = rig.bone('hand', 'arm', 0, -0.25, 0.1);
    expect(hand.world).toEqual([0.5, 0.75, 0.1]);
    expect(hand.parent).toBe(1);
    expect(() => rig.bone('x', 'nope')).toThrow();
  });

  it('零件挂到骨骼的位置上，只蒙那一根骨骼，朝上的面更亮', () => {
    const rig = new RigBuilder();
    rig.bone('root', '');
    rig.bone('top', 'root', 0, 2, 0);
    rig.add('shell', 'top', new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), [0.5, 1, 1]);
    rig.add('shell', 'top', new PlaneGeometry(1, 1).rotateX(Math.PI / 2), [0.5, 1, 1]);
    const { geometry } = rig.build();
    const pos = geometry.attributes['position']!,
      color = geometry.attributes['color']!,
      skin = geometry.attributes['skinIndex']!,
      weight = geometry.attributes['skinWeight']!;
    for (let v = 0; v < pos.count; v += 1) {
      expect(pos.getY(v)).toBeCloseTo(2);
      expect(skin.getX(v)).toBe(1);
      expect(weight.getX(v)).toBe(1);
    }
    // 第一块朝上：0.5 × 1；第二块朝下：0.5 × 0.74
    expect(color.getX(0)).toBeCloseTo(0.5);
    expect(color.getX(pos.count - 1)).toBeCloseTo(0.5 * 0.74);
  });

  it('按材质槽分组：每个槽一组，按要的次序，空槽不要', () => {
    const rig = new RigBuilder();
    rig.bone('root', '');
    rig.add('metal', 'root', new BoxGeometry(1, 1, 1));
    rig.add('shell', 'root', new BoxGeometry(1, 1, 1));
    rig.add('shell', 'root', new BoxGeometry(1, 1, 1));
    const def = rig.build(['shell', 'glow', 'metal']);
    expect(def.slots).toEqual(['shell', 'metal']);
    expect(def.geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1]);
    expect(def.geometry.groups[0]!.count).toBe(2 * def.geometry.groups[1]!.count);
    expect(def.tris).toBe(36);
    expect(def.geometry.index).toBeNull();
  });
});

describe('attachRig', () => {
  it('建出和骨骼定义一样的 Bone 树，网格绑上骨架，按名字找得到骨骼', () => {
    const rig = new RigBuilder();
    rig.bone('root', '');
    rig.bone('body', 'root', 0, 0.5, 0);
    rig.bone('head', 'body', 0, 0.3, 0.2);
    rig.add('shell', 'head', new BoxGeometry(0.2, 0.2, 0.2));
    const mat = new MeshBasicMaterial() as unknown as Material,
      attached = attachRig(rig.build(), { shell: mat }, { radius: 2, center: [0, 1, 0] });
    const bones = attached.bones as unknown as Record<
      string,
      { parent: unknown; position: { y: number } }
    >;
    expect(bones['head']!.parent).toBe(bones['body']);
    expect(bones['head']!.position.y).toBeCloseTo(0.3);
    expect(attached.skeleton.bones).toHaveLength(3);
    expect(attached.mesh.boundingSphere?.radius).toBe(2);
    expect(attached.mesh.boundingSphere?.center.y).toBe(1);
    expect(() => attachRig(rig.build(), {})).toThrow();
  });
});

/** 几何体的指纹：各属性数组的字节（FNV-1a）、分组、三角形数。 */
const fingerprint = (def: ReturnType<RigBuilder['build']>) => {
  let h = 0x811c9dc5;
  const g = def.geometry;
  for (const name of Object.keys(g.attributes).sort()) {
    const a = g.attributes[name]!.array as ArrayLike<number> & {
      buffer: ArrayBufferLike;
      byteOffset: number;
      byteLength: number;
    };
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    for (let i = 0; i < bytes.length; i += 1) h = Math.imul(h ^ bytes[i]!, 0x01000193) >>> 0;
  }
  return {
    hash: h.toString(16),
    groups: g.groups.map((x) => [x.start, x.count, x.materialIndex]),
    tris: def.tris,
  };
};

describe('敌人模型', () => {
  // 期望值来自先前的搭建器（9d-4a 换写法时逐字节比过）；模型或搭建器一改，这里就会变：确认是有意改的再更新
  it('探照机、扑击机建出来的几何体和原来一样', async () => {
    const { buildLurcher, buildSpotter } = await import('../weapon/enemy-models');
    const spotter = buildSpotter(),
      lurcher = buildLurcher();
    expect({
      spotter: fingerprint(spotter),
      cone: spotter.extra ? fingerprint(spotter.extra) : null,
      lurcher: fingerprint(lurcher),
    }).toMatchInlineSnapshot(`
      {
        "cone": {
          "groups": [
            [
              0,
              672,
              0,
            ],
            [
              672,
              660,
              1,
            ],
          ],
          "hash": "f123d97b",
          "tris": 444,
        },
        "lurcher": {
          "groups": [
            [
              0,
              11628,
              0,
            ],
            [
              11628,
              16476,
              1,
            ],
            [
              28104,
              1188,
              2,
            ],
            [
              29292,
              924,
              3,
            ],
          ],
          "hash": "2b93cebd",
          "tris": 10072,
        },
        "spotter": {
          "groups": [
            [
              0,
              15168,
              0,
            ],
            [
              15168,
              18036,
              1,
            ],
            [
              33204,
              912,
              2,
            ],
            [
              34116,
              504,
              3,
            ],
          ],
          "hash": "e162c134",
          "tris": 11540,
        },
      }
    `);
  });
});
