/**
 * 堆场上的散件：路锥、轮胎垛、沙袋墙、纸箱堆、钢管垛。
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
  pose,
  slab,
  smooth,
  type Collider,
  type P2,
  type RGB,
} from '../kit';

/**
 * 路锥：按 MUTCD 的 28 英寸（0.71 m）锥：14 英寸见方的黑色橡胶底座，橙色锥身；
 * 两道白色反光带 —— 上面一道 6 英寸、离锥顶 3.5 英寸，下面一道 4 英寸、和上一道隔 2 英寸。
 */
const IN = 0.0254;
const buildCone = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 53 + 4),
    H = 28 * IN,
    base = 1.5 * IN,
    wear = {
      ground: 0.25,
      groundH: 0.1,
      streaks: 0.4,
      blotch: 0.35,
      blotchColor: [0.55, 0.45, 0.35] as RGB,
    };
  const rBottom = 5.25 * IN,
    rTop = 0.9 * IN,
    at = (y: number) => rBottom + ((rTop - rBottom) * (y - base)) / (H - base),
    upperTop = H - 3.5 * IN,
    upperBottom = upperTop - 6 * IN,
    lowerTop = upperBottom - 2 * IN,
    lowerBottom = lowerTop - 4 * IN,
    edges = [base, lowerBottom, lowerTop, upperBottom, upperTop, H - 0.4 * IN];
  for (let i = 0; i < edges.length - 1; i += 1) {
    const y0 = edges[i]!,
      y1 = edges[i + 1]!,
      white = i % 2 === 1;
    b.add(
      white ? 'paint_white' : 'plastic_red',
      lathe(
        [
          [at(y0), y0],
          [at(y1), y1],
        ],
        28,
      ),
      white ? [1.15, 1.15, 1.15] : [1.25, 0.72, 0.45],
      wear,
    );
  }
  // 锥顶开口一圈翻边
  const y = H - 0.4 * IN;
  b.add(
    'plastic_red',
    lathe(
      [
        [at(y), y],
        [at(y) + 0.2 * IN, y + 0.15 * IN],
        [at(y) - 0.1 * IN, y + 0.4 * IN],
        [0.4 * IN, y + 0.35 * IN],
      ],
      28,
    ),
    [1.25, 0.72, 0.45],
    wear,
  );
  // 底座：14 英寸见方的圆角板，中间一圈凸台接锥身
  const s = 7 * IN,
    rr = 1.6 * IN,
    outline: P2[] = [];
  for (let k = 0; k < 4; k += 1) {
    const cx = (k === 0 || k === 3 ? 1 : -1) * (s - rr),
      cz = (k < 2 ? 1 : -1) * (s - rr);
    for (let j2 = 0; j2 <= 4; j2 += 1) {
      const a = (k * Math.PI) / 2 + (j2 / 4) * (Math.PI / 2);
      outline.push([cx + Math.cos(a) * rr, cz + Math.sin(a) * rr]);
    }
  }
  b.add(
    'rubber',
    pose(slab(outline, base * 0.55, 0.006), { p: [0, base * 0.275, 0], r: [Math.PI / 2, 0, 0] }),
    [0.55, 0.55, 0.57],
    wear,
  );
  b.add(
    'rubber',
    lathe(
      [
        [rBottom + 1.4 * IN, base * 0.55],
        [rBottom + 0.6 * IN, base * 0.9],
        [rBottom, base + 0.1 * IN],
      ],
      28,
    ),
    [0.55, 0.55, 0.57],
    wear,
  );
  return b.build([0.36, H, 0.36], [collider([-s, 0, -s], [s, H, s], 'rubber')]);
};

/**
 * 卡车轮胎：外径 0.8 m、内径 0.52 m（20 寸轮辋）、宽 0.24 m 的回转体，胎面有两道纵沟；胎侧鼓出一点，胎圈处收进去。
 * 轮胎垛是四条胎摞起来，每条稍微错开、歪一点。
 */
