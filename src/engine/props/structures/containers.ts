/**
 * 干货集装箱：20 英尺、40 英尺、40 英尺高箱。
 *
 * 尺寸和构件按标准：外形 ISO 668（长 6.058 / 12.192 m、宽 2.438 m、高 2.591 / 2.896 m，这里取 physics 尺寸表的
 * 值），角件 ISO 1161（178 × 162 × 118 mm），箱号 ISO 6346（三个字母的箱主代码 + U、六位序号、一位校验码，
 * 校验码按标准算），尺寸类型代码 22G1 / 42G1 / 45G1，20 英尺箱底侧梁上的叉槽中心距 2050 mm。
 *
 * 接口（关卡按这些摆，见 world/stage.ts 的 stack）：
 * - 长边沿 x，箱门在 +x 一头，−x 是前端墙（冷藏机组挂在这头）。
 * - opts：seed（变体和箱号）、color（physics 调色板里的 8 种漆色）、wear（0..1，按 0.25 取整）、
 *   doors（0..1，箱门开多少）。userData.color / userData.doors 记下实际用的值。
 * - 门开着（doors > 0.02）时箱里能进：前端墙、两侧墙、顶板、地板、门框柱、门楣和开着的门各有碰撞，墙的厚度按板的里面算；
 *   关着时整箱一块。
 */
import { BufferAttribute, BufferGeometry } from '../../three/binds';
import type { Mesh } from '../../three/binds';
import type { GameContext } from '../../context';
import { registerPropPhysics } from '../../physics';
import { matsOf, propSpec, type PropOpts } from '../runtime';
import {
  PropBuilder,
  bevelBox,
  box,
  cached,
  collider,
  cyl,
  pose,
  type Collider,
  type Fold,
  type RGB,
} from '../kit';

const WHITE: RGB = [1, 1, 1];
const COLORS = ['teal', 'grey', 'orange', 'white', 'blue', 'yellow', 'green', 'red'] as const;
const LIGHT = new Set(['white', 'yellow']);
/** ISO 1161 角件：沿长 178、沿宽 162、高 118 mm。 */
const CAST: [number, number, number] = [0.178, 0.118, 0.162];
/** 底侧梁高、顶侧梁高（到箱顶），墙板从底梁顶到顶梁底。 */
const SILL = 0.16;
/** 箱底侧梁的顶（冷藏机组的底边和它齐平，见 world/stage.ts 的 stack）。 */
export const CONTAINER_SILL = SILL;
const HEAD = 0.1;
const KINDS = {
  container20: { type: '22G1', inside: [5.898, 2.352, 2.393] },
  container40: { type: '42G1', inside: [12.032, 2.352, 2.393] },
  container40hc: { type: '45G1', inside: [12.032, 2.352, 2.698] },
} as const;
type Kind = keyof typeof KINDS;

/**
 * 梯形瓦楞的截面：周期 pitch，外平面在 0、里平面在 −depth，两段斜边各占 (pitch − 外平 − 里平) / 2。
 * 侧墙按常见的 1.6 mm 耐候钢侧板：周期 278 mm、深 36 mm。
 */
export interface Wave {
  pitch: number;
  depth: number;
  outer: number;
  inner: number;
}
export const SIDE: Wave = { pitch: 0.278, depth: 0.036, outer: 0.07, inner: 0.074 };
const ROOF: Wave = { pitch: 0.23, depth: 0.018, outer: 0.1, inner: 0.08 };
const FRONT: Wave = { pitch: 0.33, depth: 0.045, outer: 0.09, inner: 0.1 };

/** 截面在板上位置 s 处的 z（板从 a 开始，一开始是里平面）。 */
const waveZ = (w: Wave, a: number) => (s: number) => {
  const slope = (w.pitch - w.outer - w.inner) / 2,
    t = (((s - a) % w.pitch) + w.pitch) % w.pitch;
  if (t < w.inner) {
    return -w.depth;
  }
  if (t < w.inner + slope) {
    return -w.depth + ((t - w.inner) / slope) * w.depth;
  }
  if (t < w.inner + slope + w.outer) {
    return 0;
  }
  return -((t - w.inner - slope - w.outer) / slope) * w.depth;
};

