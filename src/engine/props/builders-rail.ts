/**
 * 货运站的零件：轨道、棚车、平板车、罐车、车挡，以及任务用到的门禁卡柜和电动推拉大门。
 * 尺寸都沿 x 放（同集装箱），地面 y = 0。全部是
 */
import type { GameContext } from '../context';
import { type BufferGeometry, Group, Mesh, Vector3 } from '../three/binds';
import { registerPropPhysics } from '../physics';
import { merge } from '../systems/weapon/model-kit';
import { PROP_PI } from './constants';
import {
  attachLod1,
  bevelBox,
  box,
  collider,
  cyl,
  lod1Box,
  pose,
  PropBuilder,
  type RGB,
  type V3,
  type Wear,
} from './kit';
import { matsOf, propNums, type PropOpts } from './runtime';

/** 标准轨距 1435 mm，钢轨中心线离轨道中心的距离。 */
const RAIL_HALF_GAUGE = 0.7175;
/** 一节轨道的长度，关卡按这个长度一节节铺。 */
export const RAIL_SECTION_M = 12;
/** 车轮半径和转向架中心离车端的距离。 */
const WHEEL_R = 0.46;
const BOGIE_INSET = 2.2;

export const WHITE: RGB = [1, 1, 1];
/** 这些零件原来不做旧，这里只加很轻的贴地暗和颗粒，外观和原来接近。 */
export const LIGHT_WEAR: Wear = { ground: 0.15, groundH: 0.3, grain: 0.03 };
/** 在自己坐标里建的活动零件（原点不在地面），不能按 y 压暗。 */
export const NO_GROUND: Wear = { ground: 0, grain: 0.03 };

export const seedOf = (opts: PropOpts): number => (typeof opts.seed === 'number' ? opts.seed : 0);

/** 方块零件（中心在 p）：r 不写按 min(0.012, 最短边 / 4) 倒角，r = 0 是直角；有 rot 先按欧拉角转再放。 */
export const blockAt = (
  w: number,
  h: number,
  d: number,
  p: V3,
  r?: number,
  rot?: V3,
): BufferGeometry =>
  pose(
    // 直角方块每 3 m 分一段：这些零件的做旧很轻，不需要密的顶点
    r === 0 ? box(w, h, d, 3) : bevelBox(w, h, d, r ?? Math.min(0.012, Math.min(w, h, d) / 4)),
    rot ? { p, r: rot } : { p },
  );

/** 圆柱零件（中心在 p，轴默认竖直）：有 rot 先转再放。 */
export const cylAt = (
  rTop: number,
  rBottom: number,
  h: number,
  p: V3,
  seg: number,
  rot?: V3,
  open = false,
): BufferGeometry =>
  pose(cyl(rTop, rBottom, h, seg, open, h > 1 ? 2 : 1), rot ? { p, r: rot } : { p });

/** 拉伸过的贴花：高 h、宽 w（不按图案的宽高比），平面朝 +z，再按 p / r 摆。 */
const stretchedDecal = (
  cx: GameContext,
  b: PropBuilder,
  name: string,
  h: number,
  w: number,
  p: V3,
  r?: V3,
): void => {
  const s: V3 = [w / (h * matsOf(cx).decal(name).aspect), 1, 1];
  b.decal(name, h, r ? { p, r, s } : { p, s });
};

/** 合成道具的根：尺寸、碰撞盒，名字同道具名。 */
export const finishProp = (
  b: PropBuilder,
  name: string,
  colliders: ReturnType<typeof collider>[],
): Group => {
  const group = b.build(propNums(name), colliders);
  group.name = name;
  return group;
};

