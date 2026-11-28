/**
 * 货轮靠泊和组装：右舷靠码头，船头船尾各四根缆（头缆、横缆、倒缆、尾缆，缆上套锥形防鼠板）拉到码头的系缆桩
 * （码头的系缆桩只铺到 z −30，再往后那几根这里自己摆），船中和码头之间漂着四个充气护舷，右舷一副舷梯放到码头上。
 * buildCargoShip 把船体、甲板、上层建筑、标记合进一个建模批次，返回船、每帧的更新（两台雷达转）、碰撞盒；
 * 船上的灯（桅顶的甲板照明）点在远景共用的灯批次里。
 */
import type { GameContext } from '../context';
import { PropBuilder, box, lathe, pose, rod, type V3 } from '../props/kit';
import { matsOf } from '../props/runtime';
import { Euler, Group, Object3D, Quaternion, Vector3, type BufferGeometry } from '../three/binds';
import { FOREMAST, GANGWAY_U, buildDeck, hatchTop, stackCeiling } from './cargo-ship-deck';
import { buildHull, shellPoint } from './cargo-ship-hull';
import { ROOF_Y, buildHouse, houseColliders } from './cargo-ship-house';
import {
  BAYS,
  DECK,
  DECK_LAMP,
  FAIRLEADS,
  HATCH,
  HOUSE,
  KEEL,
  SHIP,
  WATERLINE,
  dark,
  deckAt,
  galv,
  shellTop,
  sternU,
  zOf,
} from './cargo-ship-kit';
import { buildMarks } from './cargo-ship-marks';
import type { Lamps } from './lamps';
import { createMooring, quayEnds, spanPoint, type MooringLine } from './mooring';
import { QUAY } from './quay';

/** 缆绳半径（直径 64 mm 的合成纤维缆）。 */
const ROPE_R = 0.032;
/** 码头铺到 z −30（world/quay.ts）；再往后船尾那几根缆用的系缆桩。 */
const EXTRA_BOLLARDS = [-100, -116, -136, -142];
const [, , , , bow2, bow1] = QUAY.bollardZ;
const [aftSpring, aftBreast, stern1, stern2] = EXTRA_BOLLARDS;

/** 八根缆：从哪个导缆孔（FAIRLEADS 的序号）出去，拉到哪根系缆桩（z）。船头两根头缆往前，横缆、倒缆往后；船尾两根往前（倒缆、横缆），两根尾缆往后。 */
const LINES: ReadonlyArray<{ lead: number; bollard: number }> = [
  { lead: 0, bollard: bow1! },
  { lead: 0, bollard: bow2! },
  { lead: 1, bollard: QUAY.bollardZ[1] },
  { lead: 1, bollard: QUAY.bollardZ[0] },
  { lead: 2, bollard: aftSpring! },
  { lead: 2, bollard: aftBreast! },
  { lead: 3, bollard: stern1! },
  { lead: 3, bollard: stern2! },
];
/** 雷达转速（弧度/秒）：X 波段约 24 转/分，S 波段慢一些（和 buildHouse 返回的顺序一样）。 */
const RADAR_SPIN = [2.5, 1.4];

/** 缆绳的中心线：导缆孔 → 导缆孔外 0.4 m → 下垂到码头边 → 系缆桩。 */
const mooringLines = (): MooringLine[] =>
  LINES.map(({ lead, bollard }) => {
    const { u, dy } = FAIRLEADS[lead]!,
      p = shellPoint(u, deckAt(u) + dy, -1),
      out: V3 = [p[0] - 0.4, p[1] - 0.05, p[2]];
    return { boat: [p, out], ...quayEnds(new Vector3(...out), bollard) };
  });

/** 每根缆离码头三分之一处一块锥形防鼠板（锥口朝岸），套在缆上、跟着缆的垂线和走向。 */
const ratGuards = (b: PropBuilder, lines: readonly MooringLine[]) => {
  const cone = [
    [0.04, -0.12],
    [0.5, 0.12],
  ] as const;
  for (const line of lines) {
    const { p, dir } = spanPoint(line, 0.62),
      e = new Euler().setFromQuaternion(
        new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir),
        'XYZ',
      );
    galv(b, pose(lathe(cone, 16), { p: [p.x, p.y, p.z], r: [e.x, e.y, e.z] }));
  }
};

