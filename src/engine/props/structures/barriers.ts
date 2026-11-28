/**
 * 路边和场地边界的构件：混凝土隔离墩、铁丝网围栏、防撞柱、系缆桩、标志牌、道闸。
 * 尺寸按真实规格（新泽西护栏的截面、ASTM F1083 围栏管、6 英寸管柱、EN 12899 标志板）定。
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
  slab,
  type Collider,
  type P2,
  type RGB,
} from '../kit';

const WHITE: RGB = [1, 1, 1];
const IN = 0.0254;
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

/**
 * 新泽西护栏（F 形截面）：高 32 英寸、底宽 24 英寸、顶宽 6 英寸。截面从地面先竖直 3 英寸，
 * 再按 55° 斜到 13 英寸高，再按 84° 收到顶。沿 x 挤出 3 m；两头各一块钢制 J 形连接板，
 * 顶上两个吊装环，底下中间一道排水口。
 */
const jerseyProfile = (): P2[] => {
  const half = 12 * IN,
    lip = 3 * IN,
    knee = 13 * IN,
    top = 32 * IN,
    kneeIn = (knee - lip) / Math.tan((55 * Math.PI) / 180),
    topIn = (top - knee) / Math.tan((84 * Math.PI) / 180),
    zKnee = half - kneeIn,
    zTop = zKnee - topIn;
  return [
    [-half, 0],
    [half, 0],
    [half, lip],
    [zKnee, knee],
    [zTop, top],
    [-zTop, top],
    [-zKnee, knee],
    [-half, lip],
  ];
};

const buildJersey = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 83 + 2),
    L = 3,
    H = 32 * IN,
    half = 12 * IN,
    lip = 3 * IN,
    knee = 13 * IN,
    profile = jerseyProfile(),
    concrete = {
      ground: 0.4,
      groundH: 0.2,
      streaks: 0.5,
      blotch: 0.4,
      blotchColor: [0.62, 0.6, 0.55] as RGB,
      grain: 0.1,
    };
  // 主体：截面在 (z, y) 里，沿 x 挤出（slab 沿 z 挤，再绕 y 转 90°）
  const bodyL = L - 0.02;
  b.add(
    'concrete',
    pose(slab(profile, bodyL, 0.012), { r: [0, Math.PI / 2, 0] }),
    [0.95, 0.94, 0.9],
    concrete,
  );
  // 55° 斜面上，高 y 处的表面（+z 那侧）：z 和贴在面上的朝向
  const slope = (55 * Math.PI) / 180,
    onSlope = (x: number, y: number) => ({
      p: [x, y, half - (y - lip) / Math.tan(slope) + 0.003] as const,
      r: [-(Math.PI / 2 - slope), 0, 0] as const,
    });
  // J 形连接板：两头各一块，贴着端面
  for (const s of [-1, 1]) {
    b.add(
      'steel_rust',
      pose(bevelBox(0.01, H * 0.7, 0.07, 0.003), {
        p: [s * (bodyL / 2 + 0.005), H * 0.42, s * 0.04],
      }),
      WHITE,
      {
        ground: 0.3,
        streaks: 0.5,
        blotch: 0.6,
        blotchColor: [0.6, 0.38, 0.22],
      },
    );
  }
  // 吊装环：顶上两个半圆的钢筋环
  for (const x of [-0.8, 0.8]) {
    b.add(
      'steel_rust',
      pose(ring(0.04, 0.009, 10, 4), { p: [x, H, 0], r: [Math.PI / 2, 0, 0] }),
      [0.8, 0.75, 0.7],
      { ground: 0 },
    );
  }
  if (variant % 3 !== 2) {
    b.label(`JB-${310 + variant * 7}`, 0.06, onSlope(0.55, 0.19), {
      color: 'yellow',
      distress: 0.45,
    });
  }
  if (variant % 2 === 0) {
    b.decal('grime_streak', 0.18, onSlope(-0.7, 0.2));
  }
  // 碰撞：下段整块到膝高，上段按顶宽和膝部宽度的平均
  const upper = (half - (knee - lip) / Math.tan(slope) + 3 * IN) / 2;
  return b.build(
    [L, H, 0.61],
    [
      collider([-L / 2, 0, -half], [L / 2, knee, half], 'concrete'),
      collider([-L / 2, knee, -upper], [L / 2, H, upper], 'concrete'),
    ],
  );
};
/**
 * 铁丝网围栏的一格（3 m）：ASTM F1083 的镀锌管 —— 立柱 2-3/8 英寸、顶管 1-5/8 英寸；网高 1.8 m，
 * 底下一根张紧钢丝；立柱顶上一个往外斜 45° 的刺丝支架，拉三道刺丝，到 2.4 m。
 * posts 为 'left' 时只立左边那根柱（相邻的一格共用），'both' 两根都立，'none' 不立（两头的柱子别处已有）。
 */
