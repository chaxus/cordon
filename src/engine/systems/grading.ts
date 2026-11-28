/**
 * 多维评级：用时、隐蔽、命中率、受到的伤害各打一档（D C B A S），再合成总评。
 * 纯函数，方便单测；阈值的见 docs/design-notes.md。
 */

/** 0 = D … 4 = S。 */
export type Grade = 0 | 1 | 2 | 3 | 4;
export const GRADE_LETTERS = ['D', 'C', 'B', 'A', 'S'] as const;
export const MAX_GRADE: Grade = 4;

export type RunSummary = {
  /** 最后一次尝试的用时，秒。 */
  time: number;
  /** 没触发警报就切断的中继数。 */
  quietRelays: number;
  relays: number;
  /** 命中率 0–1；一枪没开时是 null。 */
  accuracy: number | null;
  /** 最后一次尝试受到的伤害总和。 */
  damage: number;
  /** 死了重来的次数。 */
  retries: number;
};

export type RunGrades = {
  time: Grade;
  stealth: Grade;
  accuracy: Grade;
  damage: Grade;
  overall: Grade;
};

/** value 越小越好：thresholds 从 S 到 C 的上限，都不满足就是 D。 */
const lowerIsBetter = (
  value: number,
  thresholds: readonly [number, number, number, number],
): Grade => {
  const index = thresholds.findIndex((limit) => value < limit);
  return (index < 0 ? 0 : 4 - index) as Grade;
};

export const gradeRun = (run: RunSummary): RunGrades => {
  const time = lowerIsBetter(run.time, [180, 270, 400, 550]);
  const stealth = ((): Grade => {
    if (run.relays <= 0) return 2;
    const share = run.quietRelays / run.relays;
    return share >= 1 ? 4 : share >= 2 / 3 ? 3 : share >= 1 / 3 ? 2 : 1;
  })();
  // 一枪没开（只用近战）不算好也不算坏
  const accuracy: Grade =
    run.accuracy === null
      ? 2
      : run.accuracy >= 0.6
        ? 4
        : run.accuracy >= 0.45
          ? 3
          : run.accuracy >= 0.3
            ? 2
            : run.accuracy >= 0.15
              ? 1
              : 0;
  // 不掉血才是 S；掉了血最多 A
  const damage: Grade =
    run.damage <= 0 ? 4 : run.damage < 50 ? 3 : run.damage < 120 ? 2 : run.damage < 250 ? 1 : 0;
  const mean = (time + stealth + accuracy + damage) / 4;
  let overall: Grade = mean >= 3.5 ? 4 : mean >= 2.75 ? 3 : mean >= 2 ? 2 : mean >= 1.25 ? 1 : 0;
  // 最高档要求一次都没死
  if (run.retries > 0 && overall > 3) overall = 3;
  return { time, stealth, accuracy, damage, overall };
};
