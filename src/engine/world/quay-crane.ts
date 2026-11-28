/**
 * 岸桥吊机（ship-to-shore gantry crane）的钢结构，以及几台吊机的组装。
 * 尺寸、颜色见 quay-crane-kit.ts；机房、小车、司机室、楼梯、爬梯、拖令、灯在 quay-crane-parts.ts，吊具在 quay-crane-spreader.ts。
 *
 * 这里是：四条门腿和腿下的行走台车（双轮缘车轮压在钢轨上），门架横梁、下横梁和侧面的交叉斜撑，两根斜底箱形主梁连着臂架
 * （梁侧一道道加劲肋，梁顶是小车轨道，梁底下的横梁），A 形塔架和前后拉杆（都落在走道外面的挑架耳板上：
 * 走道从腿和梁之间穿过，小车从两对塔腿之间过），主梁两侧的走道、托架和栏杆，编号，碰撞，吊机占的范围。
 */
import type { GameContext } from '../context';
import { PropBuilder, bevelBox, box, cyl, pose, rod, slab, type V3 } from '../props/kit';
import { Group, type BufferGeometry } from '../three/binds';
import type { Lamps } from './lamps';
import {
  BOX,
  CLEAN,
  CRANE,
  GALV,
  GIRDER_OUT,
  GIRDER_TOP,
  LEG_FOOT,
  LOW,
  LUG_Y,
  LUG_Z,
  STEEL_BLUE,
  UNTINTED,
  WALK_Y,
  YELLOW,
  beam,
  girderBottom,
  girderH,
  legWidth,
  taperBox,
  type CraneSite,
} from './quay-crane-kit';
import {
  CAB,
  HOUSE,
  craneDetails,
  craneLamps,
  detailBoxes,
  stairTowerBox,
  tower,
  walkwayGaps,
} from './quay-crane-parts';
import { buildSpreader } from './quay-crane-spreader';

const paint = (b: PropBuilder, geo: BufferGeometry, wear: object = CLEAN) =>
  b.add('paint_blue', geo, STEEL_BLUE, wear);
const dark = (b: PropBuilder, geo: BufferGeometry, wear: object = LOW) =>
  b.add('steel_dark', geo, UNTINTED, wear);
const yellow = (b: PropBuilder, geo: BufferGeometry) => b.add('paint_yellow', geo, YELLOW, LOW);
const galv = (b: PropBuilder, geo: BufferGeometry) => b.add('steel_galv', geo, GALV, CLEAN);

/** 大车车轮：直径 0.8 m 的双轮缘车轮，踏面宽 0.16 m（压在宽约 0.12 m 的起重机钢轨上，两边各留 2 cm）。 */
const WHEEL = { r: 0.4, tread: 0.16, flange: 0.03, flangeT: 0.025 };
/** 自己带轨道的吊机，钢轨从吊机中心往两头各铺多远。 */
const OWN_RAIL_HALF = CRANE.legZ + 6;
const ACROSS_X = { r: [0, 0, Math.PI / 2] as V3 };
const ALONG_Z = { r: [Math.PI / 2, 0, 0] as V3 };

/** 一个台车：车架、两只双轮缘车轮、一台驱动电机；车架顶顶着平衡梁。 */
const bogie = (b: PropBuilder, x: number, z: number) => {
  const axle = CRANE.railTop + WHEEL.r,
    top = LEG_FOOT - 0.5,
    rim = WHEEL.r + WHEEL.flange;
  yellow(
    b,
    pose(bevelBox(0.9, top - axle + 0.15, 2.8, 0.04), { p: [x, (axle - 0.15 + top) / 2, z] }),
  );
  for (const w of [-0.75, 0.75]) {
    dark(
      b,
      pose(cyl(WHEEL.r, WHEEL.r, WHEEL.tread, 18, false, 1), { p: [x, axle, z + w], ...ACROSS_X }),
    );
    for (const f of [-1, 1])
      dark(
        b,
        pose(cyl(rim, rim, WHEEL.flangeT, 18, false, 1), {
          p: [x + f * (WHEEL.tread / 2 + WHEEL.flangeT / 2), axle, z + w],
          ...ACROSS_X,
        }),
      );
  }
  yellow(b, pose(bevelBox(0.5, 0.45, 0.6, 0.04), { p: [x + 0.65, axle + 0.2, z], ...ACROSS_X }));
  dark(
    b,
    pose(cyl(0.18, 0.18, 0.5, 12, false, 1), { p: [x + 0.65, axle + 0.2, z + 0.5], ...ALONG_Z }),
  );
};

