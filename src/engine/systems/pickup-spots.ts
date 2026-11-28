/**
 * 拾取物放在哪：不依赖 three，方便单测。
 * 从掩体点里随机挑，避开开局点和撤离点，彼此隔开。
 */

export type PickupKind = 'ammo' | 'med';

export type PickupPoint = { readonly x: number; readonly y: number; readonly z: number };

export type PickupSpot = PickupPoint & { readonly kind: PickupKind };

export type PickupRules = {
  readonly ammo: number;
  readonly med: number;
  /** 两个拾取物之间的最小水平距离，米。 */
  readonly spacing: number;
  /** 这些圆里不放（开局点、撤离点）。 */
  readonly avoid: ReadonlyArray<{ readonly x: number; readonly z: number; readonly r: number }>;
};

/** 按 rand 洗牌后依次挑，满足距离条件的留下；掩体点不够时少放几个，不报错。弹药和医疗包交替放。 */
export const choosePickupSpots = (
  points: ReadonlyArray<PickupPoint>,
  rules: PickupRules,
  rand: () => number,
): PickupSpot[] => {
  const order = points.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j] ?? 0, order[i] ?? 0];
  }
  const wanted: PickupKind[] = [];
  for (let i = 0; i < Math.max(rules.ammo, rules.med); i += 1) {
    if (i < rules.ammo) wanted.push('ammo');
    if (i < rules.med) wanted.push('med');
  }
  const out: PickupSpot[] = [];
  for (const index of order) {
    const kind = wanted[out.length];
    if (!kind) break;
    const p = points[index];
    if (!p) continue;
    if (rules.avoid.some((a) => Math.hypot(p.x - a.x, p.z - a.z) < a.r)) continue;
    if (out.some((o) => Math.hypot(p.x - o.x, p.z - o.z) < rules.spacing)) continue;
    out.push({ kind, x: p.x, y: p.y, z: p.z });
  }
  return out;
};
