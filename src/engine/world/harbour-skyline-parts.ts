/**
 * 港口远景的零件（world/harbour-skyline.ts 摆放）：邻近泊位的岸桥、堆场的箱区和轮胎吊、高杆灯，
 * 停在泊位上和锚地里的几种船，防波堤和堤头灯塔，对岸的油罐、炼油塔、火炬、烟囱，城里的楼，海上的风机。
 * 都在一两百米以外，只做轮廓和灯：几十米外看得出的结构（腿、梁、拉杆、船楼、箱子的颜色）有，细小的零件没有。
 * ground 参数是零件立着的地面高。
 */
import {
  bevelBox,
  box,
  cyl,
  pose,
  rod,
  slab,
  type PropBuilder,
  type RGB,
  type V3,
} from '../props/kit';
import type { BufferGeometry } from '../three/binds';
import type { Lamps } from './lamps';

/** 远景不做贴地暗、少做旧：太远看不出来。 */
const FAR = { ground: 0, streaks: 0.15 };
const WHITE: RGB = [0.9, 0.9, 0.88];
const YELLOW: RGB = [1, 0.9, 0.7];
/** 白漆（风机）、混凝土（防波堤、灯塔底座）的颜色。 */
const PAINT_WHITE: RGB = [0.92, 0.92, 0.92];
const CONCRETE: RGB = [0.7, 0.68, 0.64];
/** 航空障碍灯（红闪）、照明（暖白常亮）、锚灯（白常亮）。 */
const RED_FLASH = [8, 0.3, 0.15];
const WARM = [5, 4.2, 3];
const ANCHOR_LIGHT = [5, 5, 4.6];

const add = (b: PropBuilder, mat: string, geo: BufferGeometry, color: RGB) =>
  b.add(mat, geo, color, FAR);
/**
 * 一个灯（小方块，在灯批次里按时间亮灭）。远景的灯在几百米外：边长按 1–4 m 给（火炬的火最大），
 * 小于一个像素的灯会一闪一闪。
 */
const lamp = (
  lamps: Lamps,
  p: V3,
  color: number[],
  size: number,
  period = 0,
  phase = 0,
  lit = 0.5,
) => lamps.add(pose(box(size, size, size, Infinity), { p }), color, period, phase, lit);
/** 一圈障碍灯：在 y 高处、半径 r 的筒身外面四盏（四个方向都看得到）。 */
const lampRing = (lamps: Lamps, x: number, y: number, z: number, r: number) => {
  for (let k = 0; k < 4; k += 1) {
    const a = (k * Math.PI) / 2;
    lamp(
      lamps,
      [x + Math.cos(a) * (r + 0.6), y, z + Math.sin(a) * (r + 0.6)],
      RED_FLASH,
      1.4,
      1.5,
      0.1,
      0.3,
    );
  }
};

/** 邻近泊位的一台岸桥：在哪（z），轨道（陆侧、海侧的 x），漆，臂架是不是仰着（停着）。 */
export interface TerminalCrane {
  z: number;
  rails: readonly [number, number];
  paint: { mat: string; color: RGB };
  boomUp: boolean;
}
const CRANE_TOP = 33;

/** 岸桥的门架：四条腿（从地面起）、门架横梁、下横梁、主梁、机房、A 形架。返回 A 形架顶。 */
const craneFrame = (b: PropBuilder, c: TerminalCrane, ground: number): V3 => {
  const [land, sea] = c.rails,
    legZ = 9,
    hinge = sea + 1,
    apex: V3 = [sea - 1.5, 55, c.z],
    steel = (geo: BufferGeometry) => add(b, c.paint.mat, geo, c.paint.color),
    legH = 31 - ground;
  for (const x of [land, sea]) {
    for (const s of [-1, 1])
      steel(pose(box(1.2, legH, 1.2, Infinity), { p: [x, ground + legH / 2, c.z + s * legZ] }));
    steel(pose(box(1.2, 2, 2 * legZ + 1.2, Infinity), { p: [x, 32, c.z] }));
  }
  for (const s of [-1, 1]) {
    steel(rod([land, 15, c.z + s * legZ], [sea, 15, c.z + s * legZ], 0.4, 4));
    steel(
      pose(box(hinge - (land - 12), 2, 1, Infinity), {
        p: [(hinge + land - 12) / 2, CRANE_TOP + 1, c.z + s * 2.6],
      }),
    );
  }
  for (const fx of [land + 3.5, sea])
    for (const s of [-1, 1]) steel(rod([fx, CRANE_TOP + 2, c.z + s * 3], apex, 0.5, 4));
  add(
    b,
    'paint_white',
    pose(box(9, 4, 6, Infinity), { p: [land - 7.5, CRANE_TOP + 4, c.z] }),
    WHITE,
  );
  return apex;
};

