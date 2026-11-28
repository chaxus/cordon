/**
 * 能开能推的设备：叉车、前装式垃圾箱、工具车。
 */
import type { BufferGeometry } from '../../three/binds';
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
  lathe,
  ring,
  pose,
  rod,
  slab,
  type Collider,
  type P2,
  type RGB,
} from '../kit';

const WHITE: RGB = [1, 1, 1];
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

/**
 * 充气轮胎（中心在原点，轴沿 z）：外径 d、宽 w，胎面横纹，轮辋和轮毂螺母。
 */
const wheel = (
  b: PropBuilder,
  at: [number, number, number],
  d: number,
  w: number,
  rimColor: RGB,
) => {
  const r = d / 2,
    rim = r * 0.55,
    tyre: P2[] = [
      [rim, -w / 2 + 0.01],
      [rim + 0.02, -w / 2],
      [r - 0.03, -w / 2 - 0.004],
      [r, -w / 2 + 0.03],
      [r, w / 2 - 0.03],
      [r - 0.03, w / 2 + 0.004],
      [rim + 0.02, w / 2],
      [rim, w / 2 - 0.01],
    ];
  const put = (geo: BufferGeometry) => pose(pose(geo, { r: [Math.PI / 2, 0, 0] }), { p: at });
  b.add('tire', put(lathe(tyre, 22)), [0.9, 0.9, 0.9], {
    ground: 0.3,
    groundH: 0.2,
    blotch: 0.4,
    blotchColor: [0.7, 0.65, 0.58],
  });
  // 胎面横纹：一圈短横条
  for (let k = 0; k < 18; k += 1) {
    const a = (k / 18) * Math.PI * 2;
    b.add(
      'tire',
      pose(box(0.03, 0.012, w * 0.8, 1), {
        p: [at[0] + Math.cos(a) * (r + 0.004), at[1] + Math.sin(a) * (r + 0.004), at[2]],
        r: [0, 0, a + Math.PI / 2],
      }),
      [0.8, 0.8, 0.8],
      {
        ground: 0,
      },
    );
  }
  // 轮辋：两面的盘
  for (const s of [-1, 1]) {
    b.add(
      'paint_white',
      pose(cyl(rim, rim, 0.01, 18, false, 1), {
        p: [at[0], at[1], at[2] + s * (w / 2 - 0.01)],
        r: [Math.PI / 2, 0, 0],
      }),
      rimColor,
      { ground: 0, streaks: 0.4 },
    );
  }
  b.add(
    'steel_dark',
    pose(cyl(rim * 0.35, rim * 0.35, w + 0.01, 10, false, 1), { p: at, r: [Math.PI / 2, 0, 0] }),
    WHITE,
    { ground: 0 },
  );
};

/**
 * 叉车（2.5 吨级平衡重式、液化气）：轴距 1.6 m，前轮 7.00-12（外径 0.67 m）、后轮 6.00-9（0.54 m），车宽 1.15 m。
 * 车身黄漆，后面一大块圆角配重（上面黄黑斜纹）、配重上横放一个液化气瓶；驾驶位一个座椅、方向盘、仪表；
 * 顶上护顶架（四根立柱、格栅顶棚、黄色警示灯）；前面门架（两根外槽钢立柱、内门架、链条），货叉架和挡货架、两根 L 形货叉。
 * 货叉朝 +x，最前端到 x = 1.7。forksUp 0..1：货叉架升起 0..1.8 m（内门架跟着升一半）。
 */
