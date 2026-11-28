/**
 * 建敌人模块（ctx.enemies）：两种敌人（探照机 spotter、扑击机 lurcher）的对象池、出生、射线命中、动静、每帧推进。
 *
 * 下面的数值也沿用既有数值：材质的颜色亮度（LOOK）、帧长上限 MAX_DT、玩家速度的跟随 PLAYER_SPEED_FOLLOW、默认种子、
 * 残骸开始下沉的初值、射线默认最远 300 m、弹着点默认的表面 concrete、id 从 2 开始。行为的重新设计在 9b–9d，
 * LOOK 在 9d 重做模型时带对比图重定。射线粗筛的包围球是这个仓库从命中体推的（reach.ts）。
 *
 * - 共用的感知和心思在 perception.ts，开火的名额在 tokens.ts，探照机的弹在 bolts.ts，探照灯在 searchlight.ts，
 *   调参在 tuning.ts；
 * - 每种敌人自己怎么动、怎么打在 ./spotter.ts（createSpotter）与 ./lurcher.ts（createLurcher），它们通过这里给的
 *   host（weapon/types.ts 的 EnemyHost）用共用的部分。
 */
import { Color, DoubleSide, Group, MeshBasicMaterial, Vector3 } from '../../three/binds';
import type { BufferGeometry, Material } from 'three';
import type { GameContext } from '../../context';
import { createRng, mergeGeometries } from '../../core/prelude';
import { GameEvents } from '../../core/events';
import { runVariations } from '../../core/run-variations';
import { createTelegraphConeMaterial } from '../../materials/telegraph-cone';
import { buildLurcher, buildSpotter } from '../weapon';
import type { EnemyHost, EnemyMaterials, WeaponWorld } from '../weapon/types';
import { createBolts } from './bolts';
import { createLurcher, lurcherStats } from './lurcher';
import { createPerception, type Senser } from './perception';
import { ENEMY_REACH } from './reach';
import { createSearchlight, type PooledLight } from './searchlight';
import { createSpotter, spotterStats } from './spotter';
import { createTokens } from './tokens';
import { HEARING, POOLS } from './tuning';

/** 两种敌人各自的可调参数；共用的（感知、名额、对象池）在 `./tuning.ts`。 */
export const enemyTune = {
  spotter: spotterStats,
  lurcher: lurcherStats,
};

type Actor = ReturnType<typeof createSpotter> | ReturnType<typeof createLurcher>;
type EmissiveMaterial = Material & {
  isMeshBasicMaterial?: boolean;
  clone(): Material;
  toneMapped?: boolean;
  color: Color;
};
interface EnemiesCtx {
  params?: { eseed?: string };
  scene: { add(obj: Group): void };
  mats: {
    emissive(color: number, intensity: number): EmissiveMaterial;
    get(name: string, opts?: object): Material;
  };
  player: {
    alive?: boolean;
    pos: Vector3;
    eye?: Vector3;
    crouching?: boolean;
    vel?: { x: number; z: number };
    speed?: number;
    damage(amount: number, from: Vector3): void;
  } | null;
  physics: {
    lineOfSight(from: Vector3, to: Vector3): boolean;
    raycast(
      origin: Vector3,
      dir: Vector3,
      dist: number,
    ): { dist: number; point: Vector3; normal: Vector3; surface?: string } | null;
  };
  events: {
    on(event: string, handler: (payload?: unknown) => void): void;
    emit(event: string, payload?: unknown): void;
  };
  camera?: { position: Vector3 };
  render?: { lightPool?: { acquire?: () => PooledLight | null } };
}
/** 一发射线打中了哪个敌人的哪个部位（最近的那个）。 */
type Hit = { dist: number; point: Vector3; normal: Vector3; enemy: Actor | null; part: string };

/** 帧时长最多按多少算（s），卡了一下以后别一步跳过去穿墙。 */
const MAX_DT = 0.05;
/** 玩家速度的跟随快慢（/s）：探照机按玩家这一阵跑多快放宽散布。 */
const PLAYER_SPEED_FOLLOW = 6;
/** 没给种子时敌人用的随机种子。 */
const DEFAULT_SEED = 9_001;
/** 两种敌人共用的几种材质：镜头（橙，6 倍亮）、旋翼的虚影（暗、半透明）、弹（橙红，14 倍亮）。 */
const LOOK = {
  lens: { color: 0xffa040, intensity: 6 },
  disc: { color: 0x0c0d0f, opacity: 0.42 },
  bolt: { color: 0xff6a2a, intensity: 14 },
} as const;

