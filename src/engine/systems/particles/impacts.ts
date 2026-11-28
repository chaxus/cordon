/**
 * 弹着点：子弹打在什么上，按材料断裂、变形的方式归类出效果，再加打中敌人的两种（机身、弱点）。
 *
 * | 类别 | 材料标签 | 表现 |
 * | --- | --- | --- |
 * | 脆性矿物 | concrete、asphalt、stone、brick，没列到的都算这一类 | 浅坑和裂纹，崩出渣子和石粉 |
 * | 薄金属 | metal、rust、paint（集装箱的波纹板 1.6–2 mm） | 打穿的小孔、崩掉一圈漆；火花 |
 * | 厚金属 | gunmetal、hull、steel | 凹坑、坑底磨亮；更多火花 |
 * | 木头 | wood、plank、pallet | 顺纹撕开的孔，木刺、木屑 |
 * | 织物 | rope、tarp、fabric | 撕开的小口、几丝纤维 |
 * | 橡胶 | rubber、tire | 小口子 |
 * | 塑料 | plastic、polymer | 小口子，崩几粒碎屑 |
 * | 玻璃 | glass | 星形裂纹，玻璃碴顺着子弹往前飞 |
 * | 水 | water、积水 | 水花和水柱 |
 * | 泥土 | dirt、sand、gravel | 深色的坑，土块和尘 |
 *
 * 碎屑的方向：正着打时沿表面法线崩出来，擦着打时偏向子弹反弹的方向（斜着打的弹坑，喷出物顺着子弹往前）。
 */
import { Frame } from './atlas';
import type { DebrisKind } from './debris';
import type { DecalKind } from './decals';
import { between } from './sample';
import { Mode, emberColor, kelvinHex, type ParticleStore } from './store';

type Vec = { x: number; y: number; z: number };
type RGB = readonly [number, number, number];

export type ImpactClass =
  | 'mineral'
  | 'metalThin'
  | 'metalThick'
  | 'wood'
  | 'fabric'
  | 'soft'
  | 'plastic'
  | 'glass'
  | 'water'
  | 'dirt';

/** 材料标签归到哪一类（标签可以带后缀，如 wood_pallet、paint_blue）。 */
export const classify = (surface: string): ImpactClass => {
  const s = surface.toLowerCase(),
    is = (...names: string[]) => names.some((n) => s === n || s.startsWith(`${n}_`));
  if (is('water', 'puddle')) return 'water';
  if (is('glass', 'window')) return 'glass';
  if (is('gunmetal', 'hull', 'steel')) return 'metalThick';
  if (is('metal', 'rust', 'paint', 'container')) return 'metalThin';
  if (is('wood', 'plank', 'pallet')) return 'wood';
  if (is('rope', 'tarp', 'fabric', 'cloth', 'canvas')) return 'fabric';
  if (is('rubber', 'tire', 'tyre')) return 'soft';
  if (is('plastic', 'polymer')) return 'plastic';
  if (is('dirt', 'sand', 'gravel', 'soil', 'mud')) return 'dirt';
  return 'mineral';
};

/**
 * 电弧：等离子体约 7,000 K。它看上去偏蓝紫，是氮、氧和金属蒸气的谱线，不是黑体色；这里只取黑体色的白偏蓝。
 * 亮度：物理上远超显示范围（通道本身比 2,000 K 的火花亮几千倍），色调映射以后早就是纯白，取 150：
 * 再亮只会让泛光糊满半个屏幕。
 */
const ARC_K = 7_000;
const ARC_RADIANCE = 150;
/**
 * 打坏的电路短路时接触时通时断：每次起弧持续 10–30 ms，0.3 s 里重新起弧几次，一闪一闪的。
 * 起弧的次数、每次多久（s）、间隔（s）。
 */
const ARC_STRIKES = [3, 6] as const;
const ARC_LIFE = 0.025;
const ARC_GAP = [0.03, 0.09] as const;
/** 金属上的闪光：火花刚飞出时约 1,900 K 的黄白，亮 20 ms（和撞击的那一下闪光一样短）。 */
const SPARK_FLASH_K = 1_900;
const SPARK_FLASH_S = 0.02;

