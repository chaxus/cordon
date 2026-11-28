/**
 * 货轮的主尺度、船形和颜色（world/cargo-ship*.ts 共用）。
 *
 * 按一条 120 m 级的集装箱支线船定：总长 120 m，型宽 20 m，型深 10 m；靠泊时空载压载，吃水 3 m，主甲板离水面 7 m，
 * 设计吃水（约 6 m）以下的红色防污漆露出水面一大截。货舱在船中，五个 40 尺舱位和一个 20 尺舱位，上层建筑和机舱在船尾。
 *
 * 坐标：世界坐标，船头朝 +z（码头这一头），右舷靠码头（−x 那侧）。沿船长用 u 表示：船尾封板 u = 0，船头 u = 120，
 * 世界 z = SHIP.sternZ + u。船形是解析式，不是站位表：
 * - 横截面：平底，舭部半径 1.6 m 的圆角，往上直舷；
 * - 船头：平行中体到 u 84 为止，再往前按幂函数收进船首柱；上面的水线丰满（外飘），下面的瘦；首柱前倾；
 *   水下一个球鼻艏（单独的椭球）；
 * - 船尾：方尾，封板底在吃水线以上；封板以下的船底沿着一条往前收的线收进尾鳍，下面是舵和螺旋桨；
 * - 舷弧：船中平直，往船头翘 1.2 m、往船尾翘 0.4 m；甲板中间拱起 0.2 m。u 106 往前是艏楼（甲板高出 2.4 m，
 *   外圈 1.1 m 舷墙），u 8 往后是船尾系泊甲板（外圈 1 m 舷墙）。
 */
import type { PropBuilder, RGB } from '../props/kit';
import type { BufferGeometry } from '../three/binds';
import { QUAY } from './quay';

/** 主尺度。 */
export const SHIP = {
  /** 船中线的 x（码头的约定，岸桥小车也停在这里）。 */
  x: QUAY.shipX,
  /** 船尾封板的 z；船长。 */
  sternZ: -125,
  length: 120,
  /** 半宽，型深，吃水（压载）。 */
  half: 10,
  depth: 10,
  draft: 3,
  /** 舭部圆角半径。 */
  bilge: 1.6,
  /** 平行中体的前后端（u）。 */
  parallel: [30, 84] as const,
  /** 艏楼从哪里开始（u），比主甲板高多少，舷墙多高。 */
  /** 甲板中线比舷边高多少（梁拱）。 */
  camber: 0.2,
  forecastle: { from: 106, rise: 2.4, bulwark: 1.1 },
  /** 船尾系泊甲板的舷墙：到哪里为止（u，生活楼后壁），多高。 */
  poop: { to: 8, bulwark: 1.0 },
  /** 首柱：吃水线处、甲板处、龙骨处的 u。 */
  stem: { water: 116.5, top: 120, keel: 114 },
  /** 方尾封板底的高（世界 y）；封板以下船底收进尾鳍的那条线在龙骨处的 u。 */
  transomY: 1.2,
  runKeel: 26,
} as const;
/** 龙骨底、吃水线、主甲板（船中舷边）的世界 y。 */
export const WATERLINE = QUAY.sea;
export const KEEL = WATERLINE - SHIP.draft;
export const DECK = KEEL + SHIP.depth;
/** 船底防污漆的上沿、黑色水线带的上沿（设计吃水上下）。 */
export const PAINT = { antifoul: 1.5, bootTop: 2.2 };

/** 世界 z ↔ 沿船长的 u。 */
export const zOf = (u: number) => SHIP.sternZ + u;

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** 主甲板的舷弧（船中 0，往船头翘 1.2 m，往船尾翘 0.4 m）。 */
const sheer = (u: number) => 1.2 * clamp01((u - 70) / 50) ** 2 + 0.4 * clamp01((40 - u) / 40) ** 2;
/** u 处甲板的高（艏楼那段是艏楼甲板）。 */
export const deckAt = (u: number) =>
  DECK + sheer(u) + (u >= SHIP.forecastle.from ? SHIP.forecastle.rise : 0);
/** u 处船壳的上沿（艏楼、船尾系泊甲板那两段到舷墙顶）。 */
export const shellTop = (u: number) =>
  deckAt(u) +
  (u >= SHIP.forecastle.from ? SHIP.forecastle.bulwark : u < SHIP.poop.to ? SHIP.poop.bulwark : 0);

/** y 高处首柱前缘的 u：吃水线以上往前倾到甲板，以下往后收到龙骨。 */
export const stemU = (y: number) => {
  const { water, top, keel } = SHIP.stem;
  return y >= WATERLINE
    ? water + (top - water) * clamp01((y - WATERLINE) / (shellTop(top) - WATERLINE)) ** 1.3
    : water - (water - keel) * clamp01((WATERLINE - y) / (WATERLINE - KEEL)) ** 1.5;
};
/** 封板底以下的深度比例（封板底 0，龙骨 1）。 */
const belowTransom = (y: number) => clamp01((SHIP.transomY - y) / (SHIP.transomY - KEEL));
/** y 高处船体最后面的 u：封板底以上是封板（u 0），以下的船底往前收，到龙骨是 runKeel；在封板底处连续。 */
export const sternU = (y: number) => SHIP.runKeel * belowTransom(y) ** 0.7;

/** 船中横截面在 y 高处的半宽（平底、舭部圆角、直舷）。 */
const midHalf = (y: number) => {
  const { half, bilge } = SHIP,
    d = y - KEEL;
  return d >= bilge ? half : half - bilge + Math.sqrt(Math.max(0, bilge ** 2 - (bilge - d) ** 2));
};