/** 漂浮的充气护舷：船中和码头之间四个，两头半球的黑色胶囊，一根缆拴到岸上。 */
const fenders = (b: PropBuilder) => {
  const r = 0.45,
    len = 2.6,
    x = QUAY.x + 0.5;
  for (const u of [34, 50, 66, 82]) {
    const z = zOf(u);
    b.add(
      'rubber',
      pose(lathe(capsule(r, len), 16), { p: [x, WATERLINE + 0.15, z], r: [Math.PI / 2, 0, 0] }),
      [0.5, 0.5, 0.52],
      { ground: 0, streaks: 0.4 },
    );
    dark(
      b,
      rod(
        [x, WATERLINE + 0.25, z + len / 2],
        [QUAY.x - 0.4, QUAY.top + 0.05, z + len / 2 + 0.8],
        0.025,
        4,
      ),
    );
  }
};
/** 胶囊的回转轮廓：中段圆柱，两头半球。 */
const capsule = (r: number, len: number) => [
  ...Array.from({ length: 5 }, (_, i) => {
    const a = (i / 4) * (Math.PI / 2);
    return [Math.max(0.01, r * Math.sin(a)), -len / 2 - r * Math.cos(a)] as const;
  }),
  ...Array.from({ length: 5 }, (_, i) => {
    const a = (i / 4) * (Math.PI / 2);
    return [Math.max(0.01, r * Math.cos(a)), len / 2 + r * Math.sin(a)] as const;
  }),
];

/** 舷梯顶上的转台、梯脚（码头上）的位置。 */
const gangwayEnds = () => {
  const u0 = (GANGWAY_U[0] + GANGWAY_U[1]) / 2,
    y0 = deckAt(u0),
    hull = shellPoint(u0, y0, -1);
  return {
    u0,
    hull,
    top: [hull[0] - 0.55, y0, zOf(u0)] as V3,
    foot: [QUAY.x - 0.6, QUAY.top + 0.32, zOf(u0 - 9.5)] as V3,
  };
};

/** 舷梯：右舷生活楼前，顶上一块转台平台，梯身顺着船壳往后斜下到码头；两侧梯梁、扶手、每 1.2 m 一根立柱，踏板，梯脚滚轮，吊梯的钢丝。 */
const gangway = (b: PropBuilder) => {
  const { u0, hull, top, foot } = gangwayEnds(),
    at = (t: number): V3 => [
      top[0] + (foot[0] - top[0]) * t,
      top[1] + (foot[1] - top[1]) * t,
      top[2] + (foot[2] - top[2]) * t,
    ],
    len = Math.hypot(foot[0] - top[0], foot[1] - top[1], foot[2] - top[2]),
    posts = Math.round(len / 1.2);
  galv(b, pose(box(1.1, 0.08, 1.6, Infinity), { p: [top[0], top[1] - 0.04, top[2]] }));
  for (const s of [-1, 1]) {
    const side = (p: V3): V3 => [p[0] + s * 0.4, p[1], p[2]];
    galv(b, rod(side(top), side(foot), 0.05, 5));
    galv(
      b,
      rod([side(top)[0], top[1] + 1, top[2]], [side(foot)[0], foot[1] + 1, foot[2]], 0.025, 5),
    );
    for (let k = 0; k <= posts; k += 1) {
      const p = side(at(k / posts));
      galv(b, rod(p, [p[0], p[1] + 1, p[2]], 0.02, 4));
    }
  }
  for (let d = 0.28; d < len; d += 0.28)
    galv(b, pose(box(0.8, 0.03, 0.22, Infinity), { p: at(d / len) }));
  dark(b, pose(box(0.9, 0.28, 0.28, Infinity), { p: [foot[0], QUAY.top + 0.14, foot[2]] }));
  dark(b, rod([hull[0] - 0.3, deckAt(u0) + 3.2, zOf(u0 - 3)], at(0.5), 0.012, 3));
  galv(
    b,
    rod(
      [hull[0] + 0.1, deckAt(u0), zOf(u0 - 3)],
      [hull[0] - 0.3, deckAt(u0) + 3.3, zOf(u0 - 3)],
      0.06,
      5,
    ),
  );
};

type Box = { min: number[]; max: number[] };
const box3 = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box => ({
  min: [x0, y0, z0],
  max: [x1, y1, z1],
});

/**
 * 碰撞盒（世界坐标，都是钢）：船中、船头、艏楼、船尾四段船壳和封板下面往前收的船底，生活楼和驾驶室，
 * 每个舱位上的箱堆（到这个舱位最多能堆的高度）。码头尽头以外的系缆桩、舷梯在玩家到不了的地方，不建碰撞。
 */
