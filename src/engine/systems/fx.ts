/**
 * 特效模块：游戏里各处调用的特效接口（ctx.fx）、命中、脚步、落地这些事件的特效，和开发用的特效展示页。
 * 实际的特效都在 systems/particles/ 下，这里只接线：
 * 把接口的参数（颜色、可空的向量、老的种类名）转成粒子系统要的样子，点光源借给粒子系统用。
 */
import { BoxGeometry, Color, Group, Mesh, Vector3 } from '../three/binds';
import type { EngineModule, GameContext } from '../context';
import type { Material, Scene } from 'three';
import { GameEvents } from '../core/events';
import { createParticles, type SmokeOptions } from './particles';
import { DECALS, type DecalKind } from './particles/decals';
import { isEmitterKind, type BorrowedLight, type EmitterHandle } from './particles/emitters';
import { kelvinHex } from './particles/store';
import type { TracerOptions } from './particles/tracers';

type VecLike = { x: number; y: number; z: number };
type RGB = [number, number, number];
type Particles = ReturnType<typeof createParticles>;

interface SmokeOpts {
  size?: number;
  life?: number;
  rise?: number;
  color?: unknown;
  vel?: VecLike | null;
  count?: number;
  alpha?: number;
}
interface DebrisOpts {
  color?: unknown;
  mat?: string | { color?: unknown } | null;
  size?: number;
  speed?: number;
  normal?: VecLike | null;
  count?: number;
  spread?: number;
}
interface FlashOpts {
  scale?: number;
}
interface EmitterOpts {
  ttl?: number;
  scale?: number;
}
/** 渲染器的点光源池（render/light-pool.ts）：闪一下、借一盏常亮的。 */
interface LightPool {
  flash(pos: Vector3, color: number, intensity: number, distance: number, duration: number): void;
  acquire?: () => {
    light: {
      color: { set(color: number): void };
      distance: number;
      intensity: number;
      position: { set(x: number, y: number, z: number): void };
    };
    release(): void;
  } | null;
}

export interface FxApi {
  update: (dt: number) => void;
  clear: () => void;
  muzzleFlash: (pos: VecLike, dir: VecLike | null, opts?: FlashOpts) => void;
  tracer: (from: VecLike, to: VecLike, opts?: TracerOptions) => void;
  impact: (
    pos: VecLike,
    normal: VecLike | null,
    surface: string,
    dir: VecLike | null,
    from: unknown,
    part?: string | null,
  ) => void;
  sparks: (pos: VecLike, normal: VecLike | null, count?: number) => void;
  smoke: (pos: VecLike, opts?: SmokeOpts) => void;
  /** 扬尘（scale 越大越多越远，r、g、b 是尘的颜色）；返回这一点被太阳照到是 1、在阴影里是 0.2。 */
  dust: (
    pos: VecLike,
    normal: VecLike | null,
    scale?: number,
    r?: number,
    g?: number,
    b?: number,
  ) => 1 | 0.2;
  explosion: (pos: VecLike, size?: number) => void;
  /** 从 pos 以速度 vel（m/s）抛一颗弹壳。 */
  shell: (pos: VecLike, vel: VecLike) => void;
  splash: (pos: VecLike, scale?: number) => void;
  addEmitter: (pos: VecLike, kind?: string, opts?: EmitterOpts) => EmitterHandle;
  debris: (pos: VecLike, opts?: DebrisOpts) => void;
  decal: (pos: VecLike, normal: VecLike | null, kind?: string, size?: number | null) => void;
  wind: Vector3;
  root: Group;
  stats: () => Record<string, number>;
}

/**
 * 风：海在 +x 那边（world/sea.ts），白天吹海风，垂直于岸线从海上吹向陆地（往 −x 吹）。海风一般 2–5 m/s，取 2.5。
 * 烟、尘、水汽都跟着它飘。
 */
const WIND = new Vector3(-2.5, 0, 0);
/** 敌人枪口焰的灯：颜色取中间焰（约 1,900 K）的黑体色，亮一两帧（和中间焰一样长），照亮四五米内。 */
const MUZZLE_LIGHT = { kelvin: 1_900, intensity: 10, distance: 5, duration: 2 / 60 } as const;
/**
 * fx.debris 的默认值：敌人被打坏的零件、外壳碎片，几厘米大，崩出来每秒几米；不给块数时崩五块；一次最多 32 块
 * （碎块总共只放得下两百多块）。给的大小、速度是典型值，碎块在它上下 DEBRIS_SPREAD 倍里取。
 */
