/**
 * 岸桥的吊具这一组（会晃）。
 * 原点在小车车架底（轮轴高）、两根主梁之间：四根起升钢丝绳从车架底竖直垂下，切着上架的两只滑轮；上架坐在伸缩吊具的中间主梁上；
 * 吊具是一根中间主梁，两头伸出伸缩梁，梁端是横梁、四角是旋锁箱，四块导板往下张开罩住箱角；抓着一只 40 尺箱（沿岸线方向放）。
 */
import type { GameContext } from '../context';
import { PropBuilder, bevelBox, box, cyl, pose, rod } from '../props/kit';
import { Group, type Object3D } from '../three/binds';
import { BOX, CLEAN, CRANE, SPREADER, TROLLEY, UNTINTED, YELLOW } from './quay-crane-kit';

/** 上架滑轮的半径（钢丝绳竖直垂下，切着滑轮外缘）。 */
const SHEAVE_R = 0.32;

const yellow = (b: PropBuilder, geo: Parameters<PropBuilder['add']>[1]) =>
  b.add('paint_yellow', geo, YELLOW, CLEAN);

/** 伸缩吊具（伸开到 40 尺，旋锁之间的距离就是箱长）：中间主梁和伸缩梁、梁端横梁、旋锁箱（底面在 frame − SPREADER.lock）、导板（在箱子两头往外、往下张开）。frame 是主梁中心的高（组内坐标）。 */
const spreaderFrame = (b: PropBuilder, frame: number) => {
  const half = BOX.len / 2 - 0.15;
  yellow(b, pose(bevelBox(1.2, 0.55, 5.2, 0.05), { p: [0, frame, 0] }));
  for (const s of [-1, 1]) {
    yellow(
      b,
      pose(box(0.5, 0.32, half - 2.4, Infinity), {
        p: [0, frame - 0.05, s * (2.6 + (half - 2.6) / 2)],
      }),
    );
    yellow(b, pose(box(BOX.w, 0.36, 0.35, Infinity), { p: [0, frame - 0.05, s * half] }));
    for (const t of [-1, 1]) {
      yellow(
        b,
        pose(box(0.35, 0.22, 0.35, Infinity), {
          p: [t * (BOX.w / 2 - 0.15), frame - 0.32, s * half],
        }),
      );
      yellow(
        b,
        pose(box(0.45, 0.6, 0.04, Infinity), {
          p: [t * (BOX.w / 2 - 0.25), frame - 0.62, s * (BOX.len / 2 + 0.1)],
          r: [-s * 0.35, 0, 0],
        }),
      );
    }
  }
};

/** 吊具上架：一个钢盒，两只滑轮露在上面，坐在吊具中间主梁上。base 是上架底面的高。 */
const headblock = (b: PropBuilder, base: number) => {
  yellow(b, pose(bevelBox(1.6, 0.7, 2.6, 0.05), { p: [0, base + 0.35, 0] }));
  for (const s of [-1, 1]) {
    b.add(
      'steel_dark',
      pose(cyl(SHEAVE_R, SHEAVE_R, 0.2, 14, false, 1), {
        p: [0, base + SPREADER.sheave, s * 0.9],
        r: [Math.PI / 2, 0, 0],
      }),
      UNTINTED,
      CLEAN,
    );
  }
};

/** 建一台吊机的吊具组（zc 是吊机中心的 z）。 */
export const buildSpreader = (ctx: GameContext, zc: number): Group => {
  const b = new PropBuilder(ctx, 9_403),
    boxTop = CRANE.boxTop - TROLLEY.axle,
    // 旋锁箱底面贴着箱顶
    frame = boxTop + SPREADER.lock,
    base = frame + SPREADER.head,
    sheave = base + SPREADER.sheave;
  spreaderFrame(b, frame);
  headblock(b, base);
  for (const rx of [-SHEAVE_R, SHEAVE_R])
    for (const rz of [-0.9, 0.9])
      b.add('steel_dark', rod([rx, 0, rz], [rx, sheave, rz], 0.025, 4), UNTINTED, CLEAN);
  const g = new Group();
  g.add(b.build([3, -boxTop, BOX.len], []));
  const props = ctx.props as unknown as { build(name: string, opts: object): Object3D } | undefined,
    box40 = props?.build('container40', { color: 'teal', seed: Math.abs(zc) });
  if (box40) {
    box40.position.set(0, boxTop - BOX.h, 0);
    box40.rotation.y = Math.PI / 2;
    g.add(box40);
  }
  g.name = 'crane-spreader';
  g.position.set(CRANE.trolleyX, TROLLEY.axle, zc);
  g.userData['noMerge'] = true;
  return g;
};