/** 截面（从 a0 起相位）在 [lo, hi] 里的折点：每个周期四个，两头补上。 */
const waveBreaks = (w: Wave, a0: number, lo: number, hi: number): number[] => {
  const slope = (w.pitch - w.outer - w.inner) / 2,
    marks = [0, w.inner, w.inner + slope, w.inner + slope + w.outer],
    out = [lo];
  for (let base = a0 + Math.floor((lo - a0) / w.pitch) * w.pitch; base < hi; base += w.pitch) {
    for (const m of marks) {
      const s = base + m;
      if (s > lo + 1e-4 && s < hi - 1e-4) {
        out.push(s);
      }
    }
  }
  out.push(hi);
  return out;
};

/** 贴在板上 s0 处的贴花跟着瓦楞起伏（贴花的 x 和板的 x 同向）。 */
const onWave = (w: Wave, a0: number, s0: number): Fold => {
  const z = waveZ(w, a0);
  return {
    z: (dx) => z(s0 + dx),
    breaks: (lo, hi) => waveBreaks(w, a0, s0 + lo, s0 + hi).map((s) => s - s0),
  };
};

/**
 * 一张瓦楞板（板的局部坐标：x 沿板、y 向上、z 朝外）：截面沿 x，按 rows 分行（行多一点，做旧的上下渐变才平滑）。
 * back 为真时朝里（−z）的一面，往里让 thick（箱里能看见的内壁）。
 * phase 是截面的起点（默认就是 a）：一面墙切成几块时都给同一个 phase，块与块之间的波纹接得上。
 */
