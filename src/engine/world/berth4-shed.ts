/**
 * Berth 4 的库棚：一栋门式钢架仓库。
 *
 * 构造按常见的轻钢仓库：
 * - 六榀门式钢架（5.6 m 一开间），H 型钢柱和斜梁，斜梁上檩条，墙上墙梁；
 * - 外墙下段 1.2 m 混凝土挡墙，上段压型钢板，里面一层浅色内衬板；两条长墙在 5.3–6.2 m 一道采光带；
 * - 双坡屋面压型钢板，几块采光板（漏雨，地上有水渍），屋脊盖板、天沟、四角落水管；
 * - 北墙卷帘门（卷在门顶的卷筒里，门洞全开）；东墙推拉大门（门扇停在门洞南边的墙外），门上面一块被撕开的墙板；
 * - 西头夹层：楼梯、走道、一间能走进去的办公室（门、窗、桌子、柜子）；
 * - 线型灯、屋脊上的涡轮通风器、工作台、修理角（移动吊车、发动机、零件柜）、地上的通道线、柱上的开间号。
 *
 * 约定（关卡数据按这些摆，见 world/levels/berth4.ts）：外形 x −16..12、z −28..−11，檐口 7 m，屋脊 9.5 m（沿 x，在 z −19.5），
 * 地面顶 0.03；北门洞 x −6..−1、高 5；东门洞 z −22..−17、高 4.5；夹层台面 x −16..−10.25、z −28..−23.75、高 2.6，
 * 走道在 z −23.15，楼梯在 (−8.25, −23.15) 朝 −x 上；掩体点、出生点旁边的货物位置不变。
 */
import type { BufferGeometry } from '../three/binds';
import type { GameContext } from '../context';
import { PropBuilder, bevelBox, box, cyl, pose, rod, slab, type RGB } from '../props/kit';
import { sheet } from '../props/structures/containers';
import type { Stage } from './stage';
import {
  CLAD,
  DOOR_E,
  DOOR_N,
  EAVE,
  FLOOR,
  FRAMES,
  GLAZE,
  HALF,
  IN_WEAR,
  LINER,
  OUT_WEAR,
  PITCH,
  RIDGE,
  ROOF_WAVE,
  SLOPE,
  STEEL,
  TORN,
  UPSTAND,
  WALLS,
  WALL_WAVE,
  WHITE,
  X0,
  X1,
  XC,
  Z0,
  Z1,
  ZR,
  both,
  mirror,
  PURLINS,
  PURLIN_UNDER,
  hSection,
  onWall,
  pieces,
  roofY,
  wallXZ,
  type Hole,
  type Side,
} from './berth4-shed-kit';
import {
  ventilators,
  floorAndMarks,
  goods,
  lighting,
  mezzanine,
  office,
  workshop,
} from './berth4-shed-interior';

export { SHED, roofY } from './berth4-shed-kit';

/** 每面墙的开口：real 是人能走过、子弹能穿过的；glazing 是采光带（碰撞照样挡）。 */
const openings = (side: Side): { real: Hole[]; glazing: Hole[] } => {
  const band = (u0: number, u1: number): Hole => ({ u0, u1, y0: GLAZE[0], y1: GLAZE[1] });
  switch (side) {
    case 'n':
      return {
        real: [{ u0: DOOR_N.x0, u1: DOOR_N.x1, y0: 0, y1: DOOR_N.h }],
        // 门所在的两个开间上面是门头梁，不开采光带
        glazing: [band(X0 + 0.4, FRAMES[1]! - 0.3), band(FRAMES[3]! + 0.3, X1 - 0.4)],
      };
    case 's':
      return { real: [], glazing: [band(-X1 + 0.4, -X0 - 0.4)] };
    case 'e':
      return {
        real: [
          { u0: -DOOR_E.z1, u1: -DOOR_E.z0, y0: 0, y1: DOOR_E.h },
          { u0: -TORN.z1, u1: -TORN.z0, y0: TORN.y0, y1: TORN.y1 },
        ],
        glazing: [],
      };
    case 'w':
      return { real: [], glazing: [] };
  }
};