/** 材质库给的发光材质如果不是 MeshBasicMaterial（测试、展示页里的替身），就自己建一个。 */
const basicOr = (m: EmissiveMaterial | undefined, color: number, intensity: number) =>
  m && m.isMeshBasicMaterial
    ? m
    : new MeshBasicMaterial({ color: new Color(color).multiplyScalar(intensity) });

const createMaterials = (ctx: EnemiesCtx) => {
  const white = ctx.mats.emissive(0xffffff, 1),
    glow =
      white && white.isMeshBasicMaterial
        ? (white.clone() as MeshBasicMaterial)
        : new MeshBasicMaterial();
  glow.color.setRGB(1, 1, 1);
  glow.vertexColors = true;
  glow.needsUpdate = true;
  // 先建镜头再取外壳、金属：和既有的创建次序一样（材质 id 决定同深度时的绘制先后）
  const lensBase = basicOr(
    ctx.mats.emissive(LOOK.lens.color, LOOK.lens.intensity),
    LOOK.lens.color,
    1,
  );
  return {
    shell: ctx.mats.get('armor_white', { triplanar: true, vertexColors: true }),
    metal: ctx.mats.get('gunmetal', { triplanar: true, vertexColors: true }),
    glow,
    lensBase,
    disc: new MeshBasicMaterial({
      color: LOOK.disc.color,
      transparent: true,
      opacity: LOOK.disc.opacity,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: white?.toneMapped ?? true,
    }),
    cone: createTelegraphConeMaterial({
      color: runVariations.telegraph.coneIdleColor,
      gain: runVariations.telegraph.coneIdleGain,
    }),
  };
};

/** 探照机的弹：打在墙上、地上时发一个 Impact（复用同一个事件对象）。 */
const createEnemyBolts = (ctx: EnemiesCtx) => {
  const impactEvent = {
    point: new Vector3(),
    normal: new Vector3(),
    dist: 0,
    surface: 'concrete',
    enemy: null,
    part: null,
    dir: new Vector3(),
    from: 'enemy',
  };
  return createBolts({
    material: basicOr(
      ctx.mats.emissive(LOOK.bolt.color, LOOK.bolt.intensity),
      LOOK.bolt.color,
      LOOK.bolt.intensity,
    ),
    speed: enemyTune.spotter.boltSpeed,
    damage: enemyTune.spotter.boltDamage,
    player: () => ctx.player,
    raycast: (o, d, n) => ctx.physics.raycast(o, d, n),
    impact: (hit, dir) => {
      impactEvent.point.copy(hit.point);
      impactEvent.normal.copy(hit.normal);
      impactEvent.dist = hit.dist;
      impactEvent.surface = hit.surface ?? 'concrete';
      impactEvent.dir.copy(dir);
      ctx.events.emit(GameEvents.Impact, impactEvent);
    },
  });
};

/** 射线打敌人：先用 BROAD 粗筛，再让每个敌人自己的 _raycast 算准，留最近的。 */
const raycastEnemies = (
  live: readonly Actor[],
  origin: Vector3,
  dir: Vector3,
  maxDist: number,
): Hit | null => {
  let hit: Hit | null = null;
  for (const e of live) {
    if (!e.alive) continue;
    const b = ENEMY_REACH[e.type]!,
      dx = e.pos.x - origin.x,
      dy = e.pos.y + b.lift - origin.y,
      dz = e.pos.z - origin.z,
      along = dx * dir.x + dy * dir.y + dz * dir.z;
    if (along < -b.reach || along > maxDist + b.reach) continue;
    if (dx * dx + dy * dy + dz * dz - along * along > b.reach * b.reach) continue;
    hit ??= {
      dist: Infinity,
      point: new Vector3(),
      normal: new Vector3(),
      enemy: null,
      part: 'body',
    };
    e._raycast(origin, dir, maxDist, hit);
  }
  return hit && hit.enemy ? hit : null;
};

/**
 * 听：玩家开枪（装了消音器听得见的范围小得多）、爆炸，附近的敌人去查看；回到标题页时清空。
 * 返回每帧推进的 tick（枪声的冷却按游戏时间走）。
 */
