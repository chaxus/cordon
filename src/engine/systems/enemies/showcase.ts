/**
 * 敌人展示页（?show=enemies，开发用）：&eshow= 选看什么——
 * - both（默认）：一架探照机、一台扑击机，不动手，看模型和待机动作；
 * - spotter / lurcher：只看一种，近看；
 * - fight：三台扑击机、两架探照机在交战（看感知、找位置、开火）；
 * - dead：两种各打死一个，看坠毁、倒地。
 * &epre= 开场先推进几秒，&efreeze=1 之后不再推进。
 *
 * 相机不写死，按出生时场上敌人身体的包围球（reach.ts，按命中体，不含探照锥这类附加网格），
 * 从每种看法给的方位、俯角把整个球框进画面（横竖两个方向的视角里取窄的那个）。
 */
import { Box3, Sphere, Vector3 } from '../../three/binds';
import type { GameContext } from '../../context';
import { createEnemies } from './create';
import { ENEMY_REACH } from './reach';

type Enemies = Awaited<ReturnType<typeof createEnemies>>;
/** 从哪个方位看（度，0 是从 +z 往 −z 看，往右转为正）、俯角（度）、开场推进几秒（让待机动作、交战走起来）。 */
type View = { azimuth: number; elevation: number; preroll: number };

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const FRAME = 1 / 60;
const DEG = Math.PI / 180;
/** 框进画面时四周留的余量（包围球半径的倍数）；量不到包围球时按多大的球框（m）；相机没给视角时按多少度算。 */
const MARGIN = 1.2;
const FALLBACK_RADIUS = 2;
const FALLBACK_FOV = 50;

const run = (enemies: Enemies, seconds: number) => {
  for (let k = Math.round(seconds / FRAME); k > 0; k -= 1) enemies.update(FRAME);
};

/** 每种看法：出生哪些敌人，从哪看。 */
const SETUPS: Record<string, (e: Enemies) => View> = {
  spotter: (e) => {
    e.spawn('spotter', v(0, 1.5, 0), { passive: true, hover: 1.5, patrolRadius: 0, yaw: -0.4 });
    return { azimuth: 30, elevation: 8, preroll: 1.5 };
  },
  lurcher: (e) => {
    e.spawn('lurcher', v(0, 0, 0), {
      passive: true,
      yaw: -0.5,
      patrolLine: [v(-1, 0, 1), v(1, 0, -1)],
    });
    return { azimuth: 35, elevation: 18, preroll: 2 };
  },
  both: (e) => {
    e.spawn('lurcher', v(0.8, 0, 0.4), { passive: true, yaw: -0.6 });
    e.spawn('spotter', v(-1.2, 2.4, -1), { passive: true, hover: 2.4, patrolRadius: 0, yaw: -0.3 });
    return { azimuth: 20, elevation: 10, preroll: 2.5 };
  },
  fight: (e) => {
    // 一圈围着原点（玩家在 +z 那边），交战起来会往玩家那边挪
    for (const deg of [-50, 10, 70])
      e.spawn('lurcher', v(5 * Math.sin(deg * DEG), 0, -5 * Math.cos(deg * DEG)), {
        state: 'alert',
      });
    e.spawn('spotter', v(-4, 4, -5), { state: 'alert' });
    e.spawn('spotter', v(3.5, 5.5, -7), { state: 'alert' });
    return { azimuth: 25, elevation: 15, preroll: 5 };
  },
  dead: (e) => {
    const lurcher = e.spawn('lurcher', v(0.6, 0, 0), { passive: true, yaw: 0.4 }),
      spotter = e.spawn('spotter', v(-0.8, 2.5, -0.5), {
        passive: true,
        hover: 2.5,
        patrolRadius: 0,
      });
    run(e, 0.6);
    lurcher?.damage(999, lurcher.pos, v(-0.5, 0, -1).normalize(), 'body');
    spotter?.damage(999, spotter.pos, v(1, 0, 0), 'body');
    return { azimuth: 40, elevation: 28, preroll: 2.5 };
  },
};

/** 场上敌人身体的包围球（各自的身体球合起来）。 */
const bounds = (enemies: Enemies) => {
  const box = new Box3(),
    sphere = new Sphere(),
    center = new Vector3();
  for (const e of enemies.list) {
    const r = ENEMY_REACH[e.type];
    if (!r) continue;
    center.set(e.pos.x, e.pos.y + r.lift, e.pos.z);
    box.union(
      new Box3().setFromCenterAndSize(center, new Vector3(2, 2, 2).multiplyScalar(r.reach)),
    );
  }
  if (box.isEmpty()) sphere.set(v(0, 1, 0), FALLBACK_RADIUS);
  else box.getBoundingSphere(sphere);
  return sphere;
};

/** 从方位、俯角看过去，把整个包围球框进画面（竖直视角 fov、宽高比 aspect）的相机位置。 */
const frame = (sphere: Sphere, view: View, fovDeg: number, aspect: number) => {
  const halfV = (fovDeg * DEG) / 2,
    halfH = Math.atan(Math.tan(halfV) * aspect),
    dist = (sphere.radius * MARGIN) / Math.sin(Math.min(halfV, halfH)),
    az = view.azimuth * DEG,
    el = view.elevation * DEG,
    c = sphere.center;
  return {
    cam: [
      c.x + dist * Math.cos(el) * Math.sin(az),
      c.y + dist * Math.sin(el),
      c.z + dist * Math.cos(el) * Math.cos(az),
    ],
    target: [c.x, c.y, c.z],
  };
};

export const showcaseEnemies = async function showcaseEnemies(ctx: GameContext) {
  const enemies = await createEnemies(ctx),
    params = (ctx.params ?? {}) as { eshow?: string; epre?: string; efreeze?: string };
  (ctx as { enemies?: unknown }).enemies = enemies;
  const view = (SETUPS[params.eshow ?? 'both'] ?? SETUPS['both']!)(enemies),
    preroll =
      params.epre !== undefined && Number.isFinite(Number(params.epre))
        ? Number(params.epre)
        : view.preroll,
    frozen = Boolean(params.efreeze),
    camera = (ctx as { camera?: { fov?: number; aspect?: number } }).camera;
  // 按出生的位置取景（推进以前量）：交战时探照机会飞远，推进完再量相机会退得太远
  const shot = frame(bounds(enemies), view, camera?.fov ?? FALLBACK_FOV, camera?.aspect ?? 1);
  run(enemies, preroll);
  return {
    ...shot,
    update(dt: number): void {
      if (!frozen) enemies.update(dt);
    },
  };
};
