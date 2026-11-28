/**
 * 小建筑和仓储货架：门卫亭、托盘货架。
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
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

/**
 * 门卫亭（预制钢板亭，2.4 × 2.0 m 的箱体）：竖向压型钢板墙（每 0.25 m 一道筋），0.95 到 2.1 m 一圈带窗，
 * 黑色铝窗框；正面左边一个门洞，门是下半钢板、上半玻璃；平顶外挑、一圈滴水边，门上一盏壁灯；
 * 背墙挂一台空调外机。亭里靠右墙一张桌子（两条腿）、桌上一台显示器朝着椅子，透过窗看得见。
 */
const buildGuardBooth = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 131 + 4),
    W = 2.4,
    D = 2.0,
    H = 2.5,
    plinth = 0.15,
    sill = 0.95,
    head = 2.1,
    t = 0.05,
    paint = {
      ground: 0.4,
      groundH: 0.4,
      streaks: 0.55,
      blotch: 0.35,
      blotchColor: [0.55, 0.48, 0.4] as RGB,
    },
    frame = { ground: 0 };
  b.add(
    'concrete',
    pose(bevelBox(W + 0.1, plinth, D + 0.1, 0.01), { p: [0, plinth / 2, 0] }),
    [0.9, 0.88, 0.84],
    paint,
  );
  type Opening = { u0: number; u1: number; y0: number; y1: number; glass: boolean };
  /**
   * 一面墙：沿 u 长 len，中心 (cx, cz)，alongX 表示沿 x；开口列表（窗和门洞）以外的部分是墙板。
   * 沿 x 的墙两头各多出半个墙厚，把墙角包住。
   */
  const wall = (len: number, cx: number, cz: number, alongX: boolean, openings: Opening[]) => {
    const place = (u: number, y: number, w: number, h: number, depth = t) =>
      alongX
        ? pose(box(w, h, depth, 0.5), { p: [cx + u, y, cz] })
        : pose(box(depth, h, w, 0.5), { p: [cx, y, cz + u] });
    const y0 = plinth;
    // 墙板：把墙按开口切成竖条，每条里开口上下的部分是墙
    const cuts = [...new Set([-len / 2, len / 2, ...openings.flatMap((o) => [o.u0, o.u1])])].sort(
      (a, c) => a - c,
    );
    for (let i = 0; i < cuts.length - 1; i += 1) {
      const u0 = cuts[i]!,
        u1 = cuts[i + 1]!,
        mid = (u0 + u1) / 2,
        hole = openings.find((o) => mid > o.u0 && mid < o.u1),
        spans: [number, number][] = hole
          ? [
              [y0, hole.y0],
              [hole.y1, H],
            ]
          : [[y0, H]];
      for (const [a, c] of spans) {
        if (c - a > 0.005) {
          b.add('paint_white', place(mid, (a + c) / 2, u1 - u0, c - a), WHITE, paint);
        }
      }
      // 压型筋：只在墙板上
      for (let u = Math.ceil(u0 / 0.25) * 0.25; u < u1 - 0.02; u += 0.25) {
        for (const [a, c] of spans) {
          if (c - a > 0.1) {
            b.add(
              'paint_white',
              place(u, (a + c) / 2, 0.035, c - a - 0.02, t + 0.02),
              [0.92, 0.92, 0.92],
              paint,
            );
          }
        }
      }
    }
    for (const o of openings) {
      if (o.glass) {
        b.add(
          'glass',
          place((o.u0 + o.u1) / 2, (o.y0 + o.y1) / 2, o.u1 - o.u0, o.y1 - o.y0, 0.008),
          WHITE,
          frame,
        );
      }
      for (const u of [o.u0, o.u1]) {
        b.add(
          'steel_dark',
          place(u, (o.y0 + o.y1) / 2, 0.045, o.y1 - o.y0 + 0.045, t + 0.025),
          WHITE,
          frame,
        );
      }
      for (const y of [o.y0, o.y1]) {
        if (y > y0 + 0.01) {
          b.add(
            'steel_dark',
            place((o.u0 + o.u1) / 2, y, o.u1 - o.u0, 0.045, t + 0.025),
            WHITE,
            frame,
          );
        }
      }
    }
  };
  const doorU: [number, number] = [-W / 2 + 0.12, -W / 2 + 0.94];
  wall(W + t, 0, D / 2, true, [
    { u0: doorU[0], u1: doorU[1], y0: plinth, y1: head, glass: false },
    { u0: doorU[1] + 0.14, u1: W / 2 - 0.12, y0: sill, y1: head, glass: true },
  ]);
  wall(W + t, 0, -D / 2, true, [{ u0: -W / 2 + 0.25, u1: 0.35, y0: sill, y1: head, glass: true }]);
  wall(D - t, -W / 2, 0, false, [{ u0: -0.55, u1: 0.55, y0: sill, y1: head, glass: true }]);
  wall(D - t, W / 2, 0, false, [{ u0: -0.2, u1: 0.6, y0: sill, y1: head, glass: true }]);
  // 门：下半钢板、上半玻璃，竖把手；门上一块小牌子
  const dx = (doorU[0] + doorU[1]) / 2,
    dw = doorU[1] - doorU[0] - 0.05,
    dz = D / 2 + 0.005;
  b.add(
    'paint_grey',
    pose(box(dw, 1.05 - plinth, 0.04, 0.5), { p: [dx, (plinth + 1.05) / 2, dz] }),
    WHITE,
    paint,
  );
  b.add(
    'glass',
    pose(box(dw, head - 1.05 - 0.03, 0.008), { p: [dx, (1.05 + head - 0.03) / 2, dz] }),
    WHITE,
    frame,
  );
  b.add('steel_dark', pose(box(dw, 0.05, 0.045), { p: [dx, 1.05, dz] }), WHITE, frame);
  b.add(
    'steel_bare',
    pose(box(0.02, 0.22, 0.03, 1), { p: [doorU[1] - 0.12, 1.05, dz + 0.035] }),
    WHITE,
    frame,
  );
  b.label('STAFF ONLY', 0.05, { p: [dx, 0.75, dz + 0.021] }, { color: 'white', distress: 0.2 });
  // 屋顶：外挑 0.12 m 的平板、一圈滴水边
  b.add(
    'steel_galv',
    pose(bevelBox(W + 0.24, 0.07, D + 0.24, 0.01), { p: [0, H + 0.035, 0] }),
    WHITE,
    paint,
  );
  b.add(
    'steel_dark',
    pose(box(W + 0.28, 0.04, D + 0.28, 1), { p: [0, H - 0.005, 0] }),
    [0.8, 0.8, 0.8],
    paint,
  );
  // 门上的壁灯
  b.add(
    'steel_dark',
    pose(bevelBox(0.26, 0.09, 0.18, 0.01), { p: [dx + 0.18, head + 0.26, D / 2 + 0.12] }),
    WHITE,
    frame,
  );
  b.glow(
    pose(box(0.22, 0.004, 0.14, 1), { p: [dx + 0.18, head + 0.213, D / 2 + 0.12] }),
    0xffe8c0,
    7,
  );
  // 门头上方的字：凸在压型筋外面
  b.label(
    ['SECURITY CHECKPOINT', 'VISITOR CONTROL', 'PIER 9 SECURITY'][variant % 3]!,
    0.09,
    { p: [0.45, head + 0.2, D / 2 + t / 2 + 0.024] },
    { color: 'navy', distress: 0.25 },
  );
  // 空调外机：背墙外面，离地 0.55 m 托架上
  const acX = 0.75;
  b.add(
    'paint_white',
    pose(bevelBox(0.82, 0.6, 0.28, 0.015), { p: [acX, 0.9, -D / 2 - 0.2] }),
    [0.95, 0.95, 0.93],
    paint,
  );
  b.add(
    'steel_dark',
    pose(cyl(0.2, 0.2, 0.01, 20, false, 1), {
      p: [acX - 0.14, 0.9, -D / 2 - 0.345],
      r: [Math.PI / 2, 0, 0],
    }),
    [0.6, 0.6, 0.6],
    frame,
  );
  for (const x of [acX - 0.3, acX + 0.3]) {
    b.add(
      'steel_dark',
      pose(box(0.04, 0.04, 0.34, 1), { p: [x, 0.58, -D / 2 - 0.19] }),
      WHITE,
      frame,
    );
  }
  // 亭里：靠右墙的桌子（两条腿）、桌上的显示器朝着坐在桌前的人（−x 方向）
  const deskX = W / 2 - 0.35,
    deskTop = 0.73;
  b.add('wood_dark', pose(box(0.55, 0.035, 1.1, 1), { p: [deskX, deskTop, 0.1] }), WHITE, {
    ground: 0,
  });
  for (const x of [deskX - 0.22, deskX + 0.22]) {
    for (const z of [-0.38, 0.58]) {
      b.add(
        'steel_dark',
        pose(cyl(0.018, 0.018, deskTop - plinth, 8, false, 1), {
          p: [x, (deskTop + plinth) / 2, z],
        }),
        WHITE,
        frame,
      );
    }
  }
  b.add(
    'polymer_black',
    pose(box(0.12, 0.012, 0.18, 1), { p: [deskX + 0.1, deskTop + 0.024, 0.1] }),
    WHITE,
    frame,
  );
  b.add(
    'polymer_black',
    pose(box(0.03, 0.12, 0.04, 1), { p: [deskX + 0.1, deskTop + 0.09, 0.1] }),
    WHITE,
    frame,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.035, 0.34, 0.56, 0.008), { p: [deskX + 0.08, deskTop + 0.29, 0.1] }),
    WHITE,
    frame,
  );
  b.glow(
    pose(box(0.004, 0.31, 0.52, 1), { p: [deskX + 0.06, deskTop + 0.29, 0.1] }),
    0x7fa8d0,
    0.8,
  );
  // 椅子：桌前（−x 一侧）
  const chairX = deskX - 0.55;
  b.add(
    'polymer_black',
    pose(bevelBox(0.48, 0.06, 0.46, 0.02), { p: [chairX, 0.58, 0.1] }),
    WHITE,
    frame,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.06, 0.5, 0.44, 0.02), { p: [chairX - 0.22, 0.88, 0.1] }),
    WHITE,
    frame,
  );
  b.add(
    'steel_dark',
    pose(cyl(0.022, 0.022, 0.42, 8, false, 1), { p: [chairX, plinth + 0.21, 0.1] }),
    WHITE,
    frame,
  );
  return b.build(
    [2.6, 2.7, 2.2],
    [collider([-W / 2 - 0.05, 0, -D / 2 - 0.35], [W / 2 + 0.05, H + 0.07, D / 2 + 0.05], 'metal')],
  );
};

