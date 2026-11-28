/**
 * 接应艇靠在码头 2 号梯旁边：摆船、拉两根系船缆、算碰撞箱，每帧让船随海面起伏摇摆。
 * 船的位置跟撤离点（LevelDef 的 extraction，29 / 20）和码头的梯子（world/quay.ts 的 QUAY.ladderZ）对齐。
 */
import type { GameContext } from '../context';
import { matsOf } from '../props/runtime';
import { Box3, Vector3, type Object3D } from '../three/binds';
import { createLamps } from './lamps';
import { createMooring, quayEnds, type MooringLine } from './mooring';
import { QUAY } from './quay';
import { BOAT_BOX, BOAT_DRAFT, BOAT_LINES, BOAT_REACH, buildRescueBoat } from './rescue-boat';

/** 船中线离岸壁：右舷护舷外皮再留 6 cm（横摇时护舷不碰岸壁）；船中心在梯子北边 1 m。 */
const BERTH = { x: QUAY.x + BOAT_REACH + 0.06, z: QUAY.ladderZ + 1 };
/** 道具展示（backdrop.ts 的 showcaseBackdrop）时船放在码头地面上。 */
const SHOWCASE = { x: 22, z: 13 };
/** 测海面高度的四个点（船体局部坐标）：船头、船尾的 x，两舷的 z；船对浪的反应有惯性，时间常数 0.4 s。 */
const PROBES = { bow: 3.0, stern: -2.9, beam: 1.2, lag: 0.4 };

type Sea = (x: number, z: number) => number;
type P3 = readonly [number, number, number];

/** 两根缆：船上的点在世界里的位置决定挑哪根系缆桩（船头缆往前 3 m 找，船尾缆往后 3 m 找）。 */
const mooringLines = (root: Object3D): MooringLine[] => {
  const nearest = (z: number) =>
      QUAY.bollardZ.reduce((best, b) => (Math.abs(b - z) < Math.abs(best - z) ? b : best)),
    line = (boat: readonly P3[], ahead: number): MooringLine => {
      const last = new Vector3(...boat.at(-1)!).applyMatrix4(root.matrixWorld);
      return { boat, ...quayEnds(last, nearest(last.z + ahead)) };
    };
  return [line(BOAT_LINES.bow, 3), line(BOAT_LINES.stern, -3)];
};

/** 随海面的姿态：四个点的海面高度（减去平静海面）平均成起伏，前后差成纵摇，左右差成横摇，再做一阶平滑。 */
const followSea = (probe: Record<'bow' | 'stern' | 'port' | 'stbd', Vector3>, seaY: number) => {
  const pose = { heave: 0, pitch: 0, roll: 0 };
  return (dt: number, sea: Sea) => {
    const h = (p: Vector3) => sea(p.x, p.z) - seaY,
      [b, s, p, r] = [h(probe.bow), h(probe.stern), h(probe.port), h(probe.stbd)],
      k = 1 - Math.exp(-dt / PROBES.lag);
    // hull 的局部 x 朝船头：纵摇绕 z（船头高为正），横摇绕 x（右舷高为负）
    pose.heave += ((b + s + p + r) / 4 - pose.heave) * k;
    pose.pitch += (Math.atan2(b - s, PROBES.bow - PROBES.stern) - pose.pitch) * k;
    pose.roll += (-Math.atan2(r - p, 2 * PROBES.beam) - pose.roll) * k;
    return pose;
  };
};

/**
 * 建船并靠好；seaY 是关卡的平静海面高度。showcase 时船放在地上不动、不拉缆。
 * 返回要加进场景的 root 和缆绳（mooring，展示时没有）、世界坐标的碰撞箱、每帧的 update
 * （sea 是海面高度；还拿不到时传 null，船保持上一帧的姿态）。
 */
export const berthRescueBoat = (
  ctx: GameContext,
  uTime: { value: number },
  seaY: number,
  showcase: boolean,
) => {
  const boat = buildRescueBoat(ctx, createLamps(uTime)),
    base = showcase
      ? new Vector3(SHOWCASE.x, BOAT_DRAFT, SHOWCASE.z)
      : new Vector3(BERTH.x, seaY, BERTH.z);
  boat.root.position.copy(base);
  // 船头朝北（+z），右舷靠码头
  boat.root.rotation.y = -Math.PI / 2;
  boat.root.updateMatrixWorld(true);
  const box = new Box3(new Vector3(...BOAT_BOX.min), new Vector3(...BOAT_BOX.max)).applyMatrix4(
      boat.root.matrixWorld,
    ),
    mooring = showcase ? null : createMooring(mooringLines(boat.root), matsOf(ctx).get('rope')),
    local = (x: number, z: number) =>
      new Vector3(x, 0, z).applyQuaternion(boat.root.quaternion).add(base),
    follow = followSea(
      {
        bow: local(PROBES.bow, 0),
        stern: local(PROBES.stern, 0),
        port: local(0, -PROBES.beam),
        stbd: local(0, PROBES.beam),
      },
      seaY,
    );
  const update = (dt: number, sea: Sea | null) => {
    if (showcase || !sea) return;
    const pose = follow(dt, sea);
    boat.root.position.y = base.y + pose.heave;
    boat.hull.rotation.z = pose.pitch;
    boat.hull.rotation.x = pose.roll;
    mooring?.update(boat.hull);
  };
  mooring?.update(boat.hull);
  return {
    root: boat.root,
    mooring: mooring?.mesh ?? null,
    base,
    collider: { min: box.min.toArray(), max: box.max.toArray() },
    update,
  };
};