/** 一节 12 m 的轨道：道砟、枕木、两根钢轨。人踩在上面不挡路，没有碰撞体。 */
const buildRailTrack = function buildRailTrack(cx: GameContext, opts: PropOpts = {}) {
  const b = new PropBuilder(cx, seedOf(opts)),
    half = RAIL_SECTION_M / 2,
    // 整节都贴着地，按高度压暗会让整节一起变暗
    flat: Wear = { ground: 0, grain: 0.04 },
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, flat);
  add('concrete_dirty', blockAt(RAIL_SECTION_M, 0.08, 3.1, [0, 0.04, 0], 0.03));
  const jitter = seedOf(opts) % 5;
  for (let x = -half + 0.3; x < half; x += 0.62) {
    const skew = (((x * 7.3 + jitter) % 1) - 0.5) * 0.04;
    add('wood_dark', blockAt(0.24, 0.12, 2.6, [x, 0.12, 0], 0.01, [0, skew, 0]));
  }
  for (const side of [-1, 1]) {
    const z = side * RAIL_HALF_GAUGE;
    add('steel_rust', blockAt(RAIL_SECTION_M, 0.02, 0.15, [0, 0.19, z], 0));
    add('steel_rust', blockAt(RAIL_SECTION_M, 0.09, 0.025, [0, 0.245, z], 0));
    add('steel_worn', blockAt(RAIL_SECTION_M, 0.045, 0.07, [0, 0.31, z], 0.006));
  }
  return finishProp(b, 'rail_track', []);
};

/** 车底：两台转向架（侧架、车轮）、车架、两头的车钩。返回车架顶面的高度。 */
const addUnderframe = function addUnderframe(b: PropBuilder, length: number): number {
  const half = length / 2,
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR),
    axleRot: V3 = [PROP_PI / 2, 0, 0];
  for (const end of [-1, 1]) {
    const bx = end * (half - BOGIE_INSET);
    add('steel_dark', blockAt(2.5, 0.34, 2.1, [bx, 0.62, 0], 0.03));
    for (const side of [-1, 1]) {
      add('steel_rust', blockAt(2.7, 0.3, 0.16, [bx, 0.52, side * 1.0], 0.03));
      for (const axle of [-0.9, 0.9]) {
        const wx = bx + axle;
        add(
          'steel_worn',
          cylAt(WHEEL_R, WHEEL_R, 0.12, [wx, WHEEL_R, side * RAIL_HALF_GAUGE], 16, axleRot),
        );
        add(
          'steel_dark',
          cylAt(0.13, 0.13, 0.2, [wx, WHEEL_R, side * (RAIL_HALF_GAUGE + 0.14)], 10, axleRot),
        );
      }
    }
    add('steel_dark', blockAt(0.5, 0.22, 0.32, [end * (half + 0.15), 1.0, 0], 0.02));
    add('steel_worn', blockAt(0.22, 0.3, 0.36, [end * (half + 0.45), 1.0, 0], 0.03));
  }
  add('steel_dark', blockAt(length, 0.32, 2.7, [0, 1.0, 0], 0.02));
  add('steel_rust', blockAt(length - 0.4, 0.14, 2.86, [0, 0.88, 0], 0.01));
  return 1.16;
};

/** 车身侧面的白色标记（车号、载重），两侧各一组，字是虚构的。 */
const addMarkings = function addMarkings(
  b: PropBuilder,
  text: string,
  x: number,
  y: number,
  halfWidth: number,
): void {
  const style = { color: 'white', font: 'stencil', distress: 0.5 };
  b.label(text, 0.32, { p: [x, y, halfWidth + 0.012] }, style);
  b.label(text, 0.32, { p: [-x, y, -halfWidth - 0.012], r: [0, PROP_PI, 0] }, style);
};

