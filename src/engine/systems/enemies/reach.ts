/**
 * 两种敌人的身体包在多大的球里：射线粗筛（create.ts）和展示页取景（showcase.ts）都用它。
 * 从命中体推（weapon/enemy-models.ts 的 SPOTTER_HIT、LURCHER_HIT、LURCHER_DIMS 和扑击机的骨骼位置），。
 */
import { LURCHER_DIMS } from '../weapon';
import { LURCHER_HIT, SPOTTER_HIT } from '../weapon/enemy-models';

/** 扑击机的 head 骨骼离 body 骨骼多远（m）：neck 在 body 的 (0, −0.04, 0.46)，head 在 neck 前 0.1（enemy-models.ts 的 rig.bone）。 */
const HEAD_FROM_BODY = Math.hypot(0.46 + 0.1, -0.04);
/**
 * 扑击机机身离站姿的最大偏移（m）留的余量：蹲下最多 0.16（actors.ts 的 crouchTarget），加上机身上下、左右的弹簧
 * （sY、sL，挨打、落地时晃几厘米）。弹簧的幅度没有严格的上界，这里取一个够大的数。
 */
const BODY_SLACK = 0.4;

/** 探照机：命中椭球中心在机身原点下 yOffset，最长的半轴是水平的 radius（椭球不随机身倾斜）。 */
const spotter = { lift: -SPOTTER_HIT.yOffset, reach: SPOTTER_HIT.radius } as const;

/** 扑击机：球心在站姿的机身高度；最远的点是三个命中体里离球心最远的那个。 */
const lurcher = (() => {
  const H = LURCHER_HIT,
    upper = Math.hypot(H.back, H.upperY) + H.upperR,
    // 下段胶囊在机身高度的 lowerAt 处，比球心低 stand × (1 − lowerAt)
    lower = Math.hypot(H.back, LURCHER_DIMS.stand * (1 - H.lowerAt)) + H.lowerR,
    head = HEAD_FROM_BODY + H.weakRadius;
  return { lift: LURCHER_DIMS.stand, reach: Math.max(upper, lower, head) + BODY_SLACK };
})();

export const ENEMY_REACH: Record<string, { lift: number; reach: number }> = { spotter, lurcher };