/** 弹着点要用到的其他特效。 */
export interface ImpactDeps {
  glow: ParticleStore;
  rand: () => number;
  sparks: (pos: Vec, normal: Vec, count: number) => void;
  dust: (pos: Vec, normal: Vec, scale: number, rgb: RGB) => void;
  smoke: (
    pos: Vec,
    o: { size: number; life: number; rise: number; rgb: RGB; count: number; alpha: number },
  ) => void;
  splash: (pos: Vec, scale: number, jet: boolean) => void;
  decal: (pos: Vec, normal: Vec, kind: DecalKind, dir: Vec | null) => void;
  debris: (
    kind: DebrisKind,
    pos: Vec,
    toward: Vec,
    o: { count: number; speed: readonly [number, number]; half?: number },
  ) => void;
  /** 一下闪光（点光源）：颜色（0xRRGGBB）、亮度、照多远（m）、多久（s）。 */
  flash: (pos: Vec, color: number, intensity: number, distance: number, duration: number) => void;
}

/** 一次撞击的几何：撞在 p，表面法线 n，子弹方向 dir，碎屑主要飞的方向 out。 */
interface Hit {
  p: Vec;
  n: Vec;
  dir: Vec;
  out: Vec;
}

/** 在 a 和 b 之间按 t 插值再归一。 */
const lean = (a: Vec, b: Vec, t: number): Vec => {
  const x = a.x + (b.x - a.x) * t,
    y = a.y + (b.y - a.y) * t,
    z = a.z + (b.z - a.z) * t,
    l = Math.hypot(x, y, z) || 1;
  return { x: x / l, y: y / l, z: z / l };
};