const colliders = () => {
  const x = SHIP.x,
    w = SHIP.half,
    fc = SHIP.forecastle.from;
  return [
    box3(x - w, KEEL, zOf(SHIP.runKeel), x + w, deckAt(84), zOf(96)),
    box3(x - w + 1.5, KEEL, zOf(96), x + w - 1.5, deckAt(fc - 0.1), zOf(fc)),
    box3(x - 6.5, KEEL, zOf(fc), x + 6.5, DECK, zOf(112)),
    box3(x - 8, DECK, zOf(fc), x + 8, shellTop(110), zOf(112)),
    box3(x - 4.5, KEEL + 1, zOf(112), x + 4.5, shellTop(116), zOf(118)),
    box3(x - 6, SHIP.transomY, zOf(0), x + 6, 3, zOf(12)),
    box3(x - 8, 3, zOf(0), x + 8, deckAt(10), zOf(12)),
    box3(x - 9.5, SHIP.transomY, zOf(12), x + 9.5, deckAt(10), zOf(SHIP.runKeel)),
    box3(x - 6, KEEL, zOf(sternU(WATERLINE)), x + 6, SHIP.transomY, zOf(SHIP.runKeel)),
    ...houseColliders(),
    ...BAYS.map(({ u, len, rows }, bay) => {
      const half = (rows * HATCH.pitch) / 2;
      return box3(
        x - half,
        hatchTop(u),
        zOf(u - len / 2),
        x + half,
        stackCeiling(bay),
        zOf(u + len / 2),
      );
    }),
  ];
};

/** 一串点的轴对齐包围盒（往外放 pad），[x0, y0, z0, x1, y1, z1]。 */
const around = (pts: readonly (readonly number[])[], pad: number) => [
  ...[0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]!)) - pad),
  ...[0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]!)) + pad),
];

/**
 * 船占的范围（世界坐标的轴对齐盒，[x0, y0, z0, x1, y1, z1]）：船壳和箱堆（到最高的箱堆能到的高度）、
 * 上层建筑和雷达桅（含伸出船尾的救生艇滑架、伸到船舷的艇甲板），每根缆（导缆孔到系缆桩）、护舷和舷梯那一带。
 * 远景里的东西（比如海鸥）要绕开这些。
 */
export const shipEnvelope = (): number[][] => {
  const top = Math.max(...BAYS.map((_, bay) => stackCeiling(bay))),
    { top: gTop, foot } = gangwayEnds();
  return [
    [
      SHIP.x - SHIP.half - 0.3,
      KEEL,
      SHIP.sternZ - 0.5,
      SHIP.x + SHIP.half + 0.3,
      top + 0.3,
      zOf(SHIP.length) + 4,
    ],
    [
      SHIP.x - SHIP.half - 0.3,
      deckAt(0),
      SHIP.sternZ - 4,
      SHIP.x + SHIP.half + 0.3,
      ROOF_Y + 8,
      zOf(HOUSE.u1) + 0.5,
    ],
    ...mooringLines().map((l) => around([...l.boat, l.edge, l.bollard], 0.6)),
    around(
      [gTop, foot, [QUAY.x, WATERLINE - 0.5, zOf(30)], [QUAY.x + 1, WATERLINE + 0.8, zOf(86)]],
      0.5,
    ),
  ];
};

/** 建货轮。update 每帧传远景的时间（秒）；colliders 交给物理。 */
export const buildCargoShip = (ctx: GameContext, lamps: Lamps) => {
  const b = new PropBuilder(ctx, 7_120),
    root = new Group();
  root.name = 'ship';
  buildHull(b);
  buildDeck(b);
  const { radars, light } = buildHouse(b, (seed) => new PropBuilder(ctx, 7_200 + seed));
  buildMarks(b);
  const lines = mooringLines();
  ratGuards(b, lines);
  fenders(b);
  gangway(b);
  root.add(b.build([2 * SHIP.half, ROOF_Y - KEEL, SHIP.length], []));
  radars.forEach((r) => root.add(r));
  const props = ctx.props as unknown as { build(name: string, opts: object): Object3D } | undefined;
  for (const z of EXTRA_BOLLARDS) {
    const bollard = props?.build('bollard_mooring', { seed: 31 + Math.abs(z) });
    if (bollard) {
      bollard.position.set(QUAY.bollardX, 0, z);
      root.add(bollard);
    }
  }
  const mooring = createMooring(lines, matsOf(ctx).get('rope'), ROPE_R);
  mooring.update(new Object3D());
  root.add(mooring.mesh);
  // 靠泊时的甲板照明：两根桅顶各一盏常亮的白灯
  const lamp = (p: V3): BufferGeometry => pose(box(0.22, 0.22, 0.22, Infinity), { p });
  lamps.add(lamp(light), DECK_LAMP);
  lamps.add(lamp([SHIP.x, FOREMAST.top + 0.45, zOf(FOREMAST.u)]), DECK_LAMP);
  const update = (time: number) =>
    radars.forEach((radar, i) => {
      radar.rotation.y = time * RADAR_SPIN[i]!;
    });
  return { root, update, colliders: colliders() };
};