const buildForklift = (ctx: GameContext, forksUp: number, variant: number) => {
  const b = new PropBuilder(ctx, variant * 139 + 5),
    yellow = {
      ground: 0.35,
      groundH: 0.4,
      streaks: 0.5,
      blotch: 0.4,
      blotchColor: [0.4, 0.33, 0.25] as RGB,
    },
    steel = { ground: 0.2, streaks: 0.4, blotch: 0.3, blotchColor: [0.5, 0.35, 0.25] as RGB },
    W = 1.15,
    front = 0.33,
    rear = -1.27,
    lift = forksUp * 1.8,
    cols: Collider[] = [];
  // 轮子
  for (const s of [-1, 1]) {
    wheel(b, [front, 0.335, s * (W / 2 - 0.09)], 0.67, 0.17, [1.0, 0.85, 0.2]);
    wheel(b, [rear, 0.27, s * (W / 2 - 0.08)], 0.54, 0.14, [1.0, 0.85, 0.2]);
  }
  // 车身：底盘和两侧护板（侧面轮廓挤出），中间驾驶舱地板
  const side: P2[] = [
    [-1.45, 0.25],
    [0.55, 0.25],
    [0.62, 0.5],
    [0.55, 1.02],
    [0.05, 1.05],
    [-0.35, 1.0],
    [-0.62, 1.1],
    [-1.45, 1.1],
  ];
  b.add('paint_yellow', pose(slab(side, W - 0.36, 0.02), {}), WHITE, yellow);
  // 轮拱：两侧挡泥罩
  for (const s of [-1, 1]) {
    b.add(
      'paint_yellow',
      pose(bevelBox(0.8, 0.05, 0.2, 0.01), { p: [front, 0.72, s * (W / 2 - 0.09)] }),
      WHITE,
      yellow,
    );
  }
  // 配重：后部一大块圆角铸铁，上面喷黄黑斜纹
  // 后轮顶在 y 0.54，配重在 y 0.6 以上整宽，下面只有车身宽，让出两侧轮拱
  const cw: P2[] = [];
  for (let k = 0; k <= 8; k += 1) {
    const a = Math.PI / 2 + (k / 8) * Math.PI;
    cw.push([Math.cos(a) * 0.38, 0.75 + Math.sin(a) * 0.48]);
  }
  const arch = 0.6,
    cut = -Math.sqrt(1 - ((arch - 0.75) / 0.48) ** 2) * 0.38,
    upper: P2[] = [...cw.filter(([, y]) => y > arch), [cut, arch], [0, arch]];
  b.add(
    'paint_yellow',
    pose(slab(upper, W, 0.03), { p: [-1.32, 0, 0] }),
    [0.92, 0.92, 0.92],
    yellow,
  );
  b.add(
    'paint_yellow',
    pose(slab(cw, W - 0.36, 0.03), { p: [-1.32, 0, 0] }),
    [0.92, 0.92, 0.92],
    yellow,
  );
  b.add('hazard_stripes', pose(box(0.012, 0.2, W - 0.1, 1), { p: [-1.706, 0.76, 0] }), WHITE, {
    ground: 0,
    streaks: 0.4,
  });
  // 液化气瓶：横放在配重上方的托架里，轴沿 z
  b.add(
    'paint_white',
    pose(
      lathe(
        [
          [0.0, -0.42],
          [0.12, -0.42],
          [0.155, -0.36],
          [0.155, 0.36],
          [0.12, 0.42],
          [0.0, 0.42],
        ],
        16,
      ),
      { p: [-1.22, 1.45, 0], r: [Math.PI / 2, 0, 0] },
    ),
    [0.85, 0.85, 0.82],
    {
      ground: 0,
      streaks: 0.4,
    },
  );
  b.add(
    'brass',
    pose(cyl(0.025, 0.025, 0.08, 8, false, 1), { p: [-1.22, 1.45, 0.46], r: [Math.PI / 2, 0, 0] }),
    WHITE,
    { ground: 0 },
  );
  // 两个鞍座立在车身顶面（y 1.1），托着气瓶底（y 1.295）
  for (const z of [-0.3, 0.3]) {
    b.add('steel_dark', pose(box(0.28, 0.195, 0.04, 1), { p: [-1.22, 1.1975, z] }), WHITE, steel);
  }
  // 驾驶位：座椅、方向盘、仪表台
  b.add('polymer_black', pose(bevelBox(0.48, 0.1, 0.5, 0.03), { p: [-0.75, 1.15, 0] }), WHITE, {
    ground: 0,
  });
  b.add(
    'polymer_black',
    pose(bevelBox(0.1, 0.48, 0.48, 0.03), { p: [-0.98, 1.42, 0], r: [0, 0, 0.15] }),
    WHITE,
    { ground: 0 },
  );
  b.add(
    'paint_yellow',
    pose(bevelBox(0.25, 0.32, W - 0.4, 0.02), { p: [0.3, 1.2, 0] }),
    WHITE,
    yellow,
  );
  b.add('steel_dark', rod([0.25, 1.3, 0], [0.08, 1.48, 0], 0.025, 8), WHITE, steel);
  // 方向盘：盘面垂直于转向柱（柱子朝 −x 上方斜 0.76 rad），盘圈、轮毂、三根辐条
  const tilt = 0.76,
    wc: [number, number, number] = [0.06, 1.5, 0],
    u: [number, number, number] = [Math.cos(tilt), Math.sin(tilt), 0];
  b.add('polymer_black', pose(ring(0.16, 0.013, 20, 6), { p: wc, r: [0, 0, tilt] }), WHITE, {
    ground: 0,
  });
  b.add(
    'polymer_black',
    pose(cyl(0.035, 0.035, 0.04, 10, false, 1), { p: wc, r: [0, 0, tilt] }),
    WHITE,
    { ground: 0 },
  );
  for (const t of [Math.PI / 2, (7 * Math.PI) / 6, (11 * Math.PI) / 6]) {
    const end: [number, number, number] = [
      wc[0] + 0.155 * Math.cos(t) * u[0],
      wc[1] + 0.155 * Math.cos(t) * u[1],
      0.155 * Math.sin(t),
    ];
    b.add('polymer_black', rod(wc, end, 0.008, 5), WHITE, { ground: 0 });
  }
  // 护顶架：四根立柱、顶框和格栅
  // 立柱立在车身两侧护板上（护板在 z ±0.395），往里收一点
  const gTop = 2.12,
    postZ = 0.37,
    posts: [number, number][] = [
      [-1.0, 1.1],
      [0.42, 1.04],
    ];
  for (const [x, y0] of posts) {
    for (const s of [-1, 1]) {
      b.add(
        'steel_dark',
        pose(box(0.07, gTop - y0, 0.06, 0.4), { p: [x, (gTop + y0) / 2, s * postZ] }),
        WHITE,
        steel,
      );
    }
  }
  b.add(
    'steel_dark',
    pose(bevelBox(1.5, 0.06, 2 * postZ + 0.1, 0.01), { p: [-0.29, gTop, 0] }),
    WHITE,
    steel,
  );
  for (let k = 0; k < 7; k += 1) {
    b.add(
      'steel_dark',
      pose(box(0.03, 0.02, 2 * postZ + 0.04, 1), { p: [-0.95 + k * 0.21, gTop + 0.035, 0] }),
      [0.9, 0.9, 0.9],
      steel,
    );
  }
  // 警示灯：护顶架左后角一个黑底座，上面琥珀色灯罩（发光），顶上一个黑盖
  const bx = -0.635,
    bz = -0.25;
  b.add(
    'polymer_black',
    pose(cyl(0.07, 0.075, 0.04, 12, false, 1), { p: [bx, gTop + 0.065, bz] }),
    WHITE,
    { ground: 0 },
  );
  b.glow(pose(cyl(0.055, 0.06, 0.1, 12, false, 1), { p: [bx, gTop + 0.135, bz] }), 0xffa020, 3);
  b.add(
    'polymer_black',
    pose(cyl(0.045, 0.055, 0.015, 12, false, 1), { p: [bx, gTop + 0.1925, bz] }),
    WHITE,
    { ground: 0 },
  );
  // 前大灯
  for (const s of [-1, 1]) {
    b.add(
      'steel_dark',
      pose(box(0.06, 0.08, 0.1, 1), { p: [0.485, 1.95, s * postZ] }),
      WHITE,
      steel,
    );
    b.glow(pose(box(0.004, 0.06, 0.08, 1), { p: [0.517, 1.95, s * postZ] }), 0xfff4e0, 3);
  }
  // 门架：外门架两根槽钢（固定），内门架升一半，货叉架升全程
  const mastX = 0.62,
    mastH = 2.05;
  for (const s of [-1, 1]) {
    b.add(
      'steel_dark',
      pose(bevelBox(0.09, mastH, 0.07, 0.006), { p: [mastX, 0.25 + mastH / 2, s * 0.355] }),
      WHITE,
      steel,
    );
    b.add(
      'steel_dark',
      pose(bevelBox(0.07, mastH - 0.1, 0.06, 0.006), {
        p: [mastX + 0.07, 0.3 + (mastH - 0.1) / 2 + lift / 2, s * 0.29],
      }),
      [0.9, 0.9, 0.9],
      steel,
    );
    // 链条：内门架顶上的链轮往下挂到货叉架
    b.add(
      'steel_bare',
      rod(
        [mastX + 0.12, 0.3 + mastH - 0.1 + lift / 2, s * 0.18],
        [mastX + 0.12, 0.45 + lift, s * 0.18],
        0.012,
        4,
      ),
      [0.7, 0.7, 0.7],
      { ground: 0 },
    );
  }
  for (const y of [0.3, 1.2, 2.25]) {
    b.add('steel_dark', pose(box(0.06, 0.07, 0.8, 1), { p: [mastX, y, 0] }), WHITE, steel);
  }
  // 货叉架和挡货架
  const carX = mastX + 0.15,
    carY = 0.1 + lift;
  b.add(
    'steel_dark',
    pose(bevelBox(0.06, 0.42, 1.0, 0.01), { p: [carX, carY + 0.21, 0] }),
    WHITE,
    steel,
  );
  for (let k = 0; k < 6; k += 1) {
    b.add(
      'steel_dark',
      pose(box(0.03, 0.8, 0.03, 1), { p: [carX - 0.005, carY + 0.42 + 0.4, -0.45 + k * 0.18] }),
      WHITE,
      steel,
    );
  }
  b.add(
    'steel_dark',
    pose(box(0.04, 0.04, 1.0, 1), { p: [carX - 0.005, carY + 1.22, 0] }),
    WHITE,
    steel,
  );
  // 货叉：L 形（竖段贴货叉架，水平段 0.9 m 长、0.1 宽、0.045 厚）
  const forkEnd = 1.7;
  for (const s of [-1, 1]) {
    const z = s * 0.28;
    b.add(
      'steel_dark',
      pose(box(0.045, 0.45, 0.1, 0.3), { p: [carX + 0.05, carY + 0.225, z] }),
      WHITE,
      steel,
    );
    b.add(
      'steel_dark',
      pose(box(forkEnd - carX - 0.03, 0.045, 0.1, 0.3), {
        p: [(forkEnd + carX + 0.03) / 2, carY + 0.0225, z],
      }),
      WHITE,
      steel,
    );
  }
  b.label(
    '2500 KG',
    0.06,
    { p: [carX + 0.034, carY + 0.3, 0], r: [0, Math.PI / 2, 0] },
    { color: 'black', distress: 0.25 },
  );
  b.label(
    `FL-${7 + variant * 4}`,
    0.12,
    { p: [-0.5, 0.85, W / 2 - 0.17] },
    { color: 'black', distress: 0.35 },
  );
  // 碰撞：车身和配重一块；气瓶；门架和货叉架；货叉；护顶架顶棚和四根立柱
  cols.push(collider([-1.7, 0, -W / 2], [0.6, 1.1, W / 2], 'metal'));
  cols.push(collider([-1.38, 1.1, -0.43], [-1.06, 1.61, 0.43], 'metal'));
  cols.push(
    collider([mastX - 0.05, 0, -0.4], [carX + 0.03, 0.25 + mastH + lift / 2, 0.4], 'metal'),
  );
  cols.push(collider([carX, carY, -0.34], [forkEnd, carY + 0.05, 0.34], 'metal'));
  cols.push(
    collider([-1.04, gTop - 0.03, -postZ - 0.05], [0.46, gTop + 0.07, postZ + 0.05], 'metal'),
  );
  for (const [x, y0] of posts) {
    for (const s of [-1, 1]) {
      cols.push(
        collider([x - 0.04, y0, s * postZ - 0.035], [x + 0.04, gTop, s * postZ + 0.035], 'metal'),
      );
    }
  }
  return b.build([3.4, 2.2, 1.25], cols);
};

