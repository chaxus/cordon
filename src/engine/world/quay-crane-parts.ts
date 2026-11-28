/**
 * 岸桥吊机的附属部分（world/quay-crane.ts 用）：后伸端的机房，梁上的小车和吊在它海侧的司机室，陆侧的楼梯塔，
 * 海侧门腿的护笼爬梯，塔架后腿上的斜梯，陆侧门腿的电气柜，拖令电缆，电缆卷筒，泛光灯和航空障碍灯。
 * 
 */
import { bevelBox, box, cyl, pose, rod, slab, type PropBuilder, type V3 } from '../props/kit';
import { Vector3, type BufferGeometry } from '../three/binds';
import type { Lamps } from './lamps';
import {
  CLEAN,
  CRANE,
  GALV,
  GIRDER_OUT,
  GIRDER_TOP,
  LEG_FOOT,
  LUG_Y,
  LUG_Z,
  STEEL_BLUE,
  TROLLEY,
  UNTINTED,
  WALK_Y,
  WHITE,
  YELLOW,
  beam,
  beamBasis,
  girderBottom,
  legWidth,
} from './quay-crane-kit';

const galv = (b: PropBuilder, geo: BufferGeometry) => b.add('steel_galv', geo, GALV, CLEAN);
const dark = (b: PropBuilder, geo: BufferGeometry) => b.add('steel_dark', geo, UNTINTED, CLEAN);
const white = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('paint_white', geo, WHITE, { ...CLEAN, streaks: 0.4 });
const yellow = (b: PropBuilder, geo: BufferGeometry) => b.add('paint_yellow', geo, YELLOW, CLEAN);
const blue = (b: PropBuilder, geo: BufferGeometry) => b.add('paint_blue', geo, STEEL_BLUE, CLEAN);
const rubber = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('rubber', geo, [0.3, 0.3, 0.32], CLEAN);
const ALONG_X = { r: [0, 0, Math.PI / 2] as V3 };
const ALONG_Z = { r: [Math.PI / 2, 0, 0] as V3 };
const shift = (a: V3, c: V3, k = 1): V3 => [a[0] + c[0] * k, a[1] + c[1] * k, a[2] + c[2] * k];

/** 一段栏杆：沿 a→c，立柱每 1.5 m 一根，扶手、中横杆。 */
const railing = (b: PropBuilder, a: V3, c: V3) => {
  const len = Math.hypot(c[0] - a[0], c[2] - a[2]),
    n = Math.max(1, Math.round(len / 1.5));
  for (let i = 0; i <= n; i += 1) {
    const t = i / n,
      p: V3 = [a[0] + (c[0] - a[0]) * t, a[1], a[2] + (c[2] - a[2]) * t];
    galv(b, rod(p, [p[0], p[1] + 1.1, p[2]], 0.02, 5));
  }
  for (const h of [1.1, 0.55])
    galv(b, rod([a[0], a[1] + h, a[2]], [c[0], c[1] + h, c[2]], 0.02, 5));
};

/**
 * 爬梯的尺寸按 ISO 14122-4：两梯梁之间净宽 0.5 m（0.4–0.6），踏棍间距 0.28 m（0.225–0.3），踏棍直径 26 mm；
 * 护笼从 2.5 m 起（2.2–3 m），每 1.2 m 一圈（不超过 1.5 m），离踏棍 0.69 m（0.65–0.8），竖条间距不超过 0.3 m。
 */
const LADDER = { half: 0.25, pitch: 0.28, rung: 0.013, cageFrom: 2.5, hoop: 1.2, cageDepth: 0.3 };

/** 一段爬梯：两根梯梁从 foot 到 head（梯梁顶端最后 0.9 m 不设踏棍，当扶手），踏棍沿 across（单位向量）。 */
const ladder = (b: PropBuilder, foot: V3, head: V3, across: V3) => {
  const run: V3 = [head[0] - foot[0], head[1] - foot[1], head[2] - foot[2]],
    len = Math.hypot(...run);
  for (const s of [-1, 1])
    galv(
      b,
      rod(shift(foot, across, s * LADDER.half), shift(head, across, s * LADDER.half), 0.025, 5),
    );
  for (let d = LADDER.pitch; d < len - 0.9; d += LADDER.pitch) {
    const p = shift(foot, run, d / len);
    galv(b, rod(shift(p, across, -LADDER.half), shift(p, across, LADDER.half), LADDER.rung, 6));
  }
};