const DEBRIS = { size: 0.04, speed: 6, count: 5, max: 32 } as const;
const DEBRIS_SPREAD = 1.5;
/** fx.sparks 不给个数时：一颗子弹打在钢上崩出十来颗。 */
const SPARKS = 10;
/**
 * 脚踩进积水：水花溅起的高度和脚落下的速度的平方成正比；跑步时脚落地的速度约是走路的 1.5 倍，水花约高一倍。
 */
const STEP_SPLASH = { walk: 0.3, sprint: 0.65 } as const;
/**
 * 重重落地：游戏里原地跳一下落地约 6.5 m/s（重力 21 m/s²、跳 1 m 高，systems/input.ts），比这快三成（从约 1.7 m
 * 高处落下）才在干地上扬尘；尘的大小按超出的速度涨，到 LANDING_DUST_MAX 为止。
 */
const HARD_LANDING = 1.3 * Math.sqrt(2 * 21 * 1);
const LANDING_DUST_MAX = 1.2;
/**
 * 积水：只有贴着地面（和 player.ts 判断脚下积水用同一个高度）、朝上的面（法线和竖直的夹角在 45° 以内）才算。
 */
const PUDDLE_Y = 0.05;
const FACING_UP = Math.SQRT1_2;
const UP: VecLike = { x: 0, y: 1, z: 0 };
const ORIGIN: VecLike = { x: 0, y: 0, z: 0 };

const recordOf = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
/** 有 x、y、z 三个数的就当向量。 */
const vecOf = (value: unknown): VecLike | null => {
  const r = recordOf(value),
    x = r?.['x'],
    y = r?.['y'],
    z = r?.['z'];
  return typeof x === 'number' && typeof y === 'number' && typeof z === 'number'
    ? { x, y, z }
    : null;
};
/** 单位向量：v 为空或太短时取 fallback。 */
const unitOf = (out: Vector3, v: VecLike | null, fallback: VecLike) => {
  out.set(v?.x ?? fallback.x, v?.y ?? fallback.y, v?.z ?? fallback.z);
  if (out.lengthSq() < 1e-9) out.set(fallback.x, fallback.y, fallback.z);
  return out.normalize();
};
const scratchColor = new Color();
/** 颜色（0xRRGGBB、'#rrggbb'、[r, g, b]、three 的 Color 或 {r, g, b}）转成线性的 r、g、b；认不出返回 null。 */
const rgbOf = (value: unknown): RGB | null => {
  if (typeof value === 'number' || typeof value === 'string') {
    scratchColor.set(value);
    return [scratchColor.r, scratchColor.g, scratchColor.b];
  }
  const list = Array.isArray(value) ? value : null,
    rec = list ? null : recordOf(value),
    [r, g, b] = list ? [list[0], list[1], list[2]] : [rec?.['r'], rec?.['g'], rec?.['b']];
  return typeof r === 'number' && typeof g === 'number' && typeof b === 'number' ? [r, g, b] : null;
};
const lightPoolOf = (render: EngineModule | undefined): LightPool | null => {
  const pool = render?.['lightPool'];
  return pool && typeof pool === 'object' && typeof (pool as LightPool).flash === 'function'
    ? (pool as LightPool)
    : null;
};
/** fx.smoke 的选项转成粒子系统的：只带上给了的（不给的按粒子系统自己的默认值）。 */
const smokeOptionsOf = (opts: SmokeOpts): SmokeOptions => {
  const o: SmokeOptions = {},
    rgb = rgbOf(opts.color);
  if (opts.size) o.size = opts.size;
  if (opts.life) o.life = opts.life;
  if (opts.rise !== undefined) o.rise = opts.rise;
  if (rgb) o.rgb = rgb;
  if (opts.vel) o.vel = opts.vel;
  if (opts.count) o.count = opts.count;
  if (opts.alpha) o.alpha = opts.alpha;
  return o;
};