/** 船头的收缩系数：上面的水线丰满（外飘），下面的瘦。 */
const foreFactor = (u: number, y: number) => {
  const from = SHIP.parallel[1],
    t = clamp01((u - from) / Math.max(1e-6, stemU(y) - from)),
    hy = clamp01((y - KEEL) / (shellTop(SHIP.length) - KEEL)),
    p = 1.7 + 0.9 * hy,
    q = 0.8 - 0.35 * hy;
  return (1 - t ** p) ** q;
};
/** 船尾的收缩系数：封板以上收到封板宽（甲板处 0.82、封板底 0.55），封板以下收进尾鳍。 */
const aftFactor = (u: number, y: number) => {
  const to = SHIP.parallel[0],
    r = 0.55 + 0.27 * clamp01((y - SHIP.transomY) / (DECK - SHIP.transomY)),
    above = r + (1 - r) * (1 - (1 - clamp01(u / to)) ** 2.2);
  if (y >= SHIP.transomY) return above;
  // 封板底以下：按封板底那条水线往里收，越往下收得越早；刚到封板底下时指数趋于 0，和封板底那条水线接上
  const k = belowTransom(y),
    s0 = sternU(y);
  return above * clamp01((u - s0) / Math.max(1e-6, to - s0)) ** (0.55 * Math.min(1, 4 * k));
};

/** 船壳在 (u, y) 处的半宽；u 先夹到船头、船尾的边界上（边界以外的点收在首柱、尾端上，三角形退化掉）。 */
export const halfBreadth = (u: number, y: number) => {
  const uu = Math.min(stemU(y), Math.max(sternU(y), u));
  return midHalf(y) * foreFactor(uu, y) * aftFactor(uu, y);
};
/** u 处、离中线 dx 的甲板面高（含梁拱）：甲板上的设备都坐在这上面。 */
export const deckTop = (u: number, dx: number) => {
  const y = deckAt(u),
    w = halfBreadth(u, y);
  return y + SHIP.camber * (1 - Math.min(1, (dx / Math.max(w, 1e-6)) ** 2));
};
/** 把 u 夹到 y 高处船体的前后边界里。 */
export const clampU = (u: number, y: number) => Math.min(stemU(y), Math.max(sternU(y), u));

/**
 * 货舱：每个舱位的中心 u 和长度（五个 40 尺、船头一个 20 尺）。舱位之间 1 m 是绑扎桥。
 * 第二个舱位的中心在 u 49（世界 z −76），正对 QC 08 的吊具。
 */
export const BAYS = [
  { u: 35.8, len: 12.2, rows: 7 },
  { u: 49, len: 12.2, rows: 7 },
  { u: 62.2, len: 12.2, rows: 7 },
  { u: 75.4, len: 12.2, rows: 7 },
  { u: 88.6, len: 12.2, rows: 7 },
  { u: 98.8, len: 6.1, rows: 5 },
] as const;
/** 舱口：围板到甲板以上多高，舱盖多厚；每列箱占 2.5 m 宽（舱口半宽 = 列数 × 1.25）。 */
export const HATCH = { coaming: 1.3, cover: 0.45, pitch: 2.5 };
/** 导缆孔：船头艏楼舷墙上两处、船尾系泊甲板舷墙上两处（u、离甲板多高）。缆绳从这里出去。 */
export const FAIRLEADS = [
  { u: 117.6, dy: 0.6 },
  { u: 108.8, dy: 0.6 },
  { u: 6.9, dy: 0.5 },
  { u: 0.8, dy: 0.5 },
] as const;
/** 上层建筑（生活楼）的前后（u）：后面接船尾的系泊甲板和自由降落救生艇，前面是第一个舱位前的通道。 */
export const HOUSE = { u0: 8, u1: 22 };

/** 颜色。船壳是深绿色，船底红色防污漆，中间一道黑色水线带；上层建筑白色，烟囱公司色（深绿底、白带、黑顶）。 */
export const HULL_GREEN: RGB = [0.07, 0.15, 0.11];
export const ANTIFOUL: RGB = [0.5, 0.13, 0.1];
export const BOOT_TOP: RGB = [0.07, 0.07, 0.075];
export const DECK_GREY: RGB = [0.2, 0.22, 0.21];
export const HOUSE_WHITE: RGB = [0.93, 0.93, 0.91];
export const UNTINTED: RGB = [1, 1, 1];
/** 船上没有"贴地"的暗：吃水线不是地面。 */
export const CLEAN = { ground: 0, streaks: 0.3 };
/** 船壳、舱盖的做旧：雨水冲下来的竖向锈迹，零星一点锈斑。 */
export const WEATHERED = {
  ground: 0,
  streaks: 0.45,
  blotch: 0.06,
  blotchColor: [0.4, 0.27, 0.18] as RGB,
};

/** 船名、船籍港、IMO 号（虚构）。 */
export const NAME = { ship: 'HALDEN TRADER', port: 'MONROVIA', imo: 'IMO 9604418' };

/** 船上喷的字（船名、吃水数字、编号）。 */
export const PAINTED_TEXT = { color: 'white', font: 'sans' };
/** 甲板照明灯的颜色（HDR，偏暖的白）。 */
export const DECK_LAMP = [5, 4.7, 4];
/** 几个文件都用的零件材质：镀锌钢、深色钢。 */
export const galv = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('steel_galv', geo, [0.9, 0.9, 0.92], CLEAN);
export const dark = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('steel_dark', geo, UNTINTED, CLEAN);
