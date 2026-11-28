/**
 * Animation of reload: Tohandguard's hand, Magazine, gun body, three tracks, each of which is a set of key frames, linked three times by Hermite curve.
 *
 * It's not the same thing as "slowing out of each segment": the key line in the middle is in two frames (Catmull-Rom) and it goes by a point.
 * Walk coherently; it's only zero with a hold-up frame.
 *
 * The position is expressed in six digits: position xyz, plus the rotation vector (axis x angle) of relative static position. Nutritional Rotation vectors can be inserted by fraction.
 * When the corner is small (all of which are less than 120°) it is almost the same as the sphere plug, and it shares a curve.
 */
import { Quaternion, Vector3 } from '../../three/binds';

/** A key frame: time (seconds), value, whether to stop here.*/
export interface Key {
  t: number;
  v: readonly number[];
  hold?: boolean;
}

/** Magazine belonged at one point: in the gun, in the hand, falling.*/
export type MagState = 'gun' | 'hand' | 'drop';

/** Empty Magazine falls: start time, initial velocity, gravitational acceleration, angular velocity (all in the gun coordinates, millisecond 1500, radians / second) after the slope of reload.*/
export interface MagDrop {
  t: number;
  v: readonly [number, number, number];
  g: readonly [number, number, number];
  spin: readonly [number, number, number];
}

/** A complete reload. Time is measured by the distance verifier and hand speedEB (see play).*/
export interface ReloadPlan {
  /** Total duration (seconds).*/
  T: number;
  /** Track ofmproved hands (6-D position, see file header).*/
  hand: readonly Key[];
  /** Orbital of the body: position deviation xyz, rotation deviation x*/
  rifle: readonly Key[];
  /** Magazine belongs to a switching point: [time, state], set by time.*/
  mag: readonly (readonly [number, MagState])[];
  /** Event time: Pull out, new Magazine in position, bottom shot, unwinding charaging handle.*/
  cues: { magout: number; magin: number; tap: number; bolt?: number };
  /** Form.ts fold into the back of a gun by weight.*/
  speeds: { magout: number; magin: number; tap: number };
  /** The time of the re-emergence of the magazine bullet (when the hand outside the scene got the new magazine).*/
  fresh: number;
  /** Aerial: How did the empty magazine drop?*/
  drop?: MagDrop;
  /** Air silo:charging handle. (b) The time when the hand grabs, pulls (stops), releases, and the starting point of the handle and the z of the clock pulls.*/
  rack?: { grab: number; pulled: number; release: number; z0: number; z1: number };
}

/**
 * underline: Three Hermit 117 times between key frames Materialization
 * Cutting lines: hold frame and initial frame 0; other frames remove the difference between the two frames and divide the time difference (not even Catmull-Rom).
 */
export function sampleKeys(keys: readonly Key[], t: number, out: number[]): number[] {
  const n = keys.length,
    dim = keys[0]!.v.length;
  if (t <= keys[0]!.t) {
    return copyInto(keys[0]!.v, out, dim);
  }
  if (t >= keys[n - 1]!.t) {
    return copyInto(keys[n - 1]!.v, out, dim);
  }
  let i = 0;
  while (i < n - 2 && keys[i + 1]!.t <= t) {
    i += 1;
  }
  const a = keys[i]!,
    b = keys[i + 1]!,
    h = b.t - a.t,
    s = (t - a.t) / h,
    s2 = s * s,
    s3 = s2 * s,
    h00 = 2 * s3 - 3 * s2 + 1,
    h10 = s3 - 2 * s2 + s,
    h01 = -2 * s3 + 3 * s2,
    h11 = s3 - s2;
  for (let d = 0; d < dim; d += 1) {
    const ma = tangent(keys, i, d) * h,
      mb = tangent(keys, i + 1, d) * h;
    out[d] = h00 * a.v[d]! + h10 * ma + h01 * b.v[d]! + h11 * mb;
  }
  return out;
}

function tangent(keys: readonly Key[], i: number, d: number): number {
  const k = keys[i]!;
  if (k.hold || i === 0 || i === keys.length - 1) {
    return 0;
  }
  const p = keys[i - 1]!,
    q = keys[i + 1]!;
  return (q.v[d]! - p.v[d]!) / (q.t - p.t);
}