/** 行走机构在吊机一头的缓冲器（橡胶头、警示牌）和锚定销（竖销插进码头的锚定坑）。 */
const endStop = (b: PropBuilder, x: number, z: number, outer: number) => {
  const y = LEG_FOOT - 0.75;
  yellow(b, pose(box(0.55, 0.45, 0.4, Infinity), { p: [x, y, z + outer * 3.4] }));
  b.add(
    'rubber',
    pose(cyl(0.17, 0.17, 0.35, 12, false, 1), { p: [x, y, z + outer * 3.77], ...ALONG_Z }),
    [0.4, 0.4, 0.42],
    LOW,
  );
  b.add(
    'hazard_stripes',
    pose(box(0.56, 0.2, 0.02, Infinity), { p: [x, y, z + outer * 3.61] }),
    UNTINTED,
    LOW,
  );
  yellow(b, pose(box(0.3, 0.3, 0.3, Infinity), { p: [x + 0.5, LEG_FOOT - 0.7, z + outer * 3.1] }));
  b.add(
    'steel_galv',
    pose(cyl(0.07, 0.07, LEG_FOOT - 0.55, 8, false, 1), {
      p: [x + 0.5, (LEG_FOOT - 0.55) / 2, z + outer * 3.1],
    }),
    GALV,
    LOW,
  );
};

/**
 * 一条门腿脚下的行走机构：平衡梁压着两个台车（铰销连着），平衡梁顶就是门腿脚。
 * outer 是这条腿在吊机哪一头（+1 / −1）：吊机两头各有缓冲器和锚定销。
 */
const traveller = (b: PropBuilder, x: number, z: number, outer: number) => {
  yellow(b, pose(bevelBox(0.7, 0.5, 6.4, 0.04), { p: [x, LEG_FOOT - 0.25, z] }));
  for (const s of [-1, 1]) {
    bogie(b, x, z + s * 1.6);
    dark(
      b,
      pose(cyl(0.12, 0.12, 0.95, 10, false, 1), {
        p: [x, LEG_FOOT - 0.55, z + s * 1.6],
        ...ACROSS_X,
      }),
    );
  }
  endStop(b, x, z, outer);
};

/** 门腿：平衡梁上往上收的方锥台；底下 2.5 m 黄黑警示套（按腿的收分做），四面各一道竖向加劲肋（贴着面、凸出 0.12 m）。 */
const legs = (b: PropBuilder, zc: number) => {
  const { land, sea, legZ, leg } = CRANE,
    h = leg.topY - LEG_FOOT,
    rib = 0.12;
  for (const x of [land, sea]) {
    for (const s of [-1, 1]) {
      const z = zc + s * legZ;
      paint(b, taperBox(leg.bottom, leg.top, h, [x, LEG_FOOT, z]), LOW);
      b.add(
        'hazard_stripes',
        taperBox(leg.bottom + 0.04, legWidth(LEG_FOOT + 2.5) + 0.04, 2.5, [x, LEG_FOOT, z]),
        UNTINTED,
        LOW,
      );
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const at = (y: number): V3 => [
          x + dx * (legWidth(y) / 2 + rib / 2),
          y,
          z + dz * (legWidth(y) / 2 + rib / 2),
        ];
        // 竖杆的 w 沿 x、d 沿 z（beam 的约定）：x 面上的肋往 x 凸出，z 面上的往 z 凸出
        paint(b, beam(at(LEG_FOOT + 2.6), at(leg.topY - 0.2), dx ? rib : 0.05, dx ? 0.05 : rib));
      }
      traveller(b, x, z, s);
    }
  }
};

