/**
 * 桶和罐：200 升钢桶、20 升油桶、气瓶架、吨桶（IBC）。
 */
import type { GameContext } from '../../context';
import { registerPropPhysics } from '../../physics';
import { matsOf, type PropOpts } from '../runtime';
import {
  PropBuilder,
  attachLod1,
  bevelBox,
  box,
  cached,
  collider,
  cyl,
  lathe,
  lod1Box,
  pose,
  ring,
  rod,
  smooth,
  type P2,
  type RGB,
} from '../kit';

/** 钢桶的颜色 → 材质库里的漆。 */
const DRUM_PAINT: Record<string, string> = {
  blue: 'paint_blue',
  red: 'paint_red',
  green: 'paint_green',
  yellow: 'paint_yellow',
  orange: 'paint_orange',
  white: 'paint_white',
  grey: 'paint_grey',
  black: 'steel_dark',
};

const WHITE: RGB = [1, 1, 1];
const RUST: RGB = [0.52, 0.3, 0.17];

/**
 * 200 升闭口钢桶（ISO 15750 的外形）：外径 585 mm、高 880 mm。
 * 上下两道卷边（桶底桶顶和桶身卷在一起的厚边），桶身两道滚箍（往外鼓的加强圈），每段之间几道浅的压筋；
 * 桶顶比卷边低一点，两个螺口（2 寸和 3/4 寸）在同一条直径上。
 */
const R = 0.2925;
const H = 0.88;

/** 桶身的回转轮廓：从桶底中心往外，沿外壁往上，到桶顶。 */
const drumProfile = (): P2[] => {
  const p: P2[] = [
    [0.0, 0.004],
    [R - 0.022, 0.004],
    [R - 0.006, 0.0],
    [R + 0.002, 0.006],
    [R + 0.004, 0.018],
    [R + 0.001, 0.028],
    [R - 0.004, 0.034],
  ];
  // 桶身：两道滚箍在 1/3 和 2/3 高度，箍之间各一道浅压筋
  const hoops = [H / 3, (2 * H) / 3],
    ribs = [0.17, 0.5, 0.79],
    events = [
      ...hoops.map((y) => ({ y, w: 0.034, d: 0.009 })),
      ...ribs.map((y) => ({ y, w: 0.014, d: 0.0022 })),
    ].sort((a, b) => a.y - b.y);
  for (const e of events) {
    p.push([R - 0.004, e.y - e.w / 2 - 0.004]);
    p.push([R - 0.004 + e.d * 0.6, e.y - e.w / 4]);
    p.push([R - 0.004 + e.d, e.y]);
    p.push([R - 0.004 + e.d * 0.6, e.y + e.w / 4]);
    p.push([R - 0.004, e.y + e.w / 2 + 0.004]);
  }
  p.push(
    [R - 0.004, H - 0.034],
    [R + 0.001, H - 0.028],
    [R + 0.004, H - 0.018],
    [R + 0.002, H - 0.006],
    [R - 0.006, H],
    [R - 0.014, H - 0.006],
    [R - 0.02, H - 0.016],
    // 桶顶：比卷边低 16 mm，中间略微鼓起
    [R - 0.03, H - 0.016],
    [0.1, H - 0.014],
    [0.0, H - 0.012],
  );
  return p;
};

/** 桶身做一点凹坑：按角度和高度取几个高斯坑，往里压。 */
const dent = (geo: ReturnType<typeof lathe>, seed: number) => {
  const pos = geo.getAttribute('position');
  if (!pos) {
    return geo;
  }
  const r = (k: number) => {
    const s = Math.sin(seed * 12.9898 + k * 78.233) * 43_758.5453;
    return s - Math.floor(s);
  };
  const dents = [0, 1, 2].map((k) => ({
    a: r(k) * Math.PI * 2,
    y: 0.09 + r(k + 3) * 0.6,
    depth: 0.003 + r(k + 6) * 0.008,
    size: 0.06 + r(k + 9) * 0.05,
  }));
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      rad = Math.hypot(x, z);
    // 只压桶身的外壁（卷边和桶顶不动）
    if (rad < R - 0.01 || y < 0.04 || y > H - 0.04) {
      continue;
    }
    const a = Math.atan2(z, x);
    let push = 0;
    for (const d of dents) {
      const da = Math.atan2(Math.sin(a - d.a), Math.cos(a - d.a)) * R,
        dy = y - d.y;
      push += d.depth * Math.exp(-(da * da + dy * dy) / (d.size * d.size));
    }
    const k = (rad - push) / rad;
    pos.setXYZ(i, x * k, y, z * k);
  }
  // 回转体接缝两侧的顶点分开存，按位置合并法线，免得桶身上留一条竖亮线
  return smooth(geo);
};

