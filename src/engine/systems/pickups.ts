/**
 * Pick COUNCILS: Ammunition boxesCATE and medical kits, set from the bunkers at the start of the operation and walk to pick them up automatically.
 * (b) Collections are useful: at least one quarter of a Other Pickup (ammunition 15, blood 12.5) is missing; ammunition is replaced until the start of the operation. Stay where you are.
 * Each re-joining acted (game.resetRun) with the re-picking of the position and the return SIZO.
 */
import type { Object3D } from 'three';
import type { GameContext } from '../context';
import { GameEvents } from '../core/events';
import { log } from '../core/log';
import { handfeel } from './handfeel';
import { choosePickupSpots, type PickupKind, type PickupSpot } from './pickup-spots';
import { createRng } from '../core/prelude';
import { runVariations } from '../core/run-variations';

/** The default number of pickups not written in LevelDef. */
const DEFAULT_RULES = { ammo: 4, med: 3 } as const;
/** The distance between the two pickup items, at least, and the distance between the station and the extrac point, rice. */
const SPACING_M = 10,
  AVOID_START_M = 12,
  AVOID_EXTRACT_M = 8;
/** How nomenclature can be picked up (horizontal distance, upper-down distance), rice. */
const REACH_M = 1.3,
  REACH_Y_M = 1.6;
/** Reserve ammo (two magazines) from one ammunition container, blood from a medical bag. */
export const PICKUP_AMMO = 60,
  PICKUP_HEAL = 50;
/** At least one quarter of the pickup is missing before a medical kit is used for 1 point of blood. */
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
  weapon?: { reserve?: number; maxReserve?: number; addAmmo?: (n: number) => void };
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
    // your own random number, not taken from ctx.rng: it changes the brushes and relays after the same seed.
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
        // Root Years of renders the level of a static grid without hanging in the scene. Let's go.
        if (mesh) ctx.scene?.add(mesh);
      } catch (error: unknown) {
        log.error('[pickups] build failed', error);
      }
      return { kind, mesh, x: 0, y: 0, z: 0, taken: true };
    });

  /** Each bureau is re-selected: a re-matching of the same page, and the pickup is changed. */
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

  /** You can pick it up, you can give it back as much as you want; you can't return 0. Twice when it comes to "scarces." */
  const give = (kind: PickupKind): number => {
    const boost = ctx.mutations?.ids.includes('scarce') ? 2 : 1;
    if (kind === 'ammo') {
      const weapon = ctx.weapon,
        cap = weapon?.maxReserve ?? handfeel.weapon.reserve,
        have = weapon?.reserve ?? cap,
        scaledPickup = Math.max(
          1,
          Math.round((PICKUP_AMMO / Math.max(1, handfeel.weapon.reserve)) * cap),
        );
      if (!weapon?.addAmmo || cap - have < scaledPickup * MIN_NEED) return 0;
      const needRatio = (cap - have) / Math.max(1, cap);
      const amount = Math.min(
        PICKUP_AMMO * boost,
        Math.max(1, Math.round(needRatio * handfeel.weapon.reserve)),
      );
      weapon.addAmmo(amount);
      return Math.min(scaledPickup * boost, cap - have);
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
