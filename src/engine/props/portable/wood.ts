/**
 * 木头的道具：托盘、托盘垛、木箱、木箱垛、电缆盘。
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
  lod1Box,
  pose,
  rod,
  slab,
  type Collider,
  type P2,
  type RGB,
  type Wear,
} from '../kit';

const WOOD_WEAR: Wear = {
  ground: 0.4,
  groundH: 0.12,
  blotch: 0.35,
  blotchColor: [0.5, 0.48, 0.46],
  grain: 0.1,
};

/** 一块木料的颜色：新木偏黄，旧木偏灰。age 0..1。 */
const woodTone = (rand: () => number, age: number): RGB => {
  const v = 0.86 + rand() * 0.22,
    grey = age * (0.6 + rand() * 0.4);
  return [v * (1 - grey * 0.18), v * (1 - grey * 0.12), v * (1 - grey * 0.02)];
};

/**
 * 1200 × 1000 的四向进叉托盘，高 144 mm：底板 3 条、9 个垫块、3 条纵梁、面板 7 条（两边和中间宽，其余窄）。
 * 每块板子颜色、位置有一点差异；broken 时少一条面板、另一条断了半截。
 */
const addPallet = (
  b: PropBuilder,
  y0: number,
  age: number,
  broken: boolean,
  dx = 0,
  dz = 0,
  yaw = 0,
  // 垛里看不到棱的托盘用不带倒角的方块，省三角形
  bevelled = true,
) => {
  const plank = (w: number, h: number, d: number, r: number) =>
    bevelled ? bevelBox(w, h, d, r) : box(w, h, d, 9);
  const { rand } = b,
    place = (geo: ReturnType<typeof box>, x: number, y: number, z: number, jitter = 0.004) =>
      pose(
        pose(geo, {
          p: [x + (rand() - 0.5) * jitter, y, z + (rand() - 0.5) * jitter],
          r: [0, (rand() - 0.5) * 0.01, 0],
        }),
        {
          p: [dx, y0, dz],
          r: [0, yaw, 0],
        },
      ),
    wood = (geo: ReturnType<typeof box>) =>
      b.add('wood_pallet', geo, woodTone(rand, age), WOOD_WEAR);
  const rows = [-0.45, 0, 0.45],
    cols = [-0.525, 0, 0.525];
  for (const z of rows) {
    wood(place(plank(1.2, 0.022, 0.1, 0.003), 0, 0.011, z));
  }
  for (const x of cols) {
    for (const z of rows) {
      wood(place(plank(0.145, 0.078, 0.1, 0.006), x, 0.022 + 0.039, z));
    }
  }
  for (const z of rows) {
    wood(place(plank(1.2, 0.022, 0.1, 0.003), 0, 0.111, z));
  }
  const top: [number, number][] = [
    [-0.5275, 0.145],
    [-0.335, 0.1],
    [-0.1675, 0.1],
    [0, 0.145],
    [0.1675, 0.1],
    [0.335, 0.1],
    [0.5275, 0.145],
  ];
  top.forEach(([x, w], i) => {
    if (broken && i === 2) {
      return;
    }
    if (broken && i === 5) {
      // 断掉的板：只剩一半，断口那头往下耷拉
      wood(
        place(
          pose(plank(w, 0.022, 0.52, 0.003), { p: [0, 0, -0.24], r: [0.05, 0, 0] }),
          x,
          0.133,
          0,
        ),
      );
      return;
    }
    wood(place(plank(w, 0.022, 1.0, 0.003), x, 0.133, 0));
  });
  // 右前角垫块朝外那面的烙印（IPPC 熱處理、去皮標記），新托盘才看得清
  if (age < 0.7) {
    const lx = 0.525 + 0.0725 + 0.002,
      lz = 0.45;
    b.label(
      'HT DB',
      0.026,
      {
        p: [
          dx + Math.cos(yaw) * lx + Math.sin(yaw) * lz,
          y0 + 0.058,
          dz - Math.sin(yaw) * lx + Math.cos(yaw) * lz,
        ],
        r: [0, yaw + Math.PI / 2, 0],
      },
      { color: 'black', distress: 0.3 },
    );
  }
};

const PALLET_H = 0.144;