const listen = (
  ctx: EnemiesCtx,
  alert: (at: Vector3, radius: number) => void,
  clear: () => void,
) => {
  let cooldown = 0;
  ctx.events.on(GameEvents.WeaponFire, (payload) => {
    const fire = payload as
      | { origin?: Vector3; muzzle?: Vector3; suppressed?: boolean }
      | undefined;
    // 连射时不是每发都通报一次
    if (cooldown > 0) return;
    cooldown = HEARING.cooldown;
    const at = fire?.origin ?? fire?.muzzle ?? ctx.player?.pos;
    if (at) alert(at, fire?.suppressed ? HEARING.suppressed : HEARING.gunshot);
  });
  ctx.events.on(GameEvents.Explosion, (payload) => {
    const pos = (payload as { pos?: Vector3 } | undefined)?.pos;
    if (pos) alert(pos, HEARING.explosion);
  });
  ctx.events.on(GameEvents.GameState, (payload) => {
    if ((payload as { state?: string } | undefined)?.state === 'title') clear();
  });
  return (dt: number) => {
    cooldown -= dt;
  };
};

/** 给每种敌人的 host（weapon/types.ts 的 EnemyHost）：它们读写的字段（G 是游戏的 ctx，t 是总时间）和调用的方法。 */
const createHost = (
  world: WeaponWorld,
  rng: ReturnType<typeof createRng>,
  live: Actor[],
  wrecks: Actor[],
  parts: {
    tokens: ReturnType<typeof createTokens>;
    perception: ReturnType<typeof createPerception>;
    bolts: ReturnType<typeof createBolts>;
  },
) => {
  const { tokens, perception, bolts } = parts,
    asSenser = (e: object) => e as Senser;
  const host = {
    G: world,
    rng,
    list: live,
    t: 0,
    playerSpeed: 0,
    // 模型的部件都是同一种属性布局，合并不会失败
    mergeSimple: (geos: BufferGeometry[]) => mergeGeometries(geos, false) as BufferGeometry,
    requestToken: (e: object) => tokens.request(e as Actor),
    releaseToken: (e: object) => tokens.release(e as Actor),
    think: (e: object, dt: number, reaction: number) => perception.think(asSenser(e), dt, reaction),
    provoke: (e: object) => perception.provoke(asSenser(e)),
    report: (e: object, radius: number, target: Vector3, type: string, again: number) =>
      perception.report(asSenser(e), radius, target, type, host.t, again),
    fireBolt: (origin: Vector3, dir: Vector3) => bolts.fire(origin, dir),
    /** 留一具残骸；太多了让最早的沉下去。 */
    addWreck(e: object) {
      wrecks.push(e as Actor);
      while (wrecks.length > POOLS.wrecks) {
        const oldest = wrecks.shift() as (Actor & { sink: number }) | undefined;
        if (oldest?.active) oldest.sink = 0.001;
      }
    },
    /** 收回对象池（残骸沉完、坠毁炸完）。 */
    retire(e: object) {
      const actor = e as Actor;
      actor._deactivate();
      const i = live.indexOf(actor);
      if (i >= 0) live.splice(i, 1);
      const w = wrecks.indexOf(actor);
      if (w >= 0) wrecks.splice(w, 1);
    },
  } satisfies EnemyHost;
  return host;
};

/** 每帧推进：帧长封顶，跟上玩家的速度，倒着更新每个敌人（中途有被收回的不会跳过后面的），再推进 after（听、弹、探照灯）。 */
const stepper =
  (
    ctx: EnemiesCtx,
    host: ReturnType<typeof createHost>,
    live: Actor[],
    after: (dt: number) => void,
  ) =>
  (dt: number) => {
    if (dt <= 0) return;
    dt = Math.min(dt, MAX_DT);
    host.t += dt;
    const p = ctx.player;
    if (p) {
      const speed = p.vel ? Math.hypot(p.vel.x, p.vel.z) : (p.speed ?? 0);
      host.playerSpeed += (speed - host.playerSpeed) * (1 - Math.exp(-PLAYER_SPEED_FOLLOW * dt));
    }
    for (let i = live.length - 1; i >= 0; i -= 1) live[i]?._update(dt);
    after(dt);
  };

