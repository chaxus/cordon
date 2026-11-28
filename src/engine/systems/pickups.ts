/**
 * 拾取物：弹药箱和医疗包，开局时从掩体点里挑位置摆好，走过去自动捡。
 * 用得上才捡：至少缺一个拾取物的四分之一（弹药 15 发、血 12.5）；弹药补到开局备弹为止。用不上就留在原地。
 * 每局重来（game.resetRun）时重新挑位置、全部放回去。
 */
import type { Object3D } from 'three';
import type { GameContext } from '../context';
import { GameEvents } from '../core/events';
import { log } from '../core/log';
import { handfeel } from './handfeel';
import { choosePickupSpots, type PickupKind, type PickupSpot } from './pickup-spots';
import { createRng } from '../core/prelude';
import { runVariations } from '../core/run-variations';

/** 没在 LevelDef 里写 pickups 时的默认数量。 */
const DEFAULT_RULES = { ammo: 4, med: 3 } as const;
/** 两个拾取物至少隔开的距离、离开局点和撤离点的距离，米。 */
const SPACING_M = 10,
  AVOID_START_M = 12,
  AVOID_EXTRACT_M = 8;
/** 走到多近会捡起来（水平距离、上下距离），米。 */
const REACH_M = 1.3,
  REACH_Y_M = 1.6;
/** 一个弹药箱补的备弹（两个弹匣）、一个医疗包回的血。 */
export const PICKUP_AMMO = 60,
  PICKUP_HEAL = 50;
/** 至少缺一个拾取物的四分之一才捡，免得满血时为 1 点血用掉一个医疗包。 */
const MIN_NEED = 0.25;

type Vec = { x: number; y: number; z: number };
type PickupHost = {
  events: { emit(event: string, payload?: unknown): void };
  scene?: Object3D;
  props?: { build?: (name: string, opts?: object) => Object3D };
  level?: {
    coverPoints?: Vec[];
    playerStart?: { pos: Vec };
    extraction?: { pos: Vec };
    def?: { pickups?: { ammo: number; med: number } };
  };
  player?: { alive: boolean; pos: Vec; health: number; maxHealth: number; heal(n: number): void };
  weapon?: { reserve?: number; addAmmo?: (n: number) => void };
  mutations?: { ids: readonly string[] };
};

type Item = {
  kind: PickupKind;
  mesh: Object3D | null;
  x: number;
  y: number;
  z: number;
  taken: boolean;
};

export const createPickups = function createPickups(raw: GameContext) {
  const ctx = raw as unknown as PickupHost,
    level = ctx.level,
    rules = level?.def?.pickups ?? DEFAULT_RULES,
    // 自己的随机数，不从 ctx.rng 里取：那样会让同一个种子之后的刷怪、中继抖动都变样
    rand = createRng(runVariations.seed * 31 + 7),
    avoid = [
      level?.playerStart && { ...level.playerStart.pos, r: AVOID_START_M },
      level?.extraction && { ...level.extraction.pos, r: AVOID_EXTRACT_M },
    ].filter((a): a is Vec & { r: number } => Boolean(a)),
    kinds: PickupKind[] = [
      ...Array.from({ length: rules.ammo }, (): PickupKind => 'ammo'),
      ...Array.from({ length: rules.med }, (): PickupKind => 'med'),
    ],
    items: Item[] = kinds.map((kind, i) => {
      let mesh: Object3D | null = null;
      try {
        mesh =
          ctx.props?.build?.(kind === 'ammo' ? 'pickup_ammo' : 'pickup_med', { seed: i + 1 }) ??
          null;
        // 关卡的 root 合并静态网格后不挂在场景里，直接挂到场景上
        if (mesh) ctx.scene?.add(mesh);
      } catch (error: unknown) {
        log.error('[pickups] build failed', error);
      }
      return { kind, mesh, x: 0, y: 0, z: 0, taken: true };
    });

  /** 每局重新挑位置：同一页面里重来一局，拾取物也换地方。 */
  const place = (): void => {
    const spots: PickupSpot[] = choosePickupSpots(
      level?.coverPoints ?? [],
      { ...rules, spacing: SPACING_M, avoid },
      rand,
    );
    for (const item of items) {
      const index = spots.findIndex((spot) => spot.kind === item.kind);
      const spot = spots[index];
      if (spot) spots.splice(index, 1);
      item.taken = !spot;
      if (spot) Object.assign(item, { x: spot.x, y: spot.y, z: spot.z });
      if (item.mesh) {
        item.mesh.visible = Boolean(spot);
        item.mesh.position.set(item.x, item.y, item.z);
        item.mesh.rotation.y = rand() * Math.PI * 2;
      }
    }
  };
  place();

  /** 捡得上就给，返回给了多少；用不上返回 0。变异卡"补给短缺"时给双倍。 */
  const give = (kind: PickupKind): number => {
    const boost = ctx.mutations?.ids.includes('scarce') ? 2 : 1;
    if (kind === 'ammo') {
      const weapon = ctx.weapon,
        cap = handfeel.weapon.reserve,
        have = weapon?.reserve ?? cap;
      if (!weapon?.addAmmo || cap - have < PICKUP_AMMO * MIN_NEED) return 0;
      const amount = Math.min(PICKUP_AMMO * boost, cap - have);
      weapon.addAmmo(amount);
      return amount;
    }
    const player = ctx.player;
    if (!player || player.maxHealth - player.health < PICKUP_HEAL * MIN_NEED) return 0;
    const amount = Math.min(PICKUP_HEAL * boost, player.maxHealth - player.health);
    player.heal(amount);
    return Math.round(amount);
  };

  return {
    items,
    update(): void {
      const player = ctx.player;
      if (!player?.alive) return;
      for (const item of items) {
        if (item.taken) continue;
        if (
          Math.hypot(player.pos.x - item.x, player.pos.z - item.z) > REACH_M ||
          Math.abs(player.pos.y - item.y) > REACH_Y_M
        ) {
          continue;
        }
        const amount = give(item.kind);
        if (amount <= 0) continue;
        item.taken = true;
        if (item.mesh) item.mesh.visible = false;
        ctx.events.emit(GameEvents.Pickup, {
          kind: item.kind,
          amount,
          pos: { x: item.x, y: item.y, z: item.z },
        });
      }
    },
    reset(): void {
      place();
    },
  };
};
