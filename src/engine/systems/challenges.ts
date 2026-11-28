/**
 * 精通挑战：一局打完（撤离成功）时按这一局的情况检查，完成的记进 localStorage。
 * 完成的数量到 3 / 5 / 8 / 10 / 12 / 15 个时解锁开局装备和步枪改装，在挑战面板里装上（每日一局里不生效）。
 * 规则和解锁都是纯函数，方便单测；这一局的情况由 run-facts.ts 收集。
 */
import type { RunGrades } from './grading';

/** 一局打完时的情况。 */
export type RunFacts = {
  level: string;
  pressure: string;
  daily: boolean;
  time: number;
  retries: number;
  grades: RunGrades;
  score: number;
  mutations: readonly string[];
  shots: number;
  hits: number;
  /** 全自动模式下打出的子弹数。 */
  autoShots: number;
  kills: number;
  meleeKills: number;
  damage: number;
  quietRelays: number;
  relays: number;
  pickups: number;
  /** 这一局里有没有 5 s 内连杀 3 只鸥机。 */
  spotterTriple: boolean;
};

export type ChallengeId =
  | 'first_clear'
  | 'clear_berth4'
  | 'clear_office'
  | 'clear_railyard'
  | 'quiet_one'
  | 'quiet_all'
  | 'semi_only'
  | 'melee_only'
  | 'spotter_triple'
  | 'melee_kill'
  | 'melee_five'
  | 'untouched'
  | 'sharpshooter'
  | 'speed_270'
  | 'speed_180'
  | 'no_pickups'
  | 'grade_a'
  | 'grade_s'
  | 'hot_clear'
  | 'mutation_clear'
  | 'three_cards'
  | 'glass_clear'
  | 'daily_clear'
  | 'kills_25'
  | 'score_4000';

export const CHALLENGES: ReadonlyArray<{ id: ChallengeId; check: (f: RunFacts) => boolean }> = [
  { id: 'first_clear', check: () => true },
  { id: 'clear_berth4', check: (f) => f.level === 'berth4' },
  { id: 'clear_office', check: (f) => f.level === 'office' },
  { id: 'clear_railyard', check: (f) => f.level === 'railyard' },
  { id: 'quiet_one', check: (f) => f.quietRelays >= 1 },
  { id: 'quiet_all', check: (f) => f.relays > 0 && f.quietRelays >= f.relays },
  { id: 'semi_only', check: (f) => f.shots > 0 && f.autoShots === 0 },
  { id: 'melee_only', check: (f) => f.shots === 0 },
  { id: 'spotter_triple', check: (f) => f.spotterTriple },
  { id: 'melee_kill', check: (f) => f.meleeKills >= 1 },
  { id: 'melee_five', check: (f) => f.meleeKills >= 5 },
  { id: 'untouched', check: (f) => f.damage <= 0 },
  { id: 'sharpshooter', check: (f) => f.shots >= 20 && f.hits / f.shots >= 0.6 },
  { id: 'speed_270', check: (f) => f.time < 270 },
  { id: 'speed_180', check: (f) => f.time < 180 },
  { id: 'no_pickups', check: (f) => f.pickups === 0 },
  { id: 'grade_a', check: (f) => f.grades.overall >= 3 },
  { id: 'grade_s', check: (f) => f.grades.overall >= 4 },
  { id: 'hot_clear', check: (f) => f.pressure === 'hot' },
  { id: 'mutation_clear', check: (f) => f.mutations.length >= 1 },
  { id: 'three_cards', check: (f) => f.mutations.length >= 3 },
  { id: 'glass_clear', check: (f) => f.mutations.includes('glass') },
  { id: 'daily_clear', check: (f) => f.daily },
  { id: 'kills_25', check: (f) => f.kills >= 25 },
  { id: 'score_4000', check: (f) => f.score >= 4000 },
];

export type LoadoutId =
  | 'suppressor'
  | 'extra_mag'
  | 'ap_rounds'
  | 'med_pouch'
  | 'launcher'
  | 'steady_grip';

/** 开局装备和解锁它要完成的挑战数。 */
export const LOADOUT: ReadonlyArray<{ id: LoadoutId; need: number }> = [
  // 消音器：枪声不再把远处的敌人引过来，伤害 −10%
  { id: 'suppressor', need: 3 },
  // 多带一个弹匣：开局备弹 +30
  { id: 'extra_mag', need: 5 },
  // 穿甲弹：装甲精英受全额伤害
  { id: 'ap_rounds', need: 8 },
  // 急救包：生命上限 +20
  { id: 'med_pouch', need: 10 },
  // 下挂榴弹：G 键发射，每局 3 发
  { id: 'launcher', need: 12 },
  // 稳定握把：子弹散布 −15%
  { id: 'steady_grip', need: 15 },
];

export type ChallengeState = { done: ChallengeId[]; equipped: LoadoutId[] };

export const CHALLENGES_KEY = 'cordon.challenges.v1';

/** 这一局新完成的挑战（以前完成过的不算）。 */
export const evaluateChallenges = (facts: RunFacts, done: readonly ChallengeId[]): ChallengeId[] =>
  CHALLENGES.filter((c) => !done.includes(c.id) && c.check(facts)).map((c) => c.id);

export const unlockedLoadout = (doneCount: number): LoadoutId[] =>
  LOADOUT.filter((l) => doneCount >= l.need).map((l) => l.id);

const challengeIds = new Set<string>(CHALLENGES.map((c) => c.id));
const loadoutIds = new Set<string>(LOADOUT.map((l) => l.id));

/** 读存档：认不得的 id 丢掉；装备了却没解锁的也去掉。 */
export const parseChallengeState = (raw: string | null): ChallengeState => {
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<Record<keyof ChallengeState, unknown>>) : null;
    const done = Array.isArray(parsed?.done)
      ? [
          ...new Set(
            parsed.done.filter(
              (id): id is ChallengeId => typeof id === 'string' && challengeIds.has(id),
            ),
          ),
        ]
      : [];
    const unlocked = new Set(unlockedLoadout(done.length));
    const equipped = Array.isArray(parsed?.equipped)
      ? [
          ...new Set(
            parsed.equipped.filter(
              (id): id is LoadoutId =>
                typeof id === 'string' && loadoutIds.has(id) && unlocked.has(id as LoadoutId),
            ),
          ),
        ]
      : [];
    return { done, equipped };
  } catch {
    return { done: [], equipped: [] };
  }
};

export const loadChallengeState = (): ChallengeState => {
  try {
    return parseChallengeState(localStorage.getItem(CHALLENGES_KEY));
  } catch {
    return { done: [], equipped: [] };
  }
};

export const saveChallengeState = (state: ChallengeState): void => {
  try {
    localStorage.setItem(CHALLENGES_KEY, JSON.stringify(state));
  } catch {
    // 存不了只影响下次
  }
};
