/**
 * 岸线：各关卡共用的码头边（LevelDef.base 为 'quay' / 'berth4' 是海港，'riverbank' 是河岸）。
 *
 * 构造按常见的集装箱码头：
 * - 岸壁（脏混凝土）往下到水里，顶上一道预制的胸墙（cope）；临水的棱上包一道角钢，防靠船和车轮啃坏棱角。
 * - 胸墙上离边 1.1 m 一道黄色安全线；一排车挡（预制块，2 m 一节，黄黑斜纹），缆桩和爬梯处断开。
 * - 胸墙每 7.5 m 一道伸缩缝，从顶面一直下到岸壁。
 * - 海港才有：爬梯（两根扁钢梯梁、撑脚、圆钢踏棍，顶上两个扶手圈）、拱形橡胶护舷（上下两块钢法兰）、
 *   系船柱（bollard_mooring 道具）、两条岸桥轨道（轨面高出地面 6 mm、压板、两头车挡）。
 *
 * 位置是关卡的约定（关卡数据、吊机都按这些摆）：岸边在 x = 30，岸线 z 从 −30 到 28，
 * 爬梯在 z = 20，岸桥轨道在 x = 18.5 和 28.5，系船柱在 x = 29.2。
 */
import type { GameContext } from '../context';
import { PropBuilder, bevelBox, box, cyl, pose, rod, type RGB } from '../props/kit';
import type { Stage } from './stage';

export const QUAY = {
  x: 30,
  z0: -30,
  z1: 28,
  ladderZ: 20,
  rails: [18.5, 28.5],
  bollardX: 29.2,
  /** 靠在这段码头的货轮的中线 x（货轮、岸桥小车停的位置都按它）。 */
  shipX: 41,
  /** 岸桥钢轨的轨顶高：钢轨埋在路面里，只露出 6 mm（下面 rails 的钢轨盒 0.012 高、中心在路面）。 */
  railTop: 0.006,
  /** 胸墙顶面高；临水棱上包的角钢的厚度（角钢顶面和临水面各一片）。 */
  top: 0.03,
  angle: 0.012,
  /** 海面高度（各关卡的 seaY）。 */
  sea: -1.6,
  bollardZ: [-22, -12, -2, 9, 16.4, 25.6],
} as const;

const WHITE: RGB = [1, 1, 1];
/** 胸墙宽（安全线、车挡、缆桩都在它上面）、顶面高、往下到哪；岸壁到水下多深；海面高度。 */
const COPE_W = 1.3;
const TOP = QUAY.top;
const COPE_BOTTOM = -0.45;
const WALL_BOTTOM = -4.5;
const SEA = QUAY.sea;
/** 车挡：离边的距离、宽、高、一节长、节间缝。 */
const KERB = { inset: 0.45, w: 0.3, h: 0.25, len: 2, gap: 0.02 };
const JOINT = 7.5;

/** 区间 [a, b] 去掉 holes 里的段，剩下的段。 */
const minus = (a: number, b: number, holes: [number, number][]): [number, number][] => {
  const out: [number, number][] = [];
  let at = a;
  for (const [h0, h1] of [...holes].sort((p, q) => p[0] - q[0])) {
    if (h0 > at) {
      out.push([at, Math.min(h0, b)]);
    }
    at = Math.max(at, h1);
  }
  if (at < b) {
    out.push([at, b]);
  }
  return out.filter(([p, q]) => q - p > 0.05);
};

