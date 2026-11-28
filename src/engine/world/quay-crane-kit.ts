/**
 * 岸桥吊机的尺寸、颜色和几个造型小工具（world/quay-crane*.ts 共用）。
 *
 * 按一台支线岸桥（feeder STS）定：轨距跟着码头的两条轨道（world/quay.ts 的 QUAY.rails，10 m）；
 * 两侧门腿前后相距 19 m，门架下净空宽；主梁底高 33 m；臂架放平在工作位置，伸出海侧轨道 45 m；后伸 12 m；
 * A 形塔架顶高约 55 m。
 * 坐标：x 是世界的 x（臂架方向，越大越往海里），y 朝上，z 是世界的 z（每台吊机按它的中心 zc 摆）。
 */
import type { BufferGeometry } from '../three/binds';
import { BufferAttribute, Matrix4, Vector3 } from '../three/binds';
import { box, cyl, type RGB, type V3 } from '../props/kit';
import { propSpec } from '../props/runtime';
import { QUAY } from './quay';

/** 主尺度。 */
export const CRANE = {
  land: QUAY.rails[0],
  sea: QUAY.rails[1],
  /** 同一条轨道上两条腿离吊机中心多远（沿 z）。 */
  legZ: 9.5,
  railTop: QUAY.railTop,
  /** 门腿：底部、顶部的截面边长；门腿顶（门架横梁底）高。 */
  leg: { bottom: 1.3, top: 1.0, topY: 31 },
  /** 门架横梁（沿 z 连起同一轨道上的两条腿）的高；下横梁（沿 x 连起陆侧、海侧腿）的高。 */
  portalH: 2,
  lowTieY: 15,
  /** 主梁：两根箱形梁中线离吊机中心的距离、宽、高、底高；后伸端、臂架铰点、臂架头的 x。 */
  girder: {
    z: 2.8,
    w: 1.1,
    h: 2.2,
    y: 33,
    back: QUAY.rails[0] - 12,
    hinge: QUAY.rails[1] + 1.2,
    tip: QUAY.rails[1] + 45,
  },
  /** 臂架头的梁高（铰点以外往外渐细）。 */
  tipH: 1.4,
  /** A 形塔架：前腿、后腿脚的 x，顶的 x、y、半宽。 */
  apex: { front: QUAY.rails[1], back: QUAY.rails[0] + 3.5, x: QUAY.rails[1] - 1.5, y: 55, z: 2.2 },
  /** 小车停在货轮中线上方。 */
  trolleyX: QUAY.shipX,
  /** 吊具抓着的箱子的箱顶高。 */
  boxTop: 22,
} as const;
/** 主梁顶（小车轨道底）高。 */
export const GIRDER_TOP = CRANE.girder.y + CRANE.girder.h;
/** 主梁外侧面离吊机中心多远。 */
export const GIRDER_OUT = CRANE.girder.z + CRANE.girder.w / 2;
/** 主梁外侧走道的格栅面高（梁底以上 0.4 m）。 */
export const WALK_Y = CRANE.girder.y + 0.4;
/** 门腿脚（平衡梁顶）的高：两级台车、平衡梁叠起来比轨顶高 1.6 m。 */
export const LEG_FOOT = CRANE.railTop + 1.6;
/** 门腿在 y 高处的截面边长（按收分）。 */
export const legWidth = (y: number) =>
  CRANE.leg.bottom +
  ((CRANE.leg.top - CRANE.leg.bottom) * (y - LEG_FOOT)) / (CRANE.leg.topY - LEG_FOOT);
/**
 * 塔腿和拉杆落脚的耳板：在走道外面（走道外沿在 GIRDER_OUT + 0.95），中心离吊机中心 LUG_Z；
 * 离得够远，塔腿内侧升到小车车顶的高度时还在小车车架（±(girder.z + 0.45)）外面。
 */
export const LUG_Z = GIRDER_OUT + 1.65;
/** 耳板中心的高（耳板坐在挑架顶上，挑架顶面就是走道格栅的底面）。 */
export const LUG_Y = WALK_Y - 0.03 + 0.3;
/** 40 尺箱的长、高、宽（道具的尺寸表）。 */
const [BOX_LEN, BOX_HEIGHT, BOX_W] = propSpec('container40');
export const BOX = { len: BOX_LEN, h: BOX_HEIGHT, w: BOX_W };
/** 小车：车轮半径，轮轴高（车轮压在 0.15 m 高的小车轨道上）；车架底就在轮轴高，起升钢丝绳从车架底垂下去。 */
export const TROLLEY = { wheelR: 0.3, axle: GIRDER_TOP + 0.15 + 0.3 };
/** 吊具各层的高差：旋锁箱底到吊具主梁中心、主梁中心到上架底、上架底到上架滑轮中心。 */
export const SPREADER = { lock: 0.43, head: 0.275, sheave: 0.8 };

