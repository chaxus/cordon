/**
 * 任务变异卡（参照 Deep Rock Galactic 的"警告 / 异常"）：开了设置里的"变异"后，每局抽 1–2 张警告、0–1 张异常。
 * 每张都提高分数倍率。这里只有抽卡、倍率和分数这些纯逻辑；各卡的效果在 game.ts / pickups.ts / audio.ts 里按 id 生效。
 */

export type MutationId = 'swarm' | 'patrol' | 'downpour' | 'glass' | 'scarce';
export type MutationKind = 'warning' | 'anomaly';

export type MutationDef = {
  readonly id: MutationId;
  readonly kind: MutationKind;
  /** 加到分数倍率上的值。 */
  readonly bonus: number;
};

export const MUTATIONS: readonly MutationDef[] = [
  // 鸥机群：增援里的鸥机翻倍，每只血少四成
  { id: 'swarm', kind: 'warning', bonus: 0.25 },
  // 港务长巡逻：开局多一队两只精英犬机，血多六成
  { id: 'patrol', kind: 'warning', bonus: 0.3 },
  // 暴雨：雨下到最大，敌人的脚步声只剩三分之一
  { id: 'downpour', kind: 'warning', bonus: 0.2 },
  // 玻璃大炮：生命上限 60，枪的伤害 ×1.4
  { id: 'glass', kind: 'anomaly', bonus: 0.35 },
  // 补给短缺：开局备弹减半，拾取物给的翻倍
  { id: 'scarce', kind: 'anomaly', bonus: 0.3 },
];

const byId = new Map(MUTATIONS.map((m) => [m.id, m]));

/** 抽卡：1–2 张警告、0–1 张异常，至少一张；同一个随机数序列结果相同。 */
export const drawMutations = (rand: () => number): MutationId[] => {
  const pick = (kind: MutationKind, count: number): MutationId[] => {
    const pool = MUTATIONS.filter((m) => m.kind === kind).map((m) => m.id);
    const out: MutationId[] = [];
    while (out.length < count && pool.length) {
      const [id] = pool.splice(Math.floor(rand() * pool.length), 1);
      if (id) out.push(id);
    }
    return out;
  };
  return [...pick('warning', rand() < 0.4 ? 1 : 2), ...pick('anomaly', rand() < 0.5 ? 1 : 0)];
};

/** `?mutations=swarm,glass` 这种调试参数：认得的留下、去重，警告最多 2 张、异常最多 1 张。 */
export const parseMutations = (raw: string | undefined | null): MutationId[] => {
  if (!raw) return [];
  const out: MutationId[] = [];
  for (const part of raw.split(',')) {
    const def = byId.get(part.trim() as MutationId);
    if (!def || out.includes(def.id)) continue;
    if (
      out.filter((id) => byId.get(id)?.kind === def.kind).length >= (def.kind === 'warning' ? 2 : 1)
    )
      continue;
    out.push(def.id);
  }
  return out;
};

export const mutationMultiplier = (ids: readonly MutationId[]): number =>
  1 + ids.reduce((sum, id) => sum + (byId.get(id)?.bonus ?? 0), 0);

export const mutationKind = (id: MutationId): MutationKind => byId.get(id)?.kind ?? 'warning';

/**
 * 分数：四项评级（0–4）之和 ×150，加上 600 s 以内每快 1 s 记 1 分，再乘变异倍率。
 * 满分基础 3000（四项全 S、瞬间通关）。
 */
export const runScore = (gradeSum: number, time: number, multiplier: number): number =>
  Math.round((gradeSum * 150 + Math.max(0, 600 - time)) * multiplier);
