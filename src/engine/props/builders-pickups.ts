/**
 * 拾取物的模型：弹药箱（军绿铁皮弹药罐）和医疗包（白色硬壳箱、红十字）。没有碰撞体，由 systems/pickups.ts 摆放。
 */
import type { GameContext } from '../context';
import type { BufferGeometry, Group } from '../three/binds';
import { registerPropPhysics } from '../physics';
import { bevelBox, box, pose, PropBuilder, type RGB, type V3, type Wear } from './kit';
import { matsOf, propNums, type PropOpts } from './runtime';

/** 军绿：paint_green 压暗、偏黄，比材质库默认的 olive 更接近弹药罐的颜色。 */
const OLIVE: RGB = [0.5, 0.52, 0.3];
/** 盖子：OLIVE × 0.85。 */
const OLIVE_LID: RGB = [0.425, 0.442, 0.255];
const grey = (k: number): RGB => [k, k, k];
/** 小件整个都在贴地压暗的高度里，压暗要轻；颗粒稍重一点，代替原来按噪声做的脏污。 */
const PICKUP_WEAR: Wear = { ground: 0.25, groundH: 0.2, grain: 0.1 };
const LABEL_STYLE = { color: 'yellow', font: 'stencil', distress: 0.4 };

const buildAmmoCan = (ctx: GameContext, opts: PropOpts): Group => {
  const b = new PropBuilder(ctx, opts.seed || 0),
    // 字高 35 mm，太长时按 0.2 m 宽收小
    labelH = Math.min(0.035, 0.2 / matsOf(ctx).label('7.62 MM', LABEL_STYLE).aspect);
  // 两个弹药罐并排，一个横放在上面，远处一眼能认出来
  for (const [x, y, z, yaw] of [
    [-0.09, 0, 0, 0],
    [0.11, 0, 0.02, 0.08],
    [0.01, 0.19, -0.01, 1.45],
  ] as const) {
    const at = (geo: BufferGeometry, p: V3): BufferGeometry =>
      pose(pose(geo, { p }), { p: [x, y, z], r: [0, yaw, 0] });
    b.add('paint_green', at(bevelBox(0.16, 0.18, 0.29, 0.008), [0, 0.09, 0]), OLIVE, PICKUP_WEAR);
    // 盖子比罐身宽一点，带提手
    b.add(
      'paint_green',
      at(bevelBox(0.17, 0.025, 0.3, 0.006), [0, 0.19, 0]),
      OLIVE_LID,
      PICKUP_WEAR,
    );
    b.add('steel_dark', at(box(0.02, 0.012, 0.12), [0, 0.208, 0]), grey(0.6), PICKUP_WEAR);
    b.add('steel_dark', at(box(0.03, 0.05, 0.02), [0.085, 0.16, 0.12]), grey(0.5), PICKUP_WEAR);
    // 侧面的字：罐子自己坐标里在 (0.081, 0.1, 0)、朝 +x，换到道具坐标
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    b.label(
      '7.62 MM',
      labelH,
      { p: [x + 0.081 * c, y + 0.1, z - 0.081 * s], r: [0, yaw + Math.PI / 2, 0] },
      LABEL_STYLE,
    );
  }
  return b.build(propNums('pickup_ammo'), []);
};

const buildMedkit = (ctx: GameContext, opts: PropOpts): Group => {
  const b = new PropBuilder(ctx, opts.seed || 0),
    add = (mat: string, geo: BufferGeometry, k: number) => b.add(mat, geo, grey(k), PICKUP_WEAR);
  add('paint_white', pose(bevelBox(0.42, 0.13, 0.3, 0.02), { p: [0, 0.065, 0] }), 0.92);
  // 合缝和两个搭扣
  add('steel_dark', pose(box(0.425, 0.008, 0.305), { p: [0, 0.085, 0] }), 0.4);
  for (const x of [-0.12, 0.12]) {
    add('steel_dark', pose(box(0.04, 0.03, 0.012), { p: [x, 0.085, 0.152] }), 0.55);
  }
  add('steel_dark', pose(box(0.12, 0.014, 0.02), { p: [0, 0.07, 0.158] }), 0.45);
  // 盖子和正面的红十字
  for (const [w, d] of [
    [0.16, 0.05],
    [0.05, 0.16],
  ] as const) {
    add('paint_red', pose(box(w, 0.004, d), { p: [0, 0.131, 0] }), 1);
  }
  for (const [w, h] of [
    [0.07, 0.022],
    [0.022, 0.07],
  ] as const) {
    add('paint_red', pose(box(w, h, 0.004), { p: [-0.13, 0.04, 0.151] }), 1);
  }
  return b.build(propNums('pickup_med'), []);
};

registerPropPhysics('pickup_ammo', buildAmmoCan);
registerPropPhysics('pickup_med', buildMedkit);