/** 四面墙：挡墙、外板、内衬、采光带、墙梁，以及碰撞；东西两头的山墙三角。 */
const walls = (out: PropBuilder, inn: PropBuilder, stage: Stage) => {
  for (const side of ['n', 's', 'e', 'w'] as Side[]) {
    const [U0, U1] = WALLS[side].u,
      { real, glazing } = openings(side);
    for (const { a, b, y } of pieces(U0, U1, EAVE, [...real, ...glazing])) {
      const du = b - a,
        mid = (a + b) / 2;
      for (const [ya, yb] of y) {
        if (ya < UPSTAND) {
          const top = Math.min(UPSTAND, yb);
          // 挡墙外半边是室外材质（淋雨），里半边是室内材质
          inn.add(
            'concrete',
            onWall(
              side,
              pose(box(du, top - ya, 0.1, Infinity), { p: [mid, (ya + top) / 2, -0.15] }),
            ),
            [0.86, 0.85, 0.82],
            { ground: 0.3, groundH: 0.4, streaks: 0.1, blotch: 0.2 },
          );
          out.add(
            'concrete',
            onWall(
              side,
              pose(bevelBox(du, top - ya, 0.1, 0.01), { p: [mid, (ya + top) / 2, -0.05] }),
            ),
            [0.92, 0.9, 0.86],
            {
              ground: 0.4,
              groundH: 0.5,
              streaks: 0.3,
              blotch: 0.3,
              blotchColor: [0.4, 0.38, 0.33],
            },
          );
        }
        if (yb > UPSTAND) {
          const lo = Math.max(UPSTAND, ya),
            // 一行就够：墙脚的脏在混凝土挡墙上
            rows = [lo, yb];
          out.add(
            'paint_white',
            onWall(side, sheet(WALL_WAVE, a, b, rows, false, 0.002, U0)),
            CLAD,
            OUT_WEAR,
          );
          inn.add(
            'paint_white',
            // 内衬是平的衬板（夹芯保温层的里皮），离外板的波谷 1 cm；只朝里一面
            onWall(
              side,
              pose(box(b - a, yb - lo, 0.004, 3), {
                p: [(a + b) / 2, (lo + yb) / 2, -WALL_WAVE.depth - 0.012],
              }),
            ),
            LINER,
            IN_WEAR,
          );
        }
      }
    }
    // 采光带：一层乳白的采光板，约 1.8 m 一根竖框
    for (const g of glazing) {
      const du = g.u1 - g.u0,
        mid = (g.u0 + g.u1) / 2,
        ym = (g.y0 + g.y1) / 2;
      out.add(
        'glass',
        onWall(side, pose(box(du, g.y1 - g.y0, 0.01, Infinity), { p: [mid, ym, -0.012] })),
        [1.1, 1.1, 1.05],
        {
          ground: 0,
          streaks: 0.4,
        },
      );
      const n = Math.max(1, Math.round(du / 1.8));
      for (let k = 0; k <= n; k += 1) {
        out.add(
          'steel_dark',
          onWall(
            side,
            pose(box(0.05, g.y1 - g.y0, 0.05, 1), { p: [g.u0 + (du * k) / n, ym, -0.02] }),
          ),
          WHITE,
          STEEL,
        );
      }
      for (const y of [g.y0, g.y1]) {
        out.add(
          'steel_dark',
          onWall(side, pose(box(du, 0.05, 0.08, Infinity), { p: [mid, y, -0.03] })),
          WHITE,
          STEEL,
        );
      }
    }
    // 墙梁：内衬板里面一侧，开口处断开
    for (const y of [2.6, 4.1]) {
      for (const { a, b, y: solid } of pieces(U0, U1, EAVE, real)) {
        if (solid.some(([ya, yb]) => y > ya + 0.1 && y < yb - 0.1)) {
          inn.add(
            'steel_dark',
            onWall(side, pose(box(b - a, 0.16, 0.06, Infinity), { p: [(a + b) / 2, y, -0.09] })),
            WHITE,
            STEEL,
          );
        }
      }
    }
    // 碰撞：只按真开口切；墙厚 0.25
    for (const { a, b, y } of pieces(U0, U1, EAVE, real)) {
      const [ax, az] = wallXZ(side, a, -0.25),
        [bx, bz] = wallXZ(side, b, 0);
      for (const [ya, yb] of y) {
        // 墙顶的碰撞往上伸进屋面的碰撞，檐口不留缝
        stage.col(ax, ya, az, bx, yb >= EAVE ? EAVE + 0.4 : yb, bz, 'metal');
      }
    }
  }
  // 山墙三角（东西两头，檐口到屋脊）
  for (const side of ['e', 'w'] as Side[]) {
    const [U0, U1] = WALLS[side].u,
      uR = side === 'e' ? -ZR : ZR,
      tri: [number, number][] = [
        [U0, EAVE],
        [U1, EAVE],
        [uR, RIDGE],
      ];
    out.add(
      'paint_white',
      onWall(side, pose(slab(tri, 0.03, 0.002), { p: [0, 0, -0.015] })),
      CLAD,
      OUT_WEAR,
    );
    inn.add(
      'paint_white',
      onWall(side, pose(slab(tri, 0.02, 0.002), { p: [0, 0, -0.06] })),
      LINER,
      IN_WEAR,
    );
    // 山墙的碰撞跟着屋面线分 8 级，不在檐口角上多出一块看不见的墙
    const steps = 8;
    for (let k = 0; k < steps; k += 1) {
      const ua = U0 + ((U1 - U0) * k) / steps,
        ub = U0 + ((U1 - U0) * (k + 1)) / steps,
        [ax, az] = wallXZ(side, ua, -0.25),
        [bx, bz] = wallXZ(side, ub, 0),
        // 这一段两头屋面高度里低的那个
        top = Math.min(roofY(wallXZ(side, ua, 0)[1]), roofY(wallXZ(side, ub, 0)[1]));
      stage.col(ax, EAVE, az, bx, top, bz, 'metal');
    }
  }
};

