/**
 * 爆炸：游戏里炸的是无人机、四足机的电池和弹药（小装药），按真实的样子分几段。
 *
 * 尺寸和时间都按 Hopkinson–Cranz 立方根标度：同样的爆炸现象，长度和时间都和装药质量的立方根成正比。
 * - 闪光：起爆的一瞬间，白炽（约 3,500 K）的一团，只亮一两帧；
 * - 火球：爆轰产物（CO、H₂、碳）和空气混着后燃，约 2,000 K；0.2 kg TNT 当量的火球直径约 2 m（爆轰产物在这个温度下
 *   约 5 m³/kg，0.2 kg 是 1 m³ 上下，再加后燃）；后燃持续 0.1–0.3 s，亮的那段约 0.1 s，0.3 s 左右冷到看不见；
 * - 冲击波：火球碰得到地面时，把地上的尘推成一圈往外扩的尘环；
 * - 破片：电池壳、弹药壳崩出的热钢片（8a 的火花，往上的锥里），加烧黑的碎块（8c 的碎块）；
 * - 烟：后燃烧完，剩下一团带碳黑的浓烟，翻滚上升、跟风走；
 * - 贴地爆炸：地上留焦痕（8c 的），残骸再冒一阵细烟（emitters.ts 的 smolder）。空中爆炸没有残骸，不冒。
 * - 灯：一盏，从闪光亮到火球烧完（点光源一共只有几盏，枪口焰、弹着点也要用）。
 * size 是装药的倍数：1 约是 0.2 kg TNT（一架无人机的电池加弹药）。
 */
import { Frame } from './atlas';
import type { DebrisBurst, DebrisKind } from './debris';
import type { DecalKind, DecalOptions } from './decals';
import { RADIANCE, Ramp, emberColor, kelvinHex, type ParticleStore } from './store';
import { between } from './sample';
import type { SmokeOptions } from './index';

type Vec = { x: number; y: number; z: number };

/**
 * 装药的范围（size）：最小是一架小无人机的电池（约 50 g TNT 当量，0.25），最大是一辆电动叉车的电池组
 * （约 1 kg，5）。
 */
const POWER = [0.25, 5] as const;
/** size 1 时的火球半径（m）、火球冷却的时间常数（s，按立方根放大；见上面后燃持续的时间）。 */
const FIREBALL_R = 1;
const FIREBALL_COOL = 0.3;
/** 闪光的温度（K）、亮多久（s）。 */
const FLASH_K = 3_500;
const FLASH_S = 0.03;
/** 火球的起始温度（K）、发射率（火球里有碳黑，比纯燃气亮）、看不见了的温度（K，暗红也没了）。 */
const FIREBALL_K = 2_000;
const FIREBALL_EMISSIVITY = 0.5;
const FIREBALL_GONE_K = 1_000;
/**
 * 尘环：冲击波推地上的尘。起始速度（m/s；按立方根标度，长度和时间一起放大，速度不变，推得远是因为尘环本身大、
 * 拖得久）、空气阻力（/s，size 1：推出两三个火球半径就停下）。
 */
const RING_SPEED = [6, 11] as const;
const RING_DRAG = 3;
/** 尘环几团：一圈按黄金角错开放（不成规则的齿）。 */
const RING_PUFFS = 14;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/**
 * 烟：size 1 时几团（按立方根放大）、颜色（碳黑的反照率只有几个百分点）、浓度、变稀的指数（碳黑多，长大了还不透）、
 * 往上浮的加速度（m/s²，热烟）、活多久（s）。
 */
const SMOKE_PUFFS = 13;
const SMOKE_RGB = [0.06, 0.056, 0.052] as const;
const SMOKE_ALPHA = 0.85;
const SMOKE_THIN = 0.5;
const SMOKE_RISE = [1.2, 2] as const;
const SMOKE_LIFE = [5, 9] as const;
/** 残骸冒烟多久（s，size 1；按立方根放大）。 */
const SMOLDER_S = 6;
/**
 * 灯：亮度按装药（发光的能量和装药成正比），size 1 时 100；照到火球半径的 10 倍（再远，和场景的光比起来可以不计）。
 * 颜色取火球的温度。
 */
