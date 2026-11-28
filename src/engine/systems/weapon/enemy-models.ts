/**
 * 两种敌人的模型：探照机（Spotter，空中）和扑击机（Lurcher，地面）。
 * 只沿用原来的骨骼名和关节（AI、步态 IK、命中判定、探照锥、精英变色都按骨骼名找部件）。
 * 造型照工业巡检设备的路子：浅灰硬壳 + 深色底盘，倒角方块，分件缝和检修盖都有用处，
 * 每个关节是同一种作动器模块，安全橙只点在边角，灯小而准——在暗场景里靠浅色外壳读出轮廓。
 * - 探照机：扁平的四涵道无人机，浅色机臂伸到 X 形的四个直壁涵道，机头下面是云台探照灯，两侧一对短枪，两条起落架；
 * - 扑击机：四足巡检机，长方的倒角机身加两侧设备舱，前端一条深色玻璃面罩（弱点），背上两条导轨之间一门短双管炮，
 *   腿是厚实的浅色连杆加深色作动器模块，小腿上段包壳、下段碳管，圆胶脚。
 * 材质槽同原来：shell（三平面装甲，顶点色上色）、metal、glow（自发光，tint 大于 1 走 HDR）、lens（眼，按威胁变色）；
 * 探照机另有 disc（旋翼虚影）和 cone（探照锥）两个附加槽。
 */
import {
  BufferGeometry,
  ConeGeometry,
  LatheGeometry,
  Vector2,
  RingGeometry,
  SphereGeometry,
  Vector3,
  Quaternion,
  Matrix4,
} from '../../three/binds';
import { makeRibbonGeometry, makeTubeGeometry, setObjectPose } from '../../core/prelude';
import { type RigBuild } from './types';
import { RigBuilder } from '../enemies/rig';

const HALF_PI = Math.PI / 2;

/** 顶点色（乘在材质上）。shell 的底色是白色装甲，所以深色机身要靠很低的 tint。 */
const C = {
  paleShell: [0.74, 0.76, 0.78],
  darkShell: [0.15, 0.16, 0.17],
  charcoal: [0.06, 0.065, 0.07],
  steel: [0.42, 0.44, 0.46],
  hazard: [1, 0.36, 0.06],
  lampGlow: [11, 9.8, 7.6],
  white: [1, 1, 1],
} as const;

type Vec3 = readonly [number, number, number];

const pose = (
  geo: BufferGeometry,
  at: Vec3,
  rot: Vec3 = [0, 0, 0],
  scale: number | [number, number, number] = 1,
): BufferGeometry => setObjectPose(geo, { p: [...at], r: [...rot], s: scale });
/** 圆角方块。 */
const box = (w: number, h: number, d: number, bevel = 0.008): BufferGeometry =>
  makeRibbonGeometry(w, h, d, bevel);
/** 竖直圆柱（沿 y）。 */
const tube = (rTop: number, rBot: number, h: number, seg = 12): BufferGeometry =>
  makeTubeGeometry(rTop, rBot, h, seg);
/** 沿 z 的圆柱（枪管、灯筒）。 */
const tubeZ = (rTop: number, rBot: number, h: number, seg = 12): BufferGeometry =>
  setObjectPose(makeTubeGeometry(rTop, rBot, h, seg), { r: [HALF_PI, 0, 0] });
const sphere = (r: number, w = 14, h = 10): BufferGeometry => new SphereGeometry(r, w, h);
/** 从 a 到 b 的细杆。 */
const rod = (a: Vec3, b: Vec3, r: number, seg = 8): BufferGeometry => {
  const from = new Vector3(...a),
    to = new Vector3(...b),
    geo = makeTubeGeometry(r, r, from.distanceTo(to), seg),
    q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), to.clone().sub(from).normalize());
  return geo.applyMatrix4(
    new Matrix4().compose(from.add(to).multiplyScalar(0.5), q, new Vector3(1, 1, 1)),
  );
};