export const sheet = (
  w: Wave,
  a: number,
  b: number,
  rows: number[],
  back = false,
  thick = 0.002,
  phase = a,
) => {
  const xs = waveBreaks(w, phase, a, b),
    z = waveZ(w, phase),
    pos: number[] = [],
    uv: number[] = [];
  const put = (x: number, y: number) => {
    pos.push(x, y, z(x) - (back ? thick : 0));
    uv.push(x, y);
  };
  for (let i = 0; i < xs.length - 1; i += 1) {
    const x0 = xs[i]!,
      x1 = xs[i + 1]!;
    for (let j = 0; j < rows.length - 1; j += 1) {
      const y0 = rows[j]!,
        y1 = rows[j + 1]!;
      const quad: [number, number][] = back
        ? [
            [x0, y0],
            [x1, y1],
            [x1, y0],
            [x0, y0],
            [x0, y1],
            [x1, y1],
          ]
        : [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y0],
            [x1, y1],
            [x0, y1],
          ];
      for (const [x, y] of quad) {
        put(x, y);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.computeVertexNormals();
  return geo;
};

/** ISO 6346 校验码：字母按 A=10 起、跳过 11 的倍数取值，第 i 位乘 2^i，和模 11 再模 10。 */
export const checkDigit = (code: string): number => {
  const letter = (c: string) => {
    let v = 10;
    for (let k = 65; k < c.charCodeAt(0); k += 1) {
      v += 1;
      if (v % 11 === 0) {
        v += 1;
      }
    }
    return v;
  };
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const c = code[i]!,
      v = c >= 'A' && c <= 'Z' ? letter(c) : Number(c);
    sum += v * 2 ** i;
  }
  return (sum % 11) % 10;
};

/** 虚构的箱主代码（第四个字母 U 表示货运集装箱）。 */
const OWNERS = ['CRDU', 'PNRU', 'HLXU', 'KSTU', 'MRVU', 'ATBU', 'GWYU', 'DLNU'];

const fmt = (n: number) => n.toLocaleString('en-US');

/**
 * 箱门（铰链在 side 一侧的门框柱上）：门板在“以铰链轴为原点、关着时”的坐标里建，再绕铰链轴转 open（弧度）摆出去。
 * 门板朝外的面在 x = 0（铰链轴在这个面上），门沿 −side·z 伸到中缝；seal 为真的那扇在自由边带密封胶条。
 * 门外的五金最多凸出 75 mm，铰链轴放在箱端往里 85 mm，五金不出箱长。
 */
const door = (
  b: PropBuilder,
  hinge: [number, number],
  side: number,
  open: number,
  dw: number,
  y0: number,
  y1: number,
  paint: string,
  wearP: object,
  seal: boolean,
): ((
  u: number,
  y: number,
  n: number,
) => { p: [number, number, number]; r: [number, number, number] }) => {
  const yaw = -side * open,
    c = Math.cos(yaw),
    s = Math.sin(yaw),
    put = (geo: BufferGeometry) =>
      pose(pose(geo, { r: [0, yaw, 0] }), { p: [hinge[0], 0, hinge[1]] }),
    // 门上一点：u 从铰链往中缝量，n 往外量
    at = (u: number, y: number, n: number) => {
      const lx = n,
        lz = -side * u;
      return {
        p: [hinge[0] + lx * c + lz * s, y, hinge[1] - lx * s + lz * c] as [number, number, number],
        r: [0, Math.PI / 2 + yaw, 0] as [number, number, number],
      };
    },
    h = y1 - y0,
    ym = (y0 + y1) / 2;
  b.add(
    paint,
    put(pose(bevelBox(0.04, h, dw, 0.006), { p: [-0.02, ym, -side * (dw / 2)] })),
    WHITE,
    wearP,
  );
  // 门板上四道横向加强槽（压出来的箱形槽，凸出 18 mm）
  for (let k = 0; k < 4; k += 1) {
    const y = y0 + h * (0.17 + k * 0.22);
    b.add(
      paint,
      put(pose(bevelBox(0.018, 0.1, dw - 0.12, 0.006), { p: [0.009, y, -side * (dw / 2)] })),
      [0.94, 0.94, 0.94],
      wearP,
    );
  }
  if (seal) {
    b.add(
      'rubber',
      put(pose(box(0.03, h - 0.04, 0.01, 1), { p: [-0.02, ym, -side * (dw + 0.005)] })),
      [0.5, 0.5, 0.52],
      { ground: 0 },
    );
  }
  // 四个铰链：套在铰链轴上的筒，和压在门板上的铰链板
  for (const y of HINGES(y0, y1)) {
    b.add('steel_dark', put(pose(cyl(0.02, 0.02, 0.12, 8, false, 1), { p: [0, y, 0] })), WHITE, {
      ground: 0,
      streaks: 0.4,
    });
    b.add(
      paint,
      put(pose(box(0.008, 0.07, 0.16, 1), { p: [0.004, y, -side * 0.08] })),
      WHITE,
      wearP,
    );
  }
  // 两根锁杆：上下插进门框的锁座；导向座在门底、第二道加强槽上和门顶；
  // 把手都朝门的自由边放平，末端扣在把手座里
  for (const u of [dw * 0.3, dw * 0.71]) {
    const z = -side * u;
    b.add(
      'steel_galv',
      put(pose(cyl(0.016, 0.016, h + 0.06, 8, false, 1), { p: [0.04, ym, z] })),
      [0.72, 0.72, 0.72],
      { ground: 0.1, streaks: 0.5 },
    );
    for (const y of [y0 + 0.1, y0 + h * 0.39, y1 - 0.03]) {
      b.add('steel_galv', put(pose(box(0.035, 0.06, 0.06, 1), { p: [0.03, y, z] })), WHITE, {
        ground: 0,
      });
    }
    const hy = y0 + 0.92;
    b.add(
      'steel_galv',
      put(pose(box(0.024, 0.028, 0.27, 1), { p: [0.064, hy, -side * (u + 0.135)] })),
      WHITE,
      { ground: 0 },
    );
    b.add(
      paint,
      put(pose(box(0.04, 0.1, 0.06, 1), { p: [0.032, hy, -side * (u + 0.28)] })),
      [0.9, 0.9, 0.9],
      wearP,
    );
  }
  return at;
};

/** 每扇门四个铰链的高度。 */
const HINGES = (y0: number, y1: number) => [
  y0 + 0.22,
  y0 + (y1 - y0) * 0.37,
  y0 + (y1 - y0) * 0.63,
  y1 - 0.22,
];

const buildContainer = (
  ctx: GameContext,
  kind: Kind,
  variant: number,
  color: string,
  doors: number,
  wear: number,
) => {
  const spec = propSpec(kind),
    L = spec[0],
    H = spec[1],
    W = spec[2],
    info = KINDS[kind],
    b = new PropBuilder(ctx, variant * 211 + L * 10 + H),
    paint = `paint_${color}`,
    ink = LIGHT.has(color) ? 'black' : 'white',
    wearP = {
      ground: 0.25 + 0.25 * wear,
      groundH: 0.6,
      streaks: 0.15 + 0.55 * wear,
      blotch: 0.1 + 0.45 * wear,
      blotchColor: [0.46, 0.27, 0.16] as RGB,
    },
    frameP = { ...wearP, blotch: wearP.blotch + 0.15, streaks: wearP.streaks * 0.6 },
    open = doors > 0.02,
    floorY = SILL + 0.03,
    zOut = W / 2 - 0.009,
    // 门端：门框柱、门楣、门槛的外面在 rear；铰链轴（门板外面）在箱端往里 85 mm
    rear = L / 2 - 0.125,
    hx = L / 2 - 0.085,
    x0 = -L / 2 + 0.05,
    x1 = L / 2 - 0.21,
    // 侧墙板从前角柱到门框柱
    wallA = -L / 2 + 0.15,
    wallB = rear - 0.11,
    rows = [SILL, 0.5, H - HEAD - 0.6, H - HEAD],
    cols: Collider[] = [];
  // 角件：八个，外侧面和端面各一个长圆孔，顶上一个孔
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const y of [CAST[1] / 2, H - CAST[1] / 2]) {
        const cx = sx * (L / 2 - CAST[0] / 2),
          cz = sz * (W / 2 - CAST[2] / 2);
        b.add(
          paint,
          pose(bevelBox(CAST[0], CAST[1], CAST[2], 0.008), { p: [cx, y, cz] }),
          [0.85, 0.85, 0.85],
          frameP,
        );
        b.add(
          'polymer_black',
          pose(box(0.1, 0.05, 0.004, 1), { p: [cx, y, sz * (W / 2 + 0.001)] }),
          WHITE,
          { ground: 0 },
        );
        b.add(
          'polymer_black',
          pose(box(0.004, 0.05, 0.065, 1), { p: [sx * (L / 2 + 0.001), y, cz] }),
          WHITE,
          { ground: 0 },
        );
        if (y > H / 2) {
          b.add(
            'polymer_black',
            pose(box(0.11, 0.004, 0.065, 1), { p: [cx, H + 0.001, cz] }),
            WHITE,
            { ground: 0 },
          );
        }
      }
    }
  }
  // 角柱：前端两根冷弯方柱；门端两根门框柱缩在门板后面，铰链座焊在它们外面
  for (const sz of [-1, 1]) {
    const postH = H - 2 * CAST[1],
      z = sz * (W / 2 - 0.075);
    b.add(
      paint,
      pose(bevelBox(0.15, postH, 0.15, 0.01), { p: [-L / 2 + 0.075, H / 2, z] }),
      [0.92, 0.92, 0.92],
      frameP,
    );
    b.add(
      paint,
      pose(bevelBox(0.13, postH, 0.15, 0.01), { p: [rear - 0.065, H / 2, z] }),
      [0.92, 0.92, 0.92],
      frameP,
    );
  }
  // 底侧梁、顶侧梁
  for (const sz of [-1, 1]) {
    b.add(
      paint,
      pose(bevelBox(L - 0.3, SILL, 0.055, 0.008), { p: [0, SILL / 2, sz * (W / 2 - 0.0325)] }),
      [0.88, 0.88, 0.88],
      frameP,
    );
    b.add(
      paint,
      pose(bevelBox(L - 0.3, HEAD, 0.09, 0.008), {
        p: [0, H - HEAD / 2, sz * (W / 2 - 0.05)],
      }),
      [0.92, 0.92, 0.92],
      frameP,
    );
  }
  // 前端：底端梁、顶端梁；门端：门槛和门楣
  // 端梁两头插进角柱（不留缝）
  const inW = W - 0.28,
    // 顶上的端梁和门楣宽到顶侧梁的里面，四个顶角不留口
    topW = W - 0.19;
  b.add(
    paint,
    pose(bevelBox(0.075, SILL, inW, 0.008), { p: [-L / 2 + 0.0375, SILL / 2, 0] }),
    [0.88, 0.88, 0.88],
    frameP,
  );
  b.add(
    paint,
    pose(bevelBox(0.08, HEAD, topW, 0.008), { p: [-L / 2 + 0.04, H - HEAD / 2, 0] }),
    [0.92, 0.92, 0.92],
    frameP,
  );
  b.add(
    paint,
    pose(bevelBox(0.14, SILL + 0.01, inW, 0.008), { p: [rear - 0.07, (SILL + 0.01) / 2, 0] }),
    [0.88, 0.88, 0.88],
    frameP,
  );
  b.add(
    paint,
    pose(bevelBox(0.14, 0.16, topW, 0.008), { p: [rear - 0.07, H - 0.08, 0] }),
    [0.92, 0.92, 0.92],
    frameP,
  );
  // 侧墙：两侧各一张瓦楞板（−z 一侧是 +z 一侧转半圈，所以它在板上的范围倒过来）
  const span = (s: number): [number, number] => (s > 0 ? [wallA, wallB] : [-wallB, -wallA]);
  for (const s of [1, -1]) {
    const yaw = s > 0 ? 0 : Math.PI;
    b.add(
      paint,
      pose(sheet(SIDE, ...span(s), rows), { p: [0, 0, s * zOut], r: [0, yaw, 0] }),
      WHITE,
      wearP,
    );
  }
  // 顶板：瓦楞横跨箱宽，比顶侧梁低 1 cm
  b.add(
    paint,
    pose(sheet(ROOF, x0, x1, [-(W / 2 - 0.075), 0, W / 2 - 0.075]), {
      p: [0, H - 0.012, 0],
      r: [-Math.PI / 2, 0, 0],
    }),
    [0.95, 0.95, 0.95],
    { ...wearP, ground: 0, streaks: 0 },
  );
  // 前端墙：竖向瓦楞
  b.add(
    paint,
    pose(sheet(FRONT, -(W / 2 - 0.15), W / 2 - 0.15, rows), {
      p: [-L / 2 + 0.02, 0, 0],
      r: [0, -Math.PI / 2, 0],
    }),
    WHITE,
    wearP,
  );
  // 20 英尺箱的叉槽：底侧梁上两个开口（ISO 1496 的最小开口 355 × 115 mm），中心距 2050 mm；
  // 开口里是深色的槽，两边各一块竖的槽口板
  if (kind === 'container20') {
    for (const sz of [-1, 1]) {
      for (const x of [-1.025, 1.025]) {
        b.add(
          'polymer_black',
          pose(box(0.355, 0.115, 0.004, 1), { p: [x, 0.0675, sz * (W / 2 - 0.002)] }),
          WHITE,
          { ground: 0 },
        );
        for (const dx of [-0.1835, 0.1835]) {
          b.add(
            paint,
            pose(box(0.012, 0.13, 0.006, 1), { p: [x + dx, 0.07, sz * (W / 2 - 0.003)] }),
            [0.85, 0.85, 0.85],
            frameP,
          );
        }
      }
    }
  }
  // 高箱：四个顶角的黄黑高度警示条
  if (kind === 'container40hc') {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.add(
          'hazard_stripes',
          pose(box(0.5, 0.06, 0.004, 1), {
            p: [sx * (L / 2 - CAST[0] - 0.27), H - HEAD / 2, sz * (W / 2 - 0.002)],
          }),
          WHITE,
          { ground: 0, streaks: 0.3 },
        );
      }
    }
  }
  // 箱门
  // 两扇门各宽到中缝（中间留 1 cm），铰链轴在门框柱外面 45 mm
  const hingeZ = W / 2 - 0.1,
    dw = hingeZ - 0.005,
    dy0 = SILL + 0.01,
    dy1 = H - 0.16,
    right = door(b, [hx, -hingeZ], -1, doors * 2.1, dw, dy0, dy1, paint, wearP, true),
    left = door(b, [hx, hingeZ], 1, doors * doors * 1.95, dw, dy0, dy1, paint, wearP, false),
    // 门框上的锁座：从门楣、门槛的外面伸到锁杆（门关着时的位置）
    keep = (side: number, u: number, y: number) => {
      b.add(
        'steel_galv',
        pose(box(hx + 0.06 - rear, 0.06, 0.06, 1), {
          p: [(rear + hx + 0.06) / 2, y, side * (hingeZ - u)],
        }),
        WHITE,
        { ground: 0 },
      );
    };
  for (const side of [-1, 1]) {
    for (const u of [dw * 0.3, dw * 0.71]) {
      keep(side, u, dy0 - 0.03);
      keep(side, u, dy1 + 0.035);
    }
    // 门框柱上的铰链座：从柱面伸到铰链轴
    for (const y of HINGES(dy0, dy1)) {
      b.add(
        paint,
        pose(box(hx - rear + 0.01, 0.08, 0.05, 1), {
          p: [(rear + hx) / 2, y, side * (hingeZ + 0.02)],
        }),
        [0.9, 0.9, 0.9],
        frameP,
      );
    }
  }
  // 箱号、类型代码、载重标记、CSC 牌
  const owner = OWNERS[variant % OWNERS.length]!,
    serial = String(100000 + ((variant * 48271 + L * 1000) % 899999)).padStart(6, '0'),
    id = `${owner} ${serial} ${checkDigit(owner + serial)}`,
    tare = Math.round(
      (kind === 'container20' ? 2180 : kind === 'container40' ? 3700 : 3880) + (variant % 4) * 30,
    ),
    gross = kind === 'container20' ? 30480 : 32500,
    cube = info.inside[0] * info.inside[1] * info.inside[2],
    text = { color: ink, distress: 0.25 + 0.4 * wear };
  // 门上的字都在最上一道加强槽和门顶的导向座之间，贴着门板（锁杆从字前面竖着过，和真箱一样）
  b.label(id, 0.13, right(dw * 0.5, dy1 - 0.14, 0.004), text);
  b.label(info.type, 0.09, right(dw * 0.5, dy1 - 0.27, 0.004), text);
  const plate = [
    `MAX GROSS ${fmt(gross)} KG`,
    `TARE ${fmt(tare)} KG`,
    `PAYLOAD ${fmt(gross - tare)} KG`,
    `CUBE ${cube.toFixed(1)} M3`,
  ];
  plate.forEach((line, k) => {
    // 第二、三道加强槽之间（门高的 0.44–0.56）
    b.label(line, 0.05, left(dw * 0.5, dy0 + (dy1 - dy0) * 0.5 + 0.105 - k * 0.07, 0.004), text);
  });
  b.decal('csc_plate', 0.12, left(dw * 0.9, dy0 + 0.6, 0.004));
  // 两侧：箱号在门端上角，箱主的标志在中间；标志和箱号跟着瓦楞起伏
  const logo = (['logo_a', 'logo_b', 'logo_c', 'logo_d'] as const)[variant % 4]!,
    logoH = Math.min(0.92, H * 0.34);
  for (const s of [1, -1]) {
    const yaw = s > 0 ? 0 : Math.PI,
      // 板的局部 x：+z 一侧等于世界 x，−z 一侧是世界 −x
      sAt = (x: number) => s * x,
      // 贴花离板的距离错开：污渍最里、标志、字最外（都是透明的，避免前后顺序随视角翻）
      place = (x: number, y: number, off: number) => ({
        p: [x, y, s * (zOut + off)] as [number, number, number],
        r: [0, yaw, 0] as [number, number, number],
      }),
      along = (x: number) => onWave(SIDE, span(s)[0], sAt(x));
    const idX = L / 2 - 1.2,
      logoX = kind === 'container20' ? -0.3 : -1.2;
    b.label(id, 0.13, place(idX, H - HEAD - 0.3, 0.004), text, along(idX));
    b.label(info.type, 0.1, place(idX, H - HEAD - 0.48, 0.004), text, along(idX));
    b.decal(logo, logoH, place(logoX, H * 0.5, 0.0033), along(logoX));
    // 污渍和锈痕从顶梁往下流：沿箱长分格，每格一条，位置在格里随机
    const n = Math.max(1, Math.round(L * (0.1 + 0.2 * wear))),
      cell = (L - 1.4) / n;
    for (let k = 0; k < n; k += 1) {
      const x = -L / 2 + 0.7 + (k + 0.15 + 0.7 * b.rand()) * cell,
        hgt = 0.35 + b.rand() * 0.85;
      b.decal(
        b.rand() < 0.3 + 0.5 * wear ? 'rust_run' : 'grime_streak',
        hgt,
        place(x, H - HEAD - hgt / 2 - 0.01, 0.0025),
        along(x),
      );
    }
  }
  // 前端墙上的箱号
  b.label(
    id,
    0.1,
    { p: [-L / 2 + 0.017, H - HEAD - 0.3, 0], r: [0, -Math.PI / 2, 0] },
    text,
    onWave(FRONT, -(W / 2 - 0.15), 0),
  );
  // 门开着：箱里的地板、内壁、顶板内面
  if (open) {
    b.add(
      'wood_dark',
      pose(box(rear - 0.14 - (-L / 2 + 0.07), 0.028, W - 0.09, 0.6), {
        p: [(rear - 0.14 + (-L / 2 + 0.07)) / 2, floorY - 0.014, 0],
      }),
      [0.8, 0.72, 0.62],
      {
        ground: 0,
        streaks: 0.2,
        blotch: 0.4,
        blotchColor: [0.3, 0.24, 0.18],
      },
    );
    const inner: RGB = [0.4, 0.39, 0.36],
      dim = {
        ground: 0.3,
        groundH: 0.4,
        streaks: 0.1,
        blotch: 0.2,
        blotchColor: [0.4, 0.36, 0.3] as RGB,
      };
    for (const s of [1, -1]) {
      const yaw = s > 0 ? 0 : Math.PI;
      b.add(
        'paint_white',
        pose(sheet(SIDE, ...span(s), [floorY, 1.2, H - HEAD], true), {
          p: [0, 0, s * zOut],
          r: [0, yaw, 0],
        }),
        inner,
        dim,
      );
    }
    b.add(
      'paint_white',
      pose(sheet(ROOF, x0, x1, [-(W / 2 - 0.075), W / 2 - 0.075], true), {
        p: [0, H - 0.012, 0],
        r: [-Math.PI / 2, 0, 0],
      }),
      [0.3, 0.29, 0.27],
      { ground: 0 },
    );
    b.add(
      'paint_white',
      pose(sheet(FRONT, -(W / 2 - 0.15), W / 2 - 0.15, [floorY, H - HEAD], true), {
        p: [-L / 2 + 0.02, 0, 0],
        r: [0, -Math.PI / 2, 0],
      }),
      [0.24, 0.23, 0.21],
      dim,
    );
    // 墙到板的里面为止：侧墙 zOut 往里一个瓦楞深，前端墙同理，顶板到瓦楞的下沿
    const sideIn = W / 2 - zOut + SIDE.depth + 0.002,
      frontIn = 0.02 + FRONT.depth + 0.002,
      roofIn = 0.012 + ROOF.depth + 0.002;
    cols.push(collider([-L / 2, 0, -W / 2], [-L / 2 + frontIn, H, W / 2], 'metal'));
    for (const s of [-1, 1]) {
      cols.push(
        collider(
          [-L / 2, 0, s > 0 ? W / 2 - sideIn : -W / 2],
          [L / 2, H, s > 0 ? W / 2 : -W / 2 + sideIn],
          'metal',
        ),
        // 门框柱
        collider(
          [rear - 0.13, 0, s > 0 ? W / 2 - 0.15 : -W / 2],
          [rear, H, s > 0 ? W / 2 : -W / 2 + 0.15],
          'metal',
        ),
      );
    }
    cols.push(
      collider([-L / 2, H - roofIn, -W / 2], [L / 2, H, W / 2], 'metal'),
      collider([rear - 0.14, dy1, -W / 2], [rear, H, W / 2], 'metal'),
      collider([-L / 2, 0, -W / 2], [L / 2, floorY, W / 2], 'wood'),
    );
    // 开着的门：每扇沿门板分六段，各一个盒（段短，斜着时外接盒也不会比门板宽太多）
    for (const [side, angle] of [
      [-1, doors * 2.1],
      [1, doors * doors * 1.95],
    ] as const) {
      const yaw = -side * angle,
        dirX = Math.sin(yaw) * -side,
        dirZ = Math.cos(yaw) * -side,
        hz = side * hingeZ;
      for (let k = 0; k < 6; k += 1) {
        const a = (dw * k) / 6,
          c = (dw * (k + 1)) / 6,
          xa = hx + dirX * a,
          xc = hx + dirX * c,
          za = hz + dirZ * a,
          zc = hz + dirZ * c;
        cols.push(
          collider(
            [Math.min(xa, xc) - 0.025, dy0, Math.min(za, zc) - 0.025],
            [Math.max(xa, xc) + 0.025, dy1, Math.max(za, zc) + 0.025],
            'metal',
          ),
        );
      }
    }
  } else {
    cols.push(collider([-L / 2, 0, -W / 2], [L / 2, H, W / 2], 'metal'));
  }
  return b.build([L, H, W], cols);
};

