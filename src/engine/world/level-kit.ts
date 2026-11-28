/**
 * 远景的组装（world/backdrop.ts 调用）：港口关卡放接应艇、两台岸桥、货轮和港口远景，河岸关卡放内陆远景；
 * 两种都有海鸥和共用的灯批次。每帧更新吊具晃动、货轮雷达、风机、接应艇随浪。
 * 这一层是新写的组装；有两样是沿用的接口约定，不是这里定的：碰撞盒交给物理时 tag 'backdrop'、默认不压敌人的
 * 寻路网格（physics 按这个认远景的盒子），返回的 stats（world/backdrop.ts 展示时打日志）。
 */
import type { GameContext } from '../context';
import { Group, type Mesh, type Object3D } from '../three/binds';
import { berthRescueBoat } from './boat-berth';
import { buildCargoShip } from './cargo-ship-berth';
import { buildHarbourSkyline } from './harbour-skyline';
import { levelInlandBackdrop } from './inland-backdrop';
import { createLamps, type Lamps } from './lamps';
import { resolveLevelDef } from './levels';
import type { LevelTerrainDef } from './levels/types';
import { buildQuayCranes } from './quay-crane';
import { CRANE_SITES, spreaderSway } from './quay-crane-kit';
import { buildSeabirds } from './seabirds';

/** 远景里能单独展示的几部分（world/backdrop.ts 的 showcaseBackdrop 按名字挑）。 */
export const levelCrane = ['crane', 'ship', 'boat', 'sky'];

interface Aabb {
  min: readonly number[];
  max: readonly number[];
  noNav?: boolean;
}
interface Physics {
  addBox?: (min: unknown, max: unknown, opts?: object) => unknown;
}

/** 远景里的三角形数和网格数（展示时打日志）。 */
const statsOf = (root: Object3D) => {
  let tris = 0,
    drawCalls = 0;
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    drawCalls += 1;
    const geo = mesh.geometry,
      count = geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0);
    tris += count / 3;
  });
  return { tris: Math.round(tris), drawCalls };
};

/** 港口关卡的几部分（wants 说哪几部分要建；河岸关卡一样都不建）。 */
const harbourParts = (
  ctx: GameContext,
  lamps: Lamps,
  wants: (name: string) => boolean,
  showcase: boolean,
) => ({
  boat: wants('boat')
    ? berthRescueBoat(ctx, lamps.uTime, resolveLevelDef(ctx.params).terrain.seaY, showcase)
    : null,
  // 码头上那台，和同一条船尾部、围栏外面的第二台
  cranes: wants('crane')
    ? buildQuayCranes(ctx, lamps, [CRANE_SITES.main, CRANE_SITES.second])
    : null,
  ship: wants('ship') ? buildCargoShip(ctx, lamps) : null,
  skyline: wants('sky') ? buildHarbourSkyline(ctx, lamps) : null,
});

/**
 * 建远景。only 只建其中一部分（展示用）；showcase 时接应艇放在码头地面上、不建碰撞；
 * riverbank 是河岸关卡的场地范围（不放港口的东西，换成内陆远景），null 是港口关卡。
 */
export const levelBackdrop = (
  ctx: GameContext,
  {
    only = null,
    showcase = false,
    riverbank = null,
  }: {
    only?: string | null;
    showcase?: boolean;
    riverbank?: Pick<LevelTerrainDef, 'min' | 'max' | 'quayX'> | null;
  } = {},
) => {
  const wants = (name: string) => !only || only === name,
    root = new Group(),
    lamps = createLamps(),
    { boat, cranes, ship, skyline } = harbourParts(
      ctx,
      lamps,
      riverbank ? () => false : wants,
      showcase,
    );
  root.name = 'backdrop';
  if (boat) {
    root.add(boat.root);
    if (boat.mooring) root.add(boat.mooring);
  }
  for (const part of [cranes, ship, skyline]) if (part) root.add(part.root);
  // 河岸关卡：四周是内陆工业区，不是港口
  if (riverbank && wants('sky')) root.add(levelInlandBackdrop(ctx, lamps, riverbank));
  if (wants('sky') || wants('crane')) root.add(buildSeabirds(lamps.uTime));
  const lampMesh = lamps.build();
  if (lampMesh) {
    lampMesh.name = 'backdrop-lamps';
    lampMesh.frustumCulled = false;
    root.add(lampMesh);
  }
  ctx.scene?.add(root);
  addColliders(ctx, [
    ...(cranes?.cranes.flatMap((c) => c.colliders) ?? []).map((box) => [box, 'metal'] as const),
    ...(ship?.colliders ?? []).map((box) => [box, 'metal'] as const),
    ...(boat && !showcase ? [[boat.collider, 'rubber'] as const] : []),
  ]);
  let time = 0;
  const update = (dt: number) => {
    time += dt;
    lamps.uTime.value = time;
    // 吊具挂在钢丝绳上晃（world/quay-crane-kit.ts 的 spreaderSway，两台错开）
    cranes?.cranes.forEach(({ spreader }, i) => {
      const sway = spreaderSway(time, i * 2.1);
      spreader.rotation.x = sway.x;
      spreader.rotation.z = sway.z;
    });
    ship?.update(time);
    skyline?.update(time);
    // 海面高度由 ground 模块给（world/ground.ts 的 seaHeight），它在远景之后才建好
    const seaHeight = (ctx as { ground?: Record<string, unknown> }).ground?.['seaHeight'];
    boat?.update(
      dt,
      typeof seaHeight === 'function' ? (seaHeight as (x: number, z: number) => number) : null,
    );
  };
  update(0);
  return { update, root, stats: statsOf(root) };
};

/** 把远景的碰撞盒交给物理：都标 backdrop，默认不压敌人的寻路网格（盒子自己写了 noNav: false 的除外）。 */
const addColliders = (ctx: GameContext, boxes: ReadonlyArray<readonly [Aabb, string]>) => {
  const physics = (ctx as { physics?: Physics }).physics;
  if (!physics?.addBox) return;
  for (const [box, surface] of boxes)
    physics.addBox(box.min, box.max, { surface, tag: 'backdrop', noNav: box.noNav !== false });
};