const buildPallet = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 7 + 3);
  addPallet(b, 0, [0.1, 0.5, 0.9, 0.3][variant] ?? 0.3, variant === 3);
  return b.build([1.2, PALLET_H, 1], [collider([-0.6, 0, -0.5], [0.6, PALLET_H, 0.5], 'wood')]);
};

/** 托盘垛：八个托盘摞起来，新旧混着，位置和角度都有一点错开。 */
const buildPalletStack = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 13 + 5),
    n = 8;
  for (let i = 0; i < n; i += 1) {
    const top = i === n - 1;
    addPallet(
      b,
      i * PALLET_H,
      b.rand(),
      top && variant === 3,
      (b.rand() - 0.5) * 0.03 + (top ? 0.03 : 0),
      (b.rand() - 0.5) * 0.03,
      (b.rand() - 0.5) * (top ? 0.08 : 0.02),
      top,
    );
  }
  const h = n * PALLET_H;
  return b.build([1.2, h, 1], [collider([-0.6, 0, -0.5], [0.6, h, 0.5], 'wood')]);
};

/**
 * 运输木箱（w × h × d）：两条底橇，箱板是横的木条，外面一圈框条（四角竖条、上下横条），长边加一根斜撑，
 * 顶盖木条上有两根横条；上面四个角包钢角码。正面喷 "THIS SIDE UP" 和箭头，侧面喷编号。
 */
const addCrate = (
  b: PropBuilder,
  w: number,
  h: number,
  d: number,
  at: { x: number; y: number; z: number; yaw: number },
  tag: string,
) => {
  const { rand } = b,
    age = rand() * 0.6,
    put = (geo: ReturnType<typeof box>) => pose(geo, { p: [at.x, at.y, at.z], r: [0, at.yaw, 0] }),
    wood = (geo: ReturnType<typeof box>) =>
      b.add('wood_pallet', put(geo), woodTone(rand, age), WOOD_WEAR),
    skid = 0.08,
    t = 0.02,
    bt = 0.022,
    bw = 0.08;
  // 底橇
  for (const z of [-d / 2 + 0.1, d / 2 - 0.1]) {
    wood(pose(bevelBox(w, skid, 0.09, 0.006), { p: [0, skid / 2, z] }));
  }
  const y0 = skid,
    bodyH = h - skid,
    planks = Math.max(3, Math.round(bodyH / 0.15));
  // 四面箱板：横木条，条之间留 4 mm 缝
  const wall = (len: number, normal: number, along: 'x' | 'z', out: number) => {
    for (let i = 0; i < planks; i += 1) {
      const ph = bodyH / planks - 0.004,
        y = y0 + (i + 0.5) * (bodyH / planks),
        geo = bevelBox(len, ph, t, 0.002);
      wood(
        along === 'x'
          ? pose(geo, { p: [0, y, normal * out] })
          : pose(geo, { p: [normal * out, y, 0], r: [0, Math.PI / 2, 0] }),
      );
    }
  };
  wall(w, 1, 'x', d / 2 - t / 2);
  wall(w, -1, 'x', d / 2 - t / 2);
  wall(d - 2 * t, 1, 'z', w / 2 - t / 2);
  wall(d - 2 * t, -1, 'z', w / 2 - t / 2);
  // 顶盖
  const lidPlanks = Math.max(3, Math.round(d / 0.16));
  for (let i = 0; i < lidPlanks; i += 1) {
    const pw = d / lidPlanks - 0.004;
    wood(
      pose(bevelBox(w, t, pw, 0.002), { p: [0, h - t / 2, -d / 2 + (i + 0.5) * (d / lidPlanks)] }),
    );
  }
  for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) {
    wood(pose(bevelBox(bw, bt, d, 0.004), { p: [x, h + bt / 2, 0] }));
  }
  // 框条：长边（±z 面）四周一圈加斜撑；短边（±x 面）竖条
  for (const s of [-1, 1]) {
    const z = s * (d / 2 + bt / 2);
    for (const y of [y0 + bw / 2, h - bw / 2]) {
      wood(pose(bevelBox(w, bw, bt, 0.004), { p: [0, y, z] }));
    }
    for (const x of [-w / 2 + bw / 2, w / 2 - bw / 2]) {
      wood(pose(bevelBox(bw, bodyH - 2 * bw, bt, 0.004), { p: [x, y0 + bodyH / 2, z] }));
    }
    const dx = w - 2 * bw,
      dy = bodyH - 2 * bw,
      len = Math.hypot(dx, dy);
    wood(
      pose(bevelBox(len - 0.02, bw * 0.9, bt, 0.004), {
        // 斜撑钉在框条外面一层，不和框条共面
        p: [0, y0 + bodyH / 2, z + s * bt],
        r: [0, 0, s * Math.atan2(dy, dx)],
      }),
    );
    const x = s * (w / 2 + bt / 2);
    for (const zz of [-d / 2 + bw / 2 + bt, d / 2 - bw / 2 - bt]) {
      wood(pose(bevelBox(bt, bodyH, bw, 0.004), { p: [x, y0 + bodyH / 2, zz] }));
    }
  }
  // 钢角码
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p: [number, number, number] = [
        sx * (w / 2 + bt + 0.001),
        h - 0.04,
        sz * (d / 2 + bt + 0.001),
      ];
      b.add(
        'steel_dark',
        put(pose(box(0.003, 0.08, 0.08), { p: [p[0], p[1], sz * (d / 2 - 0.02)] })),
        [1, 1, 1],
        { ground: 0 },
      );
      b.add(
        'steel_dark',
        put(pose(box(0.08, 0.08, 0.003), { p: [sx * (w / 2 - 0.02), p[1], p[2]] })),
        [1, 1, 1],
        { ground: 0 },
      );
    }
  }
  // 喷涂：正面（+z）的字和箭头，侧面编号
  // 字喷在框条之间的箱板上
  const faceZ = d / 2 + 0.003,
    onFace = (x: number, y: number, z: number, yaw: number) => ({
      p: [
        at.x + Math.cos(at.yaw) * x + Math.sin(at.yaw) * z,
        at.y + y,
        at.z - Math.sin(at.yaw) * x + Math.cos(at.yaw) * z,
      ] as const,
      r: [0, at.yaw + yaw, 0] as const,
    });
  // 正面：上方的搬运说明，左下的箭头（两根竖框条之间、斜撑上面）
  b.label('HANDLE WITH CARE', Math.min(0.07, h * 0.07), onFace(0, y0 + bodyH * 0.78, faceZ, 0), {
    color: 'black',
    distress: 0.3,
  });
  b.decal('arrow', Math.min(0.14, h * 0.15), onFace(-w * 0.3, y0 + bodyH * 0.3, faceZ, 0));
  // 右侧面（+x）：货号
  b.label(tag, Math.min(0.08, h * 0.08), onFace(w / 2 + 0.003, y0 + bodyH * 0.55, 0, Math.PI / 2), {
    color: 'black',
    distress: 0.3,
  });
};