/** 门架：同侧两腿顶上的门架横梁，陆侧和海侧腿之间的下横梁和顶横梁，侧面（沿 x）的交叉斜撑。 */
const portal = (b: PropBuilder, zc: number) => {
  const { land, sea, legZ, leg, portalH, lowTieY } = CRANE,
    top = leg.topY + portalH / 2;
  for (const x of [land, sea])
    paint(b, pose(box(1.2, portalH, 2 * legZ + 1.2, 6), { p: [x, top, zc] }));
  for (const s of [-1, 1]) {
    const z = zc + s * legZ;
    paint(b, beam([land, lowTieY, z], [sea, lowTieY, z], 0.8, 0.7));
    paint(b, beam([land, leg.topY - 0.4, z], [sea, leg.topY - 0.4, z], 0.9, 0.8));
    paint(b, beam([land + 0.4, lowTieY + 0.4, z], [sea - 0.4, leg.topY - 0.8, z], 0.5));
    paint(b, beam([sea - 0.4, lowTieY + 0.4, z], [land + 0.4, leg.topY - 0.8, z], 0.5));
  }
};

/** 一根主梁（连臂架）的侧面轮廓：顶面平，梁底在铰点以外斜着往上收；轮廓上每 3 m 一个点，做旧有顶点可画。 */
const girderOutline = () => {
  const { back, tip } = CRANE.girder,
    xs: number[] = [];
  for (let x = back; x < tip; x += 3) xs.push(x);
  xs.push(tip);
  return [
    ...xs.map((x) => [x, GIRDER_TOP] as const),
    ...xs.toReversed().map((x) => [x, girderBottom(x)] as const),
  ];
};

/** 一根主梁：斜底箱形梁，臂架铰（两块耳板夹一根销），梁侧每 3 m 一道加劲肋，梁顶一条小车轨道。 */
const girder = (b: PropBuilder, z: number) => {
  const { w, back, hinge, tip } = CRANE.girder;
  paint(b, pose(slab(girderOutline(), w, 0.01), { p: [0, 0, z] }));
  for (const s of [-1, 1])
    paint(
      b,
      pose(box(1.0, 1.3, 0.08, Infinity), {
        p: [hinge, girderBottom(hinge) + 0.65, z + s * (w / 2 + 0.04)],
      }),
    );
  dark(
    b,
    pose(cyl(0.18, 0.18, w + 0.3, 12, false, 1), {
      p: [hinge, girderBottom(hinge) + 0.6, z],
      ...ALONG_Z,
    }),
    CLEAN,
  );
  for (let x = back + 1.5; x < tip - 0.5; x += 3) {
    const h = girderH(x);
    for (const s of [-1, 1])
      paint(
        b,
        pose(box(0.08, h - 0.1, 0.06, Infinity), {
          p: [x, GIRDER_TOP - h / 2, z + s * (w / 2 + 0.03)],
        }),
      );
  }
  dark(
    b,
    pose(box(tip - back, 0.15, 0.12, 6), { p: [(back + tip) / 2, GIRDER_TOP + 0.075, z] }),
    CLEAN,
  );
};

/** 两根主梁之间、贴着梁底的横梁（每 6 m 一道）。 */
const crossBeams = (b: PropBuilder, zc: number) => {
  const { back, tip, z } = CRANE.girder;
  for (let x = back + 1; x < tip; x += 6)
    paint(b, pose(box(0.5, 0.5, 2 * z, Infinity), { p: [x, girderBottom(x) + 0.25, zc] }));
};

