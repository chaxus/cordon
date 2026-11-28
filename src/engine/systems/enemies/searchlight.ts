/**
 * 探照机的探照灯：离相机最近的一架探照机，把它云台下的灯照到地上（借一盏点光源放在光斑那里）。
 * 只有一盏：点光源一共只有几盏，离玩家最近的那架最要紧。
 *
 * 跟随快慢、光斑退多少、照空放多远）都沿用既有数值，9c 重做探照机时带同机位对比图重定。
 */
import { Vector3 } from '../../three/binds';

export interface PooledLight {
  light?: {
    color: { setRGB(r: number, g: number, b: number): void };
    distance: number;
    position: Vector3;
    intensity: number;
  };
}
interface Spotter {
  type: string;
  alive: boolean;
  pos: Vector3;
  sensor: Vector3;
  yaw: number;
  gy: number;
  gimbalPitch: number;
}

/** 灯：暖白；光斑照多大（m，点光源的范围）；照在东西上、照空时的亮度。 */
const COLOR = [1, 0.9, 0.75] as const;
const SPOT_REACH = 9;
const BRIGHT = { onSurface: 26, intoAir: 7.8 } as const;
/** 灯能照多远（m）；只管离相机多近的探照机（m）；多久重新找一次光斑（s）；光斑、亮度跟上去的快慢（/s）。 */
const BEAM_RANGE = 14;
const NEAR_CAMERA = 60;
const AIM_EVERY = 0.1;
const FOLLOW = { spot: 12, brightness: 8 } as const;
/** 光斑放在照到的东西前面一点（m），不贴着面（点光源贴着面会把那一小块照爆）。 */
const STANDOFF = 0.6;
/** 照空时光斑放多远（m）。 */
const AIR_SPOT = 8;

export const createSearchlight = (deps: {
  borrow: () => PooledLight | null;
  camera: () => Vector3 | null;
  list: () => readonly Spotter[];
  raycast: (origin: Vector3, dir: Vector3, dist: number) => { dist: number } | null;
}) => {
  let lamp: Required<PooledLight>['light'] | null = null,
    asked = false,
    aimT = 0,
    level = 0;
  const spot = new Vector3(),
    dir = new Vector3();

  /** 离相机最近的一架活着的探照机（太远的不管）。 */
  const nearest = () => {
    const cam = deps.camera();
    let best: Spotter | null = null,
      bestD = NEAR_CAMERA * NEAR_CAMERA;
    for (const e of deps.list()) {
      if (e.type !== 'spotter' || !e.alive) continue;
      const d = cam ? e.pos.distanceToSquared(cam) : 0;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  };

  return {
    update(dt: number) {
      if (!asked) {
        asked = true;
        // 灯池可能借不到（返回 null）或是测试里的替身（没有 light、甚至会抛错）：那就不点灯
        try {
          lamp = deps.borrow()?.light ?? null;
        } catch {
          lamp = null;
        }
        if (lamp) {
          lamp.color.setRGB(...COLOR);
          lamp.distance = SPOT_REACH;
        }
      }
      if (!lamp) return;
      const s = nearest();
      let want = 0;
      if (s) {
        if ((aimT -= dt) <= 0) {
          aimT = AIM_EVERY;
          // 灯朝云台的方向：机身的偏航加云台的偏转，云台往下俯
          const yaw = s.yaw + s.gy,
            cp = Math.cos(s.gimbalPitch);
          dir.set(Math.sin(yaw) * cp, -Math.sin(s.gimbalPitch), Math.cos(yaw) * cp).normalize();
          const hit = deps.raycast(s.sensor, dir, BEAM_RANGE);
          spot.copy(s.sensor).addScaledVector(dir, (hit ? hit.dist : AIR_SPOT) - STANDOFF);
          level = hit ? BRIGHT.onSurface : BRIGHT.intoAir;
        }
        want = level;
        lamp.position.lerp(spot, 1 - Math.exp(-FOLLOW.spot * dt));
      }
      lamp.intensity += (want - lamp.intensity) * (1 - Math.exp(-FOLLOW.brightness * dt));
    },
    clear() {
      if (lamp) lamp.intensity = 0;
    },
  };
};