const buildCrate = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 19 + 11);
  addCrate(b, 1.04, 0.95, 0.84, { x: 0, y: 0, z: 0, yaw: 0 }, `P9-${2300 + variant * 17}`);
  return b.build([1.1, 1, 0.9], [collider([-0.55, 0, -0.45], [0.55, 1, 0.45], 'wood')]);
};

/**
 * 木箱垛：底下一个大箱，上面一个小箱居中放着，一根橙色捆带从底箱底橇上方起，沿两侧上来、翻过小箱的顶，
 * 把两个箱子勒在一起。捆带的折点按两个箱子的外框（箱子半宽 + 框条厚）算。
 */
const buildCrateStack = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 23 + 7),
    big = { w: 1.14, h: 1.0, d: 0.94 },
    small = { w: 0.8, h: 0.8, d: 0.7 },
    frame = 0.022 + 0.004,
    lidRail = 0.022;
  addCrate(b, big.w, big.h, big.d, { x: 0, y: 0, z: 0, yaw: 0 }, `P9-${4100 + variant * 13}`);
  addCrate(
    b,
    small.w,
    small.h,
    small.d,
    { x: 0, y: big.h, z: 0, yaw: 0 },
    `P9-${4200 + variant * 11}`,
  );
  const strap: RGB = [1.25, 0.75, 0.35],
    sw = 0.05,
    st = 0.004,
    zs = 0.16,
    bx = big.w / 2 + frame,
    sx = small.w / 2 + frame,
    // 小箱的底橇在大箱顶盖两根横条之间，直接落在盖板上
    top = big.h + small.h + lidRail + 0.004,
    ledge = big.h + lidRail + 0.004;
  const pts: [number, number][] = [
    [-bx, 0.1],
    [-bx, ledge],
    [-sx, ledge + 0.03],
    [-sx, top - 0.02],
    [-sx + 0.04, top],
    [sx - 0.04, top],
    [sx, top - 0.02],
    [sx, ledge + 0.03],
    [bx, ledge],
    [bx, 0.1],
  ];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, y0] = pts[i]!,
      [x1, y1] = pts[i + 1]!,
      len = Math.hypot(x1 - x0, y1 - y0);
    b.add(
      'plastic_red',
      pose(box(len, st, sw, 0.1), {
        p: [(x0 + x1) / 2, (y0 + y1) / 2, zs],
        r: [0, 0, Math.atan2(y1 - y0, x1 - x0)],
      }),
      strap,
      { ground: 0.2 },
    );
  }
  // 棘轮扣：捆带上一块小钢件
  b.add(
    'steel_bare',
    pose(bevelBox(0.03, 0.11, 0.07, 0.006), { p: [bx + 0.014, 0.45, zs] }),
    [1, 1, 1],
    {
      ground: 0,
    },
  );
  const cols: Collider[] = [
    collider([-bx, 0, -big.d / 2 - frame], [bx, big.h + lidRail, big.d / 2 + frame], 'wood'),
    collider([-sx, big.h, -small.d / 2 - frame], [sx, top, small.d / 2 + frame], 'wood'),
  ];
  return b.build([1.2, top, 1], cols);
};

