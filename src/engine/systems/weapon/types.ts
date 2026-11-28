import { readDefined } from '../../core/prelude';
import type { EliteAffix } from '../elites';
import type { GaitState } from '../enemies/lurcher-gait';
/**
 * Shared weapon / enemy-actor types and tiny helpers.
 * Kept free of viewmodel / intent so actors and createWeapon can both import it.
 */
import { Bone, BufferGeometry, Color, Group, Vector3 } from '../../three/binds';
import type { EventBus, Rng } from '../../context';
import type { Material, PerspectiveCamera, Scene } from 'three';

export { readDefined };

export const callDefined = (
  host: object | null | undefined,
  key: string,
  ...args: unknown[]
): unknown => {
  const target = readDefined(host) as Record<string, unknown>;
  const fn = target[key];
  if (typeof fn !== 'function') {
    throw new Error('Expected a defined value');
  }
  return (fn as (...params: unknown[]) => unknown).apply(target, args);
};
export interface AudioHandle {
  stop(): void;
  setPos(pos: Vector3): void;
  setPitch(pitch: number): void;
  setGain(gain: number): void;
}
export interface ReloadFlags {
  magout?: number | undefined;
  fresh?: number | undefined;
  magin?: number | undefined;
  tap?: number | undefined;
  bolt?: number | undefined;
  [key: string]: number | undefined;
}
export interface ReloadAnim {
  t: number;
  T: number;
  empty: boolean;
  f: ReloadFlags;
}
export interface WeaponDebug {
  freeze: boolean;
  reloadT: number | null;
  empty: boolean;
  flash: boolean;
  noFire: boolean;
}
export interface WeaponPlayer {
  alive: boolean;
  sprinting: boolean;
  crouching: boolean;
  onGround: boolean;
  speed: number;
  vel: Vector3;
  pos: Vector3;
  eye?: Vector3 | undefined;
  /** 视线方向（单位向量，含俯仰）；探照机看准星罩没罩住它。 */
  forward?: Vector3;
  /** 水平朝向（弧度，sin/cos 给出 x/z）；扑击机挑射击位时避开玩家正对的扇区。 */
  yaw?: number;
  addRecoil?(pitch: number, yaw: number): void;
  addShake?(amount: number): void;
  damage(amount: number, pos: Vector3): void;
}
export interface WeaponInput {
  ads: boolean;
  fire: boolean;
  pressed(code: string): boolean;
  look: { dx: number; dy: number };
  move?: { x: number; y: number };
}
export interface ShotResult {
  point?: Vector3;
}
export interface WeaponFx {
  tracer?(from: Vector3, to: Vector3, opts?: object): void;
  shell?(pos: Vector3, vel: Vector3): void;
  smoke?(pos: Vector3, opts?: object): void;
  sparks?(pos: Vector3, dir: Vector3, count?: number): void;
  debris?(pos: Vector3, opts?: object): void;
  explosion?(pos: Vector3, size?: number): void;
  muzzleFlash?(pos: Vector3, dir: Vector3, opts?: object): void;
  dust?(pos: Vector3, dir: Vector3): void;
}
export interface WeaponPhysics {
  raycast(
    origin: Vector3,
    dir: Vector3,
    dist: number,
  ): {
    dist: number;
    point: Vector3;
    normal: Vector3;
  } | null;
  groundHeight(x: number, z: number, maxY: number): number;
  lineOfSight(from: Vector3, to: Vector3): boolean;
  nav: {
    findPath(from: Vector3, to: Vector3): Vector3[] | null;
    isWalkable?(x: number, z: number): boolean;
    randomPoint(origin: Vector3, radius: number): Vector3 | null;
  };
}
export interface WeaponWorld {
  mats: {
    get(name: string, opts?: object): Material;
    label(text: string, opts?: object): { material: Material; aspect: number };
  };
  camera: PerspectiveCamera;
  viewCamera: PerspectiveCamera;
  scene: Scene;
  rng: Rng;
  events: EventBus;
  input: WeaponInput;
  player: WeaponPlayer;
  combat: {
    playerShot(
      origin: Vector3,
      dir: Vector3,
      opts: { damage: number; range: number },
    ): ShotResult | null;
    enemyShot(
      origin: Vector3,
      dir: Vector3,
      opts: {
        damage: number;
        range: number;
        worldHit?: { dist: number; point: Vector3; normal: Vector3; surface?: string } | null;
      },
    ): unknown;
    explode?(point: Vector3, radius: number, damage: number, from?: string): void;
    playerMelee?(eye: Vector3, forward: Vector3): Vector3 | null;
  };
  fx: WeaponFx;
  render?: {
    lightPool?: {
      flash(
        pos: Vector3,
        color: number,
        intensity: number,
        distance: number,
        duration: number,
      ): void;
    };
  };
  physics: WeaponPhysics;
  audio?: { loop(name: string, opts: { pos: Vector3; gain: number }): AudioHandle };
  level?: { coverPoints?: Vector3[] };
  params: Record<string, string | undefined>;
  weapon?: unknown;
}
export interface RigBone {
  name: string;
  parent: number;
  local: [number, number, number];
  world: [number, number, number];
  i: number;
}
export interface RigBuild {
  geometry: BufferGeometry;
  slots: string[];
  bones: RigBone[];
  tris: number;
  extra?: RigBuild;
}
export interface NamedBones {
  body: Bone;
  ball: Bone;
  gimbalYaw: Bone;
  gun: Bone;
  lamp: Bone;
  rotor0: Bone;
  rotor1: Bone;
  rotor2: Bone;
  rotor3: Bone;
  strobeG: Bone;
  strobeR: Bone;
  strobeW: Bone;
  neck: Bone;
  head: Bone;
  turret: Bone;
  antenna: Bone;
  beacon: Bone;
  [name: string]: Bone;
}
export interface SegmentHit {
  dist: number;
  part: string;
  enemy: unknown;
  point: Vector3;
  normal: Vector3;
}
export interface Spring1 {
  x: number;
  v: number;
}
export interface EnemyHost {
  G: WeaponWorld;
  rng: Rng;
  t: number;
  playerSpeed: number;
  list: {
    alive: boolean;
    pos: Vector3;
    passive?: boolean;
    active?: boolean;
    type?: string;
    mode?: string;
    lurcherPhase?: string;
    /** 只有扑击机有（它开火的位置）。 */
    firePos?: Vector3;
  }[];
  provoke(enemy: object): void;
  /** 报点：radius 米内 type 种、在巡逻或搜的敌人去 target 查看，同一个 again 秒内只报一次（enemies/perception.ts 的 report）。 */
  report(enemy: object, radius: number, target: Vector3, type: string, again: number): void;
  releaseToken(enemy: object): void;
  requestToken(enemy: object): boolean;
  retire(enemy: object): void;
  think(enemy: object, dt: number, weight: number): void;
  fireBolt(origin: Vector3, dir: Vector3, enemy: object): void;
  addWreck(enemy: object): void;
  mergeSimple(geos: BufferGeometry[]): BufferGeometry;
}
export interface EnemyMaterials {
  shell: Material;
  metal: Material;
  glow: Material;
  lensBase: Material & { color: Color; clone(): Material & { color: Color } };
  disc: Material;
  cone: Material;
}
export interface SpawnOpts {
  passive?: boolean;
  yaw?: number;
  state?: string;
  target?: Vector3;
  hover?: number;
  patrolRadius?: number;
  patrolLine?: Vector3[] | null;
}
/** 扑击机一只脚：现在的位置、这一步从哪抬起、落到哪（enemies/lurcher-gait.ts），死后滑开的速度。 */
export interface FootPose {
  p: Vector3;
  from: Vector3;
  to: Vector3;
  slide: Vector3;
}
export interface SpotterState {
  id: number;
  type: string;
  /** 精英词缀（systems/elites.ts）；普通的是 null。 */
  elite: EliteAffix | null;
  /** 移动速度倍数（词缀"迅捷"）。 */
  speedMul: number;
  pos: Vector3;
  alive: boolean;
  active: boolean;
  rig: { group: Group; bones: NamedBones };
  lens: Material & { color: Color };
  vel: Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  home: Vector3;
  lastKnown: Vector3;
  sensor: Vector3;
  fwd: Vector3;
  muzzle: Vector3;
  mode: string;
  los: boolean;
  seeT: number;
  noSeeT: number;
  senseT: number;
  exposure: number;
  modeT: number;
  passive: boolean;
  hasToken: boolean;
  orbitA: number;
  orbitDir: number;
  orbitR: number;
  alt: number;
  hoverY: number;
  hoverFixed: boolean;
  phase: number;
  ceil: number;
  ceilT: number;
  flipT: number;
  avoid: Vector3;
  /** 9c：离下次报点几秒、被准星罩住多久、离下次能闪几秒、这一闪还剩几秒和闪的偏移、躲在绕飞圆的哪个角度（null 不躲）、离下次找躲处几秒。 */
  reportT: number;
  aimedT: number;
  dodgeCd: number;
  dodgeT: number;
  dodge: Vector3;
  hideA: number | null;
  hideCheckT: number;
  atk: string;
  atkT: number;
  cool: number;
  shots: number;
  smokeT: number;
  feeler: number;
  strobeT: number;
  flare: number;
  lensC: number[];
  dieT: number;
  spin: number;
  lostRotor: number;
  gy: number;
  /** 云台（探照灯、枪）的俯仰角。 */
  gimbalPitch: number;
  loop: AudioHandle | null;
  sweep: number;
  thr: number;
  hp: number;
  patrolR: number;
  lead: number;
  damage(amount: number, point: Vector3, dir: Vector3 | null, part: string): boolean;
  _activate(pos: Vector3, opts?: SpawnOpts): void;
  _deactivate(): void;
  _raycast(origin: Vector3, dir: Vector3, maxDist: number, hit: SegmentHit): boolean;
  _update(dt: number): void;
}
export interface LurcherState {
  id: number;
  type: string;
  /** 被 EMP 定住还剩多久，秒；定住时整个不动。 */
  stunT: number;
  /** 精英词缀（systems/elites.ts）；普通的是 null。 */
  elite: EliteAffix | null;
  /** 移动速度倍数（词缀"迅捷"）。 */
  speedMul: number;
  pos: Vector3;
  alive: boolean;
  active: boolean;
  rig: { group: Group; bones: NamedBones };
  lens: Material & { color: Color };
  feet: FootPose[];
  yaw: number;
  speed: number;
  yawRate: number;
  home: Vector3;
  lastKnown: Vector3;
  goal: Vector3;
  firePos: Vector3;
  firePlayer: Vector3;
  sensor: Vector3;
  fwd: Vector3;
  muzzle: Vector3;
  headPos: Vector3;
  push: Vector3;
  mode: string;
  modeSeen: string;
  los: boolean;
  seeT: number;
  noSeeT: number;
  senseT: number;
  exposure: number;
  modeT: number;
  passive: boolean;
  hasToken: boolean;
  lurcherPhase: string;
  esT: number;
  cool: number;
  /** 9b：最近挨的伤害（按 lurcher-tactics 的 BREAK.window 衰减）、离下一次能躲还有几秒。 */
  hurt: number;
  breakCd: number;
  /** 9b：看丢以后还要搜几个点、按哪个"最后知道的位置"数的。 */
  searchLeft: number;
  searchAt: Vector3;
  /** 9b：看得见玩家却拿不到名额等了多久（s）。 */
  tokenWaitT: number;
  shots: number;
  bursts: number;
  lungeCd: number;
  path: Vector3[] | null;
  pathIdx: number;
  planT: number;
  hasGoal: boolean;
  waitT: number;
  moveT: number;
  stuckT: number;
  /** 步态的相位时钟和哪几条腿在摆（enemies/lurcher-gait.ts）。 */
  gait: GaitState;
  sY: Spring1;
  sP: Spring1;
  sR: Spring1;
  sL: Spring1;
  sA: Spring1;
  sA2: Spring1;
  crouch: number;
  tyaw: number;
  tpitch: number;
  hyaw: number;
  hpitch: number;
  flare: number;
  lensC: number[];
  smokeT: number;
  phase: number;
  scan: number;
  dieT: number;
  vy: number;
  dieRoll: number;
  diePitch: number;
  wreck: boolean;
  sink: number;
  loop: AudioHandle | null;
  prevSpeed: number;
  maxSpeed: number;
  hp: number;
  patrolR: number;
  patrolLine: Vector3[] | null;
  patrolI: number;
  feelT: number;
  blocked: boolean;
  wantYaw: number;
  damage(
    amount: number,
    point: Vector3,
    dir: { x: number; z: number } | null,
    part: string,
  ): boolean;
  _activate(pos: Vector3, opts?: SpawnOpts): void;
  _deactivate(): void;
  _raycast(origin: Vector3, dir: Vector3, maxDist: number, hit: SegmentHit): boolean;
  _update(dt: number): void;
}