/** 走道底下从主梁侧面挑出来的挑架，顶上一块耳板；梁底比挑架高的地方（臂架头）一块竖板贴着梁侧接上去。 */
const outrigger = (b: PropBuilder, x: number, zc: number, s: number) => {
  const top = WALK_Y - 0.03,
    z0 = zc + s * GIRDER_OUT,
    z1 = zc + s * (LUG_Z + 0.55),
    plateTop = Math.max(top, girderBottom(x) + 0.6);
  paint(b, pose(box(1, 0.85, Math.abs(z1 - z0), Infinity), { p: [x, top - 0.425, (z0 + z1) / 2] }));
  paint(
    b,
    pose(box(1, plateTop - top + 0.85, 0.05, Infinity), {
      p: [x, (plateTop + top - 0.85) / 2, z0 + s * 0.025],
    }),
  );
  paint(b, pose(box(1.3, 0.6, 1.1, Infinity), { p: [x, LUG_Y, zc + s * LUG_Z] }));
};

/** A 形塔架：前后两对斜腿从挑架耳板升到塔顶，前腿之间（小车净空以上）交叉斜撑，腰上一道纵向横杆；顶上横梁、平台、测风仪。 */
const apexFrame = (b: PropBuilder, zc: number) => {
  const { front, back, x, y, z } = CRANE.apex,
    top = (s: number): V3 => [x, y, zc + s * z],
    at = (from: V3, t: number, s: number): V3 => [
      from[0] + (x - from[0]) * t,
      from[1] + (y - from[1]) * t,
      from[2] + (zc + s * z - from[2]) * t,
    ],
    foot = (fx: number, s: number): V3 => [fx, LUG_Y, zc + s * LUG_Z],
    // 斜撑从轨面以上 3.5 m 起：小车车架顶在轨面以上约 1.8 m
    braceT = (GIRDER_TOP + 3.5 - LUG_Y) / (y - LUG_Y);
  for (const s of [-1, 1]) {
    outrigger(b, front, zc, s);
    outrigger(b, back, zc, s);
    paint(b, beam(foot(front, s), top(s), 0.9, 0.8));
    paint(b, beam(foot(back, s), top(s), 0.8, 0.7));
    paint(b, beam(at(foot(front, s), 0.45, s), at(foot(back, s), 0.45, s), 0.45));
  }
  paint(b, beam(at(foot(front, -1), braceT, -1), at(foot(front, 1), braceT + 0.4, 1), 0.4));
  paint(b, beam(at(foot(front, 1), braceT, 1), at(foot(front, -1), braceT + 0.4, -1), 0.4));
  paint(b, pose(box(1, 1, 2 * z + 1, Infinity), { p: [x, y, zc] }));
  galv(b, pose(box(3, 0.08, 2 * z + 1.6, Infinity), { p: [x, y + 0.54, zc] }));
  galv(b, rod([x, y + 0.58, zc], [x, y + 3.2, zc], 0.05, 6));
  for (let k = 0; k < 3; k += 1) {
    const a = (k * Math.PI * 2) / 3;
    dark(
      b,
      rod([x, y + 3.2, zc], [x + Math.cos(a) * 0.35, y + 3.2, zc + Math.sin(a) * 0.35], 0.012, 4),
      CLEAN,
    );
  }
};

/** 拉杆：塔顶到臂架两处（前拉杆）、到后伸端（后拉杆，从机房外面过），都落在挑架耳板上，每根中间一个连接板。 */
const stays = (b: PropBuilder, zc: number) => {
  const { x, y, z } = CRANE.apex,
    ends = [CRANE.girder.tip - 2, CRANE.girder.tip - 20, CRANE.girder.back + 0.6];
  for (const s of [-1, 1]) {
    for (const ex of ends) {
      const a: V3 = [x, y - 0.3, zc + s * z],
        c: V3 = [ex, LUG_Y, zc + s * LUG_Z];
      outrigger(b, ex, zc, s);
      galv(b, rod(a, c, 0.09, 8));
      const m: V3 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
      dark(b, beam([m[0] - 0.3, m[1], m[2]], [m[0] + 0.3, m[1], m[2]], 0.25, 0.06), CLEAN);
    }
  }
};

