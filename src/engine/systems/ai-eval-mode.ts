/**
 * 评测台模式（`?aieval=1`）：关掉导演增援，只按脚本补怪，方便同种子对比。
 * 见 docs/design-notes.md 遗留、scripts/ai-eval.mjs。
 * 
 */

export type AiEvalFocus = 'lurcher' | 'spotter';

/** URL 上 `aieval=1` 才算开（`aieval=0` 是关）。 */
export const isAiEval = (params: Record<string, string | undefined> | null | undefined): boolean =>
  params?.['aieval'] === '1';

/** `aifocus=spotter` 测探照机；默认扑击机（9b 主场景）。 */
export const aiEvalFocus = (
  params: Record<string, string | undefined> | null | undefined,
): AiEvalFocus => (params?.['aifocus'] === 'spotter' ? 'spotter' : 'lurcher');

/** 开局固定补几只（脚本玩家再靠 KEEP 维持）。 */
export const AI_EVAL_PATROL = 4 as const;