function copyInto(v: readonly number[], out: number[], dim: number): number[] {
  for (let d = 0; d < dim; d += 1) {
    out[d] = v[d]!;
  }
  return out;
}

/** Where Magazine belongs at some point.*/
export function magStateAt(plan: ReloadPlan, t: number): MagState {
  let state: MagState = 'gun';
  for (const [at, s] of plan.mag) {
    if (t >= at) {
      state = s;
    }
  }
  return state;
}

const tmpAxis = new Vector3();

/** The four-digit rotation vector relative to rest (axis x angle of rest−1 q).*/
export function rotationVector(rest: Quaternion, q: Quaternion): [number, number, number] {
  const rel = rest.clone().invert().multiply(q);
  if (rel.w < 0) {
    rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
  }
  const s = Math.hypot(rel.x, rel.y, rel.z);
  if (s < 1e-9) {
    return [0, 0, 0];
  }
  const angle = 2 * Math.atan2(s, rel.w);
  return [(rel.x / s) * angle, (rel.y / s) * angle, (rel.z / s) * angle];
}

/** Rotation vector four-digit (rest. ext. (r)), write out.*/
export function fromRotationVector(
  rest: Quaternion,
  r: readonly number[],
  out: Quaternion,
): Quaternion {
  const angle = Math.hypot(r[0]!, r[1]!, r[2]!);
  if (angle < 1e-9) {
    return out.copy(rest);
  }
  tmpAxis.set(r[0]! / angle, r[1]! / angle, r[2]! / angle);
  return out.setFromAxisAngle(tmpAxis, angle).premultiply(rest);
}

/** A hand position: position + direction.*/
export interface HandPose {
  p: Vector3;
  q: Quaternion;
}

/** Hand position 6 (rest relative).*/
function poseVector(rest: Quaternion, pose: HandPose): number[] {
  return [pose.p.x, pose.p.y, pose.p.z, ...rotationVector(rest, pose.q)];
}

/** Around origin, along axis angle: position and direction together (magazine with Magazinem PP).*/
function pivot(pose: HandPose, origin: Vector3, axis: Vector3, angle: number): HandPose {
  const turn = new Quaternion().setFromAxisAngle(axis, angle);
  return {
    p: pose.p.clone().sub(origin).applyQuaternion(turn).add(origin),
    q: turn.multiply(pose.q),
  };
}

function shift(pose: HandPose, ...moves: [Vector3, number][]): HandPose {
  const p = pose.p.clone();
  for (const [dir, d] of moves) {
    p.addScaledVector(dir, d);
  }
  return { p, q: pose.q.clone() };
}

/**
 * Average speed of hand (m / s): Reach out, hold Magazine in motion, point to penetration, patting, swinging; angular speed (radians / s); minimum time.
 * At the hand speed of the skilled shooter (spreading around 0.9 m/s and slows down when inserted).
 */
const SPEED = { reach: 0.9, carry: 1.25, fine: 0.4, slap: 1.4, flick: 1.2 } as const;
const TURN_RATE = 5;
const MIN_SEGMENT = 0.04;
/**
 * Subsidies (seconds): about 0.08 s, which is the shortest time that an eye can see a stop. # And # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # # #  Translate # # # # # # # # # # # # # #  Officials # # # # # # # # # #  #  by , # # #  #  Higher   # , ,  # # ,  ,             
 * Confirm to grab Nonetheless 1 shot, put in place / Bottom / Bottom / Half shot, take Mag Promotionine 3 in the bag.
 */
const BEAT = 0.08;

/** Step: Go to to, use the speed of Speed; stop hold seconds later; tag notes arrival time (and tag + '> ' leave time).*/
interface Step {
  to: HandPose;
  speed: number;
  hold?: number;
  tag?: string;
}

