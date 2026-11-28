/**
 * 敌人模型的骨骼（敌人 AI 9d-4a）：搭骨骼、把零件烤到骨骼上、按材质槽合并成一个带蒙皮的几何体；attachRig 把它变成
 * SkinnedMesh 和一套 Bone，交给动画去转。
 *
 * rig.test.ts 用两个模型几何体的哈希锁住它：
 * - 每个零件只蒙一根骨骼（权重 1），建的时候就搬到那根骨骼的世界位置；
 * - 顶点色 = 零件的颜色 × (SHADE_BASE + SHADE_LIFT × (法线 y × 0.5 + 0.5))：朝上的面亮，不靠贴图也有层次；
 * - 零件只留 position / normal / uv（没有 uv 补零），然后依次加 color、skinIndex（Uint16）、skinWeight；
 * - 同一个材质槽的零件先合成一块不带索引的几何体，再把各槽合成一个几何体、每槽一组（groups）。
 */
import type { Material } from 'three';
import { mergeGeometries } from '../../core/prelude';
import {
  Bone,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from '../../three/binds';
import type { NamedBones, RigBone, RigBuild } from '../weapon/types';

const SHADE_BASE = 0.74;
const SHADE_LIFT = 0.26;
const KEEP = new Set(['position', 'normal', 'uv']);

/** 把一个零件烤好：只留要的属性、搬到骨骼的世界位置、写顶点色和蒙皮。geo 被就地改写。 */
const bake = (geo: BufferGeometry, bone: RigBone, tint: readonly number[], shade: boolean) => {
  if (!geo.attributes['normal']) geo.computeVertexNormals();
  for (const name of Object.keys(geo.attributes)) if (!KEEP.has(name)) geo.deleteAttribute(name);
  const count = geo.attributes['position']?.count;
  if (count === undefined) throw new Error(`rig: a part on bone ${bone.name} has no positions`);
  if (!geo.attributes['uv'])
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  geo.translate(...bone.world);
  const ny = geo.attributes['normal']!,
    rgb = [tint[0] ?? 1, tint[1] ?? 1, tint[2] ?? 1],
    color = new Float32Array(count * 3),
    skinIndex = new Uint16Array(count * 4),
    skinWeight = new Float32Array(count * 4);
  for (let v = 0; v < count; v += 1) {
    const light = shade ? SHADE_BASE + SHADE_LIFT * (ny.getY(v) * 0.5 + 0.5) : 1;
    for (let c = 0; c < 3; c += 1) color[v * 3 + c] = rgb[c]! * light;
    skinIndex[v * 4] = bone.i;
    skinWeight[v * 4] = 1;
  }
  geo.setAttribute('color', new BufferAttribute(color, 3));
  geo.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
};

/** 一个材质槽的零件合成一块不带索引的几何体。有的带索引、有的不带时，先都去掉索引才合得了。 */
const mergeSlot = (parts: readonly BufferGeometry[]): BufferGeometry => {
  const anyLoose = parts.some((p) => !p.index),
    ready = anyLoose ? parts.map((p) => (p.index ? p.toNonIndexed() : p)) : parts,
    merged = mergeGeometries([...ready], false);
  if (!merged) return new BufferGeometry();
  return merged.index ? merged.toNonIndexed() : merged;
};

/** 搭骨骼、挂零件、合并。 */
export class RigBuilder {
  readonly bones: RigBone[] = [];
  private readonly named = new Map<string, RigBone>();
  /** 材质槽：Map 保持第一次用到的先后。 */
  private readonly slots = new Map<string, BufferGeometry[]>();

  private find(name: string): RigBone {
    const bone = this.named.get(name);
    if (!bone) throw new Error(`rig: no bone named ${name}`);
    return bone;
  }

  /** 加一根骨骼：parent 为空是根骨骼；(x, y, z) 是相对父骨骼的偏移。 */
  bone(name: string, parent: string, x = 0, y = 0, z = 0): RigBone {
    const base = parent ? this.find(parent).world : ([0, 0, 0] as const),
      bone: RigBone = {
        name,
        parent: parent ? this.find(parent).i : -1,
        local: [x, y, z],
        world: [base[0] + x, base[1] + y, base[2] + z],
        i: this.bones.length,
      };
    this.named.set(name, bone);
    this.bones.push(bone);
    return bone;
  }

  /** 把零件挂到骨骼上，放进材质槽 slot。tint 是零件的颜色，shade 为假时不按朝向调亮暗。几何体会被改写。 */
  add(
    slot: string,
    bone: string,
    geo: BufferGeometry,
    tint: readonly number[] = [1, 1, 1],
    shade = true,
  ) {
    bake(geo, this.find(bone), tint, shade);
    const parts = this.slots.get(slot) ?? [];
    if (parts.length === 0) this.slots.set(slot, parts);
    parts.push(geo);
    return this;
  }

  /** 合并成一个几何体，每个材质槽一组。only 给出要哪几个槽、按什么次序；不给就是全部（按第一次用到的先后）。 */
  build(only?: readonly string[] | null): RigBuild {
    const slots = (only ?? [...this.slots.keys()]).filter((s) => this.slots.get(s)?.length),
      geometry =
        mergeGeometries(
          slots.map((s) => mergeSlot(this.slots.get(s)!)),
          true,
        ) ?? new BufferGeometry();
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return {
      geometry,
      slots,
      bones: this.bones,
      tris: (geometry.attributes['position']?.count ?? 0) / 3,
    };
  }
}

/** attachRig 的选项：投不投影、收不收影，包围球（剔除用，按模型最大的动作范围给）；extra 是另一套共用骨骼的网格（探照锥）。 */
export interface AttachOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
  radius?: number;
  center?: readonly number[];
  extra?: { def: RigBuild; radius?: number } | null;
}