const buildDrum = (ctx: GameContext, color: string, variant: number) => {
  const b = new PropBuilder(ctx, variant * 31 + color.length),
    paint = DRUM_PAINT[color] ?? 'paint_blue';
  b.add(paint, dent(lathe(drumProfile(), 28), variant + 1), WHITE, {
    ground: 0.45,
    groundH: 0.18,
    streaks: 0.55,
    blotch: 0.45,
    blotchColor: RUST,
    grain: 0.07,
  });
  // 两个螺口：法兰（钢）和螺塞（六角），在桶顶同一条直径上
  const top = H - 0.014;
  for (const [r, at] of [
    [0.034, 0.205],
    [0.02, -0.215],
  ] as const) {
    b.add(
      'steel_worn',
      pose(cyl(r + 0.008, r + 0.01, 0.008, 18), { p: [at, top + 0.003, 0] }),
      WHITE,
      {
        ground: 0,
      },
    );
    b.add('steel_dark', pose(cyl(r, r, 0.012, 6), { p: [at, top + 0.012, 0] }), WHITE, {
      ground: 0,
    });
  }
  // 喷涂：货名和危险品编号（真实的 UN 号；不是危险品的写 NON-HAZ），字贴着桶身弯；浅色桶用黑字
  const face = (deg: number, y: number) => {
    const a = (deg * Math.PI) / 180,
      rr = R - 0.001;
    return { p: [Math.sin(a) * rr, y, Math.cos(a) * rr] as const, r: [0, a, 0] as const };
  };
  const CARGO: [string, string][] = [
    ['LUBE OIL', 'NON-HAZ'],
    ['SOLVENT', 'UN 1993'],
    ['HYDRAULIC FLUID', 'NON-HAZ'],
    ['WASTE OIL', 'UN 3082'],
  ];
  const [word, un] = CARGO[variant % CARGO.length]!,
    ink = color === 'yellow' || color === 'white' || color === 'orange' ? 'black' : 'white';
  b.label(word, 0.05, face(-6, H * 0.56), { color: ink, distress: 0.35 }, R - 0.001);
  b.label(un, 0.034, face(-6, H * 0.47), { color: ink, distress: 0.35 }, R - 0.001);
  if (un === 'UN 1993') {
    b.decal('hazard_flammable', 0.12, face(38, H * 0.52), R - 0.001);
  } else {
    b.decal('rust_run', 0.18, face(52, H * 0.46), R - 0.001);
  }
  return b.build([0.6, H, 0.6], [collider([-0.29, 0, -0.29], [0.29, H, 0.29], 'metal')]);
};

registerPropPhysics('barrel', (ctx: GameContext, opts: PropOpts = {}) => {
  const variant = Math.abs(opts.seed ?? 0) % 4,
    color = opts.color ?? ['blue', 'red', 'green', 'blue'][variant]!;
  return cached(`barrel|${color}|${variant}`, () => buildDrum(ctx, color, variant));
});

/**
 * 20 升油桶（北约式）：宽 345、高 470、厚 165 mm。两片冲压壳在中间焊成一圈凸边，两侧各压一个大 X 形加强筋；
 * 顶上三个并排的提手，前角一个带卡扣的加油口。
 */
