/**
 * 近战选目标：不依赖 three，方便单测。
 * 从眼睛出发，在水平前方的扇形里挑最近的活着的敌人。
 */

export type MeleeCandidate = {
  readonly alive: boolean;
  /** 敌人身体中心（世界坐标）。 */
  readonly x: number;
  readonly y: number;
  readonly z: number;
};

export type MeleeReach = {
  /** 水平距离上限，米。 */
  readonly range: number;
  /** 扇形半角的余弦。 */
  readonly coneCos: number;
  /** 目标低于眼睛的上限，米（猎犬在矮一点的地面上也够得着）。 */
  readonly below: number;
  /** 目标高于眼睛的上限，米。 */
  readonly above: number;
};

/** 返回被打中的候选下标，没有就是 −1。`forwardX/Z` 不必归一化。 */
export const pickMeleeTarget = (
  candidates: ReadonlyArray<MeleeCandidate>,
  eye: { readonly x: number; readonly y: number; readonly z: number },
  forwardX: number,
  forwardZ: number,
  reach: MeleeReach,
): number => {
  const flat = Math.hypot(forwardX, forwardZ);
  if (flat < 1e-6) return -1;
  const fx = forwardX / flat,
    fz = forwardZ / flat;
  let best = -1,
    bestDist = Infinity;
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (!c?.alive) continue;
    const dx = c.x - eye.x,
      dz = c.z - eye.z,
      dist = Math.hypot(dx, dz);
    const dy = c.y - eye.y;
    if (dist > reach.range || dy < -reach.below || dy > reach.above) continue;
    // 贴身时方向不稳，直接算打中
    if (dist > 0.35 && (dx * fx + dz * fz) / dist < reach.coneCos) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
};