/**
 * 岸桥（远处的）：门架、臂架（放平作业，或者仰起停着）、前后拉杆；塔顶和臂架头红闪的障碍灯；
 * 作业的那几台臂架下一排照明灯、梁上停着小车。
 */
export const terminalCrane = (b: PropBuilder, lamps: Lamps, c: TerminalCrane, ground: number) => {
  const apex = craneFrame(b, c, ground),
    [land, sea] = c.rails,
    hinge = sea + 1,
    z = c.z,
    tip: V3 = c.boomUp ? [hinge + 8, CRANE_TOP + 42, z] : [sea + 44, CRANE_TOP + 1, z];
  for (const s of [-1, 1]) {
    add(
      b,
      c.paint.mat,
      rod([hinge, CRANE_TOP + 1, z + s * 2.6], [tip[0], tip[1], z + s * 2.2], 0.7, 4),
      c.paint.color,
    );
    add(
      b,
      'steel_galv',
      rod([apex[0], apex[1], z + s * 2], [tip[0], tip[1], z + s * 2.2], 0.12, 4),
      WHITE,
    );
    add(
      b,
      'steel_galv',
      rod([apex[0], apex[1], z + s * 2], [land - 11.5, CRANE_TOP + 2, z + s * 3], 0.12, 4),
      WHITE,
    );
  }
  if (!c.boomUp) {
    add(
      b,
      'paint_yellow',
      pose(box(5, 2, 6, Infinity), { p: [sea + 12, CRANE_TOP + 3, z] }),
      YELLOW,
    );
    for (const dx of [6, 18, 30]) lamp(lamps, [sea + dx, CRANE_TOP - 0.2, z], WARM, 1.4);
  }
  lamp(lamps, [apex[0], apex[1] + 0.8, z], RED_FLASH, 1.2, 1.5, 0, 0.3);
  lamp(lamps, [tip[0], tip[1] + 1, z], RED_FLASH, 1.2, 1.5, 0, 0.3);
};

/** 箱子的颜色：各家船公司常见的那几种，都偏旧（瓦楞钢板的贴图本身很亮，颜色要压暗）。 */
const BOX_COLORS: RGB[] = [
  [0.22, 0.05, 0.035],
  [0.035, 0.09, 0.16],
  [0.04, 0.13, 0.14],
  [0.2, 0.2, 0.2],
  [0.4, 0.4, 0.38],
  [0.05, 0.11, 0.06],
  [0.3, 0.12, 0.03],
  [0.27, 0.22, 0.06],
];
const boxColor = (b: PropBuilder) => BOX_COLORS[Math.floor(b.rand() * BOX_COLORS.length)]!;

/** 船头收尖那一段占船长的比例。 */
const BOW = 0.18;
/** 船的平面轮廓（船中线沿局部 +x，船头在 +x）：方尾、平行中体，船头一段收尖。 */
const hullPlan = (len: number, beam: number) => {
  const h = beam / 2,
    bow = len * BOW;
  return [
    [-len / 2, -h * 0.92],
    [len / 2 - bow, -h],
    [len / 2 - bow * 0.4, -h * 0.7],
    [len / 2, 0],
    [len / 2 - bow * 0.4, h * 0.7],
    [len / 2 - bow, h],
    [-len / 2, h * 0.92],
  ] as const;
};

/** 一条船在世界里的摆放：p 是船中在水线的位置，heading 是船头朝向（绕 y，0 时船头朝 +z）。 */
export interface ShipPose {
  p: V3;
  heading: number;
}
/** 船的局部坐标（x 沿船长，y 朝上，z 横向）到世界的转角：局部 +x 转到船头朝向。 */
const turn = (at: ShipPose) => at.heading - Math.PI / 2;
/** 把船的局部几何摆到世界里。 */
const place = (geo: BufferGeometry, at: ShipPose) => pose(geo, { p: at.p, r: [0, turn(at), 0] });
/** 船上一个局部点在世界里的位置（和 place 同一个转法：绕 y 转 turn(at)）。 */
const toWorld = (at: ShipPose, lx: number, ly: number, lz: number): V3 => {
  const c = Math.cos(turn(at)),
    s = Math.sin(turn(at));
  return [at.p[0] + lx * c + lz * s, at.p[1] + ly, at.p[2] - lx * s + lz * c];
};