/** 直壁圆环（涵道、护圈）：截面是内半径 r0 到外半径 r1、高 h 的矩形，绕 y 轴车一圈，带一点倒角。 */
const ring = (r0: number, r1: number, h: number, seg = 40): BufferGeometry => {
  const c = Math.min(0.006, (r1 - r0) / 3, h / 4),
    y = h / 2;
  return new LatheGeometry(
    [
      [r0 + c, -y],
      [r1 - c, -y],
      [r1, -y + c],
      [r1, y - c],
      [r1 - c, y],
      [r0 + c, y],
      [r0, y - c],
      [r0, -y + c],
      [r0 + c, -y],
    ].map(([x, yy]) => new Vector2(x, yy)),
    seg,
  );
};

// ---------------------------------------------------------------------------------------------
// 探照机（空中）

/** 机臂末端（电机）离机身中心的距离：X 形，四个电机在对角线上。 */
const ARM = 0.3;

/** 骨骼和部件的位置（机身中心为原点）。rotors 也给坠毁时甩出旋翼碎片用。 */
export const SPOTTER_LAYOUT = {
  rotors: [
    [ARM, 0.05, ARM],
    [-ARM, 0.05, ARM],
    [ARM, 0.05, -ARM],
    [-ARM, 0.05, -ARM],
  ],
  /** 云台挂在机头下面。 */
  gimbal: [0, -0.085, 0.17],
  ball: [0, -0.05, 0],
  lamp: [0, 0, 0.03],
  gun: [0, -0.085, -0.04],
  /** 枪口：gun 骨骼 + 枪管末端。 */
  muzzle: [0, -0.085, 0.26],
  /** 传感器（眼）：机头正面。 */
  eye: [0, 0.02, 0.235],
} as const;

/**
 * 探照机的命中体：一个扁椭球，中心比机身原点低 yOffset，水平半径 radius，竖直半轴 radius / yScale。
 * 水平方向在涵道高度盖到涵道中线外侧，竖直方向从起落架到涵道顶。
 */
export const SPOTTER_HIT = { radius: 0.58, yScale: 2.7, yOffset: 0.04 } as const;