const tyre = (): BufferGeometry => {
  const ro = 0.4,
    ri = 0.26,
    w = 0.24,
    half = w / 2,
    p: P2[] = [
      [ri, -half * 0.75],
      [ri + 0.03, -half],
      [ro - 0.06, -half - 0.004],
      [ro - 0.02, -half + 0.01],
    ];
  // 胎面：两道沟
  const grooves = [-0.04, 0.04];
  p.push([ro, -half + 0.03]);
  for (const g of grooves) {
    p.push([ro, g - 0.009], [ro - 0.014, g - 0.006], [ro - 0.014, g + 0.006], [ro, g + 0.009]);
  }
  p.push(
    [ro, half - 0.03],
    [ro - 0.02, half - 0.01],
    [ro - 0.06, half + 0.004],
    [ri + 0.03, half],
    [ri, half * 0.75],
  );
  // 内侧（看不见的那面）封起来
  p.push([ri - 0.005, 0], [ri, -half * 0.75]);
  return lathe(p, 22);
};

const buildTireStack = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 59 + 8),
    n = 4,
    w = 0.24;
  for (let i = 0; i < n; i += 1) {
    const top = i === n - 1,
      place = {
        p: [(b.rand() - 0.5) * 0.06, w / 2 + i * (w - 0.006), (b.rand() - 0.5) * 0.06] as const,
        r: [
          (b.rand() - 0.5) * (top ? 0.12 : 0.04),
          b.rand() * Math.PI,
          (b.rand() - 0.5) * (top ? 0.12 : 0.04),
        ] as const,
      };
    // 胎肩的花纹块：两边各 22 块，跟胎面一起摆
    for (let k = 0; k < 22; k += 1) {
      const a = ((k + (k % 2) * 0.5) / 22) * Math.PI * 2;
      for (const s of [-1, 1]) {
        b.add(
          'tire',
          pose(
            pose(box(0.012, 0.03, 0.04, 1), {
              p: [Math.cos(a) * 0.402, s * 0.092, Math.sin(a) * 0.402],
              r: [0, -a, 0],
            }),
            place,
          ),
          [0.85, 0.85, 0.85],
          { ground: 0.35, groundH: 0.15, grain: 0.05 },
        );
      }
    }
    b.add(
      'tire',
      pose(tyre(), {
        p: place.p,
        r: place.r,
      }),
      [0.9 + b.rand() * 0.15, 0.9 + b.rand() * 0.12, 0.9 + b.rand() * 0.1],
      { ground: 0.35, groundH: 0.15, blotch: 0.4, blotchColor: [0.75, 0.7, 0.62], grain: 0.05 },
    );
  }
  const h = n * (w - 0.006);
  return b.build([0.8, 1, 0.8], [collider([-0.4, 0, -0.4], [0.4, h, 0.4], 'rubber')]);
};

/**
 * 一只沙袋（中心在原点）：长 0.5、宽 0.3、高 0.17，装满沙子后是个枕头形 —— 方块按超椭圆把棱压圆，
 * 中间鼓、四边扁；一头扎口处收细。
 */
const sandbag = (): BufferGeometry => {
  const L = 0.5,
    W = 0.3,
    H = 0.17,
    geo = box(L, H, W, 0.1),
    pos = geo.getAttribute('position')!;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i) / (L / 2),
      y = pos.getY(i) / (H / 2),
      z = pos.getZ(i) / (W / 2);
    // 鼓起：越靠中间越厚；越靠边越扁
    const edge = Math.max(Math.abs(x), Math.abs(z));
    y *= 1 - 0.35 * edge ** 4;
    // 角压圆：按超椭圆把方块的角往里收
    const k = Math.pow(Math.abs(x) ** 4 + Math.abs(z) ** 4, 0.25) || 1;
    const round = Math.max(Math.abs(x), Math.abs(z)) / k;
    x *= round;
    z *= round;
    // 扎口那头（+x）收细
    if (x > 0.75) {
      const t = (x - 0.75) / 0.25;
      y *= 1 - 0.5 * t;
      z *= 1 - 0.45 * t;
    }
    pos.setXYZ(i, x * (L / 2), y * (H / 2), z * (W / 2));
  }
  // 非索引几何算出来的是平法线，按位置合并后才是圆滑的枕头
  return smooth(geo);
};