/**
 * 前装式垃圾箱（3 立方码，宽 1.85 m）：钢板箱体，前面往外斜、后面竖直，两侧各一道加强筋和一个叉车插套，
 * 上面两片塑料翻盖（有一片可能掀开搭在后面），四个万向脚轮；侧面喷编号和物业名。
 */
const buildDumpster = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 149 + 2),
    L = 1.85,
    H = 1.15,
    caster = 0.17,
    paint = {
      ground: 0.45,
      groundH: 0.35,
      streaks: 0.6,
      blotch: 0.55,
      blotchColor: [0.48, 0.32, 0.2] as RGB,
    },
    colors: [string, RGB][] = [
      ['paint_green', [0.9, 0.95, 0.9]],
      ['paint_blue', [0.85, 0.9, 1]],
      ['paint_grey', [0.95, 0.95, 0.95]],
    ],
    [paintMat, tint] = colors[variant % colors.length]!;
  // 箱体侧面轮廓（z 是前后，前 +z 往外斜），沿 x 挤出
  const profile: P2[] = [
    [-0.45, caster],
    [0.38, caster],
    [0.53, caster + H],
    [-0.47, caster + H],
  ];
  b.add(paintMat, pose(slab(profile, L, 0.015), { r: [0, -Math.PI / 2, 0] }), tint, paint);
  // 顶边一圈翻边、两侧加强筋和叉车插套
  b.add(
    paintMat,
    pose(bevelBox(L + 0.04, 0.05, 1.04, 0.008), { p: [0, caster + H, 0.03] }),
    tint,
    paint,
  );
  for (const s of [-1, 1]) {
    b.add(
      paintMat,
      pose(box(0.03, H - 0.1, 0.06, 1), { p: [s * (L / 2 + 0.015), caster + H / 2, 0.0] }),
      tint,
      paint,
    );
    b.add(
      'steel_dark',
      pose(bevelBox(0.1, 0.14, 0.85, 0.01), { p: [s * (L / 2 + 0.08), caster + H * 0.62, 0.05] }),
      WHITE,
      paint,
    );
  }
  // 前后面三道横向加强筋（压在斜面 / 竖面上），四个角柱
  for (const t of [0.18, 0.5, 0.82]) {
    const y = caster + H * t,
      zf = 0.38 + 0.15 * t;
    b.add(
      paintMat,
      pose(bevelBox(L + 0.01, 0.06, 0.035, 0.006), { p: [0, y, zf + 0.012], r: [0.13, 0, 0] }),
      tint,
      paint,
    );
    b.add(
      paintMat,
      pose(bevelBox(L + 0.01, 0.06, 0.035, 0.006), { p: [0, y, -0.462] }),
      tint,
      paint,
    );
  }
  for (const sx of [-1, 1]) {
    for (const [z0, z1] of [
      [0.38, 0.53],
      [-0.45, -0.47],
    ] as const) {
      b.add(
        'steel_dark',
        rod([sx * (L / 2 + 0.005), caster, z0], [sx * (L / 2 + 0.005), caster + H, z1], 0.025, 6),
        WHITE,
        paint,
      );
    }
  }
  // 盖子：两片，后边一根通长铰链（y hy、z hz），盖子都绕铰链转。关着平放在翻边上；变体 1 的左片
  // 掀过头 112°，靠在后面
  const hy = caster + H + 0.04,
    hz = -0.5,
    lidLen = 1.04,
    lidOpen = -1.95;
  for (const [i, s] of [-1, 1].entries()) {
    const open = variant % 3 === 1 && i === 0,
      a = open ? lidOpen : 0,
      half = lidLen / 2;
    b.add(
      'polymer_black',
      pose(box(L / 2 - 0.015, 0.03, lidLen, 1), {
        p: [s * (L / 4), hy - Math.sin(a) * half, hz + Math.cos(a) * half],
        r: [a, 0, 0],
      }),
      WHITE,
      { ground: 0, streaks: 0.3 },
    );
  }
  b.add(
    'steel_dark',
    pose(cyl(0.02, 0.02, L, 8, false, 1), { p: [0, hy, hz], r: [0, 0, Math.PI / 2] }),
    WHITE,
    { ground: 0 },
  );
  // 脚轮
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (L / 2 - 0.12),
        z = sz * 0.36;
      b.add('steel_dark', pose(box(0.1, 0.06, 0.08, 1), { p: [x, caster - 0.03, z] }), WHITE, {
        ground: 0.2,
      });
      b.add(
        'rubber',
        pose(cyl(0.065, 0.065, 0.045, 12, false, 1), { p: [x, 0.065, z], r: [Math.PI / 2, 0, 0] }),
        [0.55, 0.55, 0.57],
        { ground: 0 },
      );
    }
  }
  b.label(
    `DB ${210 + variant * 37}`,
    0.09,
    { p: [0, caster + H * 0.66, 0.483], r: [0.13, 0, 0] },
    { color: 'white', distress: 0.45 },
  );
  b.label(
    'PORT WASTE SERVICES',
    0.05,
    { p: [0, caster + H * 0.34, 0.435], r: [0.13, 0, 0] },
    { color: 'white', distress: 0.45 },
  );
  if (variant % 2 === 0) {
    // 涂鸦在竖直的后面，下面两道加强筋之间
    b.decal('graffiti_tag', 0.28, {
      p: [0.25, caster + H * 0.34, -0.461],
      r: [0, Math.PI, 0],
    });
  }
  const cols = [
    collider([-L / 2 - 0.13, 0, -0.5], [L / 2 + 0.13, caster + H + 0.06, 0.55], 'metal'),
  ];
  if (variant % 3 === 1) {
    // 掀开的左片
    cols.push(collider([-L / 2, hy, -0.72], [0, hy + 0.49, hz], 'metal'));
  }
  return b.build([L + 0.26, 1.35, 1.1], cols);
};

