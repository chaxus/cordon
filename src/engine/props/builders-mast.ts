/**
 * 九号码头终局的零件：电源柜（两路电源，切断后桅杆的护板打开）和信号桅杆（终局要打掉的目标）。
 * 全部是
 */
import type { GameContext } from '../context';
import { type BufferGeometry, ConeGeometry, Group, Mesh, Vector3 } from '../three/binds';
import { registerPropPhysics } from '../physics';
import { createTelegraphConeMaterial } from '../materials/telegraph-cone';
import { PROP_PI } from './constants';
import { collider, PropBuilder, rod, type V3 } from './kit';
import { type PropOpts } from './runtime';
import {
  AMBER,
  blockAt,
  cylAt,
  dynamicPart,
  finishProp,
  GREEN,
  LIGHT_WEAR,
  makeStatusLamp,
  NO_GROUND,
  RED,
  seedOf,
  WHITE,
} from './builders-rail';

/**
 * 电源柜：混凝土底座上一台灰色配电柜，背后两根线管入地，正面一把旋转隔离开关。
 * 状态同交互点：'live'（绿灯，有电）、'cutting'（黄灯闪）、'cut'（红灯，开关转到断开）。
 */
const buildPowerFeed = function buildPowerFeed(cx: GameContext, opts: PropOpts = {}) {
  const seed = seedOf(opts),
    b = new PropBuilder(cx, seed),
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  add('concrete', blockAt(1.1, 0.12, 0.7, [0, 0.06, 0], 0.02));
  add('paint_grey', blockAt(0.9, 1.55, 0.45, [0, 0.12 + 0.775, 0], 0.02));
  add('steel_dark', blockAt(0.96, 0.05, 0.5, [0, 1.69, 0], 0.01));
  // 门缝、铰链、通风百叶
  add('steel_dark', blockAt(0.006, 1.4, 0.006, [0.02, 0.9, 0.226], 0));
  for (const y of [0.45, 1.35]) {
    add('steel_dark', blockAt(0.03, 0.08, 0.02, [-0.44, y, 0.22], 0.004));
  }
  for (let i = 0; i < 5; i += 1) {
    add('steel_dark', blockAt(0.3, 0.012, 0.01, [0.24, 0.36 + i * 0.05, 0.228], 0));
  }
  b.decal('hazard_voltage', 0.18, { p: [-0.22, 1.35, 0.229] });
  // 背后两根线管入地，顶上一个接线盒
  for (const x of [-0.22, 0.22]) {
    add('steel_galv', cylAt(0.04, 0.04, 1.9, [x, 0.95, -0.28], 10));
  }
  add('paint_grey', blockAt(0.62, 0.22, 0.2, [0, 1.9, -0.28], 0.015));
  const group = finishProp(b, 'power_feed', [
    collider([-0.48, 0, -0.38], [0.48, 1.72, 0.25], 'metal'),
  ]);
  // 隔离开关：圆座 + 横把手，切断时转 90°
  const handle = new PropBuilder(cx, seed + 1);
  handle.add(
    'paint_yellow',
    cylAt(0.09, 0.09, 0.04, [0, 0, 0], 16, [PROP_PI / 2, 0, 0]),
    WHITE,
    NO_GROUND,
  );
  handle.add('paint_red', blockAt(0.26, 0.05, 0.05, [0, 0, 0.04], 0.012), WHITE, NO_GROUND);
  const handleGroup = dynamicPart(handle, 'feed_handle');
  handleGroup.position.set(-0.18, 0.95, 0.245);
  const lamp = makeStatusLamp(cx, [blockAt(0.07, 0.07, 0.02, [0.24, 1.5, 0.232], 0.006)]);
  group.add(handleGroup, lamp.mesh);
  let state = 'live',
    time = seed * 0.41,
    turn = 0;
  const axis = new Vector3(0, 0, 1);
  let turnBase: typeof handleGroup.quaternion | null = null;
  const userData = group.userData;
  userData['state'] = state;
  userData['beacon'] = [0, 1.95, 0];
  userData['interact'] = [0, 1, 0.45];
  userData['setState'] = (next: string): void => {
    if (next === 'live' || next === 'cutting' || next === 'cut') {
      state = next;
      userData['state'] = next;
      if (next === 'live') {
        turn = 0;
      }
    }
  };
  userData['update'] = (dt: number): void => {
    const step = Math.min(dt || 0, 0.1);
    time += step;
    turn = state === 'cut' ? Math.min(1, turn + step * 4) : turn;
    // 载入时动的部分挪到动态根下面、换成世界坐标（同 rail_gate 的门扇）：
    // 构建时也会调一次 update，那时还是零件自己的坐标，所以等第一次真的要转时才记下朝向
    if (!turnBase && turn > 0) {
      turnBase = handleGroup.quaternion.clone();
      axis.set(0, 0, 1).applyQuaternion(turnBase);
    }
    if (turnBase) {
      handleGroup.quaternion.setFromAxisAngle(axis, (-turn * PROP_PI) / 2).multiply(turnBase);
    }
    if (state === 'live') {
      lamp.set(GREEN, 3);
    } else if (state === 'cutting') {
      lamp.set(AMBER, Math.sin(time * 30) > 0 ? 7 : 0.6);
    } else {
      lamp.set(RED, 2 + Math.sin(time * 1.4));
    }
  };
  userData['update'](0);
  return group;
};