/** 命中、脚步、落地这些事件的特效。 */
const wireEvents = (ctx: GameContext, particles: Particles, impact: FxApi['impact']) => {
  const events = ctx.events;
  if (!events) return;
  // 积水：脚下（贴着地面）的那一格是不是积水
  const puddleAt = (p: VecLike) => {
    const isPuddle = recordOf(ctx.ground)?.['isPuddle'];
    return (
      p.y < PUDDLE_Y &&
      typeof isPuddle === 'function' &&
      isPuddle.call(ctx.ground, p.x, p.z) === true
    );
  };
  events.on(GameEvents.Impact, (payload) => {
    const e = recordOf(payload),
      point = vecOf(e?.['point']);
    if (!e || !point) return;
    const normal = vecOf(e['normal']),
      surface = typeof e['surface'] === 'string' ? e['surface'] : '',
      puddle = !e['enemy'] && (normal?.y ?? 1) > FACING_UP && puddleAt(point);
    impact(
      point,
      normal,
      puddle ? 'water' : surface,
      vecOf(e['dir']),
      e['enemy'],
      typeof e['part'] === 'string' ? e['part'] : null,
    );
  });
  const feet = (e: Record<string, unknown> | null) =>
    vecOf(e?.['pos']) ?? vecOf(recordOf(ctx.player)?.['pos']);
  // 脚步：只在水里、地上的积水里溅水
  events.on(GameEvents.PlayerStep, (payload) => {
    const e = recordOf(payload),
      pos = feet(e);
    if (!pos || !(e?.['surface'] === 'water' || puddleAt(pos))) return;
    particles.splash(pos, e?.['sprint'] ? STEP_SPLASH.sprint : STEP_SPLASH.walk);
  });
  // 落地：水里溅水；干地上落得重才扬一圈尘，按落地速度
  events.on(GameEvents.PlayerLand, (payload) => {
    const e = recordOf(payload),
      pos = feet(e),
      speed = Number(e?.['speed']) || 0;
    if (!pos) return;
    if (e?.['surface'] === 'water' || puddleAt(pos))
      particles.splash(pos, Math.min(1.2, 0.3 + 0.1 * speed));
    else if (speed >= HARD_LANDING)
      particles.dust(pos, UP, Math.min(LANDING_DUST_MAX, 0.4 + (speed - HARD_LANDING) / 4));
  });
};