export const buildQuay = (ctx: GameContext, stage: Stage, harbour: boolean): void => {
  const { x: X, z0, z1, ladderZ } = QUAY,
    b = new PropBuilder(ctx, harbour ? 41 : 43),
    span = z1 - z0 + 2,
    zc = (z0 + z1) / 2,
    concrete = { ground: 0, streaks: 0.35, blotch: 0.3, blotchColor: [0.42, 0.4, 0.36] as RGB },
    steel = { ground: 0, streaks: 0.6, blotch: 0.5, blotchColor: [0.45, 0.28, 0.17] as RGB };
  // 岸壁：临水的竖面，往下越来越脏（潮位以下长了藻）
  b.add(
    'concrete_dirty',
    pose(box(0.6, COPE_BOTTOM - WALL_BOTTOM, span, 0.8), {
      p: [X - 0.3, (COPE_BOTTOM + WALL_BOTTOM) / 2, zc],
    }),
    [0.92, 0.9, 0.86],
    { ground: 0, streaks: 0.6, blotch: 0.55, blotchColor: [0.3, 0.33, 0.27] },
  );
  // 胸墙：临水的棱倒角
  b.add(
    'concrete',
    pose(bevelBox(COPE_W, TOP - COPE_BOTTOM, span, 0.04), {
      p: [X - COPE_W / 2, (TOP + COPE_BOTTOM) / 2, zc],
    }),
    WHITE,
    concrete,
  );
  // 棱上的角钢：顶面一片、临水面一片
  b.add(
    'steel_worn',
    pose(box(0.12, QUAY.angle, span, 0.6), { p: [X - 0.06, TOP + QUAY.angle / 2, zc] }),
    WHITE,
    steel,
  );
  b.add(
    'steel_worn',
    pose(box(QUAY.angle, 0.12, span, 0.6), { p: [X + QUAY.angle / 2, TOP - 0.06, zc] }),
    WHITE,
    steel,
  );
  // 安全线
  b.add('paint_yellow', pose(box(0.1, 0.004, span, 1), { p: [X - 1.1, TOP + 0.002, zc] }), WHITE, {
    ground: 0,
    streaks: 0.2,
    blotch: 0.3,
    blotchColor: [0.5, 0.46, 0.36],
  });
  // 伸缩缝
  for (let z = z0 + JOINT / 2; z < z1; z += JOINT) {
    b.add(
      'steel_dark',
      pose(box(COPE_W - 0.02, 0.002, 0.02, 1), { p: [X - COPE_W / 2, TOP + 0.0002, z] }),
      WHITE,
      {
        ground: 0,
      },
    );
    b.add(
      'steel_dark',
      pose(box(0.002, TOP - WALL_BOTTOM, 0.02, 1), { p: [X + 0.0008, (TOP + WALL_BOTTOM) / 2, z] }),
      WHITE,
      {
        ground: 0,
      },
    );
  }
  // 车挡：缆桩前后各让 1 m，爬梯前后各让 1.5 m
  const holes: [number, number][] = [
    ...(harbour ? QUAY.bollardZ.map((z): [number, number] => [z - 1, z + 1]) : []),
    ...(harbour ? [[ladderZ - 1.5, ladderZ + 1.5] as [number, number]] : []),
  ];
  const kerbs = minus(z0 + 0.3, z1 - 0.3, holes);
  for (const [a, c] of kerbs) {
    const n = Math.max(1, Math.round((c - a) / KERB.len)),
      step = (c - a) / n;
    for (let k = 0; k < n; k += 1) {
      b.add(
        'hazard_stripes',
        pose(bevelBox(KERB.w, KERB.h, step - KERB.gap, 0.025), {
          p: [X - KERB.inset - KERB.w / 2, TOP + KERB.h / 2, a + step * (k + 0.5)],
        }),
        WHITE,
        { ground: 0.2, groundH: 0.15, streaks: 0.3, blotch: 0.35, blotchColor: [0.4, 0.38, 0.33] },
      );
    }
  }
  // 岸壁上的锈痕和污渍：缆桩底下各一条锈，其余随机几条
  for (const z of harbour ? QUAY.bollardZ : []) {
    b.decal('rust_run', 0.9, {
      p: [X + 0.004, COPE_BOTTOM - 0.48, z + 0.2],
      r: [0, Math.PI / 2, 0],
    });
  }
  for (let k = 0; k < 7; k += 1) {
    const z = z0 + 2 + b.rand() * (z1 - z0 - 4);
    if (Math.abs(z - ladderZ) > 1.2) {
      b.decal('grime_streak', 1.4 + b.rand(), { p: [X + 0.0035, -1.6, z], r: [0, Math.PI / 2, 0] });
    }
  }
  if (harbour) {
    ladder(b, X, ladderZ);
    fenders(b, X);
    rails(b);
  }
  stage.staticRoot.add(b.build([COPE_W, TOP - WALL_BOTTOM, span], []));
  // 胸墙和岸壁的碰撞（不进导航网格），临水一侧一道只挡玩家的墙（不让掉进水里）
  stage.col(X - COPE_W, WALL_BOTTOM, z0 - 1, X, TOP, z1 + 1, 'concrete', { noNav: true });
  stage.col(X + 0.03, -5, z0 - 2, X + 0.7, 8, z1 + 2, 'concrete', { playerOnly: true });
  // 车挡：每一排连续的一段一个碰撞盒（节间的缝人钻不过去）
  for (const [a, c] of kerbs) {
    stage.col(X - KERB.inset - KERB.w, TOP, a, X - KERB.inset, TOP + KERB.h, c, 'concrete');
  }
  for (const z of harbour ? QUAY.bollardZ : []) {
    stage.place('bollard_mooring', QUAY.bollardX, z, 0, { seed: 7 + Math.round(Math.abs(z) * 3) });
  }
  if (harbour) {
    // 车挡连缓冲块一起挡
    for (const x of QUAY.rails) {
      for (const [z, face] of [
        [z0 + STOP.inset, 1],
        [z1 - STOP.inset, -1],
      ] as const) {
        const near = z + face * (STOP.len / 2 + STOP.buffer),
          far = z - face * (STOP.len / 2);
        stage.col(
          x - STOP.half,
          0,
          Math.min(near, far),
          x + STOP.half,
          0.8,
          Math.max(near, far),
          'metal',
        );
      }
    }
  }
};