export function buildSpotter(): RigBuild {
  const L = SPOTTER_LAYOUT,
    rig = new RigBuilder(),
    extra = new RigBuilder(),
    bone = (name: string, parent: string, at: readonly number[]): void => {
      rig.bone(name, parent, at[0] ?? 0, at[1] ?? 0, at[2] ?? 0);
      extra.bone(name, parent, at[0] ?? 0, at[1] ?? 0, at[2] ?? 0);
    },
    part = (
      slot: string,
      boneName: string,
      geo: BufferGeometry,
      tint: readonly number[],
      shade = true,
    ) => rig.add(slot, boneName, geo, tint, shade);
  bone('root', '', [0, 0, 0]);
  bone('body', 'root', [0, 0, 0]);
  L.rotors.forEach((at, i) => bone(`rotor${i}`, 'body', at));
  bone('gimbalYaw', 'body', L.gimbal);
  bone('ball', 'gimbalYaw', L.ball);
  bone('lamp', 'ball', L.lamp);
  bone('gun', 'body', L.gun);
  bone('strobeG', 'body', [0, 0, 0]);
  bone('strobeR', 'body', [0, 0, 0]);
  bone('strobeW', 'body', [0, 0, 0]);

  // 机身：浅灰上壳（前低后高的两块）+ 深色腹舱，倒角大
  part('shell', 'body', pose(box(0.27, 0.08, 0.44, 0.032), [0, 0.035, -0.01]), C.paleShell);
  part('shell', 'body', pose(box(0.21, 0.05, 0.24, 0.024), [0, 0.09, -0.05]), C.paleShell);
  part('metal', 'body', pose(box(0.2, 0.06, 0.36, 0.02), [0, -0.025, 0]), C.charcoal);
  // 分件缝和电池盖
  part('metal', 'body', pose(box(0.2, 0.004, 0.006, 0.002), [0, 0.0755, 0.1]), C.charcoal);
  part('metal', 'body', pose(box(0.16, 0.004, 0.006, 0.002), [0, 0.1155, -0.06]), C.charcoal);
  part('metal', 'body', pose(box(0.1, 0.008, 0.1, 0.003), [0, 0.118, -0.08]), C.darkShell);
  // 机头：深色玻璃面 + 眼
  part('metal', 'body', pose(box(0.16, 0.05, 0.03, 0.012), [0, 0.02, 0.2]), C.charcoal);
  part(
    'lens',
    'body',
    pose(sphere(0.02, 12, 8), [L.eye[0], L.eye[1], L.eye[2] - 0.012], [0, 0, 0], [1, 1, 0.5]),
    C.white,
    false,
  );
  for (const x of [-0.05, 0.05]) {
    part('metal', 'body', pose(sphere(0.011, 8, 6), [x, 0.02, 0.216]), C.steel);
  }
  // 安全橙只点在机尾两角
  for (const x of [-0.1, 0.1]) {
    part('shell', 'body', pose(box(0.04, 0.012, 0.05, 0.004), [x, 0.072, -0.19]), C.hazard);
  }
  // 起落架：两条细滑橇
  for (const x of [-0.09, 0.09]) {
    part('metal', 'body', rod([x, -0.05, 0.08], [x * 1.25, -0.13, 0.08], 0.007), C.charcoal);
    part('metal', 'body', rod([x, -0.05, -0.1], [x * 1.25, -0.13, -0.1], 0.007), C.charcoal);
    part(
      'metal',
      'body',
      rod([x * 1.25, -0.13, 0.12], [x * 1.25, -0.13, -0.14], 0.009),
      C.darkShell,
    );
  }
  // 四条浅色机臂、涵道（浅色厚环 + 深色内唇，前两个涵道顶上一圈安全橙标出机头方向）、电机、两叶桨
  L.rotors.forEach(([x, y, z], i) => {
    const rotorBone = `rotor${i}`,
      out = Math.atan2(x, z),
      reach = Math.hypot(x, z) - 0.15;
    part(
      'shell',
      'body',
      pose(
        box(0.05, 0.028, reach - 0.08, 0.012),
        [Math.sin(out) * (0.08 + reach) * 0.5, 0.03, Math.cos(out) * (0.08 + reach) * 0.5],
        [0, out, 0],
      ),
      C.paleShell,
    );
    part('shell', 'body', pose(ring(0.142, 0.17, 0.065), [x, y, z]), C.paleShell);
    part('metal', 'body', pose(ring(0.136, 0.143, 0.05), [x, y, z]), C.charcoal);
    if (z > 0) {
      part('shell', 'body', pose(ring(0.168, 0.172, 0.012), [x, y + 0.02, z]), C.hazard);
    }
    // 涵道里的电机座：三根撑臂挂在涵道上
    part('metal', 'body', pose(tube(0.03, 0.034, 0.045, 14), [x, y - 0.02, z]), C.charcoal);
    for (let k = 0; k < 3; k += 1) {
      const a = out + Math.PI + (k - 1) * 2.1;
      part(
        'metal',
        'body',
        rod([x, y - 0.03, z], [x + Math.sin(a) * 0.14, y - 0.02, z + Math.cos(a) * 0.14], 0.006),
        C.charcoal,
      );
    }
    part('metal', rotorBone, tube(0.014, 0.014, 0.025, 8), C.steel);
    for (const a of [0, Math.PI]) {
      part(
        'metal',
        rotorBone,
        pose(
          box(0.13, 0.004, 0.026, 0.002),
          [Math.cos(a) * 0.065, 0.014, -Math.sin(a) * 0.065],
          [0, a, 0.1],
        ),
        C.charcoal,
      );
    }
    const disc = new RingGeometry(0.02, 0.135, 28, 1);
    disc.rotateX(-HALF_PI);
    extra.add('disc', 'body', pose(disc, [x, y + 0.016, z]), [1, 1, 1], false);
  });
  // 航行灯：右前红、左前绿（在电机舱外侧），机尾顶上白
  const [fr, fl] = [L.rotors[0], L.rotors[1]];
  part(
    'glow',
    'strobeR',
    pose(sphere(0.01, 8, 6), [fr[0] + 0.035, fr[1] - 0.02, fr[2] + 0.02]),
    [10, 0.4, 0.2],
    false,
  );
  part(
    'glow',
    'strobeG',
    pose(sphere(0.01, 8, 6), [fl[0] - 0.035, fl[1] - 0.02, fl[2] + 0.02]),
    [0.3, 9, 1],
    false,
  );
  part('glow', 'strobeW', pose(sphere(0.01, 8, 6), [0, 0.116, -0.14]), [9, 9, 9], false);
  // 云台：机头下的 U 形吊架、球舱、探照灯
  part('metal', 'body', pose(box(0.07, 0.03, 0.06, 0.01), [0, -0.06, 0.17]), C.charcoal);
  part('metal', 'gimbalYaw', pose(tube(0.03, 0.03, 0.02, 14), [0, -0.01, 0]), C.charcoal);
  for (const x of [-0.052, 0.052]) {
    part('metal', 'gimbalYaw', pose(box(0.012, 0.06, 0.03, 0.004), [x, -0.045, 0]), C.darkShell);
  }
  part('shell', 'ball', sphere(0.045, 16, 12), C.paleShell);
  part(
    'metal',
    'ball',
    pose(tube(0.047, 0.047, 0.012, 16), [0, 0, 0], [0, 0, HALF_PI]),
    C.charcoal,
  );
  part('metal', 'lamp', pose(tubeZ(0.034, 0.03, 0.05, 16), [0, 0, 0]), C.charcoal);
  part('glow', 'lamp', pose(tubeZ(0.028, 0.028, 0.004, 16), [0, 0, 0.026]), C.lampGlow, false);
  {
    const cone = new ConeGeometry(1.25, 9, 20, 6, true);
    cone.translate(0, -9 / 2, 0);
    cone.rotateX(-HALF_PI);
    extra.add('cone', 'lamp', cone, [1, 1, 1], false);
  }
  // 腹下一根横梁，两端各一支短枪，夹在云台两侧（俯仰时不会扎进云台）
  part('metal', 'gun', pose(box(0.2, 0.03, 0.08, 0.008), [0, 0.015, 0]), C.darkShell);
  for (const x of [-0.078, 0.078]) {
    part('metal', 'gun', pose(box(0.034, 0.03, 0.1, 0.006), [x, -0.008, 0.03]), C.charcoal);
    part('metal', 'gun', pose(tubeZ(0.007, 0.007, 0.22, 8), [x, -0.008, 0.18]), C.steel);
    part('metal', 'gun', pose(tubeZ(0.01, 0.01, 0.02, 8), [x, -0.008, 0.29]), C.charcoal);
  }
  const main = rig.build(['shell', 'metal', 'glow', 'lens']);
  main.extra = extra.build(['disc', 'cone']);
  return main;
}