const LIGHT = { intensity: 100, reach: 10 } as const;
/** 破片（热钢片）：size 1 时几片；碎片数和壳体的面积有关，按装药的 2/3 次方。 */
const FRAGMENTS = 24;
/** 地上的尘的颜色（风化的混凝土、沥青上的灰）。 */
const DUST_RGB = [0.4, 0.39, 0.37] as const;

interface ExplosionDeps {
  glow: ParticleStore;
  rand: () => number;
  smoke: (pos: Vec, o: SmokeOptions, floorY?: number) => void;
  sparks: (pos: Vec, normal: Vec, count: number) => void;
  debris: (kind: DebrisKind, pos: Vec, toward: Vec, o: DebrisBurst) => void;
  decal: (pos: Vec, n: Vec, kind: DecalKind, o: Omit<DecalOptions, 'rand'>) => void;
  /** p 正下方的地面高（很远就是一个很低的数）。 */
  floorBelow: (p: Vec) => number;
  /** 一下闪光（点光源）：颜色（0xRRGGBB）、亮度、照多远（m）、多久（s）。 */
  flash: (pos: Vec, color: number, intensity: number, distance: number, duration: number) => void;
  /** 残骸冒烟：在 pos 开一个 smolder，持续 ttl 秒，scale 是大小。 */
  smolder: (pos: Vec, ttl: number, scale: number) => void;
}