const buildJerryCan = (ctx: GameContext, color: string, variant: number) => {
  const b = new PropBuilder(ctx, variant * 41 + 9),
    paint = DRUM_PAINT[color] ?? 'paint_green',
    W = 0.345,
    Hb = 0.41,
    T = 0.165,
    wear = {
      ground: 0.3,
      groundH: 0.08,
      blotch: 0.3,
      blotchColor: [0.45, 0.42, 0.36] as RGB,
      streaks: 0.3,
    };
  b.add(paint, pose(bevelBox(W, Hb, T, 0.022), { p: [0, Hb / 2, 0] }), WHITE, wear);
  // 焊边：一圈比壳大一点的薄框
  b.add(
    paint,
    pose(bevelBox(W + 0.008, Hb + 0.008, 0.012, 0.004), { p: [0, Hb / 2, 0] }),
    [0.92, 0.92, 0.92],
    wear,
  );
  // 两侧的 X 形筋
  const diag = Math.hypot(W - 0.07, Hb - 0.07),
    ang = Math.atan2(Hb - 0.07, W - 0.07);
  for (const s of [-1, 1]) {
    for (const a of [ang, -ang]) {
      b.add(
        paint,
        pose(bevelBox(diag, 0.03, 0.008, 0.003), {
          p: [0, Hb / 2, s * (T / 2 + 0.002)],
          r: [0, 0, a],
        }),
        WHITE,
        wear,
      );
    }
  }
  // 三个提手：立柱加横梁
  for (const x of [-0.09, 0, 0.09]) {
    b.add(paint, pose(bevelBox(0.02, 0.05, 0.03, 0.005), { p: [x, Hb + 0.025, 0] }), WHITE, wear);
    b.add(paint, rod([x - 0.012, Hb + 0.05, 0], [x + 0.012, Hb + 0.05, 0], 0.012, 8), WHITE, wear);
  }
  b.add(paint, rod([-0.11, Hb + 0.05, 0], [0.11, Hb + 0.05, 0], 0.011, 8), WHITE, wear);
  // 加油口：斜着的短管、盖子和卡扣
  const sx = W / 2 - 0.04;
  b.add(
    'steel_worn',
    pose(cyl(0.024, 0.026, 0.03, 16), { p: [sx, Hb + 0.012, 0], r: [0, 0, -0.35] }),
    WHITE,
    { ground: 0 },
  );
  b.add(
    paint,
    pose(cyl(0.03, 0.03, 0.022, 16), { p: [sx + 0.008, Hb + 0.034, 0], r: [0, 0, -0.35] }),
    WHITE,
    wear,
  );
  b.add(
    'steel_worn',
    pose(bevelBox(0.012, 0.06, 0.016, 0.003), { p: [sx - 0.03, Hb + 0.03, 0], r: [0, 0, 0.5] }),
    WHITE,
    { ground: 0 },
  );
  b.label(
    ['DIESEL', 'PETROL', 'WATER'][variant % 3]!,
    0.035,
    { p: [0, Hb * 0.72, T / 2 + 0.008] },
    { color: 'white', distress: 0.55 },
  );
  return b.build(
    [0.35, 0.47, 0.17],
    [collider([-0.175, 0, -0.085], [0.175, 0.47, 0.085], 'metal')],
  );
};

registerPropPhysics('jerry_can', (ctx: GameContext, opts: PropOpts = {}) => {
  const variant = Math.abs(opts.seed ?? 0) % 3,
    color = opts.color ?? ['green', 'red', 'green'][variant]!;
  return cached(`jerry|${color}|${variant}`, () => buildJerryCan(ctx, color, variant));
});

/**
 * 气瓶：外径 220 mm、高 1.35 m 的钢瓶，瓶肩是半球，肩上刷气体的识别色（EN 1089-3：氧白、氮黑、二氧化碳灰、
 * 乙炔栗色），顶上瓶阀和护帽。
 */
const GASES: { body: string; shoulder: string; tone: RGB; name: string }[] = [
  { body: 'paint_grey', shoulder: 'paint_white', tone: WHITE, name: 'OXYGEN' },
  { body: 'paint_grey', shoulder: 'steel_dark', tone: WHITE, name: 'NITROGEN' },
  { body: 'paint_grey', shoulder: 'paint_grey', tone: [0.75, 0.75, 0.78], name: 'CO2' },
  { body: 'paint_red', shoulder: 'paint_red', tone: [0.55, 0.32, 0.3], name: 'ACETYLENE' },
];