/**
 * 一托货（北美 1200 × 1000 托盘，1.0 m 沿 x、1.2 m 沿 z 跨在前后两根横梁上）：三根纵梁、七条面板；
 * 上面是缠膜的纸箱（两层错缝）或四个 200 升钢桶。y 是托盘底面。
 */
const palletLoad = (b: PropBuilder, x: number, y: number, kind: number) => {
  const wood: RGB = [0.95, 0.88, 0.75],
    pw = 1.0,
    pd = 1.2;
  for (const xx of [-pw / 2 + 0.02, 0, pw / 2 - 0.02]) {
    b.add('wood_pallet', pose(box(0.04, 0.09, pd, 1), { p: [x + xx, y + 0.045, 0] }), wood, {
      ground: 0,
    });
  }
  for (let k = 0; k < 7; k += 1) {
    b.add(
      'wood_pallet',
      pose(box(pw, 0.016, 0.12, 1), { p: [x, y + 0.098, -pd / 2 + 0.06 + (k * (pd - 0.12)) / 6] }),
      wood,
      { ground: 0 },
    );
  }
  const top = y + 0.106;
  if (kind === 0) {
    for (let l = 0; l < 2; l += 1) {
      for (let i = 0; i < 2; i += 1) {
        for (let k = 0; k < 3; k += 1) {
          const bx = x - 0.245 + i * 0.49,
            bz = -0.39 + k * 0.39 + (l % 2) * 0.01;
          b.add(
            'cardboard',
            pose(bevelBox(0.48, 0.38, 0.38, 0.006), { p: [bx, top + 0.19 + l * 0.38, bz] }),
            [1, 0.96, 0.9],
            { ground: 0, blotch: 0.3 },
          );
        }
      }
    }
    b.add('glass', pose(box(0.99, 0.78, 1.18, 1), { p: [x, top + 0.39, 0] }), [1.1, 1.1, 1.1], {
      ground: 0,
    });
  } else {
    for (const [dx, dz] of [
      [-0.21, -0.3],
      [0.21, -0.3],
      [-0.21, 0.3],
      [0.21, 0.3],
    ] as const) {
      b.add(
        kind === 1 ? 'paint_blue' : 'paint_green',
        pose(cyl(0.2, 0.2, 0.88, 16, false, 1), { p: [x + dx, top + 0.44, dz] }),
        WHITE,
        { ground: 0, streaks: 0.4 },
      );
    }
  }
  return top + (kind === 0 ? 0.78 : 0.88);
};