/** 机房的范围：后伸端主梁上，宽到两根主梁外侧面。 */
export const HOUSE = {
  x0: CRANE.girder.back + 0.6,
  x1: CRANE.girder.back + 9.6,
  z: GIRDER_OUT - 0.05,
  h: 4,
};

/** 屋顶设备：两台百叶通风机，一台冷凝机（顶上风扇罩）。roof 是屋面高。 */
const roofKit = (b: PropBuilder, zc: number, cx: number, roof: number) => {
  for (const vz of [-1.4, 1.4]) {
    galv(b, pose(box(0.9, 0.5, 0.9, Infinity), { p: [cx + 2, roof + 0.25, zc + vz] }));
    for (const s of [-1, 1])
      for (let k = 0; k < 3; k += 1)
        dark(
          b,
          pose(box(0.02, 0.06, 0.8, Infinity), {
            p: [cx + 2 + s * 0.46, roof + 0.12 + k * 0.13, zc + vz],
          }),
        );
  }
  white(b, pose(bevelBox(1.6, 0.7, 1.0, 0.03), { p: [cx - 2.5, roof + 0.35, zc] }));
  dark(b, pose(cyl(0.34, 0.34, 0.02, 20, false, 1), { p: [cx - 2.5, roof + 0.71, zc] }));
  galv(b, pose(cyl(0.06, 0.06, 0.04, 8, false, 1), { p: [cx - 2.5, roof + 0.73, zc] }));
};

/** 机房：白色钢板房，竖肋，两侧各三扇百叶窗；屋顶镀锌板、通风机和冷凝机，屋顶外沿三面栏杆（编号写在朝堆场那头，见 quay-crane.ts）。 */
const machineryHouse = (b: PropBuilder, zc: number) => {
  const { x0, x1, z, h } = HOUSE,
    y = GIRDER_TOP,
    cx = (x0 + x1) / 2,
    roof = y + h + 0.08;
  white(b, pose(bevelBox(x1 - x0, h, 2 * z, 0.05), { p: [cx, y + h / 2, zc] }));
  galv(b, pose(box(x1 - x0 + 0.3, 0.08, 2 * z + 0.3, Infinity), { p: [cx, y + h + 0.04, zc] }));
  for (const s of [-1, 1]) {
    for (let x = x0 + 0.6; x < x1 - 0.3; x += 1.2)
      white(
        b,
        pose(box(0.06, h - 0.2, 0.05, Infinity), { p: [x, y + h / 2, zc + s * (z + 0.025)] }),
      );
    for (const lx of [x0 + 2.4, x0 + 4.8, x0 + 7.2]) {
      for (let k = 0; k < 5; k += 1) {
        dark(
          b,
          pose(box(1.1, 0.03, 0.12, Infinity), {
            p: [lx, y + 2.3 + k * 0.22, zc + s * (z + 0.06)],
            r: [s * 0.6, 0, 0],
          }),
        );
      }
    }
  }
  roofKit(b, zc, cx, roof);
  for (const s of [-1, 1]) railing(b, [x0, roof, zc + s * z], [x1, roof, zc + s * z]);
  railing(b, [x0, roof, zc - z], [x0, roof, zc + z]);
};

/** 机房的门：+z 侧，门前一块平台伸到走道外沿上方，一段钢梯（两根梯梁、六级踏板）顺着 +x 下到主梁走道。 */
const houseDoor = (b: PropBuilder, zc: number) => {
  const x = HOUSE.x0 + 1.2,
    y = GIRDER_TOP,
    inner = zc + HOUSE.z,
    outer = zc + GIRDER_OUT + 0.95,
    wz = zc + GIRDER_OUT + 0.5,
    run = 0.25,
    n = 7;
  dark(b, pose(box(1.0, 2.1, 0.05, Infinity), { p: [x, y + 1.05, inner + 0.03] }));
  galv(b, pose(box(1.4, 0.05, outer - inner, Infinity), { p: [x, y, (inner + outer) / 2] }));
  for (let k = 1; k < n; k += 1)
    galv(
      b,
      pose(box(0.26, 0.03, 0.8, Infinity), {
        p: [x + 0.7 + k * run, y - ((y - WALK_Y) * k) / n, wz],
      }),
    );
  for (const s of [-1, 1])
    galv(
      b,
      beam([x + 0.7, y, wz + s * 0.42], [x + 0.7 + n * run, WALK_Y, wz + s * 0.42], 0.04, 0.15),
    );
  railing(b, [x - 0.7, y, outer], [x + 0.7, y, outer]);
  railing(b, [x - 0.7, y, inner], [x - 0.7, y, outer]);
};