const buildFence = (ctx: GameContext, variant: number, posts: string) => {
  const b = new PropBuilder(ctx, variant * 89 + 7),
    L = 3,
    meshH = 1.8,
    postR = (2.375 * IN) / 2,
    railR = (1.625 * IN) / 2,
    galv = {
      ground: 0.35,
      groundH: 0.25,
      streaks: 0.35,
      blotch: 0.3,
      blotchColor: [0.6, 0.5, 0.4] as RGB,
    };
  const xs = posts === 'both' ? [-L / 2, L / 2] : posts === 'none' ? [] : [-L / 2];
  for (const x of xs) {
    b.add(
      'steel_galv',
      pose(cyl(postR, postR, meshH + 0.05, 10, false, 2), { p: [x, (meshH + 0.05) / 2, 0] }),
      WHITE,
      galv,
    );
    // 柱帽和刺丝支架：支架从柱顶往外（−z，围栏外侧）斜 45°
    b.add(
      'steel_galv',
      pose(cyl(postR + 0.006, postR + 0.006, 0.05, 10, false, 1), { p: [x, meshH + 0.06, 0] }),
      WHITE,
      galv,
    );
    const arm = 0.6;
    b.add(
      'steel_galv',
      rod(
        [x, meshH + 0.08, 0],
        [x, meshH + 0.08 + arm * Math.SQRT1_2, -arm * Math.SQRT1_2],
        0.016,
        6,
      ),
      WHITE,
      galv,
    );
    // 张紧带：网边缘在柱上的三道抱箍
    for (const y of [0.3, 0.9, 1.5]) {
      b.add(
        'steel_galv',
        pose(ring(postR + 0.004, 0.005, 10, 3), { p: [x, y, 0] }),
        [0.9, 0.9, 0.9],
        { ground: 0 },
      );
    }
  }
  // 顶管和底丝
  b.add('steel_galv', rod([-L / 2, meshH, 0], [L / 2, meshH, 0], railR, 8), WHITE, galv);
  b.add('steel_galv', rod([-L / 2, 0.05, 0], [L / 2, 0.05, 0], 0.003, 4), [0.8, 0.8, 0.8], {
    ground: 0,
  });
  // 网：铁丝网材质（双面、镂空），比框小一圈
  b.add(
    'chainlink',
    pose(box(L - 0.02, meshH - 0.06, 0.002, 3), { p: [0, meshH / 2 + 0.02, 0.008] }),
    [1, 1, 1],
    { ground: 0.25, groundH: 0.3 },
  );
  // 刺丝：三道，沿支架走，每道带一点下垂；刺用一串小短杆表示
  for (let k = 1; k <= 3; k += 1) {
    const t = k / 3,
      y = meshH + 0.08 + 0.6 * Math.SQRT1_2 * t,
      z = -0.6 * Math.SQRT1_2 * t,
      sag = 0.015;
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 6; i += 1) {
      const u = i / 6;
      pts.push([-L / 2 + u * L, y - sag * Math.sin(u * Math.PI), z]);
    }
    for (let i = 0; i < pts.length - 1; i += 1) {
      b.add('steel_bare', rod(pts[i]!, pts[i + 1]!, 0.0045, 4), [0.7, 0.7, 0.7], { ground: 0 });
    }
    for (let i = 0; i < 12; i += 1) {
      const x = -L / 2 + (i + 0.5) * (L / 12);
      b.add(
        'steel_bare',
        pose(box(0.004, 0.03, 0.004, 1), {
          p: [x, y - sag * Math.sin(((x + L / 2) / L) * Math.PI), z],
          r: [0.8, 0, 0.8],
        }),
        [0.7, 0.7, 0.7],
        {
          ground: 0,
        },
      );
    }
  }
  if (variant % 4 === 1) {
    b.decal('no_entry', 0.3, { p: [0.4, 1.3, 0.012] });
  }
  return b.build([L, 2.4, 0.08], [collider([-L / 2, 0, -0.05], [L / 2, 2.4, 0.05], 'metal')]);
};

