/**
 * 场地大门：悬臂式推拉门（停在开着的位置）和门洞两侧的门柱。
 * 尺寸按常见的悬臂推拉门：门扇 80 × 80 方管框、门洞 6 m 外加 0.6 m 搭接，尾部配重段约门洞的 30%，
 * 底梁卡在两个滚轮小车上，顶部由导向柱上的一对滚轮扶住；门柱 200 × 200 方管，下面 1.2 m 套黄黑警示套。
 */
import type { GameContext } from '../../context';
import { registerPropPhysics } from '../../physics';
import type { PropOpts } from '../runtime';
import { PropBuilder, bevelBox, box, cached, collider, cyl, pose, rod, type RGB } from '../kit';

const WHITE: RGB = [1, 1, 1];
const CONCRETE: RGB = [0.88, 0.86, 0.82];
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;
const GALV = {
  ground: 0.35,
  groundH: 0.3,
  streaks: 0.4,
  blotch: 0.3,
  blotchColor: [0.55, 0.47, 0.38] as RGB,
};

/**
 * 推拉门的尺寸（局部坐标）：门扇沿 x 从 X0 到 X1，配重段在 X0..JOINT，挂网段在 JOINT..X1（门头在 X1）；
 * 底梁 BEAM 宽 × 高、底面在 BEAM_Y；框管截面 TUBE；顶管顶面在 TOP。
 */
const INFILL = 6.6;
const TAIL = 1.9;
const LEAF_H = 2.1;
const SLIDE_L = INFILL + TAIL;
const X0 = -SLIDE_L / 2;
const JOINT = X0 + TAIL;
const X1 = SLIDE_L / 2;
const BEAM = { w: 0.1, h: 0.13 };
const BEAM_Y = 0.16;
const FRAME_Y = BEAM_Y + BEAM.h;
const TOP = FRAME_Y + LEAF_H;
const TUBE = 0.08;
/** 导向柱：离门头的距离、偏向里侧（+z）多少、高。 */
const GUIDE = { x: X1 - 0.95, z: 0.16, h: TOP + 0.08 };

/** 门扇的骨架：底梁、顶管、三根立管，配重段的斜撑和竖撑，挂网段的中横管。 */
const leafFrame = (b: PropBuilder) => {
  const galv = (geo: ReturnType<typeof box>) => b.add('steel_galv', geo, WHITE, GALV);
  galv(pose(box(SLIDE_L, BEAM.h, BEAM.w, Infinity), { p: [0, BEAM_Y + BEAM.h / 2, 0] }));
  galv(pose(box(SLIDE_L, TUBE, TUBE, Infinity), { p: [0, TOP - TUBE / 2, 0] }));
  for (const x of [JOINT, JOINT + INFILL / 2, X1 - TUBE / 2]) {
    galv(
      pose(box(TUBE, LEAF_H - TUBE, TUBE, Infinity), { p: [x, FRAME_Y + (LEAF_H - TUBE) / 2, 0] }),
    );
  }
  galv(rod([X0 + 0.05, FRAME_Y, 0], [JOINT, TOP - TUBE, 0], 0.03, 6));
  galv(rod([X0 + 0.05, FRAME_Y, 0], [X0 + 0.05, TOP - TUBE, 0], 0.03, 6));
  galv(
    pose(box(INFILL, 0.05, 0.05, Infinity), { p: [JOINT + INFILL / 2, FRAME_Y + LEAF_H * 0.5, 0] }),
  );
};