/**
 * 两台吊机：一台在船头那一带（四组台车落在码头缆桩之间：缆桩在 z −22、−12、−2、9），有碰撞；
 * 一台在同一条船的尾部、生活楼后面（围栏外面，不建碰撞，码头的轨道铺不到那里，吊机自己带一段）。
 */
export const CRANE_SITES = {
  main: { zc: -7, id: 'QC 07', solid: true },
  second: { zc: -76, id: 'QC 08', solid: false },
} as const;
export type CraneSite = (typeof CRANE_SITES)[keyof typeof CRANE_SITES];

/** 颜色和做旧。UNTINTED 是不另外染色（材质本身已经是深色钢、玻璃、警示纹）。 */
export const STEEL_BLUE: RGB = [0.62, 0.72, 0.9];
export const YELLOW: RGB = [1, 0.95, 0.85];
export const WHITE: RGB = [0.95, 0.95, 0.96];
export const GALV: RGB = [0.9, 0.9, 0.92];
export const UNTINTED: RGB = [1, 1, 1];
export const CLEAN = { ground: 0, streaks: 0.25 };
/** 贴地的门腿、台车：贴地暗一点。 */
export const LOW = { ground: 0.35, groundH: 1.5, streaks: 0.35 };

/** 主梁在 x 处的梁高：铰点以内等高，臂架往外线性变细到臂架头。 */
export const girderH = (x: number) =>
  x <= CRANE.girder.hinge
    ? CRANE.girder.h
    : CRANE.girder.h +
      ((CRANE.tipH - CRANE.girder.h) * (x - CRANE.girder.hinge)) /
        (CRANE.girder.tip - CRANE.girder.hinge);
/** 主梁在 x 处的梁底高。 */
export const girderBottom = (x: number) => GIRDER_TOP - girderH(x);

const UP = new Vector3(0, 1, 0);
const ACROSS = new Vector3(1, 0, 0);

/** 杆 a→c 的截面方向：side 水平（竖杆时沿 x），normal 垂直于 side 和杆。 */
export const beamBasis = (a: V3, c: V3) => {
  const dir = new Vector3(...c).sub(new Vector3(...a)).normalize(),
    side = new Vector3().crossVectors(dir, Math.abs(dir.y) > 0.999 ? ACROSS.clone().cross(UP) : UP);
  if (side.lengthSq() < 1e-6) side.copy(ACROSS);
  side.normalize();
  return { dir, side, normal: new Vector3().crossVectors(side, dir) };
};

/** 两点之间的方截面杆：截面 w 沿 beamBasis 的 side，d 沿 normal。 */
export const beam = (a: V3, c: V3, w: number, d = w): BufferGeometry => {
  const { dir, side, normal } = beamBasis(a, c),
    from = new Vector3(...a),
    to = new Vector3(...c),
    len = from.distanceTo(to);
  const m = new Matrix4()
    .makeBasis(side, dir, normal)
    .setPosition(from.add(to).multiplyScalar(0.5));
  return box(w, len, d, Infinity).applyMatrix4(m);
};

/**
 * 竖着的方锥台（门腿）：底边 w0、顶边 w1、高 h，底面中心在 (x, y, z)。四个面是平的（法线按面算，不平滑）；
 * 贴图坐标按米（侧面 u 沿水平、v 沿高），和 box 一样，警示纹不会被拉长。
 */
export const taperBox = (w0: number, w1: number, h: number, [x, y, z]: V3): BufferGeometry => {
  const geo = cyl((w1 / 2) * Math.SQRT2, (w0 / 2) * Math.SQRT2, h, 4, false, 1)
    .rotateY(Math.PI / 4)
    .translate(x, y + h / 2, z)
    .toNonIndexed();
  geo.computeVertexNormals();
  const pos = geo.getAttribute('position'),
    nrm = geo.getAttribute('normal');
  if (!pos || !nrm) return geo;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 1) {
    const flat = Math.abs(nrm.getY(i)) > 0.5,
      alongZ = Math.abs(nrm.getX(i)) > Math.abs(nrm.getZ(i));
    uv[i * 2] = alongZ ? pos.getZ(i) : pos.getX(i);
    uv[i * 2 + 1] = flat ? pos.getZ(i) : pos.getY(i);
  }
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  return geo;
};

/** 吊具晃动的摆长：小车车架底到吊具上架滑轮中心。 */
export const ROPE_LEN =
  TROLLEY.axle - (CRANE.boxTop + SPREADER.lock + SPREADER.head + SPREADER.sheave);

/**
 * 吊具晃动：按单摆的固有频率 √(g / L) 摆，摆幅随一阵阵的风慢慢变大变小；phase 让两台错开。返回绕 x、z 的转角。
 */
export const spreaderSway = (t: number, phase: number) => {
  const w = Math.sqrt(9.81 / ROPE_LEN),
    gust = 0.55 + 0.45 * Math.sin(0.11 * t + phase * 1.7);
  return {
    x: 0.007 * gust * Math.sin(w * t + phase),
    z: 0.0045 * gust * Math.sin(w * 1.05 * t + phase + 1.2),
  };
};