/** Lines of actions into key frames: each segment is = max (range/ speed, corner / angle velocity, minimum time).*/
function lay(rest: Quaternion, start: HandPose, steps: readonly Step[]) {
  const keys: Key[] = [{ t: 0, v: poseVector(rest, start), hold: true }],
    at: Record<string, number> = {},
    mean: Record<string, number> = {};
  let t = 0,
    from = start;
  for (const step of steps) {
    const dist = from.p.distanceTo(step.to.p),
      angle = 2 * Math.acos(Math.min(1, Math.abs(from.q.dot(step.to.q)))),
      dur = Math.max(dist / step.speed, angle / TURN_RATE, MIN_SEGMENT);
    t += dur;
    keys.push({ t, v: poseVector(rest, step.to), hold: step.hold !== undefined });
    if (step.tag) {
      at[step.tag] = t;
      mean[step.tag] = dist / dur;
    }
    if (step.hold !== undefined) {
      t += step.hold;
      keys.push({ t, v: poseVector(rest, step.to), hold: true });
    }
    if (step.tag) {
      at[`${step.tag}>`] = t;
    }
    from = step.to;
  }
  const time = (tag: string): number => {
    const v = at[tag];
    if (v === undefined) {
      throw new Error(`[reload] no step '${tag}'`);
    }
    return v;
  };
  return { keys, time, speed: (tag: string) => mean[tag] ?? 0, end: t };
}

/** The benchmark (by creating.ts) is calculated by rifle, hand and camera and is in the coordinates of the gun.*/
export interface ReloadRig {
  /** Hold the grip in a static position.*/
  rest: HandPose;
  /** The position of Magazine (the relative position of the hand remains unchanged when Magazine is in hand).*/
  grip: HandPose;
  /** Get in Annex I.*/
  handle: HandPose;
  /** Magazinemag well.*/
  well: Vector3;
  /** Magazine pulls out of the direction (unit vector, down) and distance to be removed (magazine's direct length of the upper part, which can only be done by Mag well).*/
  magAxis: Vector3;
  magPull: number;
  /** Front angle (radians Equality) for the lower part of Magazine: press the front leaning when new Magazine is inserted.*/
  magRake: number;
  /** Left side of the gun (unit vector): hands coming from this side HREOC.*/
  left: Vector3;
  /** Image by Magazine.*/
  pouch: Vector3;
  /** charging handle process (m).*/
  rackTravel: number;
  /** Two positions on the gun: turn the Magazine well to the lens, turn the left to the lens (six in the rifle orbit).*/
  showWell: readonly number[];
  showLeft: readonly number[];
  /** When the empty Magazine falls, gravity is in the direction of the coordinates of the gun, which is tilted.*/
  down: Vector3;
}

const ZERO = [0, 0, 0, 0, 0, 0];
/** An angle (radians, approximately 50°) at which the finger turns up when the hand reaches the package.*/
const POUCH_TURN = 0.9;
/** When the airlock assembles, press the release button: hand to the ratio on the leash. The gun turned over at this moment to show the position, stopped and stopped when the empty Magazine fell.*/
const RELEASE_SHARE = 0.45;

