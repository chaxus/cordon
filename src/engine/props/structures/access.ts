/**
 * 通行设施：钢楼梯和走道平台。
 *
 * 接口（关卡和建筑按这些摆）：
 * - 楼梯沿 +x 往上走：从 x = −1.5 的地面起步，顶上的平台到 x = +1.5，平台面高 2.6 m（正好一层楼）。
 * - 走道平台的格栅面在局部 y = 0.05，宽 1.2 m（z ±0.6）、长 3 m；rails 为 'left' / 'right' 时只在 −z / +z 一侧装栏杆。
 * 栏杆按 OSHA 1910.29：顶栏高约 1.07 m、中栏在一半高度，踢脚板高 0.1 m。
 */
import type { GameContext } from '../../context';
import { registerPropPhysics } from '../../physics';
import type { PropOpts } from '../runtime';
import {
  PropBuilder,
  bevelBox,
  box,
  cached,
  collider,
  cyl,
  pose,
  rod,
  type Collider,
  type RGB,
} from '../kit';

const WHITE: RGB = [1, 1, 1];
const RAIL = 1.07;
const STEEL = {
  ground: 0.35,
  groundH: 0.3,
  streaks: 0.45,
  blotch: 0.4,
  blotchColor: [0.55, 0.38, 0.25] as RGB,
};
const YELLOW = {
  ground: 0.2,
  groundH: 0.3,
  streaks: 0.35,
  blotch: 0.3,
  blotchColor: [0.45, 0.4, 0.3] as RGB,
};

/** 一段格栅板（w × d）：外框扁钢，里面沿 d 方向一排承载扁钢、垂直方向几根横杆。面在 y = 0。 */
const grating = (b: PropBuilder, cx: number, cy: number, cz: number, w: number, d: number) => {
  const bar = 0.03,
    pitch = 0.04;
  for (const s of [-1, 1]) {
    b.add(
      'steel_galv',
      pose(box(w, bar, 0.005, 1), { p: [cx, cy - bar / 2, cz + s * (d / 2 - 0.0025)] }),
      WHITE,
      STEEL,
    );
    b.add(
      'steel_galv',
      pose(box(0.005, bar, d, 1), { p: [cx + s * (w / 2 - 0.0025), cy - bar / 2, cz] }),
      WHITE,
      STEEL,
    );
  }
  const n = Math.floor(w / pitch);
  for (let k = 1; k < n; k += 1) {
    b.add(
      'steel_galv',
      pose(box(0.003, bar, d - 0.01, 1), { p: [cx - w / 2 + k * (w / n), cy - bar / 2, cz] }),
      [0.9, 0.9, 0.9],
      STEEL,
    );
  }
  for (let k = 1; k < 4; k += 1) {
    b.add(
      'steel_galv',
      pose(box(w - 0.01, 0.006, 0.006, 1), { p: [cx, cy - 0.003, cz - d / 2 + (k * d) / 4] }),
      [0.85, 0.85, 0.85],
      STEEL,
    );
  }
};

/** 栏杆的一段：从 a 到 b（栏杆底部的点），立柱在两头，顶栏、中栏两根圆管。 */
const railRun = (
  b: PropBuilder,
  a: [number, number, number],
  c: [number, number, number],
  posts: number,
) => {
  for (let k = 0; k <= posts; k += 1) {
    const t = k / posts,
      p: [number, number, number] = [
        a[0] + (c[0] - a[0]) * t,
        a[1] + (c[1] - a[1]) * t,
        a[2] + (c[2] - a[2]) * t,
      ];
    b.add(
      'paint_yellow',
      pose(box(0.04, RAIL, 0.04, 0.4), { p: [p[0], p[1] + RAIL / 2, p[2]] }),
      WHITE,
      YELLOW,
    );
  }
  for (const h of [RAIL, RAIL / 2]) {
    b.add(
      'paint_yellow',
      rod([a[0], a[1] + h, a[2]], [c[0], c[1] + h, c[2]], h === RAIL ? 0.024 : 0.017, 8),
      WHITE,
      YELLOW,
    );
  }
};

/**
 * 钢楼梯：12 级踏板加顶上平台（13 个踏高，每个 0.2 m）、踏步深 0.18 m，两侧槽钢斜梁；踏板是格栅，前沿一道黄色防滑条。
 * 顶上一块平台（x 0.66 → 1.5）由四根方管柱撑着。两侧扶手沿坡度，到平台再水平走到底。
 */