/** 挂网段：中立管两边两片网；门头一块黄黑警示板（关门时最先碰到门柱）；里侧一块警示牌。 */
const leafInfill = (b: PropBuilder) => {
  const meshH = LEAF_H - TUBE * 1.6;
  for (const [a, c] of [
    [JOINT + TUBE / 2, JOINT + INFILL / 2 - TUBE / 2],
    [JOINT + INFILL / 2 + TUBE / 2, X1 - TUBE],
  ] as const) {
    b.add(
      'chainlink',
      pose(box(c - a, meshH, 0.002, 3), { p: [(a + c) / 2, FRAME_Y + meshH / 2 + 0.01, 0.012] }),
      WHITE,
      { ground: 0.25, groundH: 0.3 },
    );
  }
  b.add(
    'hazard_stripes',
    pose(box(0.03, LEAF_H + BEAM.h, 0.14, Infinity), {
      p: [X1 + 0.015, BEAM_Y + (LEAF_H + BEAM.h) / 2, 0],
    }),
    WHITE,
    { ground: 0.3, streaks: 0.3 },
  );
  const plate = { w: 0.9, h: 0.42, x: JOINT + INFILL * 0.72, y: 1.45 };
  b.add(
    'paint_white',
    pose(bevelBox(plate.w, plate.h, 0.006, 0.002), { p: [plate.x, plate.y, 0.03] }),
    WHITE,
    { ground: 0, streaks: 0.5 },
  );
  b.label('SLIDING GATE', 0.08, { p: [plate.x, plate.y + 0.08, 0.034] }, { color: 'red' });
  b.label('KEEP CLEAR', 0.08, { p: [plate.x, plate.y - 0.08, 0.034] }, { color: 'black' });
};

/** 一个滚轮小车：混凝土墩、底板、车体、四个轮子（露在底梁两侧）。 */
const carriage = (b: PropBuilder, x: number) => {
  b.add('concrete', pose(bevelBox(0.62, 0.1, 0.5, 0.012), { p: [x, 0.05, 0] }), CONCRETE, {
    ground: 0.3,
  });
  b.add('steel_dark', pose(box(0.4, 0.012, 0.3, Infinity), { p: [x, 0.106, 0] }), WHITE, {
    ground: 0.2,
  });
  b.add(
    'steel_dark',
    pose(bevelBox(0.3, 0.05, BEAM.w - 0.02, 0.005), { p: [x, 0.137, 0] }),
    WHITE,
    { ground: 0 },
  );
  for (const dx of [-0.09, 0.09]) {
    for (const s of [-1, 1]) {
      b.add(
        'rubber',
        pose(cyl(0.024, 0.024, 0.018, 10, false, 1), {
          p: [x + dx, BEAM_Y + 0.006, s * (BEAM.w / 2 - 0.012)],
          r: [Math.PI / 2, 0, 0],
        }),
        WHITE,
        { ground: 0 },
      );
    }
  }
};

/** 导向柱：方管立在里侧（+z），顶上一道横担，一对尼龙滚轮夹着顶管；脚下一块混凝土墩。 */
const guidePost = (b: PropBuilder) => {
  const { x, z, h } = GUIDE;
  b.add('steel_galv', pose(box(0.1, h, 0.1, Infinity), { p: [x, h / 2, z] }), WHITE, GALV);
  b.add(
    'steel_galv',
    pose(box(0.1, 0.02, 0.3, Infinity), { p: [x, TOP + 0.07, z / 2 - 0.02] }),
    WHITE,
    GALV,
  );
  for (const s of [-1, 1]) {
    b.add(
      'plastic_grey',
      pose(cyl(0.035, 0.035, 0.06, 12, false, 1), {
        p: [x, TOP - TUBE / 2, s * (TUBE / 2 + 0.036)],
      }),
      WHITE,
      { ground: 0 },
    );
  }
  b.add('concrete', pose(bevelBox(0.3, 0.08, 0.3, 0.01), { p: [x, 0.04, z] }), CONCRETE, {
    ground: 0.3,
  });
};

/**
 * 推拉门，建成开着的样子：局部 +x 是关门时门扇走的方向，门头在 +x 一头。
 * 滚轮小车和导向柱固定在门洞旁边的地上，门开着时它们在门头附近；关门时门扇从它们上面滑过去，配重段停在它们上面。
 * 局部 +z 是场地里侧：警示牌、导向柱都在这一侧。
 */
