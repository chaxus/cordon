/**
 * 开火的名额：同一时刻只让少数几个敌人打玩家，其余的在找位置、等机会。
 * 一群敌人同时开火，玩家来不及反应，难度就失控了；名额让火力一波一波地来，两种敌人轮流（tuning.ts 的 TOKENS）。
 */
import { TOKENS } from './tuning';

/** 拿名额的敌人：种类、手里有没有名额。 */
export interface TokenHolder {
  type: string;
  hasToken: boolean;
}

export const createTokens = (living: () => number, now: () => number) => {
  let held = 0,
    lastGiven = -Infinity,
    lastType = '';
  // 每种敌人最近一次想要名额（没拿到）是什么时候
  const wanted: Record<string, number> = {};

  return {
    /** 要一个名额：拿到了返回 true（已经拿着的也是 true）。 */
    request(e: TokenHolder): boolean {
      if (e.hasToken) return true;
      const t = now(),
        cap = living() > TOKENS.crowdAbove ? TOKENS.crowdMax : TOKENS.max,
        since = t - lastGiven,
        other = e.type === 'spotter' ? 'lurcher' : 'spotter',
        // 同一种刚拿过，另一种也在等：让给另一种
        yieldTurn =
          lastType === e.type &&
          t - (wanted[other] ?? -Infinity) < TOKENS.alternateWindow &&
          since < TOKENS.gap * TOKENS.alternateSpan;
      if (held >= cap || since < TOKENS.gap || yieldTurn) {
        wanted[e.type] = t;
        return false;
      }
      held += 1;
      lastGiven = t;
      lastType = e.type;
      e.hasToken = true;
      return true;
    },
    /** 还回名额（打完一轮、看不见玩家、死了）。 */
    release(e: TokenHolder) {
      if (!e.hasToken) return;
      e.hasToken = false;
      held = Math.max(0, held - 1);
    },
    clear() {
      held = 0;
    },
    get held() {
      return held;
    },
  };
};