/** 不给颜色也不给 seed 时用 physics 尺寸表里的漆色。 */
const DEFAULT: Record<Kind, string> = {
  container20: 'red',
  container40: 'blue',
  container40hc: 'green',
};
/**
 * 建模时先用这两种漆色之一（深色箱配白字用灰、浅色箱配黑字用黄），取用时把它换成要的颜色：
 * 几何按字的深浅共用，不按颜色各建一份。箱里的内壁是 paint_white，不会被换掉。
 */
const BASE = { dark: 'grey', light: 'yellow' } as const;
const lod1Cache = new Map<Kind, BufferGeometry>();
const containerLod1Box = (kind: Kind): BufferGeometry => {
  let g = lod1Cache.get(kind);
  if (g) return g;
  const [L, H, W] = propSpec(kind);
  g = pose(box(L, H, W, Infinity), { p: [0, H / 2, 0] });
  const pos = g.getAttribute('position');
  if (pos) {
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
      // 保留与高模一致的底部轻微压暗渐变（y=0 → 0.86，y=H → 1.0）
      const t = Math.min(1, Math.max(0, pos.getY(i) / H));
      const v = 0.86 + 0.14 * t;
      col[i * 3] = v;
      col[i * 3 + 1] = v;
      col[i * 3 + 2] = v;
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
  }
  lod1Cache.set(kind, g);
  return g;
};