/** 两种敌人的对象池：模型各建一份，每个敌人一套骨骼挂在 group 下。 */
const createPools = (
  host: ReturnType<typeof createHost>,
  materials: EnemyMaterials,
  group: Group,
) => {
  const spotterModel = buildSpotter(),
    lurcherModel = buildLurcher(),
    spotters = Array.from({ length: POOLS.spotters }, (_, i) =>
      createSpotter(host, spotterModel, materials, i),
    ),
    lurchers = Array.from({ length: POOLS.lurchers }, (_, i) =>
      createLurcher(host, lurcherModel, materials, i),
    );
  for (const e of [...spotters, ...lurchers]) group.add(e.rig.group);
  return {
    spotters,
    lurchers,
    tris: {
      spotter: spotterModel.tris + (spotterModel.extra?.tris ?? 0),
      lurcher: lurcherModel.tris,
    },
  };
};

/** 出生：从对象池拿一个空的；扑击机的池满了，就收回最早的残骸再用。 */
const spawner = (
  ctx: EnemiesCtx,
  pools: { spotters: Actor[]; lurchers: Actor[] },
  live: Actor[],
  wrecks: Actor[],
  retire: (e: Actor) => void,
) => {
  let nextId = 1;
  return (type: string, at: Vector3, options: object = {}) => {
    const pool = type === 'spotter' ? pools.spotters : type === 'lurcher' ? pools.lurchers : null;
    if (!pool) return null;
    let e = pool.find((x) => !x.active) ?? null;
    if (!e && type === 'lurcher' && wrecks[0]) {
      e = wrecks[0];
      retire(e);
    }
    if (!e) return null;
    nextId += 1;
    e.id = nextId;
    live.push(e);
    e._activate(at, options);
    ctx.events.emit(GameEvents.EnemySpawn, { enemy: e });
    return e;
  };
};

export const createEnemies = async function createEnemies(raw: GameContext) {
  const ctx = raw as unknown as EnemiesCtx,
    seed = ctx.params?.eseed,
    rng = createRng(seed ? Number(seed) : DEFAULT_SEED),
    live: Actor[] = [],
    wrecks: Actor[] = [],
    group = new Group(),
    materials = createMaterials(ctx),
    living = () => live.reduce((n, e) => n + (e.alive ? 1 : 0), 0);
  group.name = 'enemies';
  ctx.scene.add(group);
  // 名额读 host.t（总时间）；host 在下面建，名额要到每帧推进时才有人要
  const tokens = createTokens(living, () => host.t),
    perception = createPerception({
      rand: rng,
      player: () => ctx.player,
      lineOfSight: (a, b) => ctx.physics.lineOfSight(a, b),
      list: () => live,
      stopFiring: (e) => tokens.release(e as unknown as Actor),
      alerted: (e, noise) =>
        ctx.events.emit(GameEvents.EnemyAlert, noise ? { enemy: e, noise } : { enemy: e }),
    }),
    bolts = createEnemyBolts(ctx),
    host = createHost(raw as unknown as WeaponWorld, rng, live, wrecks, {
      tokens,
      perception,
      bolts,
    }),
    { spotters, lurchers, tris } = createPools(host, materials, group),
    searchlight = createSearchlight({
      borrow: () => ctx.render?.lightPool?.acquire?.() ?? null,
      camera: () => ctx.camera?.position ?? null,
      list: () => spotters,
      raycast: (o, d, n) => ctx.physics.raycast(o, d, n),
    });
  group.add(bolts.mesh);

  const clear = () => {
    for (const e of [...spotters, ...lurchers]) if (e.active) e._deactivate();
    live.length = 0;
    wrecks.length = 0;
    tokens.clear();
    bolts.clear();
    searchlight.clear();
  };
  const alert = (at: Vector3, radius: number = HEARING.alertRadius) => perception.alert(at, radius),
    hear = listen(ctx, alert, clear),
    update = stepper(ctx, host, live, (dt) => {
      hear(dt);
      bolts.update(dt);
      searchlight.update(dt);
    });

  return {
    list: live,
    TUNE: enemyTune,
    spawn: spawner(ctx, { spotters, lurchers }, live, wrecks, host.retire),
    raycast: (origin: Vector3, dir: Vector3, maxDist = 300) =>
      raycastEnemies(live, origin, dir, maxDist),
    aliveCount: living,
    clear,
    alert,
    update,
    debug: {
      ctx: host,
      spotters,
      lurchers,
      wrecks,
      bolts: bolts.bolts,
      mats: materials,
      tris,
    },
  };
};