/** 棚车：14 m，铁锈红车厢，侧面中间一扇推拉门。opts.color 换车身颜色（paint_* 材质名）。 */
const buildBoxcar = function buildBoxcar(cx: GameContext, opts: PropOpts = {}) {
  const seed = seedOf(opts),
    b = new PropBuilder(cx, seed),
    length = 14,
    half = length / 2,
    width = 2.9,
    bodyH = 3.1,
    paint = typeof opts.color === 'string' ? opts.color : 'paint_red',
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  const deck = addUnderframe(b, length),
    bodyY = deck + bodyH / 2;
  add(paint, blockAt(length, bodyH, width, [0, bodyY, 0], 0.03));
  // 车身外侧的立柱，隔 1 m 一根，让大面不那么平
  for (let x = -half + 0.5; x <= half - 0.5; x += 1) {
    if (Math.abs(x) < 1.7) {
      continue;
    }
    for (const side of [-1, 1]) {
      add(paint, blockAt(0.09, bodyH - 0.1, 0.05, [x, bodyY, side * (width / 2 + 0.02)], 0.01));
    }
  }
  add('steel_worn', blockAt(length + 0.1, 0.14, width + 0.12, [0, deck + bodyH + 0.07, 0], 0.03));
  add('steel_dark', blockAt(length - 0.6, 0.05, 0.5, [0, deck + bodyH + 0.16, 0], 0.01));
  for (const side of [-1, 1]) {
    const z = side * (width / 2 + 0.05);
    add(paint, blockAt(3.0, 2.7, 0.06, [0.4, deck + 1.45, z], 0.015));
    add('steel_dark', blockAt(6.6, 0.08, 0.1, [0.4, deck + 2.86, z], 0.01));
    add('steel_dark', blockAt(6.6, 0.06, 0.1, [0.4, deck + 0.08, z], 0.01));
    add('steel_worn', cylAt(0.025, 0.025, 1.0, [-0.95, deck + 1.4, z + side * 0.04], 6));
    // 车端的扶梯
    for (const end of [-1, 1]) {
      for (let y = deck + 0.4; y < deck + bodyH; y += 0.42) {
        add(
          'steel_worn',
          blockAt(0.03, 0.03, 0.4, [end * (half - 0.25), y, side * (width / 2 + 0.12)], 0),
        );
      }
    }
  }
  addMarkings(b, `KRX ${40_100 + (seed % 97) * 3}`, -half + 2.6, deck + 2.5, width / 2 + 0.03);
  addMarkings(b, 'LD LMT 61200 KG', half - 2.4, deck + 0.55, width / 2 + 0.03);
  stretchedDecal(cx, b, 'rust_run', 1.4, 0.5, [3.6, deck + 2.2, width / 2 + 0.03]);
  stretchedDecal(
    cx,
    b,
    'grime_streak',
    2.2,
    0.9,
    [-3.2, deck + 1.6, -width / 2 - 0.03],
    [0, PROP_PI, 0],
  );
  const group = finishProp(b, 'boxcar', [
    collider([-half - 0.6, 0, -width / 2 - 0.1], [half + 0.6, deck, width / 2 + 0.1], 'metal'),
    collider(
      [-half, deck, -width / 2 - 0.1],
      [half, deck + bodyH + 0.14, width / 2 + 0.1],
      'metal',
    ),
  ]);
  return attachLod1(
    group,
    matsOf(cx).get(paint, { vertexColors: true }),
    lod1Box(length, bodyH + 0.14, width, deck, 0.84, 0.98),
  );
};

/** 平板车：14 m，低矮的车台，上面可以另外放集装箱（台面高 DECK_TOP_M）。 */
export const FLATCAR_DECK_TOP_M = 1.4;
const buildFlatcar = function buildFlatcar(cx: GameContext, opts: PropOpts = {}) {
  const b = new PropBuilder(cx, seedOf(opts)),
    length = 14,
    half = length / 2,
    width = 2.8,
    paint = typeof opts.color === 'string' ? opts.color : 'paint_grey',
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  const deck = addUnderframe(b, length);
  add(paint, blockAt(length, 0.2, 0.24, [0, deck + 0.04, width / 2 - 0.12], 0.02));
  add(paint, blockAt(length, 0.2, 0.24, [0, deck + 0.04, -width / 2 + 0.12], 0.02));
  add(
    'wood_dark',
    blockAt(length - 0.2, 0.1, width - 0.5, [0, FLATCAR_DECK_TOP_M - 0.05, 0], 0.01),
  );
  for (let x = -half + 0.8; x < half; x += 1.6) {
    for (const side of [-1, 1]) {
      add(
        'steel_dark',
        blockAt(0.14, 0.18, 0.1, [x, deck - 0.02, side * (width / 2 + 0.03)], 0.01),
      );
    }
  }
  addMarkings(
    b,
    `FTX ${71_000 + (seedOf(opts) % 89) * 7}`,
    -half + 2.2,
    deck - 0.02,
    width / 2 + 0.05,
  );
  const group = finishProp(b, 'flatcar', [
    collider([-half - 0.6, 0, -width / 2], [half + 0.6, FLATCAR_DECK_TOP_M, width / 2], 'metal'),
  ]);
  return attachLod1(
    group,
    matsOf(cx).get('steel_dark', { vertexColors: true }),
    lod1Box(length, 0.45, width, FLATCAR_DECK_TOP_M - 0.45, 0.78, 0.94),
  );
};