/** Two types of reload have been compiled by benchmark: tactical reload (with bullets in Magazine) and empty silo reload.*/
export function buildReloadPlans(rig: ReloadRig): { tactical: ReloadPlan; empty: ReloadPlan } {
  const { rest, grip, magAxis: down, left, well } = rig,
    xAxis = new Vector3(1, 0, 0),
    back = new Vector3(0, 0, 1),
    // Approaching left below Magazine.
    approach = shift(grip, [down, rig.magPull * 0.8], [left, 0.03]),
    out = shift(grip, [down, rig.magPull]),
    // Magazine was drawn from the bag with his finger up concludeer, with his forearms down: the cross-axis of the hand to the gun with the hand to the pack turned his finger up, and his sleeve sunk below the scene. Go on.
    pouch: HandPose = {
      p: rig.pouch.clone(),
      q: new Quaternion().setFromAxisAngle(xAxis, POUCH_TURN).multiply(out.q),
    },
    // New magazine leans up, the front edge goes up into the mag well, then the mag well goes back.
    tip = pivot(shift(grip, [down, rig.magPull * 0.65]), well, xAxis, rig.magRake * 1.5),
    rock = pivot(shift(grip, [down, rig.magPull * 0.2]), well, xAxis, rig.magRake * 0.5),
    // Back and forth.
    heel = shift(grip, [down, 0.05]),
    clear = shift(grip, [left, 0.05], [down, 0.02]);
  const insert: Step[] = [
    { to: tip, speed: SPEED.carry },
    { to: rock, speed: SPEED.fine },
    { to: grip, speed: SPEED.fine, hold: BEAT / 2, tag: 'seat' },
    { to: heel, speed: SPEED.reach },
    { to: grip, speed: SPEED.slap, hold: BEAT / 2, tag: 'slap' },
  ];

  const tl = lay(rest.q, rest, [
    { to: approach, speed: SPEED.reach },
    { to: grip, speed: SPEED.fine, hold: BEAT, tag: 'grip' },
    // It Figured out the mag well to take it elsewhere: it stopped. administer the line along the Magazine axis.
    { to: out, speed: SPEED.fine, hold: BEAT / 2, tag: 'out' },
    { to: pouch, speed: SPEED.carry, hold: BEAT * 3, tag: 'pouch' },
    ...insert,
    { to: clear, speed: SPEED.reach },
    { to: rest, speed: SPEED.reach, tag: 'rest' },
  ]);
  const tactical: ReloadPlan = {
    T: tl.end,
    hand: tl.keys,
    rifle: [
      { t: 0, v: ZERO },
      { t: tl.time('grip'), v: rig.showWell, hold: true },
      { t: tl.time('slap>'), v: rig.showWell, hold: true },
      { t: tl.end, v: ZERO },
    ],
    mag: [
      [tl.time('grip>'), 'hand'],
      [tl.time('seat'), 'gun'],
    ],
    cues: { magout: tl.time('grip>'), magin: tl.time('seat'), tap: tl.time('slap') },
    speeds: { magout: -tl.speed('out'), magin: tl.speed('seat'), tap: tl.speed('slap') },
    fresh: tl.time('pouch'),
  };

  // Air silos: empty Magazine presses the release button and drops itself; hand goes straight to the bag to get a new one, then plugs it in and goes to chargiing handle
  const hook = shift(rig.handle, [left, 0.04], [down, 0.02]),
    pulled = shift(rig.handle, [back, rig.rackTravel]),
    flick = shift(pulled, [left, 0.05]);
  const te = lay(rest.q, rest, [
    { to: pouch, speed: SPEED.carry, hold: BEAT * 3, tag: 'pouch' },
    ...insert,
    { to: hook, speed: SPEED.reach },
    { to: rig.handle, speed: SPEED.fine, hold: BEAT, tag: 'handle' },
    { to: pulled, speed: SPEED.reach, hold: BEAT / 2, tag: 'pulled' },
    { to: flick, speed: SPEED.flick },
    { to: rest, speed: SPEED.reach, tag: 'rest' },
  ]);
  const gravity = 9.8,
    releaseAt = te.time('pouch') * RELEASE_SHARE;
  const empty: ReloadPlan = {
    T: te.end,
    hand: te.keys,
    rifle: [
      { t: 0, v: ZERO },
      { t: releaseAt, v: rig.showWell, hold: true },
      { t: te.time('slap>'), v: rig.showWell, hold: true },
      { t: te.time('handle'), v: rig.showLeft, hold: true },
      { t: te.time('pulled>'), v: rig.showLeft, hold: true },
      { t: te.end, v: ZERO },
    ],
    mag: [
      [releaseAt, 'drop'],
      // New Magazine appeared when his hand left the bag.
      [te.time('pouch>'), 'hand'],
      [te.time('seat'), 'gun'],
    ],
    cues: {
      magout: releaseAt,
      magin: te.time('seat'),
      tap: te.time('slap'),
      bolt: te.time('pulled>'),
    },
    speeds: { magout: 0, magin: te.speed('seat'), tap: te.speed('slap') },
    fresh: te.time('pouch>'),
    // Magazine slides out of the Mag well, releasing the spring of the button to give a little beginning speed to the outside; the focus is on the front, ICTR falls
    drop: {
      t: releaseAt,
      v: [down.x * 0.3, down.y * 0.3, down.z * 0.3],
      g: [rig.down.x * gravity, rig.down.y * gravity, rig.down.z * gravity],
      spin: [3, 0, 0],
    },
    rack: {
      grab: te.time('handle>'),
      pulled: te.time('pulled'),
      release: te.time('pulled>'),
      z0: rig.handle.p.z,
      z1: pulled.p.z,
    },
  };
  return { tactical, empty };
}