const buildStairs = (ctx: GameContext) => {
  const b = new PropBuilder(ctx, 17),
    rise = 0.2,
    going = 0.18,
    steps = 12,
    x0 = -1.5,
    w = 1.0,
    top = 2.6,
    landX = x0 + steps * going,
    cols: Collider[] = [];
  for (let i = 0; i < steps; i += 1) {
    const y = (i + 1) * rise,
      x = x0 + (i + 0.5) * going;
    grating(b, x, y, 0, going - 0.01, w - 0.1);
    b.add(
      'paint_yellow',
      pose(box(0.03, 0.006, w - 0.1, 1), { p: [x - going / 2 + 0.02, y + 0.002, 0] }),
      WHITE,
      { ground: 0 },
    );
    cols.push(collider([x - going / 2, 0, -w / 2], [x + going / 2, y, w / 2], 'metal'));
  }
  // 平台
  const landW = 1.5 - landX;
  grating(b, landX + landW / 2, top, 0, landW, w);
  cols.push(collider([landX, top - 0.08, -w / 2], [1.5, top, w / 2], 'metal'));
  for (const s of [-1, 1]) {
    // 斜梁：从地面到平台的槽钢（截面 0.22 × 0.065），沿坡度；两头各收 0.1 m，不伸出地面和平台
    const slopeLen = Math.hypot(landX - x0, top) - 0.2,
      ang = Math.atan2(top, landX - x0);
    b.add(
      'steel_dark',
      pose(bevelBox(slopeLen, 0.22, 0.065, 0.006), {
        p: [(x0 + landX) / 2, top / 2 - 0.02, s * (w / 2 - 0.03)],
        r: [0, 0, ang],
      }),
      WHITE,
      STEEL,
    );
    // 平台边梁和支柱
    b.add(
      'steel_dark',
      pose(bevelBox(landW, 0.18, 0.05, 0.006), {
        p: [landX + landW / 2, top - 0.1, s * (w / 2 - 0.03)],
      }),
      WHITE,
      STEEL,
    );
    // 平台支柱：比平台边往里收 0.15 m，支柱顶到边梁底
    for (const x of [landX + 0.15, 1.35]) {
      cols.push(
        collider(
          [x - 0.06, 0, s * (w / 2 - 0.09) - 0.06],
          [x + 0.06, top - 0.2, s * (w / 2 - 0.09) + 0.06],
          'metal',
        ),
      );
      b.add(
        'steel_dark',
        pose(bevelBox(0.12, top - 0.2, 0.12, 0.006), {
          p: [x, (top - 0.2) / 2, s * (w / 2 - 0.09)],
        }),
        WHITE,
        STEEL,
      );
      b.add(
        'steel_dark',
        pose(box(0.25, 0.012, 0.25, 1), { p: [x, 0.006, s * (w / 2 - 0.09)] }),
        WHITE,
        STEEL,
      );
    }
    // 扶手：坡段 + 平台段
    const z = s * (w / 2 + 0.02);
    railRun(b, [x0 + going, rise, z], [landX, top, z], 4);
    railRun(b, [landX, top, z], [1.5, top, z], 1);
    // 扶手的碰撞：每级一段，从踏板面到扶手高，跟着坡度一级级上去；平台段一整块
    for (let i = 1; i < steps; i += 1) {
      const y = (i + 1) * rise,
        x = x0 + i * going;
      cols.push(collider([x, y, z - 0.03], [x + going, y + RAIL, z + 0.03], 'metal'));
    }
    cols.push(collider([landX, top, z - 0.03], [1.5, top + RAIL, z + 0.03], 'metal'));
  }
  // 平台两侧的踢脚板（+x 出口那头敞开，接走道或楼层）
  for (const s of [-1, 1]) {
    b.add(
      'paint_yellow',
      pose(box(1.5 - landX, 0.1, 0.006, 1), {
        p: [(landX + 1.5) / 2, top + 0.05, s * (w / 2 - 0.003)],
      }),
      WHITE,
      YELLOW,
    );
  }
  return b.build([3, 2.6, 1], cols);
};

/**
 * 走道平台的一段：3 m 长、1.2 m 宽的格栅面，两侧槽钢边梁、底下三根横梁；
 * 栏杆每 1.5 m 一根立柱，带踢脚板。
 */
const buildCatwalk = (ctx: GameContext, rails: string, variant: number) => {
  const b = new PropBuilder(ctx, variant * 127 + 9),
    L = 3,
    W = 1.2,
    deck = 0.05,
    // 格栅加边梁的厚度按 6 cm 算
    cols: Collider[] = [collider([-L / 2, deck - 0.06, -W / 2], [L / 2, deck, W / 2], 'metal')];
  grating(b, 0, deck, 0, L, W - 0.12);
  for (const s of [-1, 1]) {
    b.add(
      'steel_dark',
      pose(bevelBox(L, 0.15, 0.06, 0.006), { p: [0, deck - 0.075 + 0.01, s * (W / 2 - 0.03)] }),
      WHITE,
      STEEL,
    );
  }
  for (const x of [-L / 2 + 0.04, 0, L / 2 - 0.04]) {
    b.add(
      'steel_dark',
      pose(bevelBox(0.06, 0.1, W - 0.12, 0.005), { p: [x, deck - 0.08, 0] }),
      WHITE,
      STEEL,
    );
  }
  const sides = rails === 'both' ? [-1, 1] : rails === 'left' ? [-1] : rails === 'right' ? [1] : [];
  for (const s of sides) {
    const z = s * (W / 2 - 0.02);
    railRun(b, [-L / 2 + 0.02, deck, z], [L / 2 - 0.02, deck, z], 2);
    b.add(
      'paint_yellow',
      pose(box(L, 0.1, 0.006, 1), { p: [0, deck + 0.05, z - s * 0.025] }),
      WHITE,
      YELLOW,
    );
    cols.push(collider([-L / 2, deck, z - 0.03], [L / 2, deck + RAIL, z + 0.03], 'metal'));
  }
  // 立柱根部的螺栓板
  for (const s of sides) {
    for (const x of [-L / 2 + 0.02, 0, L / 2 - 0.02]) {
      b.add(
        'steel_bare',
        pose(cyl(0.008, 0.008, 0.012, 6, false, 1), {
          p: [x + (x > 0 ? -0.03 : 0.03), deck + 0.006, s * (W / 2 - 0.02)],
        }),
        [0.8, 0.8, 0.8],
        { ground: 0 },
      );
    }
  }
  return b.build([L, 1.1, W], cols);
};

registerPropPhysics('stairs_metal', (ctx: GameContext) => cached('stairs', () => buildStairs(ctx)));
registerPropPhysics('catwalk', (ctx: GameContext, opts: PropOpts = {}) => {
  const rails = opts.rails ?? 'both',
    v = Math.abs(opts.seed ?? 0) % 2;
  return cached(`catwalk|${rails}|${v}`, () => buildCatwalk(ctx, rails, v));
});