export interface AttachedRig {
  group: Group;
  mesh: SkinnedMesh;
  bones: NamedBones;
  skeleton: Skeleton;
  extraMesh: SkinnedMesh | null;
}

const meshOf = (def: RigBuild, materials: Record<string, Material>) =>
  new SkinnedMesh(
    def.geometry,
    def.slots.map((slot) => {
      const material = materials[slot];
      if (!material) throw new Error(`rig: no material for slot ${slot}`);
      return material;
    }),
  );

/** 写死包围球和包围盒：骨骼会动，按几何体算出来的在动起来时会被剔掉。 */
const holdBounds = (mesh: SkinnedMesh, center: Vector3, radius: number) => {
  mesh.boundingSphere = new Sphere(center.clone(), radius);
  mesh.boundingBox = new Box3().setFromCenterAndSize(
    center.clone(),
    new Vector3(2 * radius, 2 * radius, 2 * radius),
  );
};

/**
 * 把合并好的骨骼模型变成能动的网格：建 Bone 树，网格绑上骨架。extra（探照锥）共用同一套骨架，
 * 不投影也不收影，晚一点画，半透明的叠在上面。
 */
export const attachRig = (
  def: RigBuild,
  materials: Record<string, Material>,
  opts: AttachOptions = {},
): AttachedRig => {
  const {
      castShadow = true,
      receiveShadow = true,
      radius = 1.5,
      center = [0, 0.5, 0],
      extra = null,
    } = opts,
    middle = new Vector3(center[0] ?? 0, center[1] ?? 0, center[2] ?? 0),
    group = new Group(),
    mesh = meshOf(def, materials),
    bones = def.bones.map(({ name, local }) => {
      const bone = new Bone();
      bone.name = name;
      bone.position.set(...local);
      return bone;
    }),
    named: Record<string, Bone> = {};
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  group.add(mesh);
  def.bones.forEach(({ parent }, i) => (parent < 0 ? mesh : bones[parent]!).add(bones[i]!));
  for (const bone of bones) named[bone.name] = bone;
  const more = extra ? meshOf(extra.def, materials) : null;
  if (more) {
    more.castShadow = false;
    more.receiveShadow = false;
    more.renderOrder = 5;
    group.add(more);
  }
  // 绑骨架要用骨骼的世界矩阵：先整组更新一次
  group.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones);
  mesh.bind(skeleton);
  holdBounds(mesh, middle, radius);
  if (more && extra) {
    more.bind(skeleton, mesh.bindMatrix);
    holdBounds(more, middle, extra.radius || radius);
  }
  return { group, mesh, bones: named as unknown as NamedBones, skeleton, extraMesh: more };
};