/** 北坡屋面的局部坐标：u = x，v 从檐口沿坡往屋脊量，w 朝外。 */
const DIR = { y: Math.sin(PITCH), z: -Math.cos(PITCH) };
const NRM = { y: Math.cos(PITCH), z: Math.sin(PITCH) };
const onRoof = (geo: BufferGeometry) =>
  pose(geo, { r: [PITCH - Math.PI / 2, 0, 0], p: [0, EAVE, Z1] });
const roofAt = (v: number, w: number): [number, number] => [
  EAVE + DIR.y * v + NRM.y * w,
  Z1 + DIR.z * v + NRM.z * w,
];
/** 北坡的采光板：u 范围、v 范围（南坡对称）。 */
// 南坡的采光板是北坡转过去的（x → −4 − x）：都要躲开西头夹层和办公室（x < −10.25）
const ROOFLIGHTS = [-12, -1, 4.4].map((x) => ({ u0: x - 0.6, u1: x + 0.6, v0: 3, v1: 5 }));

/** x 落在北门洞里（左右各让 0.3 m）。 */
const inDoor = (x: number) => x > DOOR_N.x0 - 0.3 && x < DOOR_N.x1 + 0.3;

/** 门式钢架：柱、斜梁、檩条；屋面、采光板、屋脊盖板、天沟、落水管；屋面的碰撞。返回采光板（漏雨的地方）。 */
const frameAndRoof = (out: PropBuilder, inn: PropBuilder, stage: Stage) => {
  const colH = EAVE - 0.4;
  for (const x of FRAMES) {
    const cx = x === X0 ? X0 + 0.2 : x === X1 ? X1 - 0.2 : x;
    // 长墙上的柱：截面高方向垂直于墙。南边的柱由北边对称位置的柱转过去；北门洞里那榀没有柱，由门头梁托着
    const column = (x: number) =>
      hSection(colH, 0.36, 0.18, { p: [x, colH / 2, Z1 - 0.32], r: [0, Math.PI / 2, Math.PI / 2] });
    if (!inDoor(cx)) {
      for (const g of column(cx)) inn.add('paint_grey', g, [0.62, 0.66, 0.72], STEEL);
    }
    for (const g of column(2 * XC - cx))
      inn.add('paint_grey', mirror(g), [0.62, 0.66, 0.72], STEEL);
    // 斜梁：柱顶到屋脊，梁顶正好托住檩条底
    const rafterW = -(PURLIN_UNDER + 0.2),
      [ya, za] = roofAt(0.35, rafterW),
      [yb, zb] = roofAt(SLOPE, rafterW),
      len = Math.hypot(yb - ya, zb - za);
    for (const g of hSection(len, 0.4, 0.18, {
      p: [cx, (ya + yb) / 2, (za + zb) / 2],
      r: [0, Math.PI / 2, PITCH],
    })) {
      both(inn, 'paint_grey', g, [0.62, 0.66, 0.72], STEEL);
    }
    // 加腋板：贴着斜梁底面，靠柱子那头深、往里收尖
    const under = (z: number) => {
        const v = (Z1 - z + Math.sin(PITCH) * rafterW) / Math.cos(PITCH);
        return roofAt(v, rafterW)[0] - 0.2 / Math.cos(PITCH);
      },
      zc = Z1 - 0.32,
      yc = under(zc),
      reach = 1.0;
    both(
      inn,
      'paint_grey',
      pose(
        slab(
          [
            [0, yc - 0.55],
            [reach, under(zc - reach)],
            [0, yc],
          ],
          0.012,
          0.002,
        ),
        { p: [cx, 0, zc], r: [0, Math.PI / 2, 0] },
      ),
      [0.62, 0.66, 0.72],
      STEEL,
    );
  }
  // 两头山墙上的抗风柱（东头两根正是推拉门的门框）
  for (const [x, zs] of [
    [X1 - 0.2, [DOOR_E.z0 - 0.24, DOOR_E.z1 + 0.24]],
    [X0 + 0.2, [-24.2, -14.8]],
  ] as const) {
    for (const z of zs) {
      const h = roofY(z) - PURLIN_UNDER - 0.3;
      for (const g of hSection(h, 0.26, 0.14, { p: [x, h / 2, z], r: [0, 0, Math.PI / 2] })) {
        inn.add('paint_grey', g, [0.62, 0.66, 0.72], STEEL);
      }
      stage.col(x - 0.14, 0, z - 0.08, x + 0.14, h, z + 0.08, 'metal');
    }
  }
  // 柱的碰撞（长墙上，往里凸出来的那部分）
  for (const x of FRAMES) {
    const cx = x === X0 ? X0 + 0.2 : x === X1 ? X1 - 0.2 : x;
    if (!inDoor(cx)) stage.col(cx - 0.1, 0, Z1 - 0.52, cx + 0.1, colH, Z1 - 0.12, 'metal');
    stage.col(cx - 0.1, 0, Z0 + 0.12, cx + 0.1, colH, Z0 + 0.52, 'metal');
  }
  // 北门洞两边的门框柱，门洞上的门头梁（跨两榀钢架，托住中间那榀的斜梁）
  const jambH = DOOR_N.h + 0.9;
  for (const x of [DOOR_N.x0 - 0.22, DOOR_N.x1 + 0.22]) {
    for (const g of hSection(jambH, 0.24, 0.14, {
      p: [x, jambH / 2, Z1 - 0.26],
      r: [0, 0, Math.PI / 2],
    })) {
      inn.add('paint_grey', g, [0.62, 0.66, 0.72], STEEL);
    }
    stage.col(x - 0.12, 0, Z1 - 0.34, x + 0.12, jambH, Z1 - 0.18, 'metal');
  }
  const [hx0, hx1] = [FRAMES[1]!, FRAMES[3]!];
  for (const g of hSection(hx1 - hx0, 0.5, 0.2, {
    p: [(hx0 + hx1) / 2, jambH + 0.33, Z1 - 0.32],
  })) {
    inn.add('paint_grey', g, [0.62, 0.66, 0.72], STEEL);
  }
  // 檩条：截面 200 × 70，底面在屋面下 PURLIN_UNDER
  for (const v of PURLINS) {
    const [y, z] = roofAt(v, -(PURLIN_UNDER - 0.1));
    both(
      inn,
      'steel_galv',
      pose(box(X1 - X0 - 0.1, 0.2, 0.07, Infinity), { p: [XC, y, z], r: [PITCH, 0, 0] }),
      WHITE,
      { ground: 0, streaks: 0.2 },
    );
  }
  // 屋面：采光板处挖空，所有块用同一个波纹起点
  const u0 = X0 - 0.25,
    u1 = X1 + 0.25,
    v0 = -0.3,
    rows = (a: number, b: number) => [a, ...[4.4].filter((r) => r > a + 0.3 && r < b - 0.3), b],
    cuts = [u0, ...ROOFLIGHTS.flatMap((r) => [r.u0, r.u1]), u1];
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const a = cuts[i]!,
      b = cuts[i + 1]!,
      light = ROOFLIGHTS.find((r) => r.u0 === a);
    const vs: [number, number][] = light
      ? [
          [v0, light.v0],
          [light.v1, SLOPE],
        ]
      : [[v0, SLOPE]];
    for (const [va, vb] of vs) {
      both(
        out,
        'paint_white',
        onRoof(sheet(ROOF_WAVE, a, b, rows(va, vb), false, 0.002, u0)).translate(0, 0, 0),
        [0.72, 0.76, 0.8],
        {
          ...OUT_WEAR,
          ground: 0,
          streaks: 0.6,
        },
      );
      both(
        inn,
        'paint_white',
        onRoof(
          // 衬板只铺在墙里面（出檐下面是室外），一直接到墙顶
          pose(box(Math.min(b, X1) - Math.max(a, X0), vb - Math.max(va, 0.04), 0.004, 3), {
            p: [
              (Math.min(b, X1) + Math.max(a, X0)) / 2,
              (Math.max(va, 0.04) + vb) / 2,
              -ROOF_WAVE.depth - 0.012,
            ],
          }),
        ),
        LINER,
        IN_WEAR,
      );
    }
  }
  // 采光板：乳白的板子略低于波峰，四周一圈收边
  for (const r of ROOFLIGHTS) {
    const du = r.u1 - r.u0,
      dv = r.v1 - r.v0,
      um = (r.u0 + r.u1) / 2,
      vm = (r.v0 + r.v1) / 2;
    both(
      out,
      'glass',
      onRoof(pose(box(du, dv, 0.008, Infinity), { p: [um, vm, -0.02] })),
      [1.15, 1.15, 1.1],
      {
        ground: 0,
        streaks: 0.6,
        blotch: 0.4,
        blotchColor: [0.6, 0.6, 0.5],
      },
    );
    for (const [w, h, x, y] of [
      [du + 0.08, 0.04, um, r.v0],
      [du + 0.08, 0.04, um, r.v1],
      [0.04, dv, r.u0, vm],
      [0.04, dv, r.u1, vm],
    ] as const) {
      both(
        out,
        'steel_galv',
        onRoof(pose(box(w, h, 0.05, Infinity), { p: [x, y, 0.005] })),
        WHITE,
        {
          ground: 0,
          streaks: 0.4,
        },
      );
    }
  }
  // 屋脊盖板（两坡各一半）、天沟、落水管
  both(
    out,
    'paint_white',
    onRoof(pose(box(u1 - u0, 0.32, 0.008, Infinity), { p: [XC, SLOPE - 0.12, 0.04] })),
    [0.6, 0.64, 0.68],
    {
      ground: 0,
      streaks: 0.5,
    },
  );
  const gutter = (geo: BufferGeometry) =>
    both(out, 'steel_galv', geo, [0.85, 0.85, 0.85], { ground: 0, streaks: 0.6, blotch: 0.4 });
  // 箱形天沟：前板、底板、后板（后板贴墙），出檐下
  gutter(pose(box(X1 - X0 + 0.5, 0.12, 0.025, Infinity), { p: [XC, EAVE - 0.2, Z1 + 0.34] }));
  gutter(pose(box(X1 - X0 + 0.5, 0.02, 0.26, Infinity), { p: [XC, EAVE - 0.27, Z1 + 0.22] }));
  gutter(pose(box(X1 - X0 + 0.5, 0.12, 0.02, Infinity), { p: [XC, EAVE - 0.2, Z1 + 0.1] }));
  // 落水管：离墙端 0.6 m，墙上一个管卡，底下一个出水弯头
  for (const x of [X0 + 0.6, X1 - 0.6]) {
    const pipe = EAVE - 0.6;
    gutter(pose(cyl(0.045, 0.045, pipe, 8, false, 1), { p: [x, pipe / 2 + 0.25, Z1 + 0.1] }));
    gutter(rod([x, EAVE - 0.26, Z1 + 0.2], [x, EAVE - 0.36, Z1 + 0.1], 0.045, 8));
    gutter(rod([x, 0.26, Z1 + 0.1], [x, 0.09, Z1 + 0.36], 0.045, 8));
    gutter(pose(box(0.12, 0.04, 0.1, 1), { p: [x, 3.2, Z1 + 0.06] }));
  }
  // 屋面碰撞：沿坡分 6 级台阶（不进导航网格）
  const steps = 6;
  for (let k = 0; k < steps; k += 1) {
    const za = Z1 + 0.3 - ((HALF + 0.3) * k) / steps,
      zb = Z1 + 0.3 - ((HALF + 0.3) * (k + 1)) / steps,
      top = roofY(Math.max(zb, ZR)) + 0.03;
    for (const [p, q] of [
      [za, zb],
      [2 * ZR - za, 2 * ZR - zb],
    ] as [number, number][]) {
      stage.col(u0, top - 0.3, p, u1, top, q, 'metal', { noNav: true });
    }
  }
  // 漏雨的地方：采光板中心（南坡对称），宽是沿 x，深是投影到 z 的长度
  return ROOFLIGHTS.flatMap((r) => {
    const [y, z] = roofAt((r.v0 + r.v1) / 2, 0),
      x = (r.u0 + r.u1) / 2,
      d = (r.v1 - r.v0) * Math.cos(PITCH);
    return [
      { x, y, z, w: r.u1 - r.u0, d },
      { x: 2 * XC - x, y, z: 2 * ZR - z, w: r.u1 - r.u0, d },
    ];
  });
};