/** 桅杆的尺寸：塔身底宽、顶宽、高度，设备平台和核心的高度，探照灯的高度。 */
const MAST = {
  baseHalf: 0.95,
  topHalf: 0.38,
  height: 13,
  deckY: 5,
  coreY: 5.95,
  coreR: 0.24,
  headY: 13.45,
} as const;

/**
 * 三颗核心的位置（零件自己的坐标）：设备平台上正面、左、右三面各一颗，半嵌在装甲舱的舱口里，
 * 伸在塔身碰撞体（塔身中线 ±0.55 m）外面，子弹打得到；舱口外面是两扇护板。
 */
export const SIGNAL_MAST_CORES: readonly (readonly [number, number, number])[] = [
  [0, MAST.coreY, 0.9],
  [-0.9, MAST.coreY, 0],
  [0.9, MAST.coreY, 0],
];
/** 探照灯的位置（零件自己的坐标）。 */
export const SIGNAL_MAST_HEAD: readonly [number, number, number] = [0, MAST.headY, 0];

/**
 * 信号桅杆：混凝土底座上一座四腿钢格构塔，5 m 处一圈设备平台，平台三面各一个装甲舱，舱里是发光的核心，
 * 塔顶一组板状天线、一盏可转的探照灯和红色航空障碍灯。
 * 状态：'armed'（护板关着，核心暗）、'exposed'（护板滑开，核心亮，探照灯照着 userData.aim）、'down'（全灭，灯头垂下）。
 * userData.setCore(i, alive) 打掉一颗核心；userData.aim = [yaw, pitch]（世界方向，pitch 正数朝下）。
 */