/** 船体：水线以上露出来的一段红色船底（压载）和船壳。 */
const hull = (
  b: PropBuilder,
  at: ShipPose,
  len: number,
  beam: number,
  freeboard: number,
  color: RGB,
) => {
  const plan = hullPlan(len, beam),
    up = (geo: BufferGeometry, y0: number, y1: number) =>
      place(pose(geo, { r: [Math.PI / 2, 0, 0], p: [0, (y0 + y1) / 2, 0] }), at);
  add(b, 'hull_plate', up(slab(plan, 2.5, 0.02), -1, 1.5), [0.38, 0.1, 0.1]);
  add(b, 'hull_plate', up(slab(plan, freeboard - 1.5, 0.02), 1.5, freeboard), color);
};

/**
 * 船楼：几层白色的楼，顶上驾驶台两侧伸出桥楼翼，后面一根烟囱；前脸和后脸亮着几扇窗
 * （靠泊的船后脸朝着码头那头，也看得到）。x 是船楼中心沿船长的位置。
 */
const house = (
  b: PropBuilder,
  lamps: Lamps,
  at: ShipPose,
  x: number,
  deck: number,
  beam: number,
  floors: number,
  funnel: RGB,
) => {
  const h = floors * 2.8,
    w = beam * 0.8;
  add(
    b,
    'paint_white',
    place(pose(box(10, h, w, Infinity), { p: [x, deck + h / 2, 0] }), at),
    WHITE,
  );
  add(
    b,
    'paint_white',
    place(pose(box(3, 0.4, beam, Infinity), { p: [x + 3.5, deck + h - 0.4, 0] }), at),
    WHITE,
  );
  add(
    b,
    'paint_grey',
    place(pose(box(3.5, 6, 3, Infinity), { p: [x - 3.5, deck + h + 3, 0] }), at),
    funnel,
  );
  for (let k = 0; k < floors; k += 1)
    for (const fx of [5.05, -5.05])
      for (const lz of [-w / 4, w / 4])
        if (b.rand() < 0.5) lamp(lamps, toWorld(at, x + fx, deck + 1.6 + k * 2.8, lz), WARM, 1);
};

/** 锚泊的船的两盏锚灯：船头一盏高的、船尾一盏低的（白色环照灯），各立在一根灯杆顶上。 */
const anchorLights = (b: PropBuilder, lamps: Lamps, at: ShipPose, len: number, deck: number) => {
  for (const [lx, h] of [
    [len / 2 - 4, 7],
    [-len / 2 + 2, 3],
  ] as const) {
    add(b, 'paint_white', place(rod([lx, deck, 0], [lx, deck + h - 0.8, 0], 0.15, 5), at), WHITE);
    lamp(lamps, toWorld(at, lx, deck + h, 0), ANCHOR_LIGHT, 1.6);
  }
};

/** 甲板上的箱子：每个舱位（12.2 m 一个箱位，舱位之间 0.6 m）一排，横向分几段颜色、层数有高有低。 */
const deckStacks = (
  b: PropBuilder,
  at: ShipPose,
  from: number,
  to: number,
  deck: number,
  beam: number,
  tiers: number,
) => {
  const n = 4,
    w = (beam - 2) / n;
  for (let x = from; x + 12.2 <= to; x += 12.8)
    for (let k = 0; k < n; k += 1) {
      const h = Math.max(1, tiers - Math.floor(b.rand() * 3)) * 2.6;
      add(
        b,
        'container_steel',
        place(
          pose(box(12.2, h, w - 0.1, Infinity), {
            p: [x + 6.1, deck + 0.4 + h / 2, -beam / 2 + 1 + (k + 0.5) * w],
          }),
          at,
        ),
        boxColor(b),
      );
    }
};

/** 船的尺寸，和是不是在锚地（锚地的船亮锚灯）。 */
export interface ShipSize {
  len: number;
  beam: number;
  anchored: boolean;
}