/**
 * 爬梯：两根扁钢梯梁（80 × 16 mm）离岸壁 150 mm，每 1.2 m 一对撑脚；圆钢踏棍 300 mm 一档；
 * 胸墙顶上两个扶手圈（半个椭圆：从梯梁顶往岸上跨 0.6 m、拱高 1 m，Ø32 圆钢），上岸时抓手。
 */
const ladder = (b: PropBuilder, X: number, z: number) => {
  const yellow = { ground: 0, streaks: 0.4, blotch: 0.45, blotchColor: [0.45, 0.3, 0.18] as RGB },
    off = 0.15,
    lx = X + off,
    top = TOP,
    bottom = -4.2;
  for (const s of [-1, 1]) {
    const zz = z + s * 0.23;
    b.add(
      'paint_yellow',
      pose(box(0.016, top - bottom, 0.08, 0.6), { p: [lx, (top + bottom) / 2, zz] }),
      WHITE,
      yellow,
    );
    for (let y = bottom + 0.3; y < top - 0.2; y += 1.2) {
      b.add(
        'paint_yellow',
        pose(box(off, 0.05, 0.016, 1), { p: [X + off / 2, y, zz] }),
        WHITE,
        yellow,
      );
    }
    const pts: [number, number, number][] = [];
    for (let k = 0; k <= 10; k += 1) {
      const a = (k / 10) * Math.PI;
      pts.push([lx - 0.3 + Math.cos(a) * 0.3, top + Math.sin(a) * 1.0, zz]);
    }
    for (let k = 0; k < pts.length - 1; k += 1) {
      b.add('paint_yellow', rod(pts[k]!, pts[k + 1]!, 0.016, 8), WHITE, yellow);
    }
    // 落在胸墙上的那头焊一块底板
    b.add(
      'steel_dark',
      pose(box(0.09, 0.012, 0.09, 1), { p: [lx - 0.6, top + 0.006, zz] }),
      WHITE,
      { ground: 0 },
    );
  }
  for (let y = bottom + 0.15; y < top - 0.1; y += 0.3) {
    b.add('steel_galv', rod([lx, y, z - 0.23], [lx, y, z + 0.23], 0.0125, 6), WHITE, {
      ground: 0,
      streaks: 0.5,
      blotch: 0.4,
      blotchColor: [0.42, 0.3, 0.2],
    });
  }
  b.label(
    'LADDER',
    0.16,
    { p: [X - 0.75, TOP + 0.003, z], r: [-Math.PI / 2, 0, Math.PI / 2] },
    { color: 'yellow', font: 'stencil', distress: 0.45 },
  );
};