/** 把 [x0, x1] 按 gaps 断开，返回剩下的几段。 */
const split = (x0: number, x1: number, gaps: ReadonlyArray<readonly [number, number]>) => {
  const out: Array<[number, number]> = [];
  let from = x0;
  for (const [g0, g1] of gaps.toSorted((p, q) => p[0] - q[0])) {
    if (g0 > from) out.push([from, g0]);
    from = Math.max(from, g1);
  }
  if (from < x1) out.push([from, x1]);
  return out;
};

/**
 * 主梁两侧外面的走道：格栅板，每 3 m 一根斜撑托住外沿；外沿每 3 m 一根立柱，顶上扶手、中间一道横杆、底下踢脚板。
 * −z 那侧的栏杆在楼梯塔的天桥、塔架斜梯的平台处断开（walkwayGaps）。
 */
const walkways = (b: PropBuilder, zc: number) => {
  const { back, tip } = CRANE.girder,
    y = WALK_Y,
    x0 = back + 0.4,
    x1 = tip - 0.6;
  for (const s of [-1, 1]) {
    const wz = zc + s * (GIRDER_OUT + 0.5),
      edge = wz + s * 0.45,
      gaps = s < 0 ? walkwayGaps() : [];
    galv(b, pose(box(x1 - x0, 0.05, 0.9, 6), { p: [(x0 + x1) / 2, y, wz] }));
    for (let x = x0 + 0.3; x < x1; x += 3) {
      if (!gaps.some(([g0, g1]) => x > g0 - 0.1 && x < g1 + 0.1))
        galv(b, rod([x, y, edge], [x, y + 1.1, edge], 0.022, 5));
      galv(b, beam([x, girderBottom(x) + 0.3, zc + s * GIRDER_OUT], [x, y - 0.03, edge], 0.06));
    }
    for (const [r0, r1] of split(x0, x1, gaps)) {
      galv(b, pose(box(r1 - r0, 0.12, 0.02, Infinity), { p: [(r0 + r1) / 2, y + 0.08, edge] }));
      for (const ry of [1.1, 0.55]) galv(b, rod([r0, y + ry, edge], [r1, y + ry, edge], 0.022, 6));
    }
  }
};

/**
 * 编号（模板喷字）：两根主梁外侧各一次（陆侧门腿和塔架后腿之间、没有挑架的一段，压在加劲肋外面），
 * 机房朝堆场的那头一次，海侧门架横梁朝船那面一次。
 */
const markings = (b: PropBuilder, zc: number, id: string) => {
  const style = { color: 'white', font: 'stencil', distress: 0.25 };
  for (const s of [-1, 1]) {
    b.label(
      id,
      1.1,
      {
        p: [CRANE.land - 1, GIRDER_TOP - 1.1, zc + s * (GIRDER_OUT + 0.08)],
        r: [0, s > 0 ? 0 : Math.PI, 0],
      },
      style,
    );
  }
  b.label(
    id,
    0.9,
    { p: [HOUSE.x0 - 0.06, GIRDER_TOP + HOUSE.h * 0.62, zc], r: [0, -Math.PI / 2, 0] },
    style,
  );
  b.label(
    id,
    1.2,
    { p: [CRANE.sea + 0.61, CRANE.leg.topY + CRANE.portalH / 2, zc], r: [0, Math.PI / 2, 0] },
    style,
  );
};

/** 碰撞：四条门腿（整高）和腿下的行走机构、楼梯塔、电气箱、电缆导向口；都让敌人绕开（noNav: false）。 */
const colliders = (zc: number) => {
  const { land, sea, legZ, leg } = CRANE,
    out: Array<{ min: number[]; max: number[]; noNav: boolean }> = [];
  for (const x of [land, sea]) {
    for (const s of [-1, 1]) {
      const z = zc + s * legZ,
        h = leg.bottom / 2;
      out.push({ min: [x - h, 0, z - h], max: [x + h, leg.topY, z + h], noNav: false });
      out.push({ min: [x - 0.5, 0, z - 3.95], max: [x + 0.9, LEG_FOOT, z + 3.95], noNav: false });
    }
  }
  return [
    ...out,
    ...[stairTowerBox(zc), ...detailBoxes(zc)].map((box) => ({ ...box, noNav: false })),
  ];
};