/** 小车的八只车轮：两组台车各四只，双轮缘，压在主梁顶的小车轨道上。 */
const trolleyWheels = (b: PropBuilder, x: number, zc: number) => {
  const r = TROLLEY.wheelR,
    gz = CRANE.girder.z;
  for (const s of [-1, 1]) {
    for (const dx of [-2.0, -1.3, 1.3, 2.0]) {
      const p: V3 = [x + dx, TROLLEY.axle, zc + s * gz];
      dark(b, pose(cyl(r, r, 0.13, 14, false, 1), { p, ...ALONG_Z }));
      for (const f of [-1, 1])
        dark(
          b,
          pose(cyl(r + 0.025, r + 0.025, 0.02, 14, false, 1), {
            p: [p[0], p[1], p[2] + f * 0.075],
            ...ALONG_Z,
          }),
        );
    }
  }
};

/** 臂架头的导向滑轮：一根横梁骑在两根主梁的小车轨道上，两块侧板夹着滑轮，牵引、起升钢丝绳在这里绕回。 */
const TIP_SHEAVE_X = CRANE.girder.tip - 1;
const tipSheave = (b: PropBuilder, zc: number) => {
  const y = TROLLEY.axle + 0.5;
  blue(
    b,
    pose(box(0.8, 0.6, 2 * CRANE.girder.z + CRANE.girder.w, Infinity), {
      p: [TIP_SHEAVE_X, GIRDER_TOP + 0.45, zc],
    }),
  );
  dark(b, pose(cyl(0.45, 0.45, 2.6, 16, false, 1), { p: [TIP_SHEAVE_X, y, zc], ...ALONG_Z }));
  for (const s of [-1, 1])
    blue(b, pose(box(1.2, 1.1, 0.05, Infinity), { p: [TIP_SHEAVE_X, y, zc + s * 1.35] }));
};

/** 小车：车架骑在两根主梁顶的轨道上，两头滑轮组；牵引和起升钢丝绳从机房拉过来，经小车再到臂架头的导向滑轮。 */
const trolley = (b: PropBuilder, zc: number) => {
  const x = CRANE.trolleyX,
    y = TROLLEY.axle + 0.5;
  yellow(
    b,
    pose(bevelBox(5, 1.3, 2 * CRANE.girder.z + 0.9, 0.06), { p: [x, TROLLEY.axle + 0.65, zc] }),
  );
  trolleyWheels(b, x, zc);
  for (const dx of [-2.6, 2.6])
    dark(b, pose(cyl(0.45, 0.45, 2.6, 16, false, 1), { p: [x + dx, y, zc], ...ALONG_Z }));
  for (const rz of [-1.2, -0.6, 0.6, 1.2]) {
    dark(b, rod([HOUSE.x1, y, zc + rz], [x - 2.6, y, zc + rz], 0.022, 4));
    dark(b, rod([x + 2.6, y, zc + rz], [TIP_SHEAVE_X, y, zc + rz], 0.022, 4));
  }
  tipSheave(b, zc);
  // 司机室的吊架：小车海侧伸出两根悬臂梁
  for (const s of [-1, 1])
    yellow(
      b,
      pose(box(3.2, 0.3, 0.3, Infinity), { p: [x + 4.1, TROLLEY.axle + 0.35, zc + s * 0.9] }),
    );
};

/** 司机室：小车悬臂下面、两根主梁之间；前窗上沿往外倾 lean（看下面的箱子不反光）。 */
export const CAB = { x: CRANE.trolleyX + 4.5, w: 2.7, d: 2.2, h: 2.3, lean: 0.45 };
const cabBox = () => {
  const top = girderBottom(CAB.x) - 0.3;
  return { top, floor: top - CAB.h };
};

