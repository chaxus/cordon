/**
 * 港口关卡的远景（LevelDef.base 'berth4' / 'quay'）。
 *
 * 按一个真实的集装箱港口排：码头沿 x 30 南北走向，海在东边。
 * - 陆地：码头后面一大片场地（关卡地面以外的地方），临海一面就是岸壁；
 * - 邻近泊位：北边 z 250 以外一个集装箱码头（四台岸桥、靠着一条集装箱船、后面的堆场和轮胎吊、高杆灯），
 *   南边 z −250 以外一个小一些的泊位（三台岸桥仰着臂架停着，堆场）；西南边码头后面是城区，楼上亮着窗；
 * - 防波堤：离岸约 350 m，和码头平行，正对场地留一个 200 m 的口门，两个堤头各一座灯塔（进港左手红、右手绿，4 s 一闪）；
 * - 锚地：防波堤外四条不同的船（大集装箱船、散货船、油轮、杂货船），船头船尾各一盏锚灯；
 * - 对岸：东南方向隔着水的工业区（油罐、炼油塔、火炬、两根高烟囱）；
 * - 风场：锚地外一排三台风机，叶片在转，机舱顶红灯同步闪。
 * 所有东西都在场地的远裁剪面（render/index.ts 的 MAIN_FAR，900 m）以内，harbour-skyline.test.ts 核对。
 * 远景不投影、不受影（一个材质并成的网格横跨一千多米，投影会落进每一级阴影）。
 */
import type { GameContext } from '../context';
import { PropBuilder, box, pose } from '../props/kit';
import { Group, type Mesh, type Object3D } from '../three/binds';
import {
  breakwater,
  building,
  bulkCarrier,
  chimney,
  containerShip,
  flareStack,
  generalCargo,
  lighthouse,
  lightMast,
  refinery,
  tank,
  tanker,
  terminalCrane,
  turbineRotor,
  turbineTower,
  yardBlock,
  type ShipPose,
  type TerminalCrane,
} from './harbour-skyline-parts';
import type { Lamps } from './lamps';
import { QUAY } from './quay';

const SEA = QUAY.sea;
/** 陆地顶面的高：比关卡地面（y 0）低 10 cm，关卡地面盖着的地方看不见它。 */
const LAND_Y = -0.1;
/** 远景的摆放（世界 x、z）：测试按这些核对离场地多远。 */
export const SKYLINE = {
  /** 码头后面的陆地：西边到 x −320，南北各 560 m。 */
  land: { x0: -320, z0: -560, z1: 560 },
  breakwater: { x: 360, gap: [-5, 195] as const, z0: -560, z1: 600 },
  anchorage: {
    big: { p: [520, SEA, 380], heading: 0.35, len: 280, beam: 40 },
    bulk: { p: [600, SEA, -230], heading: 0.3, len: 200, beam: 32 },
    oil: { p: [470, SEA, -420], heading: 0.32, len: 180, beam: 32 },
    small: { p: [560, SEA, 140], heading: 0.28, len: 110, beam: 18 },
  },
  /** 对岸那块地（x0..x1，z0..z1）和地面高；上面的油罐（x、z、半径、高）、炼油装置、火炬、烟囱（x、z、高）。 */
  farShore: {
    x0: 70,
    x1: 300,
    z0: -640,
    z1: -560,
    ground: 1.5,
    tanks: [
      [95, -580, 9, 12],
      [118, -582, 11, 16],
      [104, -606, 8, 10],
      [178, -588, 18, 20],
      [222, -596, 22, 18],
      [196, -624, 12, 9],
    ],
    refinery: [255, -612],
    flare: [285, -585],
    chimneys: [
      [150, -625, 100],
      [245, -630, 85],
    ],
  },
  /** 风机：一排三台，间距 300 m（2.5 倍叶轮直径）。 */
  turbines: { x: 640, zs: [-230, 70, 370] },
  /** 城区：码头后面西南边的一片楼（x0..x1，z0..z1）。 */
  city: { x0: -300, x1: -180, z0: -540, z1: -340 },
} as const;