const addCylinder = (b: PropBuilder, x: number, z: number, gas: (typeof GASES)[number]) => {
  const r = 0.11,
    h = 1.35,
    body: P2[] = [
      [0, 0.01],
      [r - 0.015, 0.01],
      [r, 0.03],
      [r, h - r - 0.12],
    ],
    shoulder: P2[] = [[r, h - r - 0.12]];
  for (let k = 1; k <= 8; k += 1) {
    const a = (k / 8) * (Math.PI / 2);
    shoulder.push([Math.cos(a) * r + (k === 8 ? 0.03 : 0), h - r - 0.12 + Math.sin(a) * r * 0.9]);
  }
  shoulder.push([0.03, h - 0.12]);
  const wear = {
    ground: 0.35,
    groundH: 0.25,
    streaks: 0.4,
    blotch: 0.25,
    blotchColor: [0.5, 0.42, 0.36] as RGB,
  };
  b.add(
    gas.body,
    pose(lathe(body, 18), { p: [x, 0, z] }),
    gas.body === gas.shoulder ? gas.tone : WHITE,
    wear,
  );
  b.add(gas.shoulder, pose(lathe(shoulder, 18), { p: [x, 0, z] }), gas.tone, wear);
  // 底座环、瓶阀、护帽
  b.add('steel_dark', pose(cyl(r + 0.004, r + 0.006, 0.05, 28), { p: [x, 0.025, z] }), WHITE, {
    ground: 0.3,
  });
  b.add('brass', pose(cyl(0.02, 0.022, 0.07, 12), { p: [x, h - 0.09, z] }), WHITE, { ground: 0 });
  b.add(
    'brass',
    pose(cyl(0.012, 0.012, 0.05, 8), { p: [x + 0.03, h - 0.08, z], r: [0, 0, Math.PI / 2] }),
    WHITE,
    { ground: 0 },
  );
  b.add(
    'steel_dark',
    pose(
      lathe(
        // 轮廓从下往上走（回转体的面朝轮廓前进方向的右手边，也就是朝外）
        [
          [0.05, h - 0.13],
          [0.065, h - 0.12],
          [0.068, h - 0.06],
          [0.06, h - 0.02],
          [0.0, h - 0.02],
        ],
        18,
      ),
      { p: [x, 0, z] },
    ),
    WHITE,
    {
      ground: 0,
    },
  );
};

/**
 * 气瓶架：一块底板、两根立柱（后面斜撑）、三道横梁，三个气瓶并排靠着，腰上和肩下各一根链子从一根立柱绕过瓶子前面
 * 拉到另一根。立柱顶上一块小牌子贴易燃标志。
 */
const buildGasCylinders = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 43 + 2),
    frame = { ground: 0.4, groundH: 0.2, streaks: 0.3 },
    gap = 0.25,
    xs = [-gap, 0, gap],
    post = 0.4,
    back = -0.17;
  b.add('steel_galv', pose(box(0.88, 0.03, 0.44), { p: [0, 0.015, 0] }), WHITE, frame);
  for (const x of [-post, post]) {
    b.add(
      'steel_galv',
      pose(bevelBox(0.05, 1.48, 0.05, 0.005), { p: [x, 0.77, back] }),
      WHITE,
      frame,
    );
    b.add('steel_galv', rod([x, 0.03, -0.21], [x, 0.45, back], 0.013, 6), WHITE, frame);
  }
  for (const y of [0.5, 1.05, 1.48]) {
    b.add('steel_galv', pose(bevelBox(0.85, 0.04, 0.03, 0.004), { p: [0, y, back] }), WHITE, frame);
  }
  xs.forEach((x, i) => addCylinder(b, x, 0, GASES[(i + variant) % GASES.length]!));
  // 链子：从立柱出来，绕到瓶子前面（离瓶面 1 cm）横着拉过去，再回到另一根立柱
  // 链子中线离瓶心 13.5 cm：链环（半宽 1.7 cm）的内沿也在瓶面外面
  const front = 0.135;
  for (const y of [0.6, 1.1]) {
    const n = 26;
    for (let k = 0; k < n; k += 1) {
      const t = k / (n - 1),
        x = -post + t * 2 * post,
        edge = Math.min(1, Math.min(t, 1 - t) / 0.12),
        z = back + (front - back) * Math.sin((edge * Math.PI) / 2);
      b.add(
        'steel_bare',
        pose(ring(0.014, 0.003, 6, 3), {
          p: [x, y - edge * 0.015, z],
          // 相邻两节互相垂直：一节平躺，下一节绕链子走向（x）立起来
          r: [(k % 2) * (Math.PI / 2), 0, 0],
        }),
        [0.85, 0.85, 0.85],
        { ground: 0 },
      );
    }
  }
  // 立柱顶上的牌子
  b.add(
    'paint_white',
    pose(box(0.16, 0.16, 0.006), { p: [post - 0.05, 1.36, back + 0.03] }),
    WHITE,
    {
      ground: 0,
    },
  );
  b.decal('hazard_flammable', 0.14, { p: [post - 0.05, 1.36, back + 0.034] });
  xs.forEach((x, i) =>
    b.label(
      GASES[(i + variant) % GASES.length]!.name,
      0.03,
      { p: [x, 0.9, 0.111] },
      { color: 'black', distress: 0.15 },
      0.111,
    ),
  );
  return b.build([0.9, 1.6, 0.5], [collider([-0.45, 0, -0.25], [0.45, 1.6, 0.25], 'metal')]);
};