/** 司机室的壳：顶、后墙、侧窗（梯形，跟着前窗的斜度）、斜前窗、地板窗和窗框，四根吊杆挂到悬臂梁底。 */
const cabShell = (b: PropBuilder, zc: number) => {
  const { x, w, d, h, lean } = CAB,
    { top, floor } = cabBox(),
    front = x + w / 2,
    glass = (geo: BufferGeometry) => b.add('glass', geo, UNTINTED, CLEAN),
    side: Array<readonly [number, number]> = [
      [x - w / 2, floor],
      [front - lean, floor],
      [front, top],
      [x - w / 2, top],
    ];
  white(b, pose(bevelBox(w + 0.1, 0.12, d + 0.1, 0.03), { p: [x, top, zc] }));
  white(b, pose(bevelBox(0.1, h, d, 0.02), { p: [x - w / 2, floor + h / 2, zc] }));
  for (const s of [-1, 1]) {
    const zs = zc + (s * d) / 2;
    glass(pose(slab(side, 0.03), { p: [0, 0, zs] }));
    white(b, pose(box(0.06, h, 0.06, Infinity), { p: [x, floor + h / 2, zs] }));
    white(b, beam([front - lean, floor, zs], [front, top, zs], 0.06));
    white(b, pose(box(w - lean, 0.06, 0.06, Infinity), { p: [x - lean / 2, floor + 0.03, zs] }));
  }
  glass(
    pose(box(0.03, Math.hypot(h, lean), d, Infinity), {
      p: [front - lean / 2, floor + h / 2, zc],
      r: [0, 0, -Math.atan2(lean, h)],
    }),
  );
  glass(pose(box(w - lean, 0.03, d, Infinity), { p: [x - lean / 2, floor, zc] }));
  for (const s of [-1, 1])
    for (const t of [-1, 1])
      galv(
        b,
        rod(
          [x + t * 0.8, top + 0.06, zc + s * 0.9],
          [x + t * 0.8, TROLLEY.axle + 0.2, zc + s * 0.9],
          0.05,
          6,
        ),
      );
};

/** 司机室的门：后墙上，门外一块带栏杆的小平台，一架爬梯贴着小车车架的海侧端面从平台上到车架顶。 */
const cabDoor = (b: PropBuilder, zc: number) => {
  const { x, w } = CAB,
    { floor } = cabBox(),
    back = x - w / 2,
    ladderX = CRANE.trolleyX + 2.55,
    pz = zc + 0.4;
  dark(b, pose(box(0.05, 2.0, 0.8, Infinity), { p: [back - 0.03, floor + 1.05, pz] }));
  galv(b, pose(box(0.9, 0.05, 1.2, Infinity), { p: [back - 0.45, floor, pz] }));
  railing(b, [back - 0.9, floor, pz - 0.6], [back - 0.9, floor, pz + 0.6]);
  railing(b, [back - 0.9, floor, pz + 0.6], [back, floor, pz + 0.6]);
  ladder(b, [ladderX, floor, pz], [ladderX, TROLLEY.axle + 2.3, pz], [0, 0, 1]);
};

/** 司机室里：一张坐在立柱上的座椅和靠背，两侧操作台（台面一块亮的屏）。 */
const cabInterior = (b: PropBuilder, zc: number) => {
  const { x } = CAB,
    { floor } = cabBox(),
    black = (geo: BufferGeometry) => b.add('polymer_black', geo, UNTINTED, CLEAN);
  galv(b, pose(cyl(0.06, 0.06, 0.48, 8, false, 1), { p: [x - 0.2, floor + 0.255, zc] }));
  black(pose(bevelBox(0.6, 0.12, 0.55, 0.03), { p: [x - 0.2, floor + 0.55, zc] }));
  black(pose(bevelBox(0.12, 0.7, 0.5, 0.03), { p: [x - 0.5, floor + 0.95, zc], r: [0, 0, 0.2] }));
  for (const s of [-1, 1]) {
    black(pose(bevelBox(0.5, 0.6, 0.3, 0.02), { p: [x + 0.2, floor + 0.315, zc + s * 0.55] }));
    b.glow(
      pose(box(0.3, 0.02, 0.2, Infinity), { p: [x + 0.2, floor + 0.625, zc + s * 0.55] }),
      0x9fd8ff,
      2.5,
    );
  }
};

/** 楼梯塔的范围：陆侧、−z 那条腿再往南的空地上，沿 z 摆（让开库棚东门和门前的斜纹区）。 */
export const tower = (zc: number) => ({
  x0: CRANE.land - 2.4,
  x1: CRANE.land - 0.5,
  z0: zc - CRANE.legZ - 9.7,
  z1: zc - CRANE.legZ - 4.5,
});
/** 楼梯塔的碰撞盒。 */
export const stairTowerBox = (zc: number) => {
  const { x0, x1, z0, z1 } = tower(zc);
  return { min: [x0 - 0.1, 0, z0 - 0.1], max: [x1 + 0.1, WALK_Y, z1 + 0.1] };
};
/** 15 跑楼梯（单数跑，最后一跑落在北端，接走道桥）。 */
const FLIGHTS = 15;
/** 楼梯塔顶接走道的天桥（沿 z，宽 0.9 m）的中线 x。 */
const BRIDGE_X = CRANE.land - 1.45;