const buildSlideGate = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 61 + 13);
  leafFrame(b);
  leafInfill(b);
  for (const x of [X1 - 0.5, X1 - 2.3]) carriage(b, x);
  guidePost(b);
  const { x, z, h } = GUIDE;
  return b.build(
    [SLIDE_L, TOP, 0.4],
    [
      collider([X0, 0, -0.07], [X1 + 0.03, TOP, 0.07], 'metal'),
      collider([x - 0.06, 0, z - 0.06], [x + 0.06, h, z + 0.06], 'metal'),
    ],
  );
};

const POST = { s: 0.2, h: 3.2, sleeve: 1.2 };

/** 门柱的脚：混凝土包脚、底板、四颗地脚螺栓。 */
const postFoot = (b: PropBuilder) => {
  b.add('concrete', pose(bevelBox(0.6, 0.06, 0.6, 0.01), { p: [0, 0.03, 0] }), [0.86, 0.84, 0.8], {
    ground: 0.3,
  });
  b.add('steel_dark', pose(box(0.38, 0.02, 0.38, Infinity), { p: [0, 0.07, 0] }), WHITE, {
    ground: 0.3,
  });
  for (const dx of [-0.14, 0.14]) {
    for (const dz of [-0.14, 0.14]) {
      b.add(
        'steel_bare',
        pose(cyl(0.014, 0.014, 0.03, 6, false, 1), { p: [dx, 0.095, dz] }),
        WHITE,
        {
          ground: 0,
        },
      );
    }
  }
};

/** 卡座：+x 一侧两块竖板夹出一道槽，槽底一条橡胶垫，门头推进来卡住。 */
const postCatch = (b: PropBuilder) => {
  const { s } = POST;
  for (const dz of [-0.07, 0.07]) {
    b.add(
      'steel_dark',
      pose(box(0.12, 0.5, 0.012, Infinity), { p: [s / 2 + 0.06, 1.1, dz] }),
      WHITE,
      {
        ground: 0,
      },
    );
  }
  b.add('rubber', pose(box(0.012, 0.46, 0.12, Infinity), { p: [s / 2 + 0.006, 1.1, 0] }), WHITE, {
    ground: 0,
  });
};

/** 门柱：200 方管立在底板上，顶上封板，下面套警示套；接门的那根多一个卡座（withCatch）。 */
const buildGatePost = (ctx: GameContext, variant: number, withCatch: boolean) => {
  const b = new PropBuilder(ctx, variant * 37 + 3),
    { s, h, sleeve } = POST;
  postFoot(b);
  b.add(
    'steel_dark',
    pose(box(s, h - 0.08, s, Infinity), { p: [0, 0.08 + (h - 0.08) / 2, 0] }),
    WHITE,
    {
      ground: 0.4,
      groundH: 0.4,
      streaks: 0.45,
    },
  );
  b.add(
    'steel_dark',
    pose(box(s + 0.02, 0.012, s + 0.02, Infinity), { p: [0, h + 0.006, 0] }),
    WHITE,
    {
      ground: 0,
    },
  );
  b.add(
    'hazard_stripes',
    pose(box(s + 0.012, sleeve, s + 0.012, Infinity), { p: [0, 0.08 + sleeve / 2, 0] }),
    WHITE,
    { ground: 0.4, groundH: 0.3, streaks: 0.3 },
  );
  if (withCatch) postCatch(b);
  const reach = withCatch ? 0.12 : 0;
  return b.build(
    [0.6, h, 0.6],
    [collider([-s / 2, 0, -s / 2], [s / 2 + reach, h, s / 2], 'metal')],
  );
};

registerPropPhysics('slide_gate', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2);
  return cached(`slide_gate|${v}`, () => buildSlideGate(ctx, v));
});
registerPropPhysics('gate_post', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2),
    withCatch = opts.catch !== 0;
  return cached(`gate_post|${v}|${withCatch}`, () => buildGatePost(ctx, v, withCatch));
});