/** 集装箱船：长船身，满甲板的箱子（到船头收尖处为止），船楼在后部。 */
export const containerShip = (
  b: PropBuilder,
  lamps: Lamps,
  at: ShipPose,
  s: ShipSize,
  tiers: number,
) => {
  const deck = 9;
  hull(b, at, s.len, s.beam, deck, [0.12, 0.14, 0.18]);
  house(b, lamps, at, -s.len / 2 + 22, deck, s.beam, 6, [0.7, 0.12, 0.1]);
  deckStacks(b, at, -s.len / 2 + 30, s.len / 2 - s.len * BOW, deck, s.beam, tiers);
  if (s.anchored) anchorLights(b, lamps, at, s.len, deck);
};

/** 散货船：一排六个舱盖，舱盖之间三台甲板吊（立柱和斜吊臂），船楼在船尾。 */
export const bulkCarrier = (b: PropBuilder, lamps: Lamps, at: ShipPose, s: ShipSize) => {
  const deck = 7,
    span = s.len * 0.66,
    start = -s.len / 2 + 22;
  hull(b, at, s.len, s.beam, deck, [0.1, 0.2, 0.3]);
  house(b, lamps, at, -s.len / 2 + 12, deck, s.beam, 5, [0.15, 0.15, 0.15]);
  for (let k = 0; k < 6; k += 1) {
    const x = start + ((k + 0.5) * span) / 6;
    add(
      b,
      'paint_red',
      place(pose(box(span / 6 - 4, 1.4, s.beam * 0.6, Infinity), { p: [x, deck + 0.7, 0] }), at),
      [0.9, 0.9, 0.9],
    );
    if (k % 2 === 1) {
      const cx = x + span / 12;
      add(
        b,
        'paint_yellow',
        place(pose(cyl(0.8, 1, 10, 8, false, 1), { p: [cx, deck + 5, 0] }), at),
        YELLOW,
      );
      add(
        b,
        'paint_yellow',
        place(rod([cx, deck + 9, 0], [cx + 18, deck + 4, s.beam * 0.15], 0.35, 4), at),
        YELLOW,
      );
    }
  }
  if (s.anchored) anchorLights(b, lamps, at, s.len, deck);
};

/** 油轮：低平的甲板，中线一条管廊，船中一组集管和软管吊，船楼在船尾。 */
export const tanker = (b: PropBuilder, lamps: Lamps, at: ShipPose, s: ShipSize) => {
  const deck = 6,
    pipe: RGB = [0.55, 0.6, 0.58];
  hull(b, at, s.len, s.beam, deck, [0.1, 0.1, 0.11]);
  house(b, lamps, at, -s.len / 2 + 12, deck, s.beam, 6, [0.85, 0.75, 0.2]);
  add(
    b,
    'paint_grey',
    place(pose(box(s.len * 0.7, 1.2, 2, Infinity), { p: [s.len * 0.05, deck + 1, 0] }), at),
    pipe,
  );
  add(
    b,
    'paint_grey',
    place(pose(box(4, 2.4, s.beam * 0.7, Infinity), { p: [0, deck + 1.4, 0] }), at),
    pipe,
  );
  add(b, 'paint_white', place(rod([2, deck, 0], [2, deck + 12, 0], 0.4, 6), at), WHITE);
  if (s.anchored) anchorLights(b, lamps, at, s.len, deck);
};

/** 杂货船：三个舱口，前后两根桅杆带吊杆，船楼在船中偏后。 */
export const generalCargo = (b: PropBuilder, lamps: Lamps, at: ShipPose, s: ShipSize) => {
  const deck = 5.5;
  hull(b, at, s.len, s.beam, deck, [0.16, 0.24, 0.18]);
  house(b, lamps, at, -s.len / 2 + 22, deck, s.beam, 4, [0.1, 0.1, 0.1]);
  for (const k of [-0.05, 0.2, 0.38])
    add(
      b,
      'paint_grey',
      place(pose(box(10, 1.2, s.beam * 0.6, Infinity), { p: [s.len * k, deck + 0.6, 0] }), at),
      [0.4, 0.42, 0.4],
    );
  for (const k of [0.08, 0.3]) {
    const x = s.len * k;
    add(b, 'paint_white', place(rod([x, deck, 0], [x, deck + 14, 0], 0.3, 6), at), WHITE);
    add(b, 'paint_white', place(rod([x, deck + 1, 0], [x + 10, deck + 9, 0], 0.15, 4), at), WHITE);
  }
  if (s.anchored) anchorLights(b, lamps, at, s.len, deck);
};