/** 罐车：13 m，横卧的圆罐，顶上一个人孔和走台，侧面危险品标志。 */
const buildTankCar = function buildTankCar(cx: GameContext, opts: PropOpts = {}) {
  const b = new PropBuilder(cx, seedOf(opts)),
    length = 13,
    half = length / 2,
    radius = 1.38,
    tank = typeof opts.color === 'string' ? opts.color : 'paint_white',
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  const deck = addUnderframe(b, length),
    tankY = deck + radius + 0.12,
    tankLen = length - 1.4,
    top = tankY + radius,
    alongX: V3 = [0, 0, PROP_PI / 2];
  add(tank, cylAt(radius, radius, tankLen, [0, tankY, 0], 28, alongX));
  for (const end of [-1, 1]) {
    // 封头的小口朝外
    const out: V3 = [0, 0, (-end * PROP_PI) / 2];
    add(tank, cylAt(radius * 0.82, radius, 0.32, [end * (tankLen / 2 + 0.16), tankY, 0], 28, out));
    add(
      tank,
      cylAt(radius * 0.4, radius * 0.82, 0.18, [end * (tankLen / 2 + 0.41), tankY, 0], 28, out),
    );
    // 抱住罐体的箍带
    const band = radius + 0.03;
    add(
      'steel_dark',
      cylAt(band, band, 0.08, [end * (tankLen / 2 - 1.6), tankY, 0], 28, alongX, true),
    );
  }
  add('steel_dark', cylAt(0.42, 0.46, 0.3, [0, top + 0.1, 0], 16));
  add('steel_worn', cylAt(0.46, 0.46, 0.06, [0, top + 0.27, 0], 16));
  add('steel_worn', blockAt(2.6, 0.05, 0.9, [0, top + 0.02, 0], 0.01));
  for (const side of [-1, 1]) {
    add('steel_dark', blockAt(0.05, 0.9, 0.05, [1.25, top + 0.48, side * 0.43], 0));
    add('steel_dark', blockAt(0.05, 0.9, 0.05, [-1.25, top + 0.48, side * 0.43], 0));
    add('steel_dark', blockAt(2.55, 0.04, 0.04, [0, top + 0.92, side * 0.43], 0));
  }
  b.decal('hazard_general', 0.55, { p: [3.4, tankY - 0.2, radius + 0.02] });
  b.decal('hazard_general', 0.55, { p: [-3.4, tankY - 0.2, -radius - 0.02], r: [0, PROP_PI, 0] });
  addMarkings(b, `TKX ${23_000 + (seedOf(opts) % 61) * 11}`, -2.4, tankY - 0.3, radius - 0.02);
  stretchedDecal(cx, b, 'grime_streak', 1.6, 2.4, [1.2, tankY - 0.6, radius + 0.025]);
  const group = finishProp(b, 'tank_car', [
    collider([-half - 0.6, 0, -1.45], [half + 0.6, deck, 1.45], 'metal'),
    collider([-half + 0.3, deck, -radius], [half - 0.3, top + 0.3, radius], 'metal'),
  ]);
  return attachLod1(
    group,
    matsOf(cx).get(tank, { vertexColors: true }),
    lod1Box(tankLen + 0.6, radius * 2, radius * 2, tankY - radius, 0.82, 0.98),
  );
};

/** 车挡：轨道尽头的钢架加缓冲头，红白相间的挡板，背后一块混凝土。 */
const buildBufferStop = function buildBufferStop(cx: GameContext) {
  const b = new PropBuilder(cx, 0),
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  add('concrete', blockAt(1.2, 0.9, 3.0, [0.5, 0.45, 0], 0.04));
  for (const side of [-1, 1]) {
    add(
      'steel_dark',
      blockAt(1.6, 0.18, 0.16, [-0.2, 0.75, side * RAIL_HALF_GAUGE], 0.01, [0, 0, 0.42]),
    );
    add('steel_dark', cylAt(0.2, 0.2, 0.3, [-0.75, 1.0, side * 0.85], 12, [0, 0, PROP_PI / 2]));
  }
  add('steel_dark', blockAt(0.2, 0.42, 2.6, [-0.62, 1.0, 0], 0.02));
  for (let i = 0; i < 6; i += 1) {
    add(
      i % 2 ? 'paint_white' : 'paint_red',
      blockAt(0.04, 0.36, 0.42, [-0.74, 1.0, -1.05 + i * 0.42], 0),
    );
  }
  return finishProp(b, 'buffer_stop', [collider([-0.9, 0, -1.5], [1.1, 1.25, 1.5], 'metal')]);
};