async function createFx(ctx: GameContext): Promise<FxApi> {
  const scene = (ctx.scene ?? recordOf(ctx.render)?.['scene']) as Scene | undefined;
  if (!scene) throw new TypeError('[fx] needs a scene');
  const at = new Vector3(),
    n = new Vector3(),
    d = new Vector3(),
    muzzleHex = kelvinHex(MUZZLE_LIGHT.kelvin),
    flash = (p: VecLike, color: number, intensity: number, distance: number, duration: number) =>
      lightPoolOf(ctx.render)?.flash(at.set(p.x, p.y, p.z), color, intensity, distance, duration),
    borrow = (): BorrowedLight | null => {
      const held = lightPoolOf(ctx.render)?.acquire?.() ?? null;
      return held
        ? {
            set(color, intensity, distance, p) {
              held.light.color.set(color);
              held.light.intensity = intensity;
              held.light.distance = distance;
              held.light.position.set(p.x, p.y, p.z);
            },
            release: () => held.release(),
          }
        : null;
    },
    particles = createParticles({
      physics: ctx.physics,
      wind: WIND,
      // 弹壳和场景里的铜件用同一种黄铜；没有材质库（测试、展示页）时弹壳自己建一个
      shellMaterial: ctx.mats?.get('brass') ?? null,
      onShellBounce: (pos, surface) => ctx.events?.emit(GameEvents.ShellBounce, { pos, surface }),
      camera: () => ctx.camera?.position ?? null,
      flash,
      light: borrow,
    }),
    root = new Group();
  root.name = 'fx';
  root.add(particles.root);
  scene.add(root);

  const impact: FxApi['impact'] = (pos, normal, surface, dir, from, part = null) => {
    const nn = unitOf(n, normal, UP),
      // 没给子弹方向就当正着打
      dd = unitOf(d, dir, { x: -nn.x, y: -nn.y, z: -nn.z });
    particles.impact(pos, nn, surface, dd, from ? (part === 'weak' ? 'weak' : 'body') : null);
  };
  wireEvents(ctx, particles, impact);

  return {
    update: (dt) => particles.update(dt > 0 ? dt : 0, ctx.camera?.position ?? ORIGIN),
    clear: () => particles.clear(),
    muzzleFlash(pos, dir, opts = {}) {
      const scale = opts.scale || 1,
        dd = unitOf(d, dir, { x: 0, y: 0, z: -1 });
      particles.muzzle(pos, dd, scale);
      flash(
        {
          x: pos.x + dd.x * 0.2 * scale,
          y: pos.y + dd.y * 0.2 * scale,
          z: pos.z + dd.z * 0.2 * scale,
        },
        muzzleHex,
        MUZZLE_LIGHT.intensity * scale,
        MUZZLE_LIGHT.distance * scale,
        MUZZLE_LIGHT.duration,
      );
    },
    tracer: (from, to, opts) => particles.tracer(from, to, opts),
    impact,
    sparks: (pos, normal, count = SPARKS) => particles.sparks(pos, unitOf(n, normal, UP), count),
    smoke: (pos, opts = {}) => particles.smoke(pos, smokeOptionsOf(opts)),
    dust(pos, normal, scale = 1, r, g, b) {
      const rgb: RGB | undefined =
        r !== undefined && g !== undefined && b !== undefined ? [r, g, b] : undefined;
      return particles.dust(pos, unitOf(n, normal, UP), scale, rgb) ? 1 : 0.2;
    },
    explosion(pos, size = 1) {
      particles.explosion(pos, size);
      ctx.events?.emit(GameEvents.Explosion, { pos: new Vector3(pos.x, pos.y, pos.z), size });
    },
    shell: (pos, vel) => particles.shell(pos, vel),
    splash: (pos, scale = 1) => particles.splash(pos, scale),
    addEmitter: (pos, kind = 'steam', opts = {}) =>
      particles.emitter(
        pos,
        isEmitterKind(kind) ? kind : 'steam',
        opts.ttl ?? Infinity,
        opts.scale ?? 1,
      ),
    debris(pos, opts = {}) {
      const size = opts.size || DEBRIS.size,
        speed = opts.speed || DEBRIS.speed,
        mat = typeof opts.mat === 'string' ? ctx.mats?.get(opts.mat) : opts.mat;
      particles.debris('concrete', pos, unitOf(n, opts.normal ?? null, UP), {
        count: Math.min(opts.count || DEBRIS.count, DEBRIS.max),
        speed: [speed / DEBRIS_SPREAD, speed * DEBRIS_SPREAD],
        half: Math.min(Math.PI / 2, 0.8 * (opts.spread || 1)),
        rgb: rgbOf(opts.color) ?? rgbOf(recordOf(mat)?.['color']),
        size: [size / DEBRIS_SPREAD, size * DEBRIS_SPREAD],
      });
    },
    decal(pos, normal, kind = 'bullet_concrete', size = null) {
      // 老的种类名照收；不认识的按混凝土弹孔
      const k: DecalKind = Object.hasOwn(DECALS, kind) ? (kind as DecalKind) : 'bullet_concrete';
      particles.decal(pos, unitOf(n, normal, UP), k, { size });
    },
    wind: WIND,
    root,
    stats: () => ({
      ...particles.stats(),
      // 烟层、发光层、弹壳、两种碎块、弹孔
      drawCalls: 6,
    }),
  };
}

/**
 * 展示页的靶墙：材质、物理表面、位置（z）。靶墙沿 z 排成一排、正面朝 −x，射手和相机在 −x 那边。
 * （展示页没有关卡的灯光和天空，现在所有展示页的画面都偏暗、看不到太阳照着的面：渲染环境的问题，不在特效这里。）
 */
const TARGETS = [
  { mat: 'concrete', surface: 'concrete', z: 4.8 },
  { mat: 'paint_blue', surface: 'metal', z: 2.4 },
  { mat: 'steel_dark', surface: 'hull', z: 0 },
  { mat: 'wood_pallet', surface: 'wood', z: -2.4 },
  { mat: 'glass', surface: 'glass', z: -4.8 },
] as const;
/** 展示页：每秒几发（一个人点射）、每几发一发曳光弹、隔几秒炸一次、爆炸的大小范围。 */
const SHOW = { shotsPerSecond: 4, tracerEvery: 3, boomEvery: 5, boomSize: [0.6, 1.8] } as const;

/** 搭展示页的靶墙（墙和物理盒子）。 */
const buildTargets = (ctx: GameContext, mats: { get(name: string): unknown }, scene: Scene) => {
  const stage = new Group(),
    physics = ctx.physics as
      | { addBox?: (a: number[], b: number[], o: object) => void; build?: () => void }
      | undefined;
  stage.name = 'fx-showcase';
  for (const t of TARGETS) {
    const wall = new Mesh(new BoxGeometry(0.2, 2.4, 2), mats.get(t.mat) as Material);
    wall.position.set(0, 1.2, t.z);
    wall.castShadow = wall.receiveShadow = true;
    stage.add(wall);
    physics?.addBox?.([-0.1, 0, t.z - 1], [0.1, 2.4, t.z + 1], { surface: t.surface });
  }
  scene.add(stage);
  physics?.build?.();
};