/**
 * 电缆盘：直径 1.3 m、宽 0.8 m，轴沿 z。两片侧板是竖木板拼的圆，外面钉两根十字撑；中间绕满黑色电缆，
 * 一根电缆螺旋地绕满盘芯，线头从一边垂到地上。侧板上喷型号和滚动方向的箭头。
 */
const buildCableReel = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 29 + 1),
    R = 0.65,
    W = 0.8,
    plank = 0.04,
    cy = R,
    age = 0.3 + b.rand() * 0.5;
  // 侧板：七块竖木板，每块按圆裁边
  const boards = 7;
  for (const s of [-1, 1]) {
    for (let i = 0; i < boards; i += 1) {
      const x0 = -R + (i * 2 * R) / boards + 0.002,
        x1 = -R + ((i + 1) * 2 * R) / boards - 0.002,
        outline: P2[] = [];
      const top = (x: number) => Math.sqrt(Math.max(0, R * R - x * x));
      const steps = 6;
      for (let k = 0; k <= steps; k += 1) {
        const x = x0 + ((x1 - x0) * k) / steps;
        outline.push([x, -top(x)]);
      }
      for (let k = steps; k >= 0; k -= 1) {
        const x = x0 + ((x1 - x0) * k) / steps;
        outline.push([x, top(x)]);
      }
      b.add(
        'wood_dark',
        pose(slab(outline, plank, 0.004), { p: [0, cy, s * (W / 2 - plank / 2)] }),
        woodTone(b.rand, age),
        WOOD_WEAR,
      );
    }
    // 外侧十字撑和中心的钢轴套
    for (const a of [0, Math.PI / 2]) {
      b.add(
        'wood_dark',
        pose(bevelBox(2 * R - 0.08, 0.1, 0.04, 0.005), {
          p: [0, cy, s * (W / 2 + 0.02)],
          r: [0, 0, a + Math.PI / 4],
        }),
        woodTone(b.rand, age),
        WOOD_WEAR,
      );
    }
    b.add(
      'steel_dark',
      pose(cyl(0.07, 0.07, 0.03, 16), { p: [0, cy, s * (W / 2 + 0.05)], r: [Math.PI / 2, 0, 0] }),
      [1, 1, 1],
      {
        ground: 0,
      },
    );
    // 四颗螺栓，穿过十字撑（撑在 45° 和 135° 方向，外表面在 W/2 + 0.04）
    for (let k = 0; k < 4; k += 1) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      b.add(
        'steel_bare',
        pose(cyl(0.012, 0.012, 0.02, 6), {
          p: [Math.cos(a) * 0.24, cy + Math.sin(a) * 0.24, s * (W / 2 + 0.048)],
          r: [Math.PI / 2, 0, 0],
        }),
        [0.8, 0.8, 0.8],
        { ground: 0 },
      );
    }
  }
  // 电缆：螺旋绕在盘芯上 —— 底下一层实心圆柱，表面一根沿螺旋线走的电缆（从一边绕到另一边）
  const inner = W - 2 * plank,
    outer = 0.38 + (variant % 3) * 0.03,
    cable = 0.016,
    turns = Math.floor(inner / (cable * 2.4)),
    perTurn = 14;
  b.add(
    'rubber',
    pose(cyl(outer - cable, outer - cable, inner, 28, true, 1), {
      p: [0, cy, 0],
      r: [Math.PI / 2, 0, 0],
    }),
    [0.3, 0.3, 0.32],
    {
      ground: 0.2,
    },
  );
  let prev: [number, number, number] | null = null;
  for (let k = 0; k <= turns * perTurn; k += 1) {
    const a = (k / perTurn) * Math.PI * 2,
      z = -inner / 2 + cable + (k / (turns * perTurn)) * (inner - 2 * cable),
      p: [number, number, number] = [Math.cos(a) * outer, cy + Math.sin(a) * outer, z];
    if (prev) {
      b.add('rubber', rod(prev, p, cable, 5), [0.32, 0.32, 0.34], { ground: 0.2, grain: 0.04 });
    }
    prev = p;
  }
  // 线头：从盘芯一侧拉出来，从两片侧板之间垂到地上
  const end: [number, number, number][] = [
    [outer, cy, inner / 2 - cable],
    [outer + 0.12, cy - 0.2, inner / 2 - 0.04],
    [0.62, 0.28, 0.32],
    [0.72, 0.04, 0.38],
    [0.95, 0.025, 0.36],
  ];
  for (let i = 0; i < end.length - 1; i += 1) {
    b.add('rubber', rod(end[i]!, end[i + 1]!, cable * 1.2, 8), [0.32, 0.32, 0.34], { ground: 0.2 });
  }
  b.add(
    'rubber',
    pose(cyl(cable * 1.2, cable * 1.2, 0.01, 8), {
      p: [0.955, 0.025, 0.36],
      r: [0, 0, Math.PI / 2],
    }),
    [0.6, 0.45, 0.2],
    {
      ground: 0,
    },
  );
  // 侧板（+z 那面）上的字：型号在上、长度和盘号在下，十字撑盖住的地方被撑挡着
  const face = W / 2 + 0.003;
  b.label(
    ['H07RN-F 5G6', 'NYCWY 4X50', 'N2XSY 1X240'][variant % 3]!,
    0.065,
    { p: [0, cy + 0.5, face] },
    {
      color: 'yellow',
      distress: 0.3,
    },
  );
  b.label(
    `DRUM ${71 + variant * 3} · ${250 + variant * 150} M`,
    0.05,
    { p: [0, cy - 0.5, face] },
    {
      color: 'yellow',
      distress: 0.3,
    },
  );
  b.decal('arrow', 0.15, { p: [-0.5, cy, face], r: [0, 0, Math.PI / 2] });
  return b.build([1.3, 1.3, 0.8], [collider([-0.65, 0, -0.45], [0.65, 1.3, 0.45], 'wood')]);
};

const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

registerPropPhysics('pallet', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = opts.broken ? 3 : seedOf(opts, 3);
  return cached(`pallet|${v}`, () => buildPallet(ctx, v));
});
registerPropPhysics('pallet_stack', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  const group = cached(`pallet_stack|${v}`, () => buildPalletStack(ctx, v));
  return attachLod1(
    group,
    matsOf(ctx).get('wood_pallet', { vertexColors: true }),
    lod1Box(1.2, 1.15, 1.0, 0, 0.72, 0.9),
  );
});
registerPropPhysics('crate_wood', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  return cached(`crate_wood|${v}`, () => buildCrate(ctx, v));
});
registerPropPhysics('crate_stack', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  const group = cached(`crate_stack|${v}`, () => buildCrateStack(ctx, v));
  return attachLod1(
    group,
    matsOf(ctx).get('wood_pallet', { vertexColors: true }),
    lod1Box(1.14, 1.78, 0.94, 0, 0.76, 0.92),
  );
});
registerPropPhysics('cable_reel', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`cable_reel|${v}`, () => buildCableReel(ctx, v));
});