/** 堆场的一个箱区：沿 z 的几列箱子，每列分几段（颜色、层数不同），坐在地面上；一台轮胎吊骑在箱区上。 */
export const yardBlock = (
  b: PropBuilder,
  x0: number,
  z0: number,
  rows: number,
  len: number,
  ground: number,
) => {
  for (let r = 0; r < rows; r += 1) {
    let z = z0;
    while (z < z0 + len - 6) {
      const seg = Math.min(z0 + len - z, 6.1 * (1 + Math.floor(b.rand() * 4))),
        h = (1 + Math.floor(b.rand() * 4)) * 2.6;
      if (b.rand() > 0.12)
        add(
          b,
          'container_steel',
          pose(box(2.44, h, seg - 0.2, Infinity), {
            p: [x0 + r * 2.6, ground + h / 2, z + seg / 2],
          }),
          boxColor(b),
        );
      z += seg;
    }
  }
  const gz = z0 + len * (0.2 + b.rand() * 0.6),
    w = rows * 2.6 + 4,
    yellow = (geo: BufferGeometry) => add(b, 'paint_yellow', geo, [1, 0.88, 0.55]);
  for (const dz of [-3.5, 3.5]) {
    for (const dx of [-2, w - 2])
      yellow(pose(box(0.8, 20, 0.8, Infinity), { p: [x0 + dx, ground + 10, gz + dz] }));
    yellow(pose(box(w + 0.8, 1.4, 0.9, Infinity), { p: [x0 + w / 2 - 2, ground + 20, gz + dz] }));
  }
};

/** 高杆灯：一根 35 m 的杆，顶上一圈灯盘。 */
export const lightMast = (b: PropBuilder, lamps: Lamps, x: number, z: number, ground: number) => {
  add(b, 'steel_galv', pose(cyl(0.35, 0.6, 35, 8, false, 1), { p: [x, ground + 17.5, z] }), WHITE);
  add(b, 'steel_galv', pose(cyl(2.2, 2.2, 0.4, 10, false, 1), { p: [x, ground + 35, z] }), WHITE);
  for (let k = 0; k < 4; k += 1) {
    const a = (k * Math.PI) / 2;
    lamp(lamps, [x + Math.cos(a) * 1.8, ground + 34.6, z + Math.sin(a) * 1.8], WARM, 1.2);
  }
};

/** 防波堤的横断面：底宽 28 m、顶宽 8 m，堤顶比海面高 4.5 m，坡度 3:4。 */
const MOLE = { foot: 14, crest: 4, top: 4.5, bottom: -3 };

/**
 * 防波堤的一段（沿 z，从 z0 到 z1）：抛石斜坡的堤身，堤顶靠海（+x）那边的挡浪墙（离堤头 head 12 m 停住，
 * 给灯塔留地方），两侧斜坡上一堆堆消浪块（贴着坡面、露出水面的那一段摆）。
 */
export const breakwater = (
  b: PropBuilder,
  x: number,
  z0: number,
  z1: number,
  sea: number,
  head: number,
) => {
  const { foot, crest, top, bottom } = MOLE,
    section = [
      [-foot, sea + bottom],
      [foot, sea + bottom],
      [crest, sea + top],
      [-crest, sea + top],
    ] as const,
    slope = (top - bottom) / (foot - crest),
    w0 = head === z0 ? z0 + 12 : z0,
    w1 = head === z1 ? z1 - 12 : z1;
  add(
    b,
    'concrete_dirty',
    pose(slab(section, z1 - z0, 0.05), { p: [x, 0, (z0 + z1) / 2] }),
    [0.62, 0.6, 0.56],
  );
  add(
    b,
    'concrete',
    pose(box(2.2, 2.2, w1 - w0, 10), { p: [x + 1.5, sea + top + 1.1, (w0 + w1) / 2] }),
    CONCRETE,
  );
  for (let z = z0 + 2; z < z1 - 2; z += 1.5 + b.rand() * 4)
    for (const s of [-1, 1]) {
      const size = 1.4 + b.rand() * 1.4,
        d = 8 + b.rand() * 3.5;
      add(
        b,
        'concrete',
        pose(bevelBox(size, size * 0.8, size, 0.15), {
          p: [x + s * d, sea + bottom + (foot - d) * slope + size * 0.3, z + b.rand() * 1.5],
          r: [b.rand() * 3, b.rand() * 3, b.rand() * 3],
        }),
        [0.6 + b.rand() * 0.1, 0.58 + b.rand() * 0.1, 0.55 + b.rand() * 0.08],
      );
    }
};