/**
 * 防撞柱：6 英寸钢管（外径 168 mm）灌混凝土，地面以上 1 m，顶上一个半球；黄漆，两道 3 英寸宽的黑色反光带。
 * 根部一圈混凝土包脚。
 */
const buildBollardPost = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 97 + 1),
    r = 0.084,
    H = 1,
    wear = {
      ground: 0.45,
      groundH: 0.25,
      streaks: 0.5,
      blotch: 0.45,
      blotchColor: [0.4, 0.33, 0.25] as RGB,
    };
  const bands = [
      [0.6, 0.6 + 3 * IN],
      [0.82, 0.82 + 3 * IN],
    ],
    edges = [0.04, bands[0]![0]!, bands[0]![1]!, bands[1]![0]!, bands[1]![1]!, H - r];
  for (let i = 0; i < edges.length - 1; i += 1) {
    const y0 = edges[i]!,
      y1 = edges[i + 1]!,
      dark = i % 2 === 1;
    b.add(
      dark ? 'steel_dark' : 'paint_yellow',
      pose(cyl(r, r, y1 - y0, 18, true, 1), { p: [0, (y0 + y1) / 2, 0] }),
      WHITE,
      wear,
    );
  }
  const dome: P2[] = [];
  for (let k = 0; k <= 6; k += 1) {
    const a = (k / 6) * (Math.PI / 2);
    dome.push([Math.cos(a) * r, H - r + Math.sin(a) * r * 0.8]);
  }
  b.add('paint_yellow', lathe(dome, 18), WHITE, wear);
  b.add(
    'concrete',
    lathe(
      [
        [r + 0.12, 0],
        [r + 0.11, 0.025],
        [r + 0.02, 0.045],
        [r, 0.046],
      ],
      18,
    ),
    [0.9, 0.88, 0.84],
    { ground: 0.3, groundH: 0.05 },
  );
  return b.build([0.17, H, 0.17], [collider([-r, 0, -r], [r, H, r], 'metal')]);
};

/**
 * 系缆桩（T 头桩，30 吨级）：方形底板四角四颗地脚螺栓，桩身是往上略收的圆柱，顶上一根横的 T 头，
 * 两头往上翘一点挡缆绳。铸钢，刷黑漆，T 头顶面磨亮露出钢色。
 */
/** 缆绳套在系缆桩上的地方：桩身 T 头下面一段的高度和半径（下面 lathe 轮廓的 0.12..0.36 一段，往上略收）。 */
export const BOLLARD_ROPE = { y: 0.3, r: 0.19 };

