/**
 * AI 导演（参照 Left 4 Dead）：按玩家的紧张度在"积累 → 高潮 → 喘息"之间循环。
 * 紧张度 0–1：挨打、附近有交战中的敌人、击杀会让它上升，平时慢慢回落。
 * 到 0.85 进入高潮（打一声雷），高潮过后进入喘息：这段时间不放新的增援，让玩家缓口气。
 * 纯逻辑，方便单测；game.ts 每帧喂数据、按 holdSpawns 决定放不放增援。
 */

export type DirectorPhase = 'build' | 'peak' | 'relax';

export type DirectorInput = {
  /** 这一帧受到的伤害。 */
  damage: number;
  /** 这一帧的击杀数。 */
  kills: number;
  /** 15 m 内正在交战的敌人数。 */
  engagedNear: number;
};

/** 数值的见 docs/design-notes.md。 */
export const DIRECTOR = {
  /** 每点伤害加多少紧张度：60 点伤害加满。 */
  perDamage: 1 / 60,
  perKill: 0.05,
  /** 每只附近交战的敌人每秒加多少，最多算 4 只。 */
  // 只靠被围着要 20 多秒才攒到高潮，高潮主要由挨打带来
  perEngagedSec: 0.02,
  engagedCap: 4,
  /** 每秒回落多少；喘息时回落得快一点。 */
  decay: 0.05,
  relaxDecay: 0.1,
  peakAt: 0.85,
  /** 高潮持续多久，秒。 */
  peakSec: 4,
  /** 喘息至少、至多多久，秒；紧张度降到 relaxEnd 以下且过了最短时间就结束。 */
  relaxMinSec: 8,
  relaxMaxSec: 18,
  relaxEnd: 0.25,
  /** 喘息结束时紧张度最多留多少。 */
  afterRelax: 0.5,
} as const;

export type DirectorState = { tension: number; phase: DirectorPhase; phaseT: number };

export const initialDirector = (): DirectorState => ({ tension: 0, phase: 'build', phaseT: 0 });

/** 走一帧；返回新状态和这一帧是不是刚进入高潮（用来打雷）。 */
export const stepDirector = (
  state: DirectorState,
  input: DirectorInput,
  dt: number,
): { state: DirectorState; peaked: boolean } => {
  // 喘息时身边的交战不再加紧张度（不然一直被围着就降不下来，喘息一结束马上又是高潮）
  const engaged = state.phase === 'relax' ? 0 : Math.min(input.engagedNear, DIRECTOR.engagedCap);
  const rise =
    input.damage * DIRECTOR.perDamage +
    input.kills * DIRECTOR.perKill +
    engaged * DIRECTOR.perEngagedSec * dt;
  const decay = (state.phase === 'relax' ? DIRECTOR.relaxDecay : DIRECTOR.decay) * dt;
  const tension = Math.min(1, Math.max(0, state.tension + rise - decay));
  const phaseT = state.phaseT + dt;
  if (state.phase === 'build' && tension >= DIRECTOR.peakAt) {
    return { state: { tension, phase: 'peak', phaseT: 0 }, peaked: true };
  }
  if (state.phase === 'peak' && phaseT >= DIRECTOR.peakSec) {
    return { state: { tension, phase: 'relax', phaseT: 0 }, peaked: false };
  }
  if (
    state.phase === 'relax' &&
    (phaseT >= DIRECTOR.relaxMaxSec ||
      (phaseT >= DIRECTOR.relaxMinSec && tension <= DIRECTOR.relaxEnd))
  ) {
    // 回到积累时紧张度最多留一半，下一次高潮要重新攒
    return {
      state: { tension: Math.min(tension, DIRECTOR.afterRelax), phase: 'build', phaseT: 0 },
      peaked: false,
    };
  }
  return { state: { tension, phase: state.phase, phaseT }, peaked: false };
};

/** 喘息时不放新的增援。 */
export const holdSpawns = (state: DirectorState): boolean => state.phase === 'relax';