/** 码头后面的陆地：一块大平台，临海的一面是岸壁（到码头的岸线为止）。 */
const land = (b: PropBuilder) => {
  const { x0, z0, z1 } = SKYLINE.land,
    x1 = QUAY.x - 0.02,
    bottom = SEA - 1;
  b.add(
    'concrete_dirty',
    pose(box(x1 - x0, LAND_Y - bottom, z1 - z0, 40), {
      p: [(x0 + x1) / 2, (LAND_Y + bottom) / 2, (z0 + z1) / 2],
    }),
    [0.5, 0.5, 0.5],
    { ground: 0 },
  );
};

const crane = (z: number, paint: TerminalCrane['paint'], boomUp: boolean): TerminalCrane => ({
  z,
  rails: QUAY.rails,
  paint,
  boomUp,
});

/** 北边的集装箱码头：四台橙色岸桥（两台放下臂架在作业），一条靠泊的集装箱船，堆场、轮胎吊、高杆灯。 */
const northTerminal = (b: PropBuilder, lamps: Lamps) => {
  const orange = { mat: 'paint_red', color: [1.1, 0.75, 0.55] as const };
  for (const [z, up] of [
    [300, false],
    [352, false],
    [412, true],
    [470, true],
  ] as const)
    terminalCrane(b, lamps, crane(z, orange, up), LAND_Y);
  containerShip(
    b,
    lamps,
    { p: [47, SEA, 370], heading: 0 },
    { len: 220, beam: 32, anchored: false },
    5,
  );
  for (const x0 of [-95, -62, -29]) {
    yardBlock(b, x0, 290, 10, 90, LAND_Y);
    yardBlock(b, x0, 400, 10, 100, LAND_Y);
  }
  for (const [x, z] of [
    [-30, 270],
    [-30, 390],
    [-30, 515],
    [-100, 390],
  ] as const)
    lightMast(b, lamps, x, z, LAND_Y);
};

/** 南边的泊位：三台灰蓝色岸桥仰着臂架停着，堆场，高杆灯（一根在两个箱区中间的通道上，一根在箱区北头外面）。 */
const southTerminal = (b: PropBuilder, lamps: Lamps) => {
  const grey = { mat: 'paint_blue', color: [0.75, 0.8, 0.9] as const };
  for (const z of [-300, -362, -430]) terminalCrane(b, lamps, crane(z, grey, true), LAND_Y);
  for (const x0 of [-95, -62, -29]) {
    yardBlock(b, x0, -520, 10, 100, LAND_Y);
    yardBlock(b, x0, -405, 10, 110, LAND_Y);
  }
  for (const z of [-280, -412]) lightMast(b, lamps, -30, z, LAND_Y);
};

/** 防波堤（口门两边两段）和两个堤头灯塔（立在堤顶上，离堤头 4 m）。北堤头在入港船的左手边，红灯。 */
const harbourMouth = (b: PropBuilder, lamps: Lamps) => {
  const { x, gap, z0, z1 } = SKYLINE.breakwater;
  breakwater(b, x, z0, gap[0], SEA, gap[0]);
  breakwater(b, x, gap[1], z1, SEA, gap[1]);
  lighthouse(b, lamps, x, gap[1] + 4, SEA, true);
  lighthouse(b, lamps, x, gap[0] - 4, SEA, false);
};

/** 锚地：防波堤外四条船，船头都迎着同一个方向的风流，各自亮着锚灯。 */
const anchorage = (b: PropBuilder, lamps: Lamps) => {
  const { big, bulk, oil, small } = SKYLINE.anchorage,
    at = (s: { p: readonly number[]; heading: number }): ShipPose => ({
      p: [s.p[0]!, s.p[1]!, s.p[2]!],
      heading: s.heading,
    }),
    size = (s: { len: number; beam: number }) => ({ len: s.len, beam: s.beam, anchored: true });
  containerShip(b, lamps, at(big), size(big), 6);
  bulkCarrier(b, lamps, at(bulk), size(bulk));
  tanker(b, lamps, at(oil), size(oil));
  generalCargo(b, lamps, at(small), size(small));
};