export const createExplosions = (deps: ExplosionDeps) => {
  const { glow, rand } = deps,
    f = glow.f,
    span = (a: number, b: number) => between(rand, a, b),
    flash = emberColor(FLASH_K, 2_000).map((c) => c * RADIANCE),
    lightHex = kelvinHex(FIREBALL_K),
    up = { x: 0, y: 1, z: 0 };

  /** 闪光：一团白炽的光，一两帧。 */
  const blast = (p: Vec, r: number) => {
    const i = glow.spawn(p.x, p.y, p.z, FLASH_S, 0.8 * r);
    f.r[i] = flash[0]!;
    f.g[i] = flash[1]!;
    f.b[i] = flash[2]!;
    f.fadeIn[i] = 0;
    glow.u.frame[i] = Frame.Glow;
  };

  /** 火球：几团一鼓一鼓的火（烟团的轮廓），从半个火球半径长到一个多，往上浮，按黑体冷下去。返回它烧多久。 */
  const fireball = (p: Vec, r: number, k: number) => {
    const lobes = 6 + Math.round(3 * rand()),
      cool = FIREBALL_COOL * k,
      // 冷到看不见要多久：牛顿冷却从 FIREBALL_K 往 300 K 降
      life = cool * Math.log((FIREBALL_K - 300) / (FIREBALL_GONE_K - 300));
    for (let n = 0; n < lobes; n += 1) {
      const a = rand() * 2 * Math.PI,
        out = 0.35 * r * Math.sqrt(rand()),
        i = glow.spawn(
          p.x + Math.cos(a) * out,
          p.y + 0.3 * r * rand(),
          p.z + Math.sin(a) * out,
          life * span(0.9, 1.3),
          0.5 * r,
        );
      f.size1[i] = r * span(1, 1.3);
      // 燃气往外推、往上浮，被空气拖住（按标度，速度不随装药变，拖住的时间按立方根放大）
      f.vx[i] = Math.cos(a) * span(1, 3);
      f.vz[i] = Math.sin(a) * span(1, 3);
      f.vy[i] = span(1, 3);
      f.fall[i] = -8;
      f.drag[i] = 3 / k;
      f.r[i] = f.g[i] = f.b[i] = RADIANCE * FIREBALL_EMISSIVITY;
      f.temp0[i] = FIREBALL_K * span(0.95, 1.05);
      f.cool[i] = cool * span(0.8, 1.2);
      f.rot[i] = rand() * 2 * Math.PI;
      f.spin[i] = span(-2, 2) / k;
      f.fadeIn[i] = 0;
      glow.u.ramp[i] = Ramp.Ember;
      glow.u.frame[i] = Frame.Smoke + Math.floor(rand() * Frame.SmokeVariants);
    }
    return life;
  };

  /** 尘环：贴着地面往外推的一圈尘，大小、推出去多远都按火球半径。 */
  const ring = (p: Vec, floorY: number, r: number, k: number) => {
    const start = rand() * 2 * Math.PI;
    for (let n = 0; n < RING_PUFFS; n += 1) {
      const a = start + n * GOLDEN_ANGLE,
        speed = span(RING_SPEED[0], RING_SPEED[1]);
      deps.smoke(
        { x: p.x + Math.cos(a) * 0.3 * r, y: floorY + 0.15, z: p.z + Math.sin(a) * 0.3 * r },
        {
          size: 0.6 * r,
          life: span(2, 3) * k,
          rise: 0.1,
          rgb: DUST_RGB,
          count: 1,
          alpha: 0.35,
          vel: { x: Math.cos(a) * speed, y: 0.4, z: Math.sin(a) * speed },
          drag: RING_DRAG / k,
        },
        floorY,
      );
    }
  };

  /** 烟：火球烧完就是一团同样大的烟（起始半径约 0.8 倍火球半径），之后翻滚着长到三四倍。 */
  const column = (p: Vec, floorY: number, r: number, k: number) => {
    for (let n = 0; n < Math.round(SMOKE_PUFFS * k); n += 1)
      deps.smoke(
        { x: p.x + span(-0.4, 0.4) * r, y: p.y + span(0, 0.8) * r, z: p.z + span(-0.4, 0.4) * r },
        {
          size: 2.2 * r,
          life: span(SMOKE_LIFE[0], SMOKE_LIFE[1]),
          rise: span(SMOKE_RISE[0], SMOKE_RISE[1]),
          rgb: SMOKE_RGB,
          count: 1,
          alpha: SMOKE_ALPHA,
          thin: SMOKE_THIN,
          vel: { x: span(-1, 1), y: span(1, 2.5), z: span(-1, 1) },
        },
        floorY,
      );
  };

  /** 在 p 炸一下，size 是装药的倍数（1 约 0.2 kg TNT）。 */
  return (p: Vec, size = 1) => {
    const power = Math.min(POWER[1], Math.max(POWER[0], size)),
      // 立方根标度：长度、时间都乘 k
      k = Math.cbrt(power),
      r = FIREBALL_R * k,
      floorY = deps.floorBelow(p),
      // 火球碰得到地面：贴地爆炸
      onGround = p.y - floorY < r;
    blast(p, r);
    const burn = fireball(p, r, k);
    deps.flash(p, lightHex, LIGHT.intensity * power, LIGHT.reach * r, burn);
    deps.sparks(p, up, Math.round(FRAGMENTS * power ** (2 / 3)));
    deps.debris('concrete', { x: p.x, y: Math.max(p.y, floorY + 0.1), z: p.z }, up, {
      count: Math.round(10 * power),
      speed: [5, 18 * Math.sqrt(power)],
      half: 1.3,
      rgb: [0.16, 0.15, 0.14],
      size: [0.01, 0.05],
    });
    column(p, floorY, r, k);
    if (!onGround) return;
    ring(p, floorY, r, k);
    deps.decal({ x: p.x, y: floorY, z: p.z }, up, 'scorch', { size: 2 * r });
    deps.smolder({ x: p.x, y: floorY + 0.05, z: p.z }, SMOLDER_S * k, r);
  };
};