// ---------------------------------------------------------------------------------------------
// 扑击机（地面）

/**
 * 机身和腿的尺寸，步态 IK 和命中判定都读它（actors.ts）。腿是三节：髋部外展（abd）→ 大腿 → 小腿，
 * 脚掌半径 footR；stand 是机身骨骼离地高度。
 */
export const LURCHER_DIMS = {
  stand: 0.62,
  thighLen: 0.36,
  shinLen: 0.4,
  /** 外展关节到大腿根的横向距离。 */
  l0: 0.07,
  hipX: 0.24,
  hipY: -0.06,
  hipZ: 0.36,
  footX: 0.44,
  footZ: [0.42, 0.42, -0.44, -0.44],
  legs: ['FL', 'FR', 'RL', 'RR'],
  side: [1, -1, 1, -1],
  fore: [1, 1, -1, -1],
  footR: 0.06,
};

/**
 * 扑击机的命中体：弱点是面罩（head 骨骼）处的球；身体是两段沿前后方向的胶囊，
 * 上面一段包住机身，下面一段在机身高度的 lowerAt 处包住腿根。deadBodyY 是倒地后机身骨骼离地的高度（底盘贴地）。
 * 上段胶囊前端只到机身中心前 front 米：再长就把弱点球整个包进去，射线先打到身体。
 */
