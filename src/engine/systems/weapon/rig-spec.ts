/**
 * Multi-weapon viewmodel rig & framing contract.
 *
 * Every weapon class (rifle, SMG, shotgun, sidearm) supplies a WeaponRigSpec declaring its
 * camera-space framing poses, viewmodel FOV range, rotational fulcrum (shoulder/grip pivot),
 * and standardized hand/attachment sockets so the procedural feel, reload engine, and 2-bone
 * arm IK solver work across weapons without per-weapon animation boilerplate.
 */
import { RIFLE } from './rifle-model';

export type Vec3Tuple = readonly [number, number, number];

export interface WeaponPoseSpec {
  /** Camera-space translation [x, y, z] in meters. */
  p: Vec3Tuple;
  /** YXZ Euler rotation [pitch, yaw, roll] in radians. */
  r: Vec3Tuple;
}

export interface WeaponRigSpec {
  id: string;
  /** Rotational fulcrum in weapon-local coordinates (stock/grip pivot for rifles, grip for sidearms). */
  pivot: Vec3Tuple;
  /** Hip-fire idle framing. */
  idle: WeaponPoseSpec;
  /** Aim-down-sights framing (sight aligned on camera optical axis). */
  ads: WeaponPoseSpec;
  /** Additive sprint offset & tilt applied on top of idle. */
  sprint: WeaponPoseSpec;
  /** Viewmodel vertical FOV (degrees) at hip-fire vs full ADS. */
  viewFovHip: number;
  viewFovAds: number;
  /** Standardized hand and weapon sockets (weapon-local coordinates). */
  sockets: {
    grip: Vec3Tuple;
    foregrip: Vec3Tuple;
    magWell: Vec3Tuple;
    chargingHandle: Vec3Tuple;
    muzzle: Vec3Tuple;
  };
}

/** Default rig spec for the TR-4 Linesman carbine. */
export const TR4_RIG_SPEC: WeaponRigSpec = {
  id: 'tr4-linesman',
  // Fulcrum near right-hand grip / cheek-weld axis so recoil, sway, ADS cant, and reload tilts feel shouldered.
  pivot: [0, -0.062, 0.035],
  idle: {
    // Lower-right third with stronger inward perspective depth; clears VIEW_NEAR (0.01 m) with margin.
    p: [0.124, -0.128, -0.305],
    r: [0.026, 0.112, -0.042],
  },
  ads: {
    p: [0, -RIFLE.sightY, -0.2],
    r: [0, 0, 0],
  },
  sprint: {
    // Low-across-chest tactical sprint cant.
    p: [-0.042, -0.022, 0.018],
    r: [-0.14, 0.68, 0.34],
  },
  viewFovHip: 56,
  viewFovAds: 44,
  sockets: {
    grip: RIFLE.grip,
    foregrip: [-0.017, -0.055, -0.238],
    magWell: RIFLE.magPos,
    chargingHandle: RIFLE.handlePos,
    muzzle: RIFLE.muzzle,
  },
};