/**
 * 工具车（滚动工具柜，宽 0.68 m）：红色钢柜，七个抽屉（越往下越深），下沿一条铝拉手；顶上一块黑橡胶垫和一圈护边，
 * 侧面一根推把；四个 125 mm 脚轮（前两个带刹车）。左侧面一把锁（锁全部抽屉）和一张贴纸。
 */
const buildToolboxCart = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 151 + 8),
    W = 0.68,
    D = 0.46,
    caster = 0.16,
    bodyH = 0.74,
    red = {
      ground: 0.35,
      groundH: 0.2,
      streaks: 0.45,
      blotch: 0.4,
      blotchColor: [0.45, 0.25, 0.2] as RGB,
    },
    colors: [string, RGB][] = [
      ['plastic_red', [1.15, 0.55, 0.5]],
      ['paint_blue', [1, 1, 1]],
    ],
    [mat, tint] = colors[variant % 2]!;
  b.add(mat, pose(bevelBox(W, bodyH, D, 0.01), { p: [0, caster + bodyH / 2, 0] }), tint, red);
  // 抽屉：高度从上往下 0.06, 0.06, 0.08, 0.08, 0.12, 0.14, 0.16
  const heights = [0.06, 0.06, 0.08, 0.08, 0.12, 0.14, 0.16];
  let y = caster + bodyH - 0.02;
  for (const h of heights) {
    y -= h;
    b.add(
      mat,
      pose(box(W - 0.03, h - 0.006, 0.012, 1), { p: [0, y + h / 2, D / 2 + 0.006] }),
      [tint[0] * 1.05, tint[1] * 1.05, tint[2] * 1.05],
      red,
    );
    b.add(
      'aluminium',
      // 拉手是抽屉下沿一条铝型材
      pose(box(W - 0.12, 0.014, 0.018, 1), { p: [0, y + 0.012, D / 2 + 0.021] }),
      WHITE,
      { ground: 0 },
    );
  }
  // 顶垫和护边
  b.add(
    'rubber',
    pose(box(W - 0.02, 0.012, D - 0.02, 1), { p: [0, caster + bodyH + 0.006, 0] }),
    [0.45, 0.45, 0.47],
    { ground: 0 },
  );
  for (const s of [-1, 1]) {
    b.add(
      mat,
      pose(box(W, 0.03, 0.01, 1), { p: [0, caster + bodyH + 0.015, s * (D / 2 - 0.005)] }),
      tint,
      red,
    );
  }
  // 推把：右侧两根短立杆加一根横杆
  for (const z of [-0.18, 0.18]) {
    b.add(
      'steel_bare',
      rod([W / 2, caster + bodyH - 0.1, z], [W / 2 + 0.08, caster + bodyH - 0.1, z], 0.012, 6),
      WHITE,
      { ground: 0 },
    );
  }
  b.add(
    'polymer_black',
    rod(
      [W / 2 + 0.08, caster + bodyH - 0.1, -0.2],
      [W / 2 + 0.08, caster + bodyH - 0.1, 0.2],
      0.016,
      8,
    ),
    WHITE,
    { ground: 0 },
  );
  // 脚轮
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (W / 2 - 0.07),
        z = sz * (D / 2 - 0.07);
      b.add('steel_galv', pose(box(0.06, 0.05, 0.06, 1), { p: [x, caster - 0.025, z] }), WHITE, {
        ground: 0,
      });
      b.add(
        'rubber',
        pose(cyl(0.0625, 0.0625, 0.035, 12, false, 1), {
          p: [x, 0.0625, z],
          r: [Math.PI / 2, 0, 0],
        }),
        [0.5, 0.5, 0.52],
        { ground: 0 },
      );
      if (sz > 0) {
        b.add(
          'plastic_red',
          pose(box(0.03, 0.012, 0.04, 1), { p: [x + 0.03, caster - 0.02, z + 0.03] }),
          WHITE,
          { ground: 0 },
        );
      }
    }
  }
  b.add(
    'steel_bare',
    pose(cyl(0.012, 0.012, 0.01, 10, false, 1), {
      p: [-W / 2 - 0.005, caster + bodyH - 0.06, D / 2 - 0.06],
      r: [0, 0, Math.PI / 2],
    }),
    WHITE,
    { ground: 0 },
  );
  b.label(
    ['WORKSHOP 2', 'ELEC', 'MAINT'][variant % 3]!,
    0.035,
    { p: [-W / 2 - 0.002, caster + bodyH * 0.6, 0], r: [0, -Math.PI / 2, 0] },
    { color: 'white', distress: 0.25 },
  );
  return b.build(
    [0.9, 0.95, 0.5],
    [collider([-W / 2, 0, -D / 2], [W / 2 + 0.1, caster + bodyH + 0.03, D / 2], 'metal')],
  );
};

registerPropPhysics('forklift', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2),
    up = Math.round(Math.max(0, Math.min(1, opts.forksUp ?? 0)) * 20) / 20;
  return cached(`forklift|${up}|${v}`, () => buildForklift(ctx, up, v));
});
registerPropPhysics('dumpster', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`dumpster|${v}`, () => buildDumpster(ctx, v));
});
registerPropPhysics('toolbox_cart', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2);
  return cached(`toolcart|${v}`, () => buildToolboxCart(ctx, v));
});