/**
 * 特效展示页（?show=fx，开发用）：一排五种材料的靶墙轮流挨打（带曳光、枪口焰、弹壳），隔几秒一次爆炸，
 * 后面一排持续的烟火。&fxshow=impact | explosion 只看一种。
 * window.__setShot({ fxage, fxsize })：清掉、炸一下（fxsize 默认 1）、推进 fxage 秒后定格（之后不再推进，
 * 同机位对比用）。
 */
const showcaseFx = function showcaseFx(ctx: GameContext) {
  const fx = ctx.fx as FxApi | undefined,
    mats = ctx.mats,
    scene = ctx.scene;
  if (!fx || !mats || !scene) throw new TypeError('[fx] showcase needs fx, mats and scene');
  buildTargets(ctx, mats, scene);
  const mode = String(recordOf(ctx.params)?.['fxshow'] || 'all'),
    rand = Math.random,
    shooter = new Vector3(-9, 1.5, 0),
    hit = new Vector3(),
    boomAt = new Vector3(-4, 0.3, 0),
    // 定格以后游戏循环里的 fx.update 什么也不做；展示页自己用 advance 推进
    advance = fx.update;
  let frozen = false;
  fx.update = (dt) => {
    if (!frozen) advance(dt);
  };
  const lightShow = () => {
    if (mode !== 'explosion')
      (['steam', 'smolder', 'embers', 'fire', 'drip'] as const).forEach((kind, k) =>
        fx.addEmitter({ x: -2, y: kind === 'drip' ? 3 : 0.02, z: 7 - 3.5 * k }, kind),
      );
  };
  lightShow();

  let shotTimer = 0,
    shots = 0,
    boomTimer = mode === 'explosion' ? 1 : SHOW.boomEvery;
  const shoot = () => {
    const t = TARGETS[Math.floor(rand() * TARGETS.length)]!;
    hit.set(-0.1, 0.3 + rand() * 1.8, t.z + (rand() - 0.5) * 1.6);
    const dir = hit.clone().sub(shooter).normalize();
    fx.muzzleFlash(shooter, dir, { scale: 0.9 });
    fx.tracer(shooter, hit, { tracer: shots++ % SHOW.tracerEvery === 0 });
    fx.shell(
      { x: shooter.x, y: shooter.y - 0.05, z: shooter.z + 0.1 },
      { x: rand() - 0.5, y: 1.5 + rand(), z: 2 + rand() },
    );
    ctx.events?.emit(GameEvents.Impact, {
      point: hit.clone(),
      normal: new Vector3(-1, 0, 0),
      surface: t.surface,
      dir,
      enemy: null,
    });
  };
  const prevShot = window.__setShot;
  window.__setShot = (shot): void => {
    if (shot && shot['fxage'] !== undefined) {
      frozen = false;
      fx.clear();
      lightShow();
      fx.explosion(boomAt, Number(shot['fxsize'] ?? 1));
      // 按 120 Hz 的步子推进到要的时刻（和游戏里一样一帧一帧地算，结果和帧率无关）
      const age = Number(shot['fxage']),
        steps = Math.round(age * 120);
      for (let k = 0; k < steps; k += 1) advance(1 / 120);
      frozen = true;
    }
    prevShot?.(shot);
  };
  return {
    cam: mode === 'explosion' ? [-14, 2.2, 0] : [-9.5, 1.8, 0],
    target: mode === 'explosion' ? [-4, 1.8, 0] : [0, 1.1, 0],
    update(dt: number): void {
      if (frozen) return;
      if (mode !== 'explosion' && (shotTimer -= dt) <= 0) {
        shotTimer += 1 / SHOW.shotsPerSecond;
        shoot();
      }
      if (mode !== 'impact' && (boomTimer -= dt) <= 0) {
        boomTimer += SHOW.boomEvery;
        fx.explosion(boomAt, SHOW.boomSize[0] + rand() * (SHOW.boomSize[1] - SHOW.boomSize[0]));
      }
    },
  };
};

const fxModule = {};

export { createFx, showcaseFx, fxModule };