/**
 * 只把一组零件做成单独的网格，不并进静态场景（状态灯、能动的门扇），
 * 外面再包一层组，方便整组移动。
 */
export const dynamicPart = function dynamicPart(b: PropBuilder, name: string): Group {
  const group = b.build([0, 0, 0], []);
  // 尺寸和碰撞盒只属于道具的根，零件组上不留
  delete group.userData['size'];
  delete group.userData['colliders'];
  group.name = name;
  group.userData['noMerge'] = true;
  for (const child of group.children) {
    child.userData['noMerge'] = true;
  }
  return group;
};

/** 状态灯：一块发光的小方片，换颜色和亮度。 */
export const makeStatusLamp = function makeStatusLamp(
  cx: GameContext,
  geos: BufferGeometry[],
): { mesh: Mesh; set: (rgb: number, intensity: number) => void } {
  // 每盏灯各自换颜色，材质要克隆，不能改材质库里共用的那份
  const mat = matsOf(cx).emissive(0xffffff, 1).clone() as unknown as {
    emissive?: { setHex(hex: number): void };
    emissiveIntensity: number;
    color?: { setHex(hex: number): { multiplyScalar(s: number): void } };
  };
  const mesh = new Mesh(merge(geos), mat as never);
  mesh.userData['noMerge'] = true;
  return {
    mesh,
    set: (rgb, intensity): void => {
      if (mat.emissive) {
        mat.emissive.setHex(rgb);
        mat.emissiveIntensity = intensity;
      } else if (mat.color) {
        mat.color.setHex(rgb).multiplyScalar(intensity);
      }
    },
  };
};

export const AMBER = 0xffa62e;
export const GREEN = 0x3cff8a;
export const RED = 0xff3b30;

/**
 * 门禁卡柜：齐腰高的钢柜，玻璃盖下面放着一张门禁卡，侧面一盏状态灯。
 * 状态同中继：'live'（黄灯呼吸）、'cutting'（取卡中，快闪）、'cut'（卡被拿走，灯灭，盖子掀开）。
 */
const buildKeycardCase = function buildKeycardCase(cx: GameContext, opts: PropOpts = {}) {
  const seed = seedOf(opts),
    b = new PropBuilder(cx, seed),
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  add('paint_grey', blockAt(0.62, 1.0, 0.46, [0, 0.5, 0], 0.02));
  add('steel_dark', blockAt(0.66, 0.04, 0.5, [0, 1.02, 0], 0.01));
  add('steel_dark', blockAt(0.5, 0.6, 0.012, [0, 0.5, 0.236], 0.004));
  b.decal('no_entry', 0.16, { p: [0.2, 0.84, 0.243] });
  const group = finishProp(b, 'keycard_case', [
    collider([-0.33, 0, -0.25], [0.33, 1.06, 0.25], 'metal'),
  ]);
  // 卡：一张浅色的塑料片，被拿走时整块藏起来
  const card = new PropBuilder(cx, seed + 1);
  card.add('plastic_blue', blockAt(0.086, 0.004, 0.054, [0, 1.045, 0.02], 0.002), WHITE, NO_GROUND);
  card.add('paint_white', blockAt(0.04, 0.0045, 0.03, [-0.015, 1.046, 0.02], 0), WHITE, NO_GROUND);
  const cardGroup = dynamicPart(card, 'keycard');
  // 盖板：拿卡时打开（整块收起）
  const lid = new PropBuilder(cx, seed + 2);
  lid.add('steel_dark', blockAt(0.3, 0.02, 0.22, [0, 1.06, 0.01], 0.004), WHITE, NO_GROUND);
  lid.add('aluminium', blockAt(0.26, 0.012, 0.18, [0, 1.072, 0.01], 0.002), WHITE, NO_GROUND);
  const lidGroup = dynamicPart(lid, 'keycard_lid');
  const lamp = makeStatusLamp(cx, [blockAt(0.012, 0.05, 0.05, [0.316, 0.88, 0.1], 0)]);
  group.add(cardGroup, lidGroup, lamp.mesh);
  let state = 'live',
    time = seed * 0.37;
  const userData = group.userData;
  userData['state'] = state;
  userData['beacon'] = [0, 1.25, 0];
  userData['interact'] = [0, 1, 0.4];
  userData['setState'] = (next: string): void => {
    if (next === 'live' || next === 'cutting' || next === 'cut') {
      state = next;
      userData['state'] = next;
      cardGroup.visible = next !== 'cut';
      lidGroup.visible = next === 'live';
    }
  };
  userData['update'] = (dt: number): void => {
    time += Math.min(dt || 0, 0.1);
    if (state === 'live') {
      lamp.set(AMBER, 3 + 2 * Math.sin(time * 2.4));
    } else if (state === 'cutting') {
      lamp.set(AMBER, Math.sin(time * 30) > 0 ? 7 : 0.6);
    } else {
      lamp.set(GREEN, 2.5);
    }
  };
  userData['update'](0);
  return group;
};

