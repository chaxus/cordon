/**
 * 一局里挑战要用、别处没有统计的情况：开了几枪（其中几枪是全自动）、击杀、近战击杀（近战打中并打死）、捡了几次、
 * 有没有 5 s 内连杀 3 只鸥机。game.ts 每次 resetRun 时清零，撤离时取快照给 challenges.ts。
 */
import { GameEvents } from '../core/events';

/** 几秒内连杀几只鸥机算一次。 */
const SPOTTER_WINDOW_SEC = 5,
  SPOTTER_COUNT = 3;

export type RunFactCounts = {
  shots: number;
  autoShots: number;
  kills: number;
  meleeKills: number;
  pickups: number;
  spotterTriple: boolean;
};

export const createRunFacts = (
  events: { on(event: string, fn: (payload?: unknown) => void): void },
  /** 这一局的时间，秒；只在游戏进行中走。 */
  now: () => number,
  /** 当前射击模式。 */
  fireMode: () => string | undefined,
) => {
  let counts: RunFactCounts = {
    shots: 0,
    autoShots: 0,
    kills: 0,
    meleeKills: 0,
    pickups: 0,
    spotterTriple: false,
  };
  let spotterKills: number[] = [];
  events.on(GameEvents.WeaponFire, (): void => {
    counts = {
      ...counts,
      shots: counts.shots + 1,
      autoShots: counts.autoShots + (fireMode() === 'semi' ? 0 : 1),
    };
  });
  // 近战击杀：近战打中且打死（combat.playerMelee 发的 PlayerHitEnemy 带 melee）
  events.on(GameEvents.PlayerHitEnemy, (payload): void => {
    const hit = payload as { melee?: boolean; killed?: boolean } | undefined;
    if (hit?.melee && hit.killed) counts = { ...counts, meleeKills: counts.meleeKills + 1 };
  });
  events.on(GameEvents.EnemyKilled, (payload): void => {
    const t = now();
    const type = payload as { enemy?: { type?: string }; type?: string } | undefined;
    const kind = type?.enemy?.type ?? type?.type;
    if (kind === 'spotter')
      spotterKills = [...spotterKills.filter((k) => t - k < SPOTTER_WINDOW_SEC), t];
    counts = {
      ...counts,
      kills: counts.kills + 1,
      spotterTriple: counts.spotterTriple || spotterKills.length >= SPOTTER_COUNT,
    };
  });
  events.on(GameEvents.Pickup, (): void => {
    counts = { ...counts, pickups: counts.pickups + 1 };
  });
  return {
    reset(): void {
      counts = {
        shots: 0,
        autoShots: 0,
        kills: 0,
        meleeKills: 0,
        pickups: 0,
        spotterTriple: false,
      };
      spotterKills = [];
    },
    snapshot(): RunFactCounts {
      return { ...counts };
    },
  };
};