export const createImpacts = (deps: ImpactDeps) => {
  const { rand } = deps,
    pick = (a: number, b: number) => Math.round(between(rand, a, b)),
    arcRGB = emberColor(ARC_K, ARC_K).map((c) => c * ARC_RADIANCE),
    arcHex = kelvinHex(ARC_K),
    sparkHex = kelvinHex(SPARK_FLASH_K),
    // 还没起的弧：位置、法线、什么时候起
    pending: { p: Vec; n: Vec; at: number }[] = [];
  let time = 0,
    // 点光源一共只有几盏，枪口焰、爆炸也要用：弹着点同时最多亮一盏，上一盏灭了才亮下一盏
    lightUntil = -1;

  const light = (p: Vec, color: number, intensity: number, distance: number, duration: number) => {
    if (time < lightUntil) return;
    lightUntil = time + duration;
    deps.flash(p, color, intensity, distance, duration);
  };

  /** 一次起弧：从 p 出发三道折线（每道三段，每段随机拐），蓝白。 */
  const arc = (p: Vec, n: Vec) => {
    const glow = deps.glow,
      f = glow.f;
    for (let bolt = 0; bolt < 3; bolt += 1) {
      let { x, y, z } = p;
      for (let seg = 0; seg < 3; seg += 1) {
        const len = between(rand, 0.03, 0.08),
          dx = n.x * 0.5 + (rand() - 0.5) * 1.6,
          dy = n.y * 0.5 + (rand() - 0.5) * 1.6,
          dz = n.z * 0.5 + (rand() - 0.5) * 1.6,
          l = Math.hypot(dx, dy, dz) || 1,
          ex = x + (dx / l) * len,
          ey = y + (dy / l) * len,
          ez = z + (dz / l) * len,
          i = glow.spawn((x + ex) / 2, (y + ey) / 2, (z + ez) / 2, ARC_LIFE, 0.0025);
        f.nx[i] = ex - x;
        f.ny[i] = ey - y;
        f.nz[i] = ez - z;
        f.r[i] = arcRGB[0]!;
        f.g[i] = arcRGB[1]!;
        f.b[i] = arcRGB[2]!;
        f.fadeIn[i] = 0;
        glow.u.mode[i] = Mode.Segment;
        glow.u.frame[i] = Frame.Line;
        x = ex;
        y = ey;
        z = ez;
      }
    }
  };

  /** 面罩：深色玻璃碎、火花，里面的电路一闪一闪地起弧（亮一盏灯，从第一次起弧亮到最后一次）。 */
  const weak = ({ p, n, out }: Hit) => {
    deps.debris('glass', p, out, { count: 7, speed: [2, 7], half: 0.9 });
    deps.sparks(p, n, 6);
    const at = { x: p.x, y: p.y, z: p.z },
      normal = { x: n.x, y: n.y, z: n.z };
    let t = time;
    for (let k = pick(ARC_STRIKES[0], ARC_STRIKES[1]); k > 0; k -= 1) {
      pending.push({ p: at, n: normal, at: t });
      t += between(rand, ARC_GAP[0], ARC_GAP[1]);
    }
    light(at, arcHex, 3, 2.5, t - time);
  };

  /** 复合外壳：崩出浅色碎片和白色粉末，下面是金属骨架，夹几颗火花。 */
  const body = ({ p, out }: Hit) => {
    deps.debris('composite', p, out, { count: 5, speed: [3, 9], half: 0.8 });
    deps.smoke(p, {
      size: 0.3,
      life: 0.9,
      rise: 0.2,
      rgb: [0.85, 0.85, 0.82],
      count: 2,
      alpha: 0.35,
    });
    deps.sparks(p, out, 3);
  };

  /** 每类材料的效果。 */
  const RECIPES: Record<ImpactClass, (h: Hit) => void> = {
    water: ({ p }) => deps.splash(p, 1, true),
    metalThin: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_metal', dir);
      deps.sparks(p, out, pick(10, 16));
      // 崩掉的漆和锈：一小撮粉
      deps.dust(p, n, 0.25, [0.4, 0.3, 0.25]);
      light(p, sparkHex, 2, 1.5, SPARK_FLASH_S);
    },
    metalThick: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_metal_thick', dir);
      deps.sparks(p, out, pick(14, 22));
      light(p, sparkHex, 3, 2, SPARK_FLASH_S);
    },
    wood: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_wood', dir);
      deps.debris('wood', p, out, { count: pick(4, 7), speed: [3, 9], half: 0.7 });
      // 木屑：浅黄的细粉
      deps.dust(p, n, 0.45, [0.6, 0.5, 0.36]);
    },
    fabric: ({ p, n, dir }) => {
      deps.decal(p, n, 'bullet_fabric', dir);
      deps.dust(p, n, 0.2, [0.5, 0.48, 0.42]);
    },
    soft: ({ p, n, dir }) => {
      deps.decal(p, n, 'bullet_soft', dir);
      deps.dust(p, n, 0.15, [0.12, 0.12, 0.12]);
    },
    plastic: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_soft', dir);
      deps.debris('plastic', p, out, { count: 3, speed: [2, 6] });
    },
    glass: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_glass', dir);
      // 玻璃碴大多顺着子弹往前（穿过去的那一面），一些往回崩
      deps.debris('glass', p, lean(dir, n, 0.2), { count: 6, speed: [2, 8], half: 0.6 });
      deps.debris('glass', p, out, { count: 3, speed: [1, 4], half: 0.9 });
      deps.dust(p, n, 0.2, [0.8, 0.82, 0.82]);
    },
    dirt: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_dirt', dir);
      deps.debris('dirt', p, lean(n, out, 0.5), { count: 5, speed: [2, 7], half: 0.6 });
      deps.dust(p, n, 1.4, [0.36, 0.29, 0.21]);
    },
    // 风化的混凝土反照率约 0.35–0.45，崩出来的粉比表面新、浅一点
    mineral: ({ p, n, dir, out }) => {
      deps.decal(p, n, 'bullet_concrete', dir);
      deps.debris('concrete', p, out, { count: pick(4, 7), speed: [3, 12], half: 0.8 });
      deps.dust(p, n, 1, [0.45, 0.44, 0.41]);
    },
  };

  return {
    /**
     * 一发子弹打在 p（n 是表面的法线，dir 是子弹飞的方向，都是单位向量）。
     * enemy：打中的是敌人（'body' 机身、'weak' 弱点面罩），这时不看 surface。
     */
    hit(p: Vec, n: Vec, surface: string, dir: Vec, enemy: 'body' | 'weak' | null) {
      const dn = dir.x * n.x + dir.y * n.y + dir.z * n.z,
        // 入射角的余弦（正着打是 1，擦着打接近 0）；碎屑从法线往反弹方向偏，擦得越斜偏得越多
        cosI = Math.min(1, Math.max(0, -dn)),
        bounce = { x: dir.x - 2 * dn * n.x, y: dir.y - 2 * dn * n.y, z: dir.z - 2 * dn * n.z },
        h: Hit = { p, n, dir, out: lean(n, bounce, 1 - cosI) };
      if (enemy === 'weak') weak(h);
      else if (enemy === 'body') body(h);
      else RECIPES[classify(surface)](h);
    },
    /** 推进 dt 秒，起该起的弧（在粒子层 step 之前调用，短短一下的弧才画得出来）。 */
    update(dt: number) {
      time += dt;
      for (let i = pending.length - 1; i >= 0; i -= 1) {
        const a = pending[i]!;
        if (a.at > time) continue;
        arc(a.p, a.n);
        pending.splice(i, 1);
      }
    },
    clear() {
      pending.length = 0;
      lightUntil = -1;
    },
  };
};