/** 一跑楼梯：两根斜梁、一级级踏板、两侧扶手；从 (x, y, za) 升到 (x, y + rise, zb)。 */
const flight = (
  b: PropBuilder,
  x: number,
  y: number,
  rise: number,
  za: number,
  zb: number,
  w: number,
) => {
  const steps = 12;
  for (const s of [-1, 1])
    galv(b, beam([x + (s * w) / 2, y, za], [x + (s * w) / 2, y + rise, zb], 0.05, 0.18));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    galv(b, pose(box(w, 0.03, 0.26, Infinity), { p: [x, y + rise * t, za + (zb - za) * t] }));
  }
  for (const s of [-1, 1])
    yellow(b, rod([x + (s * w) / 2, y + 1, za], [x + (s * w) / 2, y + rise + 1, zb], 0.02, 5));
};

/** 楼梯塔：四根角柱落在混凝土基础上，两列折返楼梯上到主梁走道的高度，平台外沿有栏杆（顶层让开天桥口）。 */
const stairTower = (b: PropBuilder, zc: number) => {
  const { x0, x1, z0, z1 } = tower(zc),
    lane = (x1 - x0) / 2,
    rise = (WALK_Y - 0.2) / FLIGHTS;
  b.add(
    'concrete',
    pose(bevelBox(x1 - x0 + 0.4, 0.2, z1 - z0 + 0.4, 0.02), {
      p: [(x0 + x1) / 2, 0.1, (z0 + z1) / 2],
    }),
    [0.86, 0.85, 0.82],
    { ground: 0.3 },
  );
  for (const x of [x0, x1])
    for (const z of [z0, z1])
      galv(b, pose(box(0.14, WALK_Y + 1.1, 0.14, Infinity), { p: [x, (WALK_Y + 1.1) / 2, z] }));
  for (let i = 0; i < FLIGHTS; i += 1) {
    const up = i % 2 === 0,
      y = 0.2 + i * rise,
      x = up ? x0 + lane / 2 : x1 - lane / 2,
      lz = up ? z1 - 0.3 : z0 + 0.3,
      ez = up ? z1 : z0;
    flight(b, x, y, rise, up ? z0 + 0.6 : z1 - 0.6, up ? z1 - 0.6 : z0 + 0.6, lane - 0.1);
    galv(b, pose(box(x1 - x0, 0.05, 0.6, Infinity), { p: [(x0 + x1) / 2, y + rise, lz] }));
    if (i < FLIGHTS - 1) railing(b, [x0, y + rise, ez], [x1, y + rise, ez]);
    else {
      railing(b, [x0, y + rise, ez], [BRIDGE_X - 0.45, y + rise, ez]);
      railing(b, [BRIDGE_X + 0.45, y + rise, ez], [x1, y + rise, ez]);
    }
  }
  towerBridge(b, zc);
};

/** 走道桥：从塔顶北端接到 −z 主梁外侧的走道（走道栏杆在这里断开）；中间一根斜撑撑在门腿上。 */
const towerBridge = (b: PropBuilder, zc: number) => {
  const { z1 } = tower(zc),
    bz1 = zc - GIRDER_OUT - 0.95,
    y = WALK_Y;
  galv(b, pose(box(0.9, 0.05, bz1 - z1, Infinity), { p: [BRIDGE_X, y, (z1 + bz1) / 2] }));
  for (const s of [-1, 1]) railing(b, [BRIDGE_X + s * 0.45, y, z1], [BRIDGE_X + s * 0.45, y, bz1]);
  galv(
    b,
    beam(
      [CRANE.land - 0.6, 25, zc - CRANE.legZ],
      [BRIDGE_X + 0.3, y - 0.05, zc - CRANE.legZ],
      0.12,
    ),
  );
};

/** 门架横梁两头比腿中心多伸出多少（quay-crane.ts 的 portal：横梁长 2 legZ + 1.2）。 */
const PORTAL_END = 0.6;

/**
 * 护笼爬梯：海侧 −z 门腿朝外（−z）那面，从平衡梁顶上到门架横梁顶（梯梁再高出 1.1 m 当扶手），
 * 每 3 m 一对撑脚撑在腿上；护笼是半圆的箍（两头接在梯梁上），外面七根竖条。
 */
