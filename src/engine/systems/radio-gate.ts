/**
 * 无线电闲聊的冷却：不依赖 three，方便单测。
 * 每种台词有自己的冷却（Infinity = 每局一次），任意两句闲聊之间至少隔 GAP 秒。
 */

export type ChatterKey =
  | 'hit'
  | 'lurcher'
  | 'spotters'
  | 'streak'
  | 'melee'
  | 'ammoLow'
  | 'med'
  | 'ammo'
  | 'idle'
  | 'recovered'
  | 'dead';

/** 每种台词的冷却，秒；Infinity 表示每局只说一次。 */
export const CHATTER_COOLDOWN: Readonly<Record<ChatterKey, number>> = {
  hit: 30,
  lurcher: 35,
  spotters: 45,
  streak: 25,
  melee: 30,
  ammoLow: Infinity,
  med: Infinity,
  ammo: Infinity,
  idle: 90,
  recovered: 60,
  dead: 0,
};

/** 两句闲聊之间的最短间隔，秒。死亡那句不受限。 */
export const CHATTER_GAP = 10;

export const createChatterGate = () => {
  const last = new Map<ChatterKey, number>();
  let lastAny = -Infinity;
  return {
    canSay(key: ChatterKey, now: number): boolean {
      const prev = last.get(key);
      if (prev !== undefined && now - prev < CHATTER_COOLDOWN[key]) return false;
      if (prev !== undefined && CHATTER_COOLDOWN[key] === Infinity) return false;
      return key === 'dead' || now - lastAny >= CHATTER_GAP;
    },
    mark(key: ChatterKey, now: number): void {
      last.set(key, now);
      lastAny = now;
    },
    reset(): void {
      last.clear();
      lastAny = -Infinity;
    },
  };
};