/**
 * 沙袋墙：长 2 m、厚 0.6 m（两排）、五层，上下层错缝（第二层起往里收一点，墙面微微往后斜）。
 */
const buildSandbags = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 61 + 6),
    layers = 5,
    h = 0.17;
  for (let l = 0; l < layers; l += 1) {
    const offset = l % 2 === 0 ? 0 : 0.25,
      inset = l * 0.012,
      count = l % 2 === 0 ? 4 : 3;
    for (const row of [-1, 1]) {
      for (let i = 0; i < count; i += 1) {
        const x = -0.75 + offset + i * 0.5 + (b.rand() - 0.5) * 0.03,
          z = row * (0.15 - inset * 0.5),
          tone = 0.85 + b.rand() * 0.25;
        b.add(
          'tarp',
          pose(sandbag(), {
            p: [x, h / 2 + l * (h - 0.012), z],
            r: [
              (b.rand() - 0.5) * 0.05,
              (b.rand() - 0.5) * 0.08 + (b.rand() < 0.5 ? 0 : Math.PI),
              (b.rand() - 0.5) * 0.05,
            ],
          }),
          [tone * 0.95, tone * 0.9, tone * 0.72],
          { ground: 0.4, groundH: 0.2, blotch: 0.5, blotchColor: [0.6, 0.5, 0.38], grain: 0.1 },
        );
      }
    }
  }
  const top = layers * (h - 0.012);
  return b.build([2, 0.9, 0.6], [collider([-1, 0, -0.3], [1, top, 0.3], 'dirt')]);
};

/**
 * 一个纸箱：箱体（棱稍圆），顶上一道封箱胶带沿中缝贴到两侧；open 时四片顶盖翻开往外斜（长边两片斜 30°，
 * 短边两片斜 50°，都从箱口的棱上翻出去）。
 */
const addCarton = (
  b: PropBuilder,
  w: number,
  h: number,
  d: number,
  at: { x: number; y: number; z: number; yaw: number },
  open: boolean,
) => {
  const put = (geo: BufferGeometry) => pose(geo, { p: [at.x, at.y, at.z], r: [0, at.yaw, 0] }),
    tone = 0.85 + b.rand() * 0.25,
    card: RGB = [tone, tone * 0.97, tone * 0.92],
    wear = {
      ground: 0.35,
      groundH: 0.12,
      blotch: 0.45,
      blotchColor: [0.55, 0.45, 0.35] as RGB,
      streaks: 0.25,
    };
  b.add('cardboard', put(pose(bevelBox(w, h, d, 0.006), { p: [0, h / 2, 0] })), card, wear);
  if (open) {
    const long = Math.PI / 6,
      short = (50 * Math.PI) / 180;
    for (const s of [-1, 1]) {
      // 长边（±z）上的盖：沿 z 长 d/2，从棱往外、往上斜
      b.add(
        'cardboard',
        put(
          pose(box(w, 0.004, d / 2), {
            p: [0, h + Math.sin(long) * (d / 4), s * (d / 2 + Math.cos(long) * (d / 4))],
            r: [-s * long, 0, 0],
          }),
        ),
        card,
        wear,
      );
      // 短边（±x）上的盖
      b.add(
        'cardboard',
        put(
          pose(box(w / 2, 0.004, d * 0.96), {
            p: [s * (w / 2 + Math.cos(short) * (w / 4)), h + Math.sin(short) * (w / 4), 0],
            r: [0, 0, s * short],
          }),
        ),
        card,
        wear,
      );
    }
  } else {
    // 封箱胶带：顶面中缝，两头折下去
    const tape: RGB = [1.05, 0.88, 0.6];
    b.add('tarp', put(box(0.05, 0.002, d + 0.002).translate(0, h + 0.001, 0)), tape, { ground: 0 });
    for (const s of [-1, 1]) {
      b.add('tarp', put(box(0.05, 0.08, 0.002).translate(0, h - 0.04, s * (d / 2 + 0.001))), tape, {
        ground: 0,
      });
    }
  }
  const front = {
    p: [
      at.x + Math.sin(at.yaw) * (d / 2 + 0.002),
      at.y + h * 0.5,
      at.z + Math.cos(at.yaw) * (d / 2 + 0.002),
    ] as const,
    r: [0, at.yaw, 0] as const,
  };
  if (b.rand() < 0.4) {
    b.decal('arrow', Math.min(0.1, h * 0.35), front);
  } else {
    b.label(
      ['THIS WAY UP', 'STORE DRY', 'PIER 9 STORES'][Math.floor(b.rand() * 3)]!,
      Math.min(0.035, h * 0.1),
      front,
      {
        color: 'black',
        distress: 0.2,
      },
    );
  }
};