const cagedLadder = (b: PropBuilder, zc: number) => {
  const x = CRANE.sea,
    legZ = zc - CRANE.legZ,
    z = legZ - CRANE.leg.bottom / 2 - 0.2,
    top = CRANE.leg.topY + CRANE.portalH,
    cz = z - LADDER.cageDepth,
    R = Math.hypot(LADDER.half, LADDER.cageDepth),
    a0 = Math.atan2(LADDER.half, LADDER.cageDepth),
    arc = (k: number, n: number) => a0 + ((2 * Math.PI - 2 * a0) * k) / n,
    pt = (a: number, y: number): V3 => [x + R * Math.sin(a), y, cz + R * Math.cos(a)];
  ladder(b, [x, LEG_FOOT, z], [x, top + 1.1, z], [1, 0, 0]);
  for (let y = LEG_FOOT + 0.5; y < top; y += 3) {
    const face = y < CRANE.leg.topY ? legWidth(y) / 2 : PORTAL_END;
    for (const s of [-1, 1])
      galv(
        b,
        rod([x + s * LADDER.half, y, z], [x + s * LADDER.half, y, legZ - face + 0.02], 0.02, 5),
      );
  }
  for (let y = LEG_FOOT + LADDER.cageFrom; y < top; y += LADDER.hoop)
    for (let k = 0; k < 10; k += 1)
      galv(b, rod(pt(arc(k, 10), y), pt(arc(k + 1, 10), y), 0.015, 4));
  for (let k = 1; k <= 7; k += 1)
    galv(b, rod(pt(arc(k, 8), LEG_FOOT + LADDER.cageFrom), pt(arc(k, 8), top), 0.012, 4));
};

/** 塔架斜梯的位置：顺着 −z 那条塔架后腿、在腿朝陆侧那面外 0.85 m，梯脚在走道高，梯梁顶比塔顶平台高 1.1 m。 */
const apexLadderLine = (zc: number) => {
  const { back, x, y, z } = CRANE.apex,
    a: V3 = [back, LUG_Y, zc - LUG_Z],
    c: V3 = [x, y, zc - z],
    { dir, side, normal } = beamBasis(a, c),
    off = (normal.x < 0 ? normal.clone() : normal.clone().negate()).multiplyScalar(0.85),
    slide = (p: V3, toY: number): V3 => {
      const q = new Vector3(...p).add(off),
        k = (toY - q.y) / dir.y;
      return [q.x + dir.x * k, toY, q.z + dir.z * k];
    };
  return {
    foot: slide(a, WALK_Y),
    head: slide(c, y + 0.54 + 1.1),
    across: [side.x, side.y, side.z] as V3,
  };
};
/** 塔架斜梯脚下的小平台的 x 范围（走道栏杆在这里断开）。 */
const landingX = () => {
  const { foot } = apexLadderLine(0);
  return [foot[0] - 0.85, foot[0] + 0.13] as const;
};

/** 塔架斜梯，和梯脚下从走道外沿伸出去的小平台（一根托梁从主梁侧面挑出来，外沿两面栏杆）。 */
const apexLadder = (b: PropBuilder, zc: number) => {
  const { foot, head, across } = apexLadderLine(zc),
    [lx0, lx1] = landingX(),
    cx = (lx0 + lx1) / 2,
    zIn = zc - GIRDER_OUT - 0.95,
    zOut = foot[2] - 0.45,
    zFace = zc - GIRDER_OUT;
  ladder(b, foot, head, across);
  galv(b, pose(box(lx1 - lx0, 0.05, zIn - zOut, Infinity), { p: [cx, WALK_Y, (zIn + zOut) / 2] }));
  blue(
    b,
    pose(box(0.3, 0.3, zFace - zOut, Infinity), { p: [cx, WALK_Y - 0.18, (zFace + zOut) / 2] }),
  );
  railing(b, [lx0, WALK_Y, zOut], [lx1, WALK_Y, zOut]);
  railing(b, [lx0, WALK_Y, zIn], [lx0, WALK_Y, zOut]);
};

/** −z 那侧走道栏杆的断口：楼梯塔的天桥、塔架斜梯的小平台。 */
export const walkwayGaps = (): Array<readonly [number, number]> => [
  [BRIDGE_X - 0.45, BRIDGE_X + 0.45],
  landingX(),
];