/** 码头的轨道只铺到 z −30..28（world/quay.ts）：铺不到的吊机脚下自己带两段钢轨。 */
const ownRails = (b: PropBuilder, zc: number) => {
  for (const x of [CRANE.land, CRANE.sea]) {
    b.add(
      'steel_worn',
      pose(box(0.1, 0.012, 2 * OWN_RAIL_HALF, 6), { p: [x, CRANE.railTop - 0.006, zc] }),
      UNTINTED,
      LOW,
    );
  }
};

/**
 * 吊机占的几块范围（世界坐标的轴对齐盒，[x0, y0, z0, x1, y1, z1]），从各部分的尺寸算：门架、楼梯塔、地上的
 * 钢轨和卷筒；主梁、走道、挑架和梁下的灯；塔架、拉杆和机房；小车和司机室；吊具和箱子。远景里的东西（比如海鸥）要绕开这些。
 */
export const craneEnvelope = (zc: number): number[][] => {
  const { sea, girder, apex, trolleyX, boxTop, leg, portalH } = CRANE,
    t = tower(zc),
    side = LUG_Z + 1;
  return [
    [
      t.x0 - 0.2,
      0,
      Math.min(t.z0 - 0.2, zc - OWN_RAIL_HALF),
      sea + 1,
      leg.topY + portalH + 0.2,
      zc + OWN_RAIL_HALF,
    ],
    [girder.back - 0.5, girder.y - 1.2, zc - side, girder.tip + 0.5, GIRDER_TOP + 2, zc + side],
    [girder.back - 0.5, GIRDER_TOP, zc - side, girder.tip, apex.y + 3.6, zc + side],
    [
      trolleyX - 3.2,
      girderBottom(CAB.x) - CAB.h - 0.6,
      zc - 3.5,
      CAB.x + CAB.w / 2 + 0.3,
      GIRDER_TOP + 2.2,
      zc + 3.5,
    ],
    [
      trolleyX - BOX.w / 2 - 0.6,
      boxTop - BOX.h - 0.3,
      zc - BOX.len / 2 - 0.6,
      trolleyX + BOX.w / 2 + 0.6,
      GIRDER_TOP + 1,
      zc + BOX.len / 2 + 0.6,
    ],
  ];
};

/**
 * 建几台岸桥。钢结构、机房、小车这些不动的部分并进同一个建模批次（几台合起来按材质各一个网格），
 * 会晃的吊具每台单独一组。返回 root，和每台的吊具、碰撞盒（顺序同 sites）。
 */
export const buildQuayCranes = (ctx: GameContext, lamps: Lamps, sites: readonly CraneSite[]) => {
  const b = new PropBuilder(ctx, 9_401),
    root = new Group();
  root.name = 'crane';
  for (const { zc, id, solid } of sites) {
    legs(b, zc);
    portal(b, zc);
    for (const s of [-1, 1]) girder(b, zc + s * CRANE.girder.z);
    crossBeams(b, zc);
    apexFrame(b, zc);
    stays(b, zc);
    walkways(b, zc);
    markings(b, zc, id);
    craneDetails(b, zc);
    craneLamps(lamps, zc);
    if (!solid) ownRails(b, zc);
  }
  root.add(b.build([CRANE.girder.tip - CRANE.girder.back, CRANE.apex.y, 2 * CRANE.legZ], []));
  const cranes = sites.map(({ zc, solid }) => {
    const spreader = buildSpreader(ctx, zc);
    root.add(spreader);
    return { spreader, colliders: solid ? colliders(zc) : [] };
  });
  return { root, cranes };
};
