/**
 * 枪口焰（敌人开火时）。
 *
 * 真实的枪口焰分三段：
 * - 一次焰：枪口里冲出来的高温燃气，贴着枪口很小一团，最亮最白；
 * - 中间焰：燃气冲出去膨胀、在激波（马赫盘）后面又被压热，沿枪管方向一串成锥形的橙色火团；
 * - 二次焰：富含一氧化碳和氢气的燃气和空气混合后再烧，在前面几十厘米外，大、暗红、半透明，只有一部分枪弹会有。
 * 都只亮一两帧。颜色按火焰温度的黑体色，亮度按和火花一样的刻度乘燃气的发射率（薄的火焰发射率低）。
 * 之后留一缕枪烟。
 */
import { lerp } from '../../core/prelude';
import { EMBER_REF_K } from './layer';
import { Frame } from './atlas';
import { emberColor, type ParticleStore, RADIANCE } from './store';

type Vec = { x: number; y: number; z: number };
type Range = readonly [number, number];
interface Stage {
  /** 火焰温度（K）、发射率。 */
  kelvin: number;
  emissivity: number;
  /** 离枪口多远（m）、半径（m）：scale 为 1 时，从这一段的头到尾。 */
  at: Range;
  radius: Range;
  /** 亮几帧。 */
  frames: Range;
  /** 用图集的哪一格：一次焰是圆的光点，往外的火团用烟团的轮廓（一鼓一鼓的）。 */
  lumpy: boolean;
}

const FRAME_S = 1 / 60;
/**
 * 三段。尺寸按步枪的高速摄影：一次焰贴着枪口几厘米，中间焰沿枪管方向十几到三十几厘米、粗约十厘米，
 * 二次焰在半米上下、直径半米左右。一次焰的燃气又热又密，光学上是厚的（发射率近 1）；越往外越薄。
 */
const PRIMARY: Stage = {
  kelvin: 2_300,
  emissivity: 0.9,
  at: [0.02, 0.02],
  radius: [0.05, 0.05],
  frames: [1, 1],
  lumpy: false,
};
const INTERMEDIATE: Stage = {
  kelvin: 1_900,
  emissivity: 0.45,
  at: [0.06, 0.35],
  radius: [0.05, 0.12],
  frames: [1, 2],
  lumpy: true,
};
const SECONDARY: Stage = {
  kelvin: 1_750,
  emissivity: 0.15,
  at: [0.35, 0.6],
  radius: [0.18, 0.3],
  frames: [2, 3],
  lumpy: true,
};
/** 中间焰是几团（每发随机，形状每发都不一样）。 */
const LOBES: Range = [3, 5];
/** 每团的大小、温度随机差多少（燃气湍流，一团和一团不一样）。 */
const SIZE_JITTER = 0.2;
const HEAT_JITTER = 0.05;
/** 有二次焰的比例：要看装药，消焰的弹药几乎没有，普通弹药三成左右。 */
const SECONDARY_ODDS = 0.35;
/**
 * 枪烟：燃气带出来的烟从枪口前 15 cm 起，剩一点往前冲的速度（m/s，枪口的燃气一米内就停下，
 * 烟团的阻力 1/s，再往前漂不到一米），半径按枪的大小。
 */
const SMOKE = { at: 0.15, speed: 0.8, size: 0.25 };

export const createMuzzle = (
  glow: ParticleStore,
  between: (a: number, b: number) => number,
  puff: (pos: Vec, vel: Vec, size: number) => void,
) => {
  /** 一团火：这一段里 s（0–1）的位置，随机转一个角度、随机一格烟团轮廓。 */
  const flame = (pos: Vec, dir: Vec, scale: number, stage: Stage, s: number) => {
    const f = glow.f,
      at = lerp(stage.at[0], stage.at[1], s) * scale,
      radius =
        lerp(stage.radius[0], stage.radius[1], s) *
        scale *
        between(1 - SIZE_JITTER, 1 + SIZE_JITTER),
      // 寿命取帧数减半帧：每个粒子至少画一次，到寿命那一帧就收走，正好亮这么多帧
      frames = Math.round(between(stage.frames[0], stage.frames[1])),
      c = emberColor(stage.kelvin * between(1 - HEAT_JITTER, 1 + HEAT_JITTER), EMBER_REF_K),
      k = RADIANCE * stage.emissivity,
      i = glow.spawn(
        pos.x + dir.x * at,
        pos.y + dir.y * at,
        pos.z + dir.z * at,
        (frames - 0.5) * FRAME_S,
        radius,
      );
    f.r[i] = c[0] * k;
    f.g[i] = c[1] * k;
    f.b[i] = c[2] * k;
    f.rot[i] = between(0, 2 * Math.PI);
    f.fadeIn[i] = 0;
    glow.u.frame[i] = stage.lumpy
      ? Frame.Smoke + Math.floor(between(0, Frame.SmokeVariants))
      : Frame.Glow;
  };

  /** 开一枪：枪口在 pos，朝 dir（单位向量），scale 是枪的大小（1 约是步枪）。 */
  return (pos: Vec, dir: Vec, scale = 1) => {
    flame(pos, dir, scale, PRIMARY, 0);
    const lobes = Math.round(between(LOBES[0], LOBES[1]));
    for (let k = 0; k < lobes; k += 1)
      flame(pos, dir, scale, INTERMEDIATE, (k + between(0, 1)) / lobes);
    if (between(0, 1) < SECONDARY_ODDS) flame(pos, dir, scale, SECONDARY, between(0, 1));
    const at = SMOKE.at * scale;
    puff(
      { x: pos.x + dir.x * at, y: pos.y + dir.y * at, z: pos.z + dir.z * at },
      { x: dir.x * SMOKE.speed, y: dir.y * SMOKE.speed, z: dir.z * SMOKE.speed },
      SMOKE.size * scale,
    );
  };
};