/** 电气柜：陆侧两条门腿朝外（±z）那面，一个两开门的柜子坐在托架上，一扇门上高压警示标志。 */
const CABINET = { w: 1.2, h: 1.9, d: 0.5, y: 2.95 };
/** 柜子背面离腿中心多远：腿面加警示套的厚度。 */
const cabinetFace = () => legWidth(CABINET.y) / 2 + 0.02;
const electricalBoxes = (b: PropBuilder, zc: number) => {
  const x = CRANE.land,
    f = cabinetFace(),
    { w, h, d, y } = CABINET;
  for (const s of [-1, 1]) {
    const lz = zc + s * CRANE.legZ,
      front = lz + s * (f + d);
    white(b, pose(bevelBox(w, h, d, 0.03), { p: [x, y, lz + s * (f + d / 2)] }));
    dark(b, pose(box(0.02, h - 0.2, 0.02, Infinity), { p: [x, y, front + s * 0.01] }));
    for (const t of [-1, 1])
      dark(b, pose(box(0.03, 0.18, 0.04, Infinity), { p: [x + t * 0.08, y, front + s * 0.02] }));
    b.decal('hazard_voltage', 0.3, {
      p: [x - 0.35, y + 0.55, front + s * 0.003],
      r: [0, s > 0 ? 0 : Math.PI, 0],
    });
    galv(
      b,
      pose(box(w + 0.1, 0.05, d + 0.1, Infinity), {
        p: [x, y - h / 2 - 0.025, lz + s * (f + d / 2 + 0.05)],
      }),
    );
  }
};

/** 电缆卷筒：陆侧 +z 门腿外侧；岸电电缆从卷筒垂到地上的喇叭口导向（进码头的电缆槽）。 */
const REEL = { x: CRANE.land - 1.4, dz: 1.9, y: 4.6, r: 1.5, guideR: 0.35 };

/** 电气柜、电缆导向口的碰撞盒（挨着门腿，人走得到）。 */
export const detailBoxes = (zc: number) => {
  const f = cabinetFace(),
    gz = zc + CRANE.legZ + REEL.dz,
    cabinets = [-1, 1].map((s) => {
      const z0 = zc + s * (CRANE.legZ + f),
        z1 = zc + s * (CRANE.legZ + f + CABINET.d + 0.05);
      return {
        min: [CRANE.land - CABINET.w / 2 - 0.05, 0, Math.min(z0, z1)],
        max: [CRANE.land + CABINET.w / 2 + 0.05, CABINET.y + CABINET.h / 2, Math.max(z0, z1)],
      };
    });
  return [
    ...cabinets,
    {
      min: [REEL.x - REEL.guideR - 0.05, 0, gz - REEL.guideR - 0.05],
      max: [REEL.x + REEL.guideR + 0.05, 0.75, gz + REEL.guideR + 0.05],
    },
  ];
};

/**
 * 拖令：−z 那根梁内侧一条工字轨通到臂架头（每 3 m 一根吊架挂在梁侧），十二个滑车挂着一圈圈下垂的三根电缆，
 * 最后一个滑车由小车的拖杆拉着。
 */
const festoon = (b: PropBuilder, zc: number) => {
  const z = zc - CRANE.girder.z + CRANE.girder.w / 2 + 0.35,
    y = GIRDER_TOP - 0.3,
    x0 = HOUSE.x1,
    rail1 = CRANE.girder.tip - 1.5,
    x1 = CRANE.trolleyX - 3,
    n = 12;
  dark(b, pose(box(rail1 - x0, 0.2, 0.15, 6), { p: [(x0 + rail1) / 2, y, z] }));
  for (let x = x0 + 0.5; x < rail1; x += 3)
    dark(b, beam([x, y + 0.1, z], [x, y + 0.1, z - 0.36], 0.06));
  dark(b, beam([x1, y - 0.1, z], [CRANE.trolleyX - 2.2, TROLLEY.axle, z], 0.08));
  for (let i = 0; i <= n; i += 1) {
    const x = x0 + ((x1 - x0) * i) / n;
    dark(b, pose(box(0.3, 0.22, 0.3, Infinity), { p: [x, y - 0.2, z] }));
    if (i === n) continue;
    const xn = x0 + ((x1 - x0) * (i + 1)) / n,
      // 离小车越近的圈拉得越开、垂得越浅
      sag = 0.95 - 0.35 * (i / n),
      dip = (k: number) => y - 0.32 - sag * 4 * (k / 4) * (1 - k / 4);
    for (const dz of [-0.07, 0, 0.07])
      for (let k = 0; k < 4; k += 1)
        rubber(
          b,
          rod(
            [x + ((xn - x) * k) / 4, dip(k), z + dz],
            [x + ((xn - x) * (k + 1)) / 4, dip(k + 1), z + dz],
            0.022,
            4,
          ),
        );
  }
};