const buildMooringBollard = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 101 + 3),
    paint = {
      ground: 0.35,
      groundH: 0.15,
      streaks: 0.4,
      blotch: 0.55,
      blotchColor: [0.45, 0.3, 0.2] as RGB,
    };
  b.add('steel_dark', pose(bevelBox(0.62, 0.05, 0.62, 0.012), { p: [0, 0.025, 0] }), WHITE, paint);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.add(
        'steel_bare',
        pose(cyl(0.022, 0.024, 0.03, 6, false, 1), { p: [sx * 0.25, 0.065, sz * 0.25] }),
        [0.75, 0.72, 0.68],
        { ground: 0 },
      );
    }
  }
  // 桩身：底下喇叭形张开，往上略收，顶上封口（轮廓从下往上、最后收到轴心，面朝外）
  b.add(
    'steel_dark',
    lathe(
      [
        [0.27, 0.05],
        [0.23, 0.065],
        [0.205, 0.12],
        [0.185, 0.36],
        [0.195, 0.41],
        [0.0, 0.42],
      ],
      22,
    ),
    WHITE,
    paint,
  );
  // T 头：一根横着的铸钢粗圆柱压在桩顶，两头外翻成喇叭口挡住缆绳（回转轮廓绕 x 轴）
  const horn: P2[] = [
    [0.0, -0.3],
    [0.135, -0.3],
    [0.14, -0.28],
    [0.115, -0.24],
    [0.11, -0.14],
    [0.11, 0.14],
    [0.115, 0.24],
    [0.14, 0.28],
    [0.135, 0.3],
    [0.0, 0.3],
  ];
  b.add(
    'steel_dark',
    pose(lathe(horn, 20), { p: [0, 0.5, 0], r: [0, 0, -Math.PI / 2] }),
    WHITE,
    paint,
  );
  // 横柱中段被缆绳磨亮的一圈
  b.add(
    'steel_worn',
    pose(cyl(0.112, 0.112, 0.26, 20, true, 1), { p: [0, 0.5, 0], r: [0, 0, Math.PI / 2] }),
    [0.9, 0.9, 0.9],
    { ground: 0 },
  );
  b.label(
    `B${12 + variant}`,
    0.07,
    { p: [0, 0.24, 0.198] },
    { color: 'white', distress: 0.5 },
    0.198,
  );
  return b.build([0.7, 0.6, 0.7], [collider([-0.31, 0, -0.31], [0.31, 0.64, 0.31], 'metal')]);
};

/** 标志牌下面的附加牌文字（按主标志）。 */
const SUPPLEMENT: Record<string, string> = {
  no_entry: 'AUTHORISED VEHICLES ONLY',
  hazard_voltage: 'HIGH VOLTAGE · KEEP OUT',
  hazard_general: 'PORT SECURITY AREA',
  berth4: 'BERTH 4 · QUAY ROAD',
};

/**
 * 标志杆：50 mm 方管立柱（四面一排冲孔），600 × 600 的铝标志板，下面一块附加文字牌。
 * 板子用两个抱箍固定在柱上，背面看得到铝板的折边和抱箍。
 */
const buildSignPost = (ctx: GameContext, sign: string, variant: number) => {
  const b = new PropBuilder(ctx, variant * 103 + sign.length),
    post = 0.05,
    galv = {
      ground: 0.4,
      groundH: 0.3,
      streaks: 0.4,
      blotch: 0.35,
      blotchColor: [0.6, 0.48, 0.36] as RGB,
    };
  b.add('steel_galv', pose(box(post, 2.4, post, 0.3), { p: [0, 1.2, -0.031] }), WHITE, galv);
  // 冲孔：正面一列小方孔（暗色小方块贴在柱面上）
  for (let k = 0; k < 40; k += 1) {
    b.add(
      'steel_dark',
      pose(box(0.012, 0.012, 0.002, 1), { p: [0, 0.2 + k * 0.05, -0.031 + post / 2 + 0.001] }),
      [0.4, 0.4, 0.4],
      { ground: 0 },
    );
  }
  b.add(
    'steel_galv',
    pose(bevelBox(post + 0.004, 0.02, post + 0.004, 0.004), { p: [0, 2.41, -0.031] }),
    WHITE,
    galv,
  );
  // 标志板：铝板（正面贴标志，背面铝色），板边折一圈
  const panel = 0.6,
    py = 1.95;
  b.add('aluminium', pose(bevelBox(panel, panel, 0.012, 0.004), { p: [0, py, 0] }), WHITE, {
    ground: 0,
    streaks: 0.3,
  });
  b.decal(sign, panel * 0.96, { p: [0, py, 0.007] });
  // 附加牌
  const text = SUPPLEMENT[sign] ?? 'PORT SECURITY AREA';
  b.add(
    'paint_white',
    pose(bevelBox(panel, 0.18, 0.01, 0.003), { p: [0, py - panel / 2 - 0.13, 0] }),
    WHITE,
    { ground: 0, streaks: 0.4 },
  );
  b.label(
    text,
    0.05,
    { p: [0, py - panel / 2 - 0.13, 0.006] },
    { color: 'black', font: 'sans', distress: 0.1 },
  );
  // 抱箍：背面两道 U 形箍绕过立柱
  for (const y of [py + 0.2, py - 0.2, py - panel / 2 - 0.13]) {
    b.add(
      'steel_bare',
      pose(box(post + 0.016, 0.03, 0.006, 1), { p: [0, y, -0.031 - post / 2 - 0.004] }),
      [0.85, 0.85, 0.85],
      { ground: 0 },
    );
  }
  return b.build(
    [0.6, 2.4, 0.08],
    [
      collider([-0.025, 0, -0.056], [0.025, 2.4, -0.006], 'metal'),
      collider(
        [-panel / 2, py - panel / 2 - 0.22, -0.006],
        [panel / 2, py + panel / 2, 0.006],
        'metal',
      ),
    ],
  );
};