for (const kind of Object.keys(KINDS) as Kind[]) {
  registerPropPhysics(kind, (ctx: GameContext, opts: PropOpts = {}) => {
    const seed = Math.abs(Math.floor(opts.seed ?? 0)),
      variant = seed % 8,
      color = COLORS.includes(opts.color as (typeof COLORS)[number])
        ? (opts.color as string)
        : opts.seed === undefined
          ? DEFAULT[kind]
          : COLORS[
              (seed * 3 + (kind === 'container20' ? 1 : kind === 'container40' ? 4 : 6)) %
                COLORS.length
            ]!,
      doors = Math.round(Math.min(1, Math.max(0, opts.doors ?? 0)) * 20) / 20,
      wear = Math.round(Math.min(1, Math.max(0, opts.wear ?? 0.5)) * 4) / 4,
      dark = !LIGHT.has(color),
      group = cached(`${kind}|${variant}|${doors}|${wear}|${dark ? 'w' : 'k'}`, () =>
        buildContainer(ctx, kind, variant, dark ? BASE.dark : BASE.light, doors, wear),
      ),
      mats = matsOf(ctx),
      from = mats.get(`paint_${dark ? BASE.dark : BASE.light}`, { vertexColors: true }),
      to = mats.get(`paint_${color}`, { vertexColors: true });
    const closed = doors <= 0.02;
    const lodBox = closed ? containerLod1Box(kind) : null;
    group.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      if (from !== to && mesh.material === from) {
        mesh.material = to;
      }
      if (lodBox) {
        if (mesh.material === to) {
          mesh.userData['lod1Geometry'] = lodBox;
        } else {
          mesh.userData['lod1Omit'] = true;
        }
      }
    });
    group.userData['color'] = color;
    group.userData['doors'] = doors;
    return group;
  });
}