/** 电缆卷筒：两片辐条轮缘夹着绕满电缆的卷筒，一头减速箱和电机，挂在门腿伸出来的悬臂上；电缆垂到地上的喇叭口。 */
const cableReel = (b: PropBuilder, zc: number) => {
  const { x, y, r, guideR } = REEL,
    z = zc + CRANE.legZ + REEL.dz,
    drum = 1.05;
  for (const dx of [-0.42, 0.42]) {
    yellow(b, pose(cyl(r, r, 0.04, 32, true, 1), { p: [x + dx, y, z], ...ALONG_X }));
    for (let k = 0; k < 8; k += 1) {
      const c = Math.cos((k * Math.PI) / 4),
        s = Math.sin((k * Math.PI) / 4);
      yellow(b, rod([x + dx, y + s * 0.3, z + c * 0.3], [x + dx, y + s * r, z + c * r], 0.035, 5));
    }
  }
  rubber(b, pose(cyl(drum, drum, 0.8, 28, false, 1), { p: [x, y, z], ...ALONG_X }));
  dark(b, pose(cyl(0.3, 0.3, 1.0, 14, false, 1), { p: [x, y, z], ...ALONG_X }));
  yellow(b, pose(bevelBox(0.4, 0.6, 0.6, 0.03), { p: [x - 0.7, y, z] }));
  dark(b, pose(cyl(0.2, 0.2, 0.45, 12, false, 1), { p: [x - 0.7, y - 0.15, z + 0.5], ...ALONG_Z }));
  blue(b, beam([CRANE.land - 0.45, y, zc + CRANE.legZ + 0.55], [x + 0.5, y, z], 0.3));
  rubber(b, rod([x, y - drum, z], [x, 0.7, z], 0.05, 6));
  galv(b, pose(cyl(guideR, 0.12, 0.45, 16, true, 1), { p: [x, 0.5, z] }));
  galv(b, pose(bevelBox(0.8, 0.06, 0.8, 0.02), { p: [x, 0.03, z] }));
};

/** 泛光灯：主梁下每 8 m 一盏（避开门架横梁），门架横梁底下各两盏，灯面朝下发光。 */
const floodlights = (b: PropBuilder, zc: number) => {
  const lamp = (p: V3) => {
    dark(b, pose(box(0.6, 0.3, 0.45, Infinity), { p }));
    b.glow(pose(box(0.5, 0.02, 0.35, Infinity), { p: [p[0], p[1] - 0.16, p[2]] }), 0xfff1d6, 5);
  };
  for (let x = CRANE.girder.back + 2; x < CRANE.girder.tip - 2; x += 8) {
    for (const s of [-1, 1]) lamp([x, girderBottom(x) - 0.15, zc + s * CRANE.girder.z]);
  }
  for (const x of [CRANE.land, CRANE.sea])
    for (const s of [-1, 1]) lamp([x, CRANE.leg.topY - 0.15, zc + s * 3.5]);
};

/** 不动的附属部分（机房到泛光灯）。 */
export const craneDetails = (b: PropBuilder, zc: number) => {
  machineryHouse(b, zc);
  houseDoor(b, zc);
  trolley(b, zc);
  cabShell(b, zc);
  cabDoor(b, zc);
  cabInterior(b, zc);
  stairTower(b, zc);
  cagedLadder(b, zc);
  apexLadder(b, zc);
  electricalBoxes(b, zc);
  festoon(b, zc);
  cableReel(b, zc);
  floodlights(b, zc);
};

/**
 * 航空障碍灯（ICAO 的中光强红色闪光灯）：同一台吊机上的同步闪，每分钟 40 次；装在塔顶两头、臂架头两根梁上、
 * 机房顶后角、后伸端封板上。司机室顶棚下一盏常亮的暖灯。
 */
export const craneLamps = (lamps: Lamps, zc: number) => {
  const red = [9, 0.25, 0.1],
    dot = (p: V3, r = 0.16) => pose(cyl(r, r, r * 1.6, 8, false, 1), { p }),
    flash = (p: V3) => lamps.add(dot(p), red, 1.5, 0, 0.3),
    { x, y, z } = CRANE.apex;
  for (const s of [-1, 1]) {
    flash([x, y + 0.71, zc + s * (z + 0.3)]);
    flash([CRANE.girder.tip - 0.3, GIRDER_TOP + 0.28, zc + s * CRANE.girder.z]);
  }
  flash([HOUSE.x0 + 0.4, GIRDER_TOP + HOUSE.h + 0.21, zc + HOUSE.z - 0.4]);
  flash([CRANE.girder.back - 0.13, GIRDER_TOP - 0.6, zc - CRANE.girder.z]);
  lamps.add(dot([CAB.x, cabBox().top - 0.06 - 0.065, zc], 0.08), [4, 3, 1.8]);
};