/**
 * 纸箱堆：用 ISO 3394 的模数箱（600×400、400×300、300×200 的底面）。地上一大两中，大箱上压一个小的、转一点；
 * 箱子之间留 2 cm 以上的缝，翻开盖的那个放在最外面，盖板碰不到别的箱子。
 */
const buildCartons = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 67 + 3),
    j = () => (b.rand() - 0.5) * 0.04;
  addCarton(b, 0.6, 0.4, 0.4, { x: -0.2, y: 0, z: 0, yaw: j() }, false);
  addCarton(b, 0.4, 0.3, 0.3, { x: 0.42, y: 0, z: 0.1, yaw: j() }, variant === 1);
  addCarton(b, 0.4, 0.25, 0.3, { x: 0.32, y: 0, z: -0.3, yaw: j() }, false);
  if (variant !== 2) {
    addCarton(b, 0.3, 0.2, 0.2, { x: -0.25, y: 0.4, z: 0, yaw: 0.4 + j() }, false);
  }
  const cols: Collider[] = [
    collider([-0.5, 0, -0.2], [0.1, 0.4, 0.2], 'wood'),
    collider([0.22, 0, -0.05], [0.62, 0.3, 0.25], 'wood'),
    collider([0.12, 0, -0.45], [0.52, 0.25, -0.15], 'wood'),
    ...(variant !== 2 ? [collider([-0.42, 0.4, -0.17], [-0.08, 0.6, 0.17], 'wood')] : []),
  ];
  return b.build([1.15, 0.6, 0.7], cols);
};

/**
 * 钢管垛：外径 0.32 m、长 5.8 m 的钢管码成三层（3-2-1，金字塔），垫在三根方木上，最下层两头用楔子挡住。
 * 管口看得到壁厚（内壁更暗），有的管口还套着塑料护帽。
 */