/** 北墙卷帘门（卷在门顶卷筒里，门洞全开）、东墙推拉门（门扇停在门洞南边的墙外）、撕开的墙板、西山墙的小门。 */
const doors = (out: PropBuilder, inn: PropBuilder, stage: Stage) => {
  const { x0, x1, h } = DOOR_N,
    w = x1 - x0,
    xm = (x0 + x1) / 2,
    dark = { ground: 0.2, streaks: 0.5, blotch: 0.4, blotchColor: [0.4, 0.3, 0.22] as RGB };
  // 卷筒罩：门顶内侧一个方箱；两侧导轨（C 型槽）；卷帘的底梁露在门洞顶上
  inn.add(
    'paint_grey',
    pose(bevelBox(w + 0.5, 0.62, 0.62, 0.02), { p: [xm, h + 0.33, Z1 - 0.36] }),
    [0.7, 0.72, 0.74],
    dark,
  );
  for (const x of [x0 - 0.06, x1 + 0.06]) {
    inn.add(
      'steel_dark',
      pose(box(0.12, h + 0.02, 0.14, 1), { p: [x, h / 2, Z1 - 0.12] }),
      WHITE,
      dark,
    );
    // 门边的防撞护角：黄黑斜纹
    out.add(
      'hazard_stripes',
      pose(bevelBox(0.16, 1.2, 0.16, 0.02), { p: [x + (x < xm ? -0.12 : 0.12), 0.6, Z1 + 0.05] }),
      WHITE,
      {
        ground: 0.3,
        groundH: 0.4,
        streaks: 0.4,
      },
    );
  }
  inn.add(
    'steel_galv',
    pose(box(w, 0.09, 0.07, Infinity), { p: [xm, h - 0.05, Z1 - 0.12] }),
    WHITE,
    dark,
  );
  inn.add(
    'rubber',
    pose(box(w, 0.03, 0.05, Infinity), { p: [xm, h - 0.11, Z1 - 0.12] }),
    [0.4, 0.4, 0.42],
    { ground: 0 },
  );
  // 门头的雨棚
  out.add(
    'steel_galv',
    pose(box(w + 0.6, 0.04, 0.55, Infinity), { p: [xm, h + 0.25, Z1 + 0.27] }),
    WHITE,
    dark,
  );
  out.label(
    'SHED 2',
    0.55,
    { p: [xm, h + 1.05, Z1 + 0.006] },
    { color: 'black', font: 'stencil', distress: 0.45 },
  );
  stage.col(x0 - 0.3, h, Z1 - 0.68, x1 + 0.3, h + 0.66, Z1 - 0.04, 'metal');
  stage.place('bollard_post', x0 - 0.55, Z1 + 0.75, 0, { seed: 61 });
  stage.place('bollard_post', x1 + 0.55, Z1 + 0.75, 0, { seed: 62 });

  // 东墙推拉门：门扇比门洞宽 0.4 m（关上时两边各压 0.2 m），停在门洞南边的墙外；
  // 门扇是竖向压型板，四周角钢框，一道斜撑防变形；门洞上方的轨道梁伸到门扇停的位置，地上一条导槽
  const { z0, z1, h: eh } = DOOR_E,
    lw = z1 - z0 + 0.4,
    leaf = { z0: z0 - 0.22 - lw, z1: z0 - 0.22, h: eh + 0.3 },
    lx = X1 + 0.13;
  out.add(
    'steel_dark',
    pose(box(0.14, 0.18, z1 + 0.35 - leaf.z0, Infinity), {
      p: [X1 + 0.11, leaf.h + 0.12, (z1 + 0.35 + leaf.z0) / 2],
    }),
    WHITE,
    dark,
  );
  out.add(
    'steel_dark',
    pose(box(0.1, 0.02, z1 + 0.35 - leaf.z0, Infinity), {
      p: [X1 + 0.13, 0.01, (z1 + 0.35 + leaf.z0) / 2],
    }),
    WHITE,
    dark,
  );
  out.add(
    'paint_white',
    // 局部 x 朝 −z：u = −z
    pose(sheet(WALL_WAVE, -leaf.z1, -leaf.z0, [0.05, leaf.h]), {
      r: [0, Math.PI / 2, 0],
      p: [lx, 0, 0],
    }),
    [0.66, 0.7, 0.76],
    OUT_WEAR,
  );
  const frame = (a: [number, number, number], b: [number, number, number]) =>
    out.add('steel_dark', rod(a, b, 0.035, 4), WHITE, dark);
  const fx = lx + 0.05;
  frame([fx, 0.05, leaf.z0], [fx, 0.05, leaf.z1]);
  frame([fx, leaf.h, leaf.z0], [fx, leaf.h, leaf.z1]);
  frame([fx, 0.05, leaf.z0], [fx, leaf.h, leaf.z0]);
  frame([fx, 0.05, leaf.z1], [fx, leaf.h, leaf.z1]);
  frame([fx, 0.05, leaf.z0], [fx, leaf.h, leaf.z1]);
  out.add(
    'steel_galv',
    pose(box(0.05, 0.36, 0.05, 1), { p: [fx + 0.05, 1.15, leaf.z1 - 0.25] }),
    WHITE,
    { ground: 0 },
  );
  stage.col(X1 + 0.06, 0, leaf.z0, X1 + 0.22, leaf.h, leaf.z1, 'metal');
  // 门洞的门框和门头：护角、门楣上的钢板
  for (const z of [z0, z1]) {
    out.add(
      'hazard_stripes',
      pose(bevelBox(0.16, 1.2, 0.16, 0.02), { p: [X1 + 0.05, 0.6, z + (z === z0 ? -0.1 : 0.1)] }),
      WHITE,
      {
        ground: 0.3,
        groundH: 0.4,
      },
    );
  }
  out.add(
    'steel_dark',
    pose(box(0.2, 0.2, z1 - z0 + 0.3, 2), { p: [X1 - 0.08, eh + 0.1, (z0 + z1) / 2] }),
    WHITE,
    dark,
  );
  out.decal('arrow', 1.6, {
    p: [X1 + 1.2, FLOOR + 0.003, (z0 + z1) / 2],
    r: [-Math.PI / 2, 0, Math.PI / 2],
  });

  // 撕开的墙板：一块从上沿翻出来往外耷拉，另一块掉在墙外地上
  const tu0 = -TORN.z1 + 0.15,
    tu1 = -TORN.z0 - 0.2;
  // 两面都要：从棚里透过洞口看到的是它的背面
  for (const back of [false, true]) {
    out.add(
      'paint_white',
      onWall(
        'e',
        pose(pose(sheet(WALL_WAVE, tu0, tu1, [-0.95, 0], back, 0.003), { r: [-0.55, 0, 0] }), {
          p: [0, TORN.y1, 0],
        }),
      ),
      back ? LINER : CLAD,
      { ...OUT_WEAR, blotch: 0.6 },
    );
  }
  out.add(
    'paint_white',
    pose(sheet(WALL_WAVE, 0, 1.7, [0, 0.9]), {
      r: [-Math.PI / 2 + 0.12, 0.4, 0.06],
      p: [X1 + 0.6, 0.08, -15.2],
    }),
    CLAD,
    { ...OUT_WEAR, ground: 0.5, blotch: 0.6 },
  );

  // 西山墙的小门（锁着，不能开）：门板、门框、推杠、门上的禁止通行标志
  const pz = -19.2,
    px = X0 - 0.03;
  out.add(
    'paint_grey',
    pose(bevelBox(0.05, 2.15, 1.0, 0.01), { p: [px, 1.075, pz] }),
    [0.5, 0.56, 0.62],
    OUT_WEAR,
  );
  out.add(
    'steel_dark',
    pose(box(0.03, 2.25, 1.14, 1), { p: [X0 - 0.008, 1.125, pz] }),
    WHITE,
    dark,
  );
  out.add('steel_galv', pose(box(0.04, 0.03, 0.5, 1), { p: [px - 0.05, 1.05, pz] }), WHITE, {
    ground: 0,
  });
  out.decal('no_entry', 0.3, { p: [px - 0.028, 1.65, pz], r: [0, -Math.PI / 2, 0] });
};

/** 摆 Berth 4 的库棚，返回给关卡的灯光、漏雨的采光板和每帧更新（转屋脊上的通风器）。 */
export const buildShed = (ctx: GameContext, stage: Stage) => {
  const out = new PropBuilder(ctx, 404),
    inn = new PropBuilder(ctx, 405, { interior: true });
  walls(out, inn, stage);
  const skylights = frameAndRoof(out, inn, stage);
  doors(out, inn, stage);
  mezzanine(inn, stage, 70);
  office(inn, stage);
  const lights = lighting(inn, stage),
    vents = ventilators(ctx, out, stage);
  workshop(inn, stage);
  floorAndMarks(inn, stage, skylights);
  goods(stage);
  const size: [number, number, number] = [X1 - X0, RIDGE, Z1 - Z0];
  stage.staticRoot.add(out.build(size, []), inn.build(size, []));
  return {
    lights,
    skylights,
    update(dt: number): void {
      // 涡轮通风器被风吹着慢慢转，三个转速略有不同
      vents.forEach((v, i) => {
        v.rotation.y += dt * (1.1 + i * 0.23);
      });
    },
  };
};