/**
 * 托盘货架（一个货位）：两片蓝色立柱框（每片前后两根 110 × 85 mm 冲孔立柱，中间 Z 形斜撑），
 * 三层 135 mm 高的橙色横梁（离地 0.18、1.55、2.92 m），每层两托货；立柱脚是底板加地脚螺栓，前柱脚套一个黄色护脚。
 */
const buildShelfRack = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 137 + 6),
    W = 2.7,
    D = 1.1,
    H = 4.2,
    upW = 0.11,
    upD = 0.085,
    beamH = 0.135,
    blue = {
      ground: 0.3,
      groundH: 0.4,
      streaks: 0.3,
      blotch: 0.25,
      blotchColor: [0.4, 0.4, 0.42] as RGB,
    },
    levels = [0.18, 1.55, 2.92],
    cols: Collider[] = [];
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 - upW / 2);
    for (const sz of [-1, 1]) {
      const z = sz * (D / 2 - upD / 2);
      b.add('paint_blue', pose(box(upW, H, upD, 0.6), { p: [x, H / 2, z] }), WHITE, blue);
      for (let k = 0; k < 52; k += 1) {
        b.add(
          'steel_dark',
          pose(box(0.016, 0.022, 0.002, 1), {
            p: [x, 0.12 + k * 0.078, z + sz * (upD / 2 + 0.001)],
          }),
          [0.4, 0.4, 0.4],
          { ground: 0 },
        );
      }
      b.add('steel_galv', pose(box(0.16, 0.008, 0.14, 1), { p: [x, 0.004, z] }), WHITE, blue);
      cols.push(collider([x - upW / 2, 0, z - upD / 2], [x + upW / 2, H, z + upD / 2], 'metal'));
    }
    const ys = [0.2, 1.0, 1.8, 2.6, 3.4, 4.1];
    for (let i = 0; i < ys.length - 1; i += 1) {
      const z0 = i % 2 === 0 ? -1 : 1;
      b.add(
        'paint_blue',
        rod([x, ys[i]!, z0 * (D / 2 - upD)], [x, ys[i + 1]!, -z0 * (D / 2 - upD)], 0.016, 6),
        WHITE,
        blue,
      );
    }
    for (const y of [0.2, 4.1]) {
      b.add('paint_blue', rod([x, y, -(D / 2 - upD)], [x, y, D / 2 - upD], 0.016, 6), WHITE, blue);
    }
    // 护脚：前柱脚外面一个三面包住的钢护套（正面加两侧），离立柱 15 mm，高 0.45 m
    {
      const zf = D / 2 - upD / 2,
        gw = upW + 0.06,
        gd = upD + 0.04,
        guard = { ground: 0.3, streaks: 0.4, blotch: 0.4 };
      b.add(
        'paint_yellow',
        pose(bevelBox(gw, 0.45, 0.012, 0.004), { p: [x, 0.225, zf + gd / 2] }),
        WHITE,
        guard,
      );
      for (const s2 of [-1, 1]) {
        b.add(
          'paint_yellow',
          pose(bevelBox(0.012, 0.45, gd, 0.004), { p: [x + s2 * (gw / 2), 0.225, zf] }),
          WHITE,
          guard,
        );
      }
    }
  }
  const clear = W - 2 * upW;
  for (const y of levels) {
    for (const sz of [-1, 1]) {
      b.add(
        'paint_orange',
        pose(bevelBox(clear, beamH, 0.055, 0.006), {
          p: [0, y + beamH / 2, sz * (D / 2 - 0.0275)],
        }),
        WHITE,
        {
          ground: 0.2,
          streaks: 0.3,
          blotch: 0.25,
        },
      );
    }
  }
  // 货物：每层两托，按变体和层数换种类，个别空位；托盘底面压在横梁顶上
  levels.forEach((y, li) => {
    for (const [i, x] of [-0.6, 0.6].entries()) {
      const k = (variant + li * 2 + i) % 4;
      if (k === 3 && li > 0) {
        continue;
      }
      const loadTop = palletLoad(b, x, y + beamH, k % 3);
      cols.push(collider([x - 0.5, y, -0.6], [x + 0.5, loadTop, 0.6], 'metal'));
    }
  });
  b.label(
    `A-${10 + variant}`,
    0.07,
    { p: [-0.95, levels[1]! + beamH / 2, D / 2 + 0.001] },
    { color: 'black', font: 'sans', distress: 0.15 },
  );
  return b.build([W, H, D], cols);
};

registerPropPhysics('guard_booth', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`booth|${v}`, () => buildGuardBooth(ctx, v));
});
registerPropPhysics('shelf_rack', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  return cached(`rack|${v}`, () => buildShelfRack(ctx, v));
});