export const LURCHER_HIT = {
  weakRadius: 0.14,
  back: 0.42,
  front: 0.22,
  upperY: 0.02,
  upperR: 0.26,
  lowerAt: 0.45,
  lowerR: 0.25,
  deadBodyY: 0.12,
} as const;

/** 关节作动器：深色圆柱，两端浅色端盖。沿 x（俯仰轴）或 z（外展轴）。 */
const actuator = (
  part: (slot: string, bone: string, geo: BufferGeometry, tint: readonly number[]) => void,
  boneName: string,
  at: Vec3,
  axis: 'x' | 'z',
  r: number,
  len: number,
): void => {
  const along = (geo: BufferGeometry, offset: number): BufferGeometry =>
    axis === 'z'
      ? pose(geo, [at[0], at[1], at[2] + offset], [HALF_PI, 0, 0])
      : pose(geo, [at[0] + offset, at[1], at[2]], [0, 0, HALF_PI]);
  part('metal', boneName, along(tube(r, r, len, 16), 0), C.charcoal);
  for (const end of [-1, 1]) {
    part(
      'shell',
      boneName,
      along(tube(r * 0.82, r * 0.82, 0.012, 16), end * (len / 2 + 0.004)),
      C.paleShell,
    );
  }
};

export function buildLurcher(): RigBuild {
  const D = LURCHER_DIMS,
    rig = new RigBuilder(),
    part = (
      slot: string,
      boneName: string,
      geo: BufferGeometry,
      tint: readonly number[],
      shade = true,
    ) => rig.add(slot, boneName, geo, tint, shade);
  rig.bone('root', '', 0, 0, 0);
  rig.bone('body', 'root', 0, D.stand, 0);
  rig.bone('neck', 'body', 0, -0.04, 0.46);
  rig.bone('head', 'neck', 0, 0, 0.1);
  rig.bone('turret', 'body', 0, 0.14, 0.12);
  rig.bone('gun', 'turret', 0, 0.06, 0.02);
  rig.bone('antenna', 'body', -0.13, 0.12, -0.36);
  rig.bone('beacon', 'body', 0.13, 0.115, -0.38);
  for (let i = 0; i < 4; i += 1) {
    const leg = D.legs[i] ?? 'FL',
      side = D.side[i] ?? 1,
      fore = D.fore[i] ?? 1;
    rig.bone(`abd${leg}`, 'body', side * D.hipX, D.hipY, fore * D.hipZ);
    rig.bone(`thigh${leg}`, `abd${leg}`, side * D.l0, 0, 0);
    rig.bone(`shin${leg}`, `thigh${leg}`, 0, -D.thighLen, 0);
  }

  // 机身：浅灰倒角上壳 + 深色底盘，前后黑色防撞条
  part('shell', 'body', pose(box(0.4, 0.15, 0.84, 0.04), [0, 0.035, 0]), C.paleShell);
  // 两侧加高的设备舱，让机身分出层次
  for (const side of [-1, 1]) {
    part(
      'shell',
      'body',
      pose(box(0.06, 0.11, 0.46, 0.026), [side * 0.2, 0.02, -0.04]),
      C.paleShell,
    );
    part(
      'metal',
      'body',
      pose(box(0.062, 0.006, 0.462, 0.002), [side * 0.2, -0.02, -0.04]),
      C.charcoal,
    );
  }
  part('metal', 'body', pose(box(0.34, 0.1, 0.8, 0.025), [0, -0.06, 0]), C.charcoal);
  for (const z of [-0.43, 0.43]) {
    part('metal', 'body', pose(box(0.34, 0.07, 0.05, 0.02), [0, 0, z]), C.darkShell);
  }
  // 顶面：两道分件缝、中间的检修盖（四颗螺钉）、两条载荷导轨
  for (const z of [-0.2, 0.26]) {
    part('metal', 'body', pose(box(0.3, 0.004, 0.007, 0.002), [0, 0.1105, z]), C.charcoal);
  }
  part('shell', 'body', pose(box(0.2, 0.01, 0.3, 0.005), [0, 0.116, -0.04]), C.paleShell);
  part('metal', 'body', pose(box(0.208, 0.004, 0.308, 0.002), [0, 0.1115, -0.04]), C.charcoal);
  for (const x of [-0.085, 0.085]) {
    for (const z of [-0.175, 0.095]) {
      part('metal', 'body', pose(tube(0.007, 0.007, 0.004, 8), [x, 0.122, z]), C.steel);
    }
    part(
      'metal',
      'body',
      pose(box(0.018, 0.02, 0.56, 0.004), [x * 1.55, 0.116, -0.02]),
      C.darkShell,
    );
  }
  // 侧面：散热格栅、状态灯条、提手
  for (const side of [-1, 1]) {
    for (const z of [-0.08, -0.03, 0.02]) {
      part(
        'metal',
        'body',
        pose(box(0.006, 0.05, 0.03, 0.002), [side * 0.231, 0.002, z - 0.12]),
        C.charcoal,
      );
    }
    part(
      'glow',
      'body',
      pose(box(0.004, 0.012, 0.1, 0.002), [side * 0.2015, 0.06, 0.3]),
      [3.2, 3.4, 3.6],
      false,
    );
    part(
      'metal',
      'body',
      rod([side * 0.23, 0.05, -0.24], [side * 0.255, 0.05, -0.21], 0.008),
      C.steel,
    );
    part(
      'metal',
      'body',
      rod([side * 0.255, 0.05, -0.21], [side * 0.255, 0.05, -0.09], 0.008),
      C.steel,
    );
    part(
      'metal',
      'body',
      rod([side * 0.255, 0.05, -0.09], [side * 0.23, 0.05, -0.06], 0.008),
      C.steel,
    );
    // 安全橙：前角包边
    part(
      'shell',
      'body',
      pose(box(0.05, 0.016, 0.07, 0.005), [side * 0.165, 0.113, 0.36]),
      C.hazard,
    );
  }
  // 机尾：电池舱盖
  part('metal', 'body', pose(box(0.22, 0.08, 0.012, 0.004), [0, 0.03, -0.425]), C.darkShell);

  // 面罩（弱点）：浅色框里一块深色玻璃，中间一条按威胁变色的光带，两侧两颗小镜头
  part('shell', 'head', box(0.32, 0.12, 0.08, 0.025), C.paleShell);
  part('metal', 'head', pose(box(0.28, 0.08, 0.02, 0.012), [0, 0, 0.038]), C.charcoal);
  part('lens', 'head', pose(box(0.18, 0.014, 0.008, 0.003), [0, 0.005, 0.05]), C.white, false);
  for (const x of [-0.105, 0.105]) {
    part(
      'lens',
      'head',
      pose(sphere(0.013, 10, 6), [x, -0.018, 0.05], [0, 0, 0], [1, 1, 0.5]),
      C.white,
      false,
    );
  }

  // 炮塔：导轨上的底座、俯仰支架、短双管炮
  part('metal', 'turret', pose(tube(0.07, 0.08, 0.04, 18), [0, -0.02, 0]), C.charcoal);
  part('shell', 'turret', pose(tube(0.072, 0.072, 0.008, 18), [0, 0.004, 0]), C.paleShell);
  for (const x of [-0.06, 0.06]) {
    part('metal', 'turret', pose(box(0.014, 0.07, 0.06, 0.004), [x, 0.04, 0]), C.darkShell);
  }
  part('shell', 'gun', box(0.1, 0.07, 0.18, 0.016), C.paleShell);
  part('metal', 'gun', pose(box(0.102, 0.008, 0.17, 0.002), [0, -0.012, 0]), C.charcoal);
  part('shell', 'gun', pose(box(0.03, 0.016, 0.05, 0.004), [0.03, 0.04, -0.04]), C.hazard);
  for (const x of [-0.022, 0.022]) {
    part('metal', 'gun', pose(tubeZ(0.011, 0.011, 0.3, 10), [x, -0.004, 0.24]), C.steel);
    part('metal', 'gun', pose(tubeZ(0.016, 0.016, 0.03, 10), [x, -0.004, 0.39]), C.charcoal);
  }
  // 天线（短桩 + 细鞭）和尾灯
  part('metal', 'antenna', tube(0.016, 0.02, 0.025, 10), C.charcoal);
  part('metal', 'antenna', pose(tube(0.003, 0.005, 0.3, 6), [0, 0.16, 0]), C.charcoal);
  part(
    'glow',
    'beacon',
    pose(new SphereGeometry(0.018, 12, 8, 0, Math.PI * 2, 0, HALF_PI), [0, 0.004, 0]),
    [6, 2.2, 0.4],
    false,
  );
  part('metal', 'beacon', pose(tube(0.022, 0.024, 0.01, 12), [0, 0, 0]), C.charcoal);

  // 腿：每个关节同一种作动器模块，厚实的浅色连杆（外侧一道安全橙），小腿上段包壳，圆胶脚
  for (let i = 0; i < 4; i += 1) {
    const leg = D.legs[i] ?? 'FL',
      side = D.side[i] ?? 1,
      abd = `abd${leg}`,
      thigh = `thigh${leg}`,
      shin = `shin${leg}`,
      tx = side * 0.014;
    actuator(part, abd, [0, 0, 0], 'z', 0.06, 0.13);
    actuator(part, thigh, [tx, 0, 0], 'x', 0.066, 0.1);
    part(
      'shell',
      thigh,
      pose(box(0.085, D.thighLen * 0.82, 0.125, 0.036), [tx, -D.thighLen * 0.5, 0]),
      C.paleShell,
    );
    part(
      'metal',
      thigh,
      pose(box(0.087, 0.006, 0.127, 0.002), [tx, -D.thighLen * 0.62, 0]),
      C.charcoal,
    );
    part(
      'shell',
      thigh,
      pose(box(0.006, D.thighLen * 0.42, 0.03, 0.002), [
        tx + side * 0.044,
        -D.thighLen * 0.42,
        0.02,
      ]),
      C.hazard,
    );
    actuator(part, thigh, [tx, -D.thighLen, 0], 'x', 0.054, 0.09);
    // 步态 IK 把小腿末端（shinLen）放在地面上，脚球坐在那一点上
    const footR = 0.05,
      footY = -D.shinLen + footR;
    part('shell', shin, pose(box(0.07, 0.2, 0.085, 0.03), [0, -0.12, 0.006]), C.paleShell);
    part('metal', shin, rod([0, -0.2, 0], [0, footY + footR * 0.5, 0], 0.022, 10), C.darkShell);
    part('metal', shin, pose(sphere(footR, 14, 10), [0, footY, 0]), C.charcoal);
    part('metal', shin, pose(tube(0.03, 0.034, 0.02, 12), [0, footY + footR * 0.95, 0]), C.steel);
  }
  return rig.build(['shell', 'metal', 'glow', 'lens']);
}