/** 对岸：一块地，上面的工业区（两组油罐、炼油装置、火炬、两根烟囱）。 */
const farShore = (b: PropBuilder, lamps: Lamps) => {
  const { x0, x1, z0, z1, ground } = SKYLINE.farShore;
  b.add(
    'concrete_dirty',
    pose(box(x1 - x0, ground - SEA + 1, z1 - z0, 20), {
      p: [(x0 + x1) / 2, (ground + SEA - 1) / 2, (z0 + z1) / 2],
    }),
    [0.45, 0.45, 0.45],
    { ground: 0 },
  );
  // 两组油罐：西边三个小罐一组，东边三个大罐一组
  for (const [x, z, r, h] of SKYLINE.farShore.tanks) tank(b, x, z, r, h, ground);
  refinery(b, SKYLINE.farShore.refinery[0], SKYLINE.farShore.refinery[1], ground);
  flareStack(b, lamps, SKYLINE.farShore.flare[0], SKYLINE.farShore.flare[1], ground);
  for (const [x, z, h] of SKYLINE.farShore.chimneys) chimney(b, lamps, x, z, ground, h);
};

/** 城区：码头后面西南边，一格一格的楼（不会互相插进去），楼上亮着零星的窗。 */
const city = (b: PropBuilder, lamps: Lamps) => {
  const { x0, x1, z0, z1 } = SKYLINE.city;
  for (let x = x0 + 12; x < x1; x += 30)
    for (let z = z0 + 12; z < z1; z += 32) {
      const w = 14 + b.rand() * 10,
        d = 12 + b.rand() * 10,
        h = 14 + b.rand() * 46;
      building(b, lamps, x, z, w, d, h, LAND_Y);
    }
};

/** 风场：塔筒和机舱并进远景的批次，转子每台一组（几台共用一份几何），返回转子。 */
const windFarm = (ctx: GameContext, b: PropBuilder, lamps: Lamps, root: Group) => {
  const rb = new PropBuilder(ctx, 6_311);
  turbineRotor(rb);
  const proto = rb.build([8, 120, 120], []);
  return SKYLINE.turbines.zs.map((z, i) => {
    const rotor = i === 0 ? proto : proto.clone();
    rotor.position.set(...turbineTower(b, lamps, SKYLINE.turbines.x, z, SEA));
    rotor.name = 'skyline-rotor';
    root.add(rotor);
    return rotor;
  });
};

/** 远景的网格都不投影、不受影；静态远景固定矩阵。 */
const noShadows = (root: Object3D, freezeMatrix = false) =>
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (freezeMatrix) {
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
    }
  });

/** 建港口远景：按方位分块合并，让看不到的方向能被视锥剔除。update 每帧传远景的时间（秒），转风机。 */
export const buildHarbourSkyline = (ctx: GameContext, lamps: Lamps) => {
  const root = new Group();
  root.name = 'skyline';
  // 按方位拆成 5 个区域合批，避免整圈 1100m×1300m 单一包围球永远无法视锥剔除
  const bLand = new PropBuilder(ctx, 6_301);
  const bNorth = new PropBuilder(ctx, 6_303);
  const bSouth = new PropBuilder(ctx, 6_305);
  const bEast = new PropBuilder(ctx, 6_307);
  const bFarShore = new PropBuilder(ctx, 6_309);
  land(bLand);
  northTerminal(bNorth, lamps);
  southTerminal(bSouth, lamps);
  city(bSouth, lamps);
  harbourMouth(bEast, lamps);
  anchorage(bEast, lamps);
  farShore(bFarShore, lamps);
  const rotors = windFarm(ctx, bEast, lamps, root);
  for (const r of rotors) noShadows(r, false);
  for (const region of [
    bLand.build([360, 20, 1120], []),
    bNorth.build([260, 120, 320], []),
    bSouth.build([320, 120, 320], []),
    bEast.build([360, 160, 1160], []),
    bFarShore.build([260, 120, 120], []),
  ]) {
    noShadows(region, true);
    root.add(region);
  }
  // 风机约 12 转/分，几台错开一点
  const update = (time: number) =>
    rotors.forEach((r, i) => {
      r.rotation.x = time * 1.25 + i * 0.9;
    });
  return { root, update };
};