/** 堤头灯塔：坐在堤顶上的白色圆塔（上半截刷红或绿，入港左手红、右手绿），一圈走台，灯笼间，灯每 4 s 闪一下。 */
export const lighthouse = (
  b: PropBuilder,
  lamps: Lamps,
  x: number,
  z: number,
  sea: number,
  red: boolean,
) => {
  const base = sea + MOLE.top,
    h = 13,
    tower = (r0: number, r1: number, y0: number, y1: number) =>
      pose(cyl(r1, r0, y1 - y0, 16, false, 1), { p: [x, (y0 + y1) / 2, z] });
  add(b, 'concrete', tower(3.2, 3, base, base + 1.5), CONCRETE);
  add(b, 'paint_white', tower(1.7, 1.3, base + 1.5, base + 1.5 + h / 2), WHITE);
  add(
    b,
    red ? 'paint_red' : 'paint_green',
    tower(1.3, 1.1, base + 1.5 + h / 2, base + 1.5 + h),
    [1, 1, 1],
  );
  add(b, 'steel_dark', tower(1.9, 1.9, base + 1.4 + h, base + 1.6 + h), [1, 1, 1]);
  add(b, 'glass', tower(0.9, 0.9, base + 1.6 + h, base + 3.2 + h), [1, 1, 1]);
  add(b, 'steel_dark', tower(1.1, 0.1, base + 3.2 + h, base + 4.1 + h), [1, 1, 1]);
  // 灯在灯笼间的玻璃里面（方块的半对角线 0.85 < 玻璃半径 0.9）
  lamp(
    lamps,
    [x, base + 2.4 + h, z],
    red ? [9, 0.4, 0.2] : [0.3, 8, 1.5],
    1.2,
    4,
    red ? 0 : 0.5,
    0.25,
  );
};

/** 油罐：圆柱罐身，顶上一个按 1:8 坡度收的锥顶。 */
export const tank = (
  b: PropBuilder,
  x: number,
  z: number,
  r: number,
  h: number,
  ground: number,
) => {
  const roof = r / 8;
  add(
    b,
    'paint_white',
    pose(cyl(r, r, h, 20, false, 1), { p: [x, ground + h / 2, z] }),
    [0.78, 0.8, 0.8],
  );
  add(
    b,
    'paint_white',
    pose(cyl(0.8, r, roof, 20, false, 1), { p: [x, ground + h + roof / 2, z] }),
    [0.7, 0.72, 0.72],
  );
};

/** 炼油装置：几根高低不一的塔，一条管廊。 */
export const refinery = (b: PropBuilder, x: number, z: number, ground: number) => {
  for (const [dx, dz, r, h] of [
    [0, 0, 2.2, 42],
    [8, 4, 1.6, 34],
    [-7, 6, 2.8, 26],
    [14, -6, 1.2, 48],
  ] as const)
    add(
      b,
      'steel_galv',
      pose(cyl(r, r, h, 12, false, 1), { p: [x + dx, ground + h / 2, z + dz] }),
      [0.75, 0.75, 0.72],
    );
  add(
    b,
    'steel_dark',
    pose(box(50, 6, 3, Infinity), { p: [x + 4, ground + 3, z - 12] }),
    [1, 1, 1],
  );
};

/** 火炬塔：细高的塔，顶上一团火（灯批次里快速明灭，看着像在跳）；塔身半高处一圈红灯。 */
export const flareStack = (b: PropBuilder, lamps: Lamps, x: number, z: number, ground: number) => {
  const h = 85;
  add(
    b,
    'steel_dark',
    pose(cyl(0.8, 1.4, h, 10, false, 1), { p: [x, ground + h / 2, z] }),
    [1, 1, 1],
  );
  lamp(lamps, [x, ground + h + 2, z], [14, 6, 1.5], 4, 0.31, 0, 0.8);
  lamp(lamps, [x, ground + h + 5, z], [10, 3.5, 0.8], 2.6, 0.47, 0.3, 0.7);
  lampRing(lamps, x, ground + h / 2, z, 1.1);
};