registerPropPhysics('gas_cylinders', (ctx: GameContext, opts: PropOpts = {}) => {
  const variant = Math.abs(opts.seed ?? 0) % 4;
  return cached(`gas|${variant}`, () => buildGasCylinders(ctx, variant));
});

/**
 * 吨桶（IBC，1000 升）：1200 × 1000 的钢托盘底座，上面一个半透明白色塑料内胆（倒圆角、四周压几道横筋），
 * 外面一圈镀锌管焊的网格笼。顶上一个大螺盖，正面底下一个带手柄的球阀。笼子上挂一块铭牌。
 */
const buildIbc = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 47 + 5),
    W = 1.2,
    D = 1.0,
    TOP = 1.16,
    base = 0.15,
    galv = {
      ground: 0.4,
      groundH: 0.2,
      streaks: 0.35,
      blotch: 0.3,
      blotchColor: [0.55, 0.45, 0.35] as RGB,
    };
  // 底座：钢板面，四角和长边中间六只脚，脚底下沿短边（z）各一条滑橇，叉车从四面都能插
  b.add('steel_galv', pose(box(W, 0.035, D), { p: [0, base - 0.0175, 0] }), WHITE, galv);
  for (const x of [-W / 2 + 0.06, 0, W / 2 - 0.06]) {
    b.add(
      'steel_galv',
      pose(bevelBox(0.11, 0.025, D, 0.005), { p: [x, 0.0125, 0] }),
      [0.88, 0.88, 0.88],
      galv,
    );
    for (const z of [-D / 2 + 0.07, D / 2 - 0.07]) {
      b.add(
        'steel_galv',
        pose(bevelBox(0.11, base - 0.06, 0.14, 0.005), { p: [x, 0.025 + (base - 0.06) / 2, z] }),
        [0.9, 0.9, 0.9],
        galv,
      );
    }
  }
  // 内胆（倒角 6 cm）
  const bevel = 0.06;
  const fill = 0.55 + (variant % 3) * 0.15,
    tankW = W - 0.08,
    tankD = D - 0.08,
    tankH = TOP - base - 0.04;
  b.add(
    'paint_white',
    pose(bevelBox(tankW, tankH, tankD, bevel), { p: [0, base + tankH / 2, 0] }),
    [1.45, 1.45, 1.38],
    {
      ground: 0,
      streaks: 0.25,
      blotch: 0.08,
      blotchColor: [0.8, 0.75, 0.6],
    },
  );
  // 液面：内胆上透出来的一条暗带（两条交叉的带子，避开内胆的圆角）
  for (const [bw, bd] of [
    [tankW + 0.004, tankD - 2 * bevel],
    [tankW - 2 * bevel, tankD + 0.004],
  ] as const) {
    b.add(
      'paint_white',
      pose(box(bw, 0.012, bd), { p: [0, base + tankH * fill, 0] }),
      [0.62, 0.6, 0.55],
      { ground: 0 },
    );
  }
  // 顶盖和阀门
  b.add(
    'paint_white',
    pose(cyl(0.09, 0.09, 0.04, 24), { p: [0, TOP - 0.02, 0] }),
    [0.9, 0.9, 0.88],
    {
      ground: 0,
    },
  );
  b.add('paint_white', pose(cyl(0.075, 0.075, 0.05, 12), { p: [0, TOP, 0] }), [0.85, 0.85, 0.82], {
    ground: 0,
  });
  b.add(
    'plastic_grey',
    pose(cyl(0.045, 0.045, 0.12, 16), {
      p: [0, base + 0.08, D / 2 - 0.02],
      r: [Math.PI / 2, 0, 0],
    }),
    [0.9, 0.9, 0.85],
    {
      ground: 0,
    },
  );
  b.add(
    'plastic_red',
    pose(bevelBox(0.16, 0.025, 0.03, 0.006), { p: [0, base + 0.13, D / 2 + 0.03] }),
    WHITE,
    { ground: 0 },
  );
  // 网格笼：四面竖管、几道横管、顶上一圈和两根横梁
  const tube = 0.0135,
    levels = [base + 0.02, base + 0.27, base + 0.52, base + 0.77, TOP - 0.01];
  for (const y of levels) {
    for (const [a, c] of [
      [
        [-W / 2, y, -D / 2],
        [W / 2, y, -D / 2],
      ],
      [
        [W / 2, y, -D / 2],
        [W / 2, y, D / 2],
      ],
      [
        [W / 2, y, D / 2],
        [-W / 2, y, D / 2],
      ],
      [
        [-W / 2, y, D / 2],
        [-W / 2, y, -D / 2],
      ],
    ] as const) {
      b.add('steel_galv', rod(a, c, tube, 6), WHITE, galv);
    }
  }
  const vert = (x: number, z: number) =>
    b.add('steel_galv', rod([x, base, z], [x, TOP, z], tube, 6), WHITE, galv);
  for (let i = 0; i <= 6; i += 1) {
    const x = -W / 2 + (i * W) / 6;
    vert(x, -D / 2);
    if (Math.abs(x) > 0.15) {
      vert(x, D / 2);
    }
  }
  for (let i = 1; i < 5; i += 1) {
    const z = -D / 2 + (i * D) / 5;
    vert(-W / 2, z);
    vert(W / 2, z);
  }
  for (const x of [-W / 6, W / 6]) {
    b.add('steel_galv', rod([x, TOP, -D / 2], [x, TOP, D / 2], tube, 6), WHITE, galv);
  }
  b.add(
    'aluminium',
    pose(box(0.2, 0.12, 0.004), { p: [0.35, base + 0.62, D / 2 + 0.014] }),
    WHITE,
    { ground: 0 },
  );
  // 内胆正面的刻度和容量（模压在塑料上，颜色浅）
  b.label(
    `${['DEMIN WATER', 'GLYCOL', 'ADBLUE'][variant % 3]} · 1000 L`,
    0.045,
    { p: [0.12, base + 0.83, D / 2 - 0.035] },
    {
      color: 'navy',
      distress: 0.4,
    },
  );
  b.label(
    '31HA1/Y',
    0.025,
    { p: [0.35, base + 0.64, D / 2 + 0.018] },
    { color: 'black', font: 'sans', distress: 0.2 },
  );
  b.decal('hazard_general', 0.13, { p: [-0.3, base + 0.5, D / 2 - 0.035] });
  return b.build([W, TOP, D], [collider([-W / 2, 0, -D / 2], [W / 2, TOP, D / 2], 'metal')]);
};

registerPropPhysics('ibc_tote', (ctx: GameContext, opts: PropOpts = {}) => {
  const variant = Math.abs(opts.seed ?? 0) % 3;
  const group = cached(`ibc|${variant}`, () => buildIbc(ctx, variant));
  return attachLod1(
    group,
    matsOf(ctx).get('paint_white', { vertexColors: true }),
    lod1Box(1.2, 1.16, 1.0, 0, 0.78, 0.92),
  );
});