const buildSignalMast = function buildSignalMast(cx: GameContext) {
  const b = new PropBuilder(cx, 0),
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  // 底座：混凝土台加一圈警示条
  add('concrete', blockAt(2.8, 0.5, 2.8, [0, 0.25, 0], 0.04));
  add('hazard_stripes', blockAt(2.82, 0.14, 2.82, [0, 0.42, 0], 0));
  // 塔身：四条腿从底宽收到顶宽，每 2.6 m 一组交叉撑
  const half = (y: number): number =>
    MAST.baseHalf + (MAST.topHalf - MAST.baseHalf) * ((y - 0.5) / (MAST.height - 0.5));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      add(
        'steel_galv',
        rod(
          [sx * MAST.baseHalf, 0.5, sz * MAST.baseHalf],
          [sx * MAST.topHalf, MAST.height, sz * MAST.topHalf],
          0.055,
          8,
        ),
      );
    }
  }
  for (let y0 = 0.5; y0 < MAST.height - 0.5; y0 += 2.6) {
    const y1 = Math.min(MAST.height, y0 + 2.6),
      h0 = half(y0),
      h1 = half(y1);
    for (const [ax, az, bx, bz] of [
      [-1, 1, 1, 1],
      [1, -1, -1, -1],
      [-1, -1, -1, 1],
      [1, 1, 1, -1],
    ] as const) {
      add('steel_galv', rod([ax * h0, y0, az * h0], [bx * h1, y1, bz * h1], 0.022, 5));
      add('steel_galv', rod([bx * h0, y0, bz * h0], [ax * h1, y1, az * h1], 0.022, 5));
    }
  }
  // 设备平台、栏杆，背面一架爬梯
  add('steel_dark', blockAt(2.7, 0.12, 2.7, [0, MAST.deckY, 0], 0.02));
  for (const [x, z, w, d] of [
    [0, 1.33, 2.7, 0.04],
    [0, -1.33, 2.7, 0.04],
    [1.33, 0, 0.04, 2.7],
    [-1.33, 0, 0.04, 2.7],
  ] as const) {
    add('steel_galv', blockAt(w, 0.04, d, [x, MAST.deckY + 1.05, z], 0));
    add('steel_galv', blockAt(w, 0.03, d, [x, MAST.deckY + 0.55, z], 0));
  }
  for (const x of [-0.22, 0.22]) {
    add('steel_galv', blockAt(0.04, MAST.deckY - 0.5, 0.04, [x, (MAST.deckY + 0.5) / 2, -1.02], 0));
  }
  for (let y = 0.8; y < MAST.deckY; y += 0.32) {
    add('steel_galv', blockAt(0.44, 0.025, 0.025, [0, y, -1.02], 0));
  }
  // 装甲舱：三面各一个，舱口朝外，核心在舱口里
  for (const [x, , z] of SIGNAL_MAST_CORES) {
    const yaw = Math.atan2(x, z),
      ox = Math.sin(yaw),
      oz = Math.cos(yaw),
      rot: V3 = [0, yaw, 0];
    add('paint_grey', blockAt(0.95, 1.5, 0.5, [ox * 0.72, MAST.coreY, oz * 0.72], 0.03, rot));
    add(
      'steel_dark',
      blockAt(0.99, 0.08, 0.54, [ox * 0.72, MAST.coreY + 0.78, oz * 0.72], 0.01, rot),
    );
    add(
      'paint_orange',
      blockAt(0.97, 0.06, 0.02, [ox * 0.98, MAST.coreY - 0.68, oz * 0.98], 0, rot),
    );
  }
  // 塔顶：一圈板状天线、一根细杆
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * PROP_PI * 2 + 0.5;
    add(
      'paint_white',
      blockAt(0.26, 1.3, 0.08, [Math.sin(a) * 0.5, MAST.height - 0.4, Math.cos(a) * 0.5], 0.02, [
        0,
        a,
        0,
      ]),
    );
  }
  add('steel_dark', blockAt(1.0, 0.1, 1.0, [0, MAST.height + 0.05, 0], 0.01));
  add('steel_galv', cylAt(0.03, 0.045, 2.4, [0.3, MAST.height + 1.2, 0.3], 8));
  b.decal('hazard_voltage', 0.4, { p: [0, 0.9, 1.405] });
  const group = finishProp(b, 'signal_mast', [
    collider([-1.4, 0, -1.4], [1.4, 0.5, 1.4], 'concrete'),
    collider([-0.55, 0.5, -0.55], [0.55, MAST.height, 0.55], 'metal'),
  ]);

  // 护板：每个舱口两扇，'exposed' 时向两侧滑开
  const shutters: { group: Group; side: number; dir: Vector3; base: Vector3 | null }[] = [];
  SIGNAL_MAST_CORES.forEach(([x, , z], i) => {
    const yaw = Math.atan2(x, z);
    for (const side of [-1, 1]) {
      const plate = new PropBuilder(cx, i * 2 + side);
      plate.add('steel_dark', blockAt(0.44, 1.1, 0.05, [0, 0, 0], 0.01), WHITE, NO_GROUND);
      plate.add('hazard_stripes', blockAt(0.44, 0.1, 0.055, [0, -0.42, 0], 0), WHITE, NO_GROUND);
      const shutter = dynamicPart(plate, `mast_shutter_${i}_${side}`);
      shutter.position.set(
        Math.sin(yaw) * 1.18 + Math.cos(yaw) * side * 0.22,
        MAST.coreY,
        Math.cos(yaw) * 1.18 - Math.sin(yaw) * side * 0.22,
      );
      shutter.rotation.y = yaw;
      shutters.push({ group: shutter, side, dir: new Vector3(), base: null });
    }
  });
  // 核心：舱口里一根发光的柱子，每颗一个灯（单独换颜色、亮度）
  const cores = SIGNAL_MAST_CORES.map(([x, y, z]) =>
    makeStatusLamp(cx, [cylAt(MAST.coreR, MAST.coreR, 0.8, [x, y, z], 18)]),
  );
  // 探照灯：轭架加灯筒，灯面发光，前面一束光锥
  const head = new PropBuilder(cx, 7),
    headAdd = (mat: string, geo: BufferGeometry) => head.add(mat, geo, WHITE, NO_GROUND),
    facing: V3 = [PROP_PI / 2, 0, 0];
  headAdd('steel_dark', blockAt(0.9, 0.12, 0.4, [0, -0.32, 0], 0.02));
  for (const x of [-0.4, 0.4]) {
    headAdd('steel_dark', blockAt(0.08, 0.55, 0.16, [x, -0.05, 0], 0.01));
  }
  headAdd('paint_grey', cylAt(0.3, 0.34, 0.7, [0, 0, -0.05], 20, facing));
  headAdd('steel_dark', cylAt(0.35, 0.35, 0.06, [0, 0, 0.3], 20, facing));
  const headGroup = dynamicPart(head, 'mast_head');
  const lens = makeStatusLamp(cx, [cylAt(0.3, 0.3, 0.02, [0, 0, 0.335], 20, facing)]);
  const beamMat = createTelegraphConeMaterial({ color: [1, 0.93, 0.8], gain: 0.5 }),
    beamGeo = new ConeGeometry(3.2, 32, 24, 6, true);
  beamGeo.translate(0, -16, 0);
  beamGeo.rotateX(-PROP_PI / 2);
  beamGeo.translate(0, 0, 0.34);
  const beam = new Mesh(beamGeo, beamMat);
  beam.userData['noMerge'] = true;
  beam.castShadow = false;
  headGroup.add(lens.mesh, beam);
  headGroup.position.set(...SIGNAL_MAST_HEAD);
  // 航空障碍灯：塔顶和平台各一盏
  const aviation = makeStatusLamp(cx, [
    blockAt(0.12, 0.12, 0.12, [0.3, MAST.height + 2.45, 0.3], 0.03),
    blockAt(0.1, 0.1, 0.1, [1.3, MAST.deckY + 1.15, 1.3], 0.02),
  ]);

  group.add(headGroup, aviation.mesh, ...cores.map((core) => core.mesh));
  for (const shutter of shutters) {
    group.add(shutter.group);
  }
  let state = 'armed',
    time = 0,
    open = 0,
    droop = 0;
  const alive = SIGNAL_MAST_CORES.map(() => true);
  const userData = group.userData;
  userData['state'] = state;
  userData['aim'] = [0, 0.35];
  userData['setState'] = (next: string): void => {
    if (next === 'armed' || next === 'exposed' || next === 'down') {
      state = next;
      userData['state'] = next;
      if (next === 'armed') {
        open = 0;
        droop = 0;
        alive.fill(true);
      }
    }
  };
  userData['setCore'] = (index: number, isAlive: boolean): void => {
    if (index >= 0 && index < alive.length) {
      alive[index] = isAlive;
    }
  };
  userData['update'] = (dt: number): void => {
    const step = Math.min(dt || 0, 0.1);
    time += step;
    open = state === 'armed' ? 0 : Math.min(1, open + step / 1.6);
    // 载入时护板挪到动态根下面、换成世界坐标（同 rail_gate 的门扇）：构建时也会调一次 update，
    // 那时还是零件自己的坐标，所以等第一次真的要滑开时才记下位置和朝外滑的方向
    const eased = 1 - (1 - open) * (1 - open);
    for (const shutter of shutters) {
      if (!shutter.base && open > 0) {
        shutter.base = shutter.group.position.clone();
        shutter.dir.set(shutter.side, 0, 0).applyQuaternion(shutter.group.quaternion);
      }
      if (shutter.base) {
        shutter.group.position.copy(shutter.base).addScaledVector(shutter.dir, eased * 0.46);
      }
    }
    cores.forEach((core, i) => {
      if (state === 'armed') {
        core.set(RED, 0.6);
      } else if (!alive[i] || state === 'down') {
        core.set(RED, 0.05);
      } else {
        core.set(RED, 5 + 2.5 * Math.sin(time * 5 + i * 2.1));
      }
    });
    const aim = (userData['aim'] as [number, number] | undefined) ?? [0, 0.35];
    droop = state === 'down' ? Math.min(1, droop + step / 2.5) : 0;
    headGroup.rotation.set(aim[1] + droop * (1.2 - aim[1]), aim[0], 0, 'YXZ');
    const lit = state === 'exposed';
    beam.visible = lit;
    lens.set(lit ? 0xfff1d6 : 0x202020, lit ? 9 : 0.2);
    aviation.set(RED, state === 'down' ? 0.05 : Math.sin(time * 3.1) > 0.2 ? 8 : 0.4);
  };
  userData['update'](0);
  return group;
};

registerPropPhysics('power_feed', buildPowerFeed);
registerPropPhysics('signal_mast', buildSignalMast);