/**
 * 拱形橡胶护舷：每 6 m 一块（爬梯两边让开），从胸墙底一直到离海面 0.1 m（高约 1 m）、宽 0.3 m、凸出 0.25 m，
 * 上下两块钢法兰压在岸壁上。
 */
const fenders = (b: PropBuilder, X: number) => {
  const { z0, z1, ladderZ } = QUAY,
    hi = COPE_BOTTOM - 0.02,
    lo = SEA + 0.1,
    mid = (hi + lo) / 2;
  for (let z = z0 + 3; z < z1 - 0.5; z += 6) {
    if (Math.abs(z - ladderZ) < 2.5) {
      continue;
    }
    b.add(
      'rubber',
      pose(bevelBox(0.25, hi - lo - 0.16, 0.3, 0.05), { p: [X + 0.125, mid, z] }),
      [0.5, 0.5, 0.52],
      {
        ground: 0,
        streaks: 0.5,
        blotch: 0.4,
        blotchColor: [0.4, 0.4, 0.35],
      },
    );
    for (const y of [hi - 0.07, lo + 0.07]) {
      b.add('steel_dark', pose(box(0.03, 0.14, 0.46, 1), { p: [X + 0.015, y, z] }), WHITE, {
        ground: 0,
        streaks: 0.6,
        blotch: 0.6,
        blotchColor: [0.45, 0.28, 0.17],
      });
      for (const dz of [-0.17, 0.17]) {
        b.add(
          'steel_galv',
          pose(cyl(0.018, 0.018, 0.02, 6, false, 1), {
            p: [X + 0.04, y, z + dz],
            r: [0, 0, Math.PI / 2],
          }),
          WHITE,
          { ground: 0 },
        );
      }
    }
  }
};

/** 岸桥轨道车挡离岸线两头的距离、挡块的半宽半长、缓冲块伸出多少。 */
const STOP = { inset: 0.5, half: 0.2, len: 0.5, buffer: 0.16 };

/**
 * 岸桥轨道：钢轨埋在路面里，轨面只高出地面 6 mm（车能压过去），两侧一条 0.42 m 宽的灌浆带；
 * 压板 0.45 m 一块、左右交错；两头各一个车挡：焊死的钢块（黄黑斜纹），朝轨道一面两个圆柱橡胶缓冲。
 */
const rails = (b: PropBuilder) => {
  const { z0, z1, rails: xs } = QUAY,
    a = z0 + 0.25,
    c = z1 - 0.25,
    len = c - a,
    zc = (a + c) / 2;
  for (const x of xs) {
    b.add('steel_dark', pose(box(0.42, 0.004, len, 1), { p: [x, 0.002, zc] }), [0.7, 0.7, 0.7], {
      ground: 0,
    });
    b.add('steel_worn', pose(box(0.1, 0.012, len, 0.6), { p: [x, 0, zc] }), WHITE, {
      ground: 0,
      blotch: 0.3,
      blotchColor: [0.5, 0.36, 0.25],
    });
    let side = 1;
    for (let z = a + 0.3; z < c - 0.2; z += 0.45) {
      b.add(
        'steel_dark',
        pose(box(0.07, 0.014, 0.09, 1), { p: [x + side * 0.11, 0.007, z] }),
        WHITE,
        { ground: 0 },
      );
      side = -side;
    }
    for (const [z, face] of [
      [z0 + STOP.inset, 1],
      [z1 - STOP.inset, -1],
    ] as const) {
      b.add(
        'hazard_stripes',
        pose(bevelBox(2 * STOP.half, 0.8, STOP.len, 0.03), { p: [x, 0.4, z] }),
        WHITE,
        {
          ground: 0.3,
          groundH: 0.3,
          streaks: 0.4,
        },
      );
      for (const dx of [-0.09, 0.09]) {
        b.add(
          'rubber',
          pose(cyl(0.08, 0.08, STOP.buffer, 12, false, 1), {
            p: [x + dx, 0.5, z + face * (STOP.len / 2 + STOP.buffer / 2)],
            r: [Math.PI / 2, 0, 0],
          }),
          [0.5, 0.5, 0.52],
          { ground: 0 },
        );
      }
    }
  }
};