/**
 * 高烟囱：按高度分成每段约 15 m 的红白相间的漆带（单数段，上下两头是红的），往上收细。
 * 障碍灯：顶上一盏；往下按高度均分成每层不超过 45 m 的几层，每层筒身外面一圈四盏。
 */
export const chimney = (
  b: PropBuilder,
  lamps: Lamps,
  x: number,
  z: number,
  ground: number,
  h: number,
) => {
  const n = Math.max(5, Math.round(h / 15) | 1),
    radius = (y: number) => 4 - (2 * y) / h;
  for (let k = 0; k < n; k += 1) {
    const red = k % 2 === 0;
    add(
      b,
      red ? 'paint_red' : 'paint_white',
      pose(cyl(radius((h * (k + 1)) / n), radius((h * k) / n), h / n, 14, false, 1), {
        p: [x, ground + (h * (k + 0.5)) / n, z],
      }),
      red ? [1, 1, 1] : WHITE,
    );
  }
  lamp(lamps, [x, ground + h + 0.7, z], RED_FLASH, 2.2, 1.5, 0.1, 0.3);
  const levels = Math.ceil(h / 45);
  for (let k = 1; k < levels; k += 1)
    lampRing(lamps, x, ground + (h * k) / levels, z, radius((h * k) / levels));
};

/** 城里的一栋楼：深色的楼体，朝北（+z）、朝东（+x）两面零星亮着的窗（按楼层、开间随机亮）。 */
export const building = (
  b: PropBuilder,
  lamps: Lamps,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  ground: number,
) => {
  add(
    b,
    'concrete',
    pose(box(w, h, d, Infinity), { p: [x, ground + h / 2, z] }),
    [0.32, 0.33, 0.36],
  );
  for (let y = ground + 4; y < ground + h - 2; y += 3.4) {
    for (let k = 0; k < Math.floor(w / 4); k += 1)
      if (b.rand() < 0.22) lamp(lamps, [x - w / 2 + 2 + k * 4, y, z + d / 2 + 0.1], WARM, 1.6);
    for (let k = 0; k < Math.floor(d / 4); k += 1)
      if (b.rand() < 0.22) lamp(lamps, [x + w / 2 + 0.1, y, z - d / 2 + 2 + k * 4], WARM, 1.6);
  }
};

/** 风机的塔筒和机舱（不转的部分）；机舱顶红色障碍灯（同一片风场同步闪）。返回轮毂的位置。 */
export const turbineTower = (
  b: PropBuilder,
  lamps: Lamps,
  x: number,
  z: number,
  sea: number,
): V3 => {
  const h = 92;
  add(
    b,
    'concrete',
    pose(cyl(3.6, 3.6, 4, 14, false, 1), { p: [x, sea + 1, z] }),
    [0.8, 0.75, 0.2],
  );
  add(
    b,
    'paint_white',
    pose(cyl(2.2, 3.2, h, 14, false, 2), { p: [x, sea + 3 + h / 2, z] }),
    PAINT_WHITE,
  );
  add(
    b,
    'paint_white',
    pose(bevelBox(12, 4, 4, 0.4), { p: [x + 2, sea + 3 + h + 2, z] }),
    PAINT_WHITE,
  );
  lamp(lamps, [x + 4, sea + 3 + h + 4.6, z], RED_FLASH, 2.4, 2, 0, 0.5);
  return [x - 4.2, sea + 3 + h + 2, z];
};

/** 风机的转子（轮毂罩尖头朝西对着码头、三片叶片；原点在轮毂中心，转轴沿 x）。叶片长 60 m。 */
export const turbineRotor = (b: PropBuilder) => {
  add(
    b,
    'paint_white',
    pose(cyl(0.4, 1.8, 3.6, 12, false, 1), { r: [0, 0, Math.PI / 2] }),
    PAINT_WHITE,
  );
  const blade = [
    [-1.6, 1.5],
    [1.6, 1.5],
    [1.1, 20],
    [0.5, 58],
    [-0.2, 60],
    [-1.1, 22],
  ] as const;
  for (let k = 0; k < 3; k += 1)
    add(
      b,
      'paint_white',
      pose(pose(slab(blade, 0.5, 0.05), { r: [0, Math.PI / 2, 0] }), {
        r: [(k * 2 * Math.PI) / 3, 0, 0],
      }),
      PAINT_WHITE,
    );
};