const buildPipeStack = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 71 + 1),
    L = 5.8,
    r = 0.16,
    wall = 0.01,
    dunnage = 0.1,
    rust = {
      ground: 0.3,
      groundH: 0.3,
      streaks: 0.5,
      blotch: 0.6,
      blotchColor: [0.7, 0.48, 0.32] as RGB,
      grain: 0.08,
    };
  for (const x of [-2, 0, 2]) {
    b.add(
      'wood_dark',
      pose(bevelBox(0.1, dunnage, 1.2, 0.006), { p: [x, dunnage / 2, 0] }),
      [0.95, 0.9, 0.85],
      { ground: 0.4, groundH: 0.08, blotch: 0.4 },
    );
  }
  const rows: number[][] = [[-2 * r, 0, 2 * r], [-r, r], [0]],
    capColors: RGB[] = [
      [1.1, 0.4, 0.3],
      [0.4, 0.6, 1.1],
    ];
  rows.forEach((row, level) => {
    row.forEach((z) => {
      const y = dunnage + r + level * Math.sqrt(3) * r,
        shift = (b.rand() - 0.5) * 0.12,
        tone = 0.85 + b.rand() * 0.25;
      // 外壁、内壁（法线朝里，颜色更暗）、两头的端面
      b.add(
        'steel_rust',
        pose(cyl(r, r, L, 20, true, 4), { p: [shift, y, z], r: [0, 0, Math.PI / 2] }),
        [tone, tone, tone],
        rust,
      );
      const inner = pose(cyl(r - wall, r - wall, L, 16, true, 1), {
        p: [shift, y, z],
        r: [0, 0, Math.PI / 2],
      });
      const index = inner.getIndex();
      if (index) {
        const arr = index.array as Uint16Array | Uint32Array;
        for (let i = 0; i < arr.length; i += 3) {
          const t = arr[i + 1]!;
          arr[i + 1] = arr[i + 2]!;
          arr[i + 2] = t;
        }
      }
      const nrm = inner.getAttribute('normal');
      if (nrm) {
        for (let i = 0; i < nrm.count; i += 1) {
          nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
        }
      }
      b.add('steel_rust', inner, [0.35, 0.3, 0.27], { ground: 0 });
      for (const s of [-1, 1]) {
        const capped = b.rand() < 0.35;
        const end = lathe(
          [
            // 从外往里走：端面朝管口外面
            [r, 0],
            [r - wall, 0],
          ],
          20,
        );
        b.add(
          'steel_rust',
          pose(end, { p: [shift + (s * L) / 2, y, z], r: [0, 0, -s * (Math.PI / 2)] }),
          [tone * 1.1, tone * 1.1, tone * 1.1],
          { ground: 0 },
        );
        if (capped) {
          b.add(
            'plastic_grey',
            pose(cyl(r + 0.006, r + 0.006, 0.05, 20, false, 1), {
              p: [shift + s * (L / 2 + 0.02), y, z],
              r: [0, 0, Math.PI / 2],
            }),
            capColors[Math.floor(b.rand() * 2)]!,
            {
              ground: 0,
            },
          );
        }
      }
    });
  });
  // 楔子：最下层两边的管子外侧
  for (const x of [-2, 0, 2]) {
    for (const s of [-1, 1]) {
      // 楔子的斜面朝着管子，尖端塞到最外面那根管子底下
      const wedge: P2[] = [
        [0, 0],
        [0.12, 0],
        [0, 0.09],
      ];
      b.add(
        'wood_dark',
        pose(slab(wedge, 0.08, 0.004), {
          // 竖面朝外，斜面朝着管子：尖端塞到最外面那根管子底下（离管心 2r + 1 cm）
          p: [x, dunnage, s * (2 * r + 0.13)],
          r: [0, s * (Math.PI / 2), 0],
        }),
        [0.9, 0.85, 0.8],
        { ground: 0.3 },
      );
    }
  }
  const top = dunnage + r + 2 * Math.sqrt(3) * r + r;
  return b.build([6, top, 1.2], [collider([-3, 0, -0.6], [3, top, 0.6], 'metal')]);
};

const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

registerPropPhysics('traffic_cone', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`cone|${v}`, () => buildCone(ctx, v));
});
registerPropPhysics('tire_stack', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`tires|${v}`, () => buildTireStack(ctx, v));
});
registerPropPhysics('sandbags', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`sandbags|${v}`, () => buildSandbags(ctx, v));
});
registerPropPhysics('cardboard_boxes', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`cartons|${v}`, () => buildCartons(ctx, v));
});
registerPropPhysics('pipe_stack', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`pipes|${v}`, () => buildPipeStack(ctx, v));
});