/**
 * 道闸：一端一个机箱（0.36 × 1.0 × 0.32，钢板、黄漆、正面检修门），转轴在 0.95 m 高；
 * 4.6 m 长的铝合金闸杆，红白相间（每段 0.5 m），每 1.5 m 一盏红色指示灯；另一端一个叉形托架接住闸杆。
 * open 0..1：闸杆从水平转到竖直。
 */
const buildGateArm = (ctx: GameContext, open: number, variant: number) => {
  const b = new PropBuilder(ctx, variant * 107 + 5),
    x0 = -2.5,
    cab = { w: 0.3, h: 1.1, d: 0.3 },
    pivotY = 0.86,
    boomL = 4.35,
    a = (open * Math.PI) / 2,
    paint = {
      ground: 0.4,
      groundH: 0.25,
      streaks: 0.45,
      blotch: 0.35,
      blotchColor: [0.5, 0.4, 0.3] as RGB,
    };
  const cx = x0 + 0.08 + cab.w / 2;
  // 地脚：一块比机箱大一圈的混凝土墩
  b.add(
    'concrete',
    pose(bevelBox(0.62, 0.08, 0.5, 0.01), { p: [cx, 0.04, 0] }),
    [0.9, 0.88, 0.84],
    { ground: 0.2 },
  );
  // 机箱：顶盖略大，正面上半截一扇检修门（竖把手），门上方喷 STOP
  b.add(
    'paint_yellow',
    pose(bevelBox(cab.w, cab.h, cab.d, 0.012), { p: [cx, 0.08 + cab.h / 2, 0] }),
    WHITE,
    paint,
  );
  b.add(
    'paint_yellow',
    pose(bevelBox(cab.w + 0.03, 0.025, cab.d + 0.03, 0.008), { p: [cx, 0.08 + cab.h + 0.0125, 0] }),
    [0.9, 0.9, 0.9],
    paint,
  );
  b.add(
    'steel_dark',
    pose(box(0.22, 0.42, 0.004, 1), { p: [cx, 0.62, cab.d / 2 + 0.002] }),
    [0.85, 0.85, 0.85],
    { ground: 0 },
  );
  b.add(
    'steel_bare',
    pose(box(0.014, 0.08, 0.012, 1), { p: [cx - 0.08, 0.62, cab.d / 2 + 0.01] }),
    WHITE,
    { ground: 0 },
  );
  b.label('STOP', 0.07, { p: [cx, 0.95, cab.d / 2 + 0.002] }, { color: 'red', distress: 0.25 });
  // 转轴罩（机箱 +x 侧）
  const hubX = cx + cab.w / 2 + 0.03;
  b.add(
    'steel_dark',
    pose(cyl(0.085, 0.085, 0.12, 16, false, 1), { p: [hubX, pivotY, 0], r: [Math.PI / 2, 0, 0] }),
    WHITE,
    { ground: 0 },
  );
  // 闸杆：从转轴沿 (cos a, sin a) 伸出，红白段；指示灯沿闸杆的"上方"（垂直于闸杆）
  const dir = [Math.cos(a), Math.sin(a)] as const,
    up = [-Math.sin(a), Math.cos(a)] as const,
    start = [hubX, pivotY] as const,
    seg = 0.45,
    n = Math.ceil(boomL / seg),
    at = (t: number, lift = 0): [number, number, number] => [
      start[0] + dir[0] * t + up[0] * lift,
      start[1] + dir[1] * t + up[1] * lift,
      0,
    ];
  for (let i = 0; i < n; i += 1) {
    const t0 = i * seg,
      t1 = Math.min(boomL, (i + 1) * seg);
    b.add(i % 2 === 0 ? 'paint_red' : 'paint_white', rod(at(t0), at(t1), 0.04, 8), WHITE, {
      ground: 0,
      streaks: 0.3,
      blotch: 0.2,
    });
  }
  for (const t of [1.2, 2.4, 3.6]) {
    b.glow(rod(at(t, 0.04), at(t, 0.065), 0.016, 8), 0xff3020, 4);
  }
  // 托架：方管立柱，顶上 U 形托口
  // 托架：圆管立柱，顶上 V 形托口（两块斜板），托口底正好接住闸杆底
  const restX = start[0] + boomL - 0.25,
    cradle = pivotY - 0.04;
  b.add(
    'paint_yellow',
    pose(cyl(0.04, 0.04, cradle - 0.05, 12, false, 1), {
      p: [restX, 0.05 + (cradle - 0.05) / 2, 0],
    }),
    WHITE,
    paint,
  );
  for (const s of [-1, 1]) {
    b.add(
      'paint_yellow',
      pose(box(0.05, 0.012, 0.11, 1), {
        p: [restX, cradle + 0.035, s * 0.045],
        r: [s * 0.7, 0, 0],
      }),
      WHITE,
      paint,
    );
  }
  b.add(
    'concrete',
    pose(bevelBox(0.36, 0.05, 0.28, 0.006), { p: [restX, 0.025, 0] }),
    [0.9, 0.88, 0.84],
    { ground: 0.2 },
  );
  const cols: Collider[] = [
    collider(
      [cx - cab.w / 2, 0, -cab.d / 2],
      [cx + cab.w / 2, 0.08 + cab.h + 0.025, cab.d / 2],
      'metal',
    ),
    collider([restX - 0.04, 0, -0.06], [restX + 0.04, cradle + 0.07, 0.06], 'metal'),
  ];
  if (open < 0.5) {
    cols.push(
      collider(
        [start[0], pivotY - 0.045, -0.045],
        [start[0] + boomL, pivotY + 0.045, 0.045],
        'metal',
      ),
    );
  }
  return b.build([5, 1.1, 0.3], cols);
};
registerPropPhysics('jersey_barrier', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  const group = cached(`jersey|${v}`, () => buildJersey(ctx, v));
  return attachLod1(
    group,
    matsOf(ctx).get('concrete', { vertexColors: true }),
    lod1Box(3.05, 0.813, 0.46, 0, 0.82, 0.94),
  );
});
registerPropPhysics('fence_panel', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4),
    posts = opts.posts === 'both' || opts.posts === 'none' ? opts.posts : 'left';
  return cached(`fence|${v}|${posts}`, () => buildFence(ctx, v, posts));
});
registerPropPhysics('bollard_post', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`bollard|${v}`, () => buildBollardPost(ctx, v));
});
registerPropPhysics('bollard_mooring', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  return cached(`mooring|${v}`, () => buildMooringBollard(ctx, v));
});
registerPropPhysics('sign_post', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2),
    sign = opts.sign ?? 'no_entry';
  return cached(`sign|${sign}|${v}`, () => buildSignPost(ctx, sign, v));
});
registerPropPhysics('gate_arm', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2),
    open = Math.max(0, Math.min(1, opts.open ?? 0));
  return cached(`gate|${open}|${v}`, () => buildGateArm(ctx, open, v));
});