/** 大门门扇的宽度和开门时滑过去的距离。 */
const GATE_LEAF_W = 9;
const GATE_H = 3.2;
const GATE_OPEN_SECONDS = 5;

/**
 * 电动推拉大门：一扇 9 m 宽的钢框铁丝网门扇，两根门柱，右侧门柱旁一个控制柜（状态灯、指示条）。
 * 状态：'locked'（红灯）、'charging'（黄灯，指示条随 userData.charge 0..1 变亮）、'open'（绿灯，门扇滑开）。
 * 门扇的碰撞体留在关着的位置：开门后人从门洞出去之前，撤离点就已经算到了。
 */
const buildRailGate = function buildRailGate(cx: GameContext) {
  const b = new PropBuilder(cx, 0),
    half = GATE_LEAF_W / 2,
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  // 门柱和地上的导轨（门扇往 -x 方向开，导轨要伸到开门后的位置）
  for (const x of [-half - 0.2, half + 0.2]) {
    add('steel_galv', blockAt(0.3, GATE_H + 0.6, 0.3, [x, (GATE_H + 0.6) / 2, 0], 0.02));
    add('paint_yellow', blockAt(0.32, 0.5, 0.32, [x, 0.25, 0], 0.02));
  }
  add('steel_dark', blockAt(GATE_LEAF_W * 2 + 0.6, 0.06, 0.16, [-half, 0.03, 0], 0));
  // 控制柜
  const cabX = half + 1.1;
  add('paint_grey', blockAt(0.7, 1.4, 0.45, [cabX, 0.7, 0], 0.02));
  add('steel_dark', blockAt(0.76, 0.05, 0.5, [cabX, 1.42, 0], 0.01));
  add('steel_dark', blockAt(0.08, 0.9, 0.012, [cabX + 0.2, 0.85, 0.231], 0));
  b.decal('hazard_voltage', 0.2, { p: [cabX - 0.12, 1.05, 0.232] });
  const group = finishProp(b, 'rail_gate', [
    collider([-half - 0.35, 0, -0.15], [-half - 0.05, GATE_H + 0.6, 0.15], 'metal'),
    collider([half + 0.05, 0, -0.15], [half + 0.35, GATE_H + 0.6, 0.15], 'metal'),
    collider([-half, 0, -0.08], [half, GATE_H, 0.08], 'metal'),
    collider([cabX - 0.35, 0, -0.23], [cabX + 0.35, 1.45, 0.23], 'metal'),
  ]);
  // 门扇：钢框加铁丝网，下面两个滚轮
  const leaf = new PropBuilder(cx, 1),
    leafAdd = (mat: string, geo: BufferGeometry) => leaf.add(mat, geo, WHITE, LIGHT_WEAR);
  leafAdd('steel_galv', blockAt(GATE_LEAF_W, 0.1, 0.1, [0, GATE_H - 0.05, 0], 0.01));
  leafAdd('steel_galv', blockAt(GATE_LEAF_W, 0.1, 0.1, [0, 0.25, 0], 0.01));
  for (let x = -half; x <= half + 0.01; x += GATE_LEAF_W / 4) {
    leafAdd('steel_galv', blockAt(0.08, GATE_H - 0.2, 0.08, [x, GATE_H / 2 + 0.1, 0], 0.01));
  }
  leafAdd('chainlink', blockAt(GATE_LEAF_W, GATE_H - 0.4, 0.02, [0, GATE_H / 2 + 0.1, 0], 0));
  for (const x of [-half + 0.6, half - 0.6]) {
    leafAdd('steel_dark', cylAt(0.12, 0.12, 0.08, [x, 0.14, 0], 10, [PROP_PI / 2, 0, 0]));
  }
  leafAdd('hazard_stripes', blockAt(GATE_LEAF_W, 0.18, 0.03, [0, 0.5, 0.06], 0));
  const leafGroup = dynamicPart(leaf, 'gate_leaf');
  // 状态灯和指示条
  const lamp = makeStatusLamp(cx, [
    blockAt(0.14, 0.14, 0.04, [cabX - 0.15, 1.22, 0.245], 0.01),
    blockAt(0.12, 0.12, 0.12, [half + 0.2, GATE_H + 0.7, 0], 0.02),
  ]);
  const bar = makeStatusLamp(cx, [blockAt(0.05, 0.86, 0.006, [cabX + 0.2, 0.83, 0.238], 0)]);
  group.add(leafGroup, lamp.mesh, bar.mesh);
  let state = 'locked',
    time = 0,
    openT = 0,
    leafBase: Vector3 | null = null;
  const leafDir = new Vector3();
  const userData = group.userData;
  userData['state'] = state;
  userData['charge'] = 0;
  userData['beacon'] = [cabX, 1.6, 0];
  userData['setState'] = (next: string): void => {
    if (next === 'locked' || next === 'charging' || next === 'open') {
      state = next;
      userData['state'] = next;
      if (next === 'locked') {
        openT = 0;
        userData['charge'] = 0;
      }
    }
  };
  userData['update'] = (dt: number): void => {
    const step = Math.min(dt || 0, 0.1);
    time += step;
    if (state === 'open') {
      openT = Math.min(1, openT + step / GATE_OPEN_SECONDS);
    }
    // 关卡载入时动的部分会挪到场景的动态根下面，位置变成世界坐标：
    // 第一次动之前记下门扇的位置和它自己的 -x 方向，之后沿这个方向滑
    if (!leafBase && openT > 0) {
      leafBase = leafGroup.position.clone();
      leafDir.set(-1, 0, 0).applyQuaternion(leafGroup.quaternion);
    }
    if (leafBase) {
      // 开门先快后慢，像电机带着门扇停下
      const eased = 1 - (1 - openT) * (1 - openT);
      leafGroup.position.copy(leafBase).addScaledVector(leafDir, eased * (GATE_LEAF_W + 0.2));
    }
    const charge = Math.max(0, Math.min(1, Number(userData['charge']) || 0));
    bar.mesh.visible = state !== 'locked' || charge > 0;
    bar.set(state === 'open' ? GREEN : state === 'charging' ? AMBER : RED, 2 + 3 * charge);
    if (state === 'locked') {
      lamp.set(RED, 2.5 + 1.5 * Math.sin(time * 1.6));
    } else if (state === 'charging') {
      lamp.set(AMBER, Math.sin(time * 6) > 0 ? 6 : 2);
    } else {
      lamp.set(GREEN, 4);
    }
  };
  userData['update'](0);
  return group;
};

registerPropPhysics('rail_track', buildRailTrack);
registerPropPhysics('boxcar', buildBoxcar);
registerPropPhysics('flatcar', buildFlatcar);
registerPropPhysics('tank_car', buildTankCar);
registerPropPhysics('buffer_stop', buildBufferStop);
registerPropPhysics('keycard_case', buildKeycardCase);
registerPropPhysics('rail_gate', buildRailGate);
