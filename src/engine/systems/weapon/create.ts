/**
 * Player viewmodel weapon factory (createWeapon).
 */
import {
  BufferAttribute,
  Color,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from '../../three/binds';
import {
  clamp,
  damp,
  lerp,
  makeBoxGeometry,
  qualityScale,
  saturate,
  smoothstep,
} from '../../core/prelude';
import {
  canStartReload,
  type FireMode,
  fireSpreadOffset,
  nextFireMode,
  semiShotQueued,
  shouldResetIdleInspect,
  wantAds,
  wantFire,
  wantSprintPose,
} from './intent';
import {
  rifleDetail,
  viewmodelAimPose,
  viewmodelEulerToQuat,
  viewmodelIdlePose,
  viewmodelRainAmountUniform,
  viewmodelSightPose,
  viewmodelSmootherstep,
  viewmodelSplitSegment,
  viewmodelSpring,
  ViewmodelTmpQuat,
  ViewmodelTmpVecB,
  viewmodelTriangleCount,
} from './viewmodel';
import type { GameContext } from '../../context';
import type { BufferGeometry, EulerOrder, Material, Object3D } from 'three';
import { buildRifleModel, MAG, RIFLE, RIFLE_MARKINGS } from './rifle-model';
import { TR4_RIG_SPEC } from './rig-spec';
import { createArmIkOutput, DEFAULT_ARM_IK, solveArmIk } from './arm-ik';
import {
  buildArmSegment,
  buildHand,
  SUPPORT_HAND,
  SUPPORT_MAG_HAND,
  SUPPORT_RACK_HAND,
  SUPPORT_SLAP_HAND,
  TRIGGER_HAND,
  TRIGGER_INDEX,
  WRIST_ANCHOR_LEFT,
  WRIST_ANCHOR_RIGHT,
} from './hand-model';
import { buildMarkings } from './markings';
import { buildMuzzleFlash } from './muzzle-flash';
import { buildReflexLens } from './reflex-lens';
import {
  buildReloadPlans,
  fromRotationVector,
  magStateAt,
  sampleKeys,
  type HandPose,
} from './reload-anim';
import {
  burstPitchScale,
  firePitchImpulse,
  fireRecoilScale,
  fireYawImpulse,
  handfeel,
  shotIntervalSec,
  targetSpreadCone,
} from '../handfeel';
import { log } from '../../core/log';
import { readDefined, type ReloadAnim, type WeaponDebug, type WeaponWorld } from './types';
import { GameEvents } from '../../core/events';

/** The rotor axis (y, z on the local side of the receiver) and the angle of the pins (round the x-axis, 0 points directly above). */
const SELECTOR_PIVOT = [-0.04, -0.047] as const;
const SELECTOR_ANGLE: Record<'auto' | 'semi', number> = {
  auto: Math.atan2(-0.0335 - SELECTOR_PIVOT[1], -0.027 - SELECTOR_PIVOT[0]),
  semi: Math.atan2(-0.049 - SELECTOR_PIVOT[1], -0.0262 - SELECTOR_PIVOT[0]),
};
/** A semi-automatic line can wait as long as it lasts (secs) before a shot is fired for a long time. */
const SEMI_QUEUE_SEC = 0.25;
/** The shooting mode exists in localStorage, the next time you open it is the last time you choose. */
const FIRE_MODE_KEY = 'cordon.fireMode';
const readFireMode = (): FireMode => {
  try {
    return localStorage.getItem(FIRE_MODE_KEY) === 'semi' ? 'semi' : 'auto';
  } catch {
    return 'auto';
  }
};
/** The time and the duration of the entire action is determined by Melee. */
const MELEE_CONTACT_SEC = 0.1,
  MELEE_TOTAL_SEC = 0.42;
const recoilSprings = ['kZ', 'kP', 'kY', 'kR', 'swY', 'swP', 'jY', 'jP', 'bump'] as const;

const geomAttr = function geomAttr(geo: BufferGeometry, name: string): BufferAttribute {
  const attr = geo.attributes[name];
  if (!(attr instanceof BufferAttribute)) {
    throw new Error(`missing ${name}`);
  }
  return attr;
};

/** Change the cartridges/ the forearms of the hand holding the handle are in the direction of the camera: down, slightly left, slightly outward (not in the lens). */
const FOREARM_HANG = new Vector3(-0.3, -0.95, -0.1);
/** The wrists can also rise up (about 20°, rad Present). */
const WRIST_LIFT = 0.35;
/** Quality (kg) for reloading: full cartridge, hand, whole gun, gun crew. */
const MASS = { mag: 0.48, hand: 0.4, rifle: 3.4, carrier: 0.32 } as const;
/** The speed change (m/ s, converted to the mass of the gun) of the repuls Forty-Four spring. It's the only factor that's got a visual sense in it. */
const RECOIL_FEEL = 6;
/** The rate of impact (floor, machine gun crash) passed to the gun, while the rest was absorbed by holding hands and shoulders. */
const HOLD_TRANSFER = 0.3;
/** Re-entry spring of the handle: PCB frequency (radians/ seconds) and Nibi. */
const RACK_SPRING = { omega: 90, zeta: 0.35 } as const;

export async function createWeapon(raw: GameContext) {
  const ctx = raw as unknown as WeaponWorld;
  const rigSpec = TR4_RIG_SPEC;
  const root = new Group();
  root.name = 'viewmodel-rifle';
  // Dual-pivot hierarchy: `root` holds base framing & reload counter-motion; `pivotGroup` rotates
  // around the shoulder/grip fulcrum (`rigSpec.pivot`) for recoil, sway, ADS cant, sprint, and bob.
  const pivotGroup = new Group();
  pivotGroup.name = 'viewmodel-pivot';
  pivotGroup.position.set(rigSpec.pivot[0], rigSpec.pivot[1], rigSpec.pivot[2]);
  const weaponBody = new Group();
  weaponBody.name = 'viewmodel-body';
  weaponBody.position.set(-rigSpec.pivot[0], -rigSpec.pivot[1], -rigSpec.pivot[2]);
  pivotGroup.add(weaponBody);
  root.add(pivotGroup);
  const skinColors = buildRifleModel(),
    matScale: Record<string, number> = {
      anodized_black: 2,
      gunmetal: 2,
      brass: 4,
      glove_fabric: 3,
      rubber: 4,
    },
    getMat = (materialName: string) =>
      ctx.mats.get(materialName, {
        triplanar: true,
        vertexColors: true,
        scale: matScale[materialName] ?? 1,
      }),
    makeMesh = (geometry: BufferGeometry, material: Material) => {
      const mesh = new Mesh(geometry, material);
      return (
        (mesh.castShadow = false), (mesh.receiveShadow = true), (mesh.frustumCulled = false), mesh
      );
    },
    matAnodised = new MeshStandardMaterial({
      color: new Color(0.045, 0.048, 0.055),
      roughness: 0.4,
      metalness: 0.45,
      vertexColors: true,
    });
  matAnodised.name = 'rifle_anodised';
  rifleDetail(matAnodised, 0);
  const matMatte = new MeshStandardMaterial({
    color: 16_777_215,
    roughness: 0.92,
    metalness: 0,
    vertexColors: true,
  });
  matMatte.name = 'rifle_matte';
  const matPhosphate = new MeshStandardMaterial({
    color: new Color(0.055, 0.055, 0.058),
    roughness: 0.5,
    metalness: 0.7,
    vertexColors: true,
  });
  matPhosphate.name = 'rifle_phosphate';
  rifleDetail(matPhosphate, 1);
  const matPolymer = new MeshStandardMaterial({
    color: new Color(0.04, 0.041, 0.043),
    roughness: 0.62,
    metalness: 0,
    vertexColors: true,
  });
  matPolymer.name = 'rifle_polymer';
  rifleDetail(matPolymer, 2);
  const matPolymerTan = new MeshStandardMaterial({
    color: new Color(0.105, 0.08, 0.05),
    roughness: 0.62,
    metalness: 0,
    vertexColors: true,
  });
  matPolymerTan.name = 'rifle_polymer_tan';
  rifleDetail(matPolymerTan, 2);
  weaponBody.add(
    makeMesh(skinColors.ano, matAnodised),
    makeMesh(skinColors.gun, matPhosphate),
    makeMesh(skinColors.poly, matPolymer),
    makeMesh(skinColors.plain, matMatte),
  );
  const boltMesh = makeMesh(skinColors.bolt, matPhosphate);
  weaponBody.add(boltMesh);
  const handleMesh = makeMesh(skinColors.handle, matPhosphate);
  weaponBody.add(handleMesh);
  const magGroup = new Group(),
    magPos = new ViewmodelTmpVecB().fromArray(RIFLE.magPos);
  magGroup.position.copy(magPos);
  const roundMesh = makeMesh(skinColors.round, getMat('brass'));
  magGroup.add(makeMesh(skinColors.mag, matPolymerTan), roundMesh);
  weaponBody.add(magGroup);
  // Selector lever on left receiver wall (auto / semi).
  const selectorMat = new MeshStandardMaterial({
      color: new Color(0.16, 0.16, 0.15),
      roughness: 0.32,
      metalness: 0.8,
    }),
    selectorLever = Object.assign(new Group(), { name: 'selector' }),
    selectorArm = makeMesh(makeBoxGeometry(0.0026, 0.011, 0.0042), selectorMat),
    selectorHub = makeMesh(makeBoxGeometry(0.0024, 0.0068, 0.0068), selectorMat);
  selectorLever.position.set(-0.0182, SELECTOR_PIVOT[0], SELECTOR_PIVOT[1]);
  selectorArm.position.set(0, 0.0055, 0);
  selectorLever.add(selectorHub, selectorArm);
  weaponBody.add(selectorLever);
  let handLeft: Mesh | null = null;
  try {
    handLeft = buildMarkings(RIFLE_MARKINGS);
    handLeft.castShadow = false;
    handLeft.receiveShadow = true;
    handLeft.frustumCulled = false;
    weaponBody.add(handLeft);
  } catch (error: unknown) {
    log.warn(`[weapon] markings skipped: ${String(error)}`);
  }
  const lens = buildReflexLens(viewmodelRainAmountUniform);
  weaponBody.add(lens);
  const handsRoot = buildMuzzleFlash();
  handsRoot.position.fromArray(RIFLE.muzzle);
  handsRoot.visible = false;
  weaponBody.add(handsRoot);
  const triggerHandQuat = viewmodelEulerToQuat(-0.24, 0, 0).multiply(
      viewmodelEulerToQuat(0, 0, -Math.PI / 2),
    ),
    triggerPalm = buildHand(TRIGGER_HAND, TRIGGER_INDEX, false),
    triggerHandGroup = new Group();
  triggerHandGroup.quaternion.copy(triggerHandQuat);
  triggerHandGroup.position
    .fromArray(RIFLE.grip)
    .sub(new ViewmodelTmpVecB(0.006, -0.031, -0.085).applyQuaternion(triggerHandQuat));
  const gloveMaterial = getMat('glove_fabric');
  const armorMaterial = getMat('rubber');
  triggerHandGroup.add(
    makeMesh(triggerPalm.fabric, gloveMaterial),
    makeMesh(triggerPalm.armor, armorMaterial),
  );
  const triggerIndex = triggerPalm.index;
  const indexOpen = triggerIndex?.[0];
  const indexCurl = triggerIndex?.[1];
  if (!indexOpen || !indexCurl) {
    throw new Error('trigger finger');
  }
  const triggerFingerMesh = makeMesh(indexOpen.clone(), gloveMaterial);
  triggerHandGroup.add(triggerFingerMesh);
  weaponBody.add(triggerHandGroup);
  const Epos = geomAttr(indexOpen, 'position'),
    Ecurl = geomAttr(indexCurl, 'position'),
    Npos = geomAttr(indexOpen, 'normal'),
    Ncurl = geomAttr(indexCurl, 'normal');
  let lastFingerAmount = -1;
  const setTriggerFinger = function setTriggerFinger(amount: number): void {
    if (Math.abs(amount - lastFingerAmount) < 0.004) {
      return;
    }
    lastFingerAmount = amount;
    const positions = geomAttr(triggerFingerMesh.geometry, 'position'),
      normals = geomAttr(triggerFingerMesh.geometry, 'normal'),
      openPositions = Epos.array,
      curlPositions = Ecurl.array,
      openNormals = Npos.array,
      curlNormals = Ncurl.array;
    for (let index = 0; index < openPositions.length; index += 1) {
      const openPos = openPositions[index] ?? 0;
      const curlPos = curlPositions[index] ?? 0;
      const openNrm = openNormals[index] ?? 0;
      const curlNrm = curlNormals[index] ?? 0;
      positions.array[index] = openPos + (curlPos - openPos) * amount;
      normals.array[index] = openNrm + (curlNrm - openNrm) * amount;
    }
    positions.needsUpdate = true;
    normals.needsUpdate = true;
  };
  // Left support hand: 4 identical-topology poses (handguard rest, beer-can mag grip,
  // open palm-heel slap, charging-handle hook) blended smoothly during reloads.
  const supportHandQuat = viewmodelEulerToQuat(0, 0, Math.PI / 2 - 0.36).multiply(
      viewmodelEulerToQuat(0.1, -0.08, 0),
    ),
    supportPalm = buildHand(SUPPORT_HAND, undefined, false),
    supportMagPalm = buildHand(SUPPORT_MAG_HAND, undefined, false),
    supportSlapPalm = buildHand(SUPPORT_SLAP_HAND, undefined, false),
    supportRackPalm = buildHand(SUPPORT_RACK_HAND, undefined, false),
    supportFabricMesh = makeMesh(supportPalm.fabric.clone(), gloveMaterial),
    supportArmorMesh = makeMesh(supportPalm.armor.clone(), armorMaterial),
    supportHandGroup = new Group();
  supportHandGroup.add(supportFabricMesh, supportArmorMesh);
  weaponBody.add(supportHandGroup);
  const sFabOpenP = geomAttr(supportPalm.fabric, 'position'),
    sFabMagP = geomAttr(supportMagPalm.fabric, 'position'),
    sFabSlapP = geomAttr(supportSlapPalm.fabric, 'position'),
    sFabRackP = geomAttr(supportRackPalm.fabric, 'position'),
    sFabOpenN = geomAttr(supportPalm.fabric, 'normal'),
    sFabMagN = geomAttr(supportMagPalm.fabric, 'normal'),
    sFabSlapN = geomAttr(supportSlapPalm.fabric, 'normal'),
    sFabRackN = geomAttr(supportRackPalm.fabric, 'normal'),
    sArmOpenP = geomAttr(supportPalm.armor, 'position'),
    sArmMagP = geomAttr(supportMagPalm.armor, 'position'),
    sArmSlapP = geomAttr(supportSlapPalm.armor, 'position'),
    sArmRackP = geomAttr(supportRackPalm.armor, 'position'),
    sArmOpenN = geomAttr(supportPalm.armor, 'normal'),
    sArmMagN = geomAttr(supportMagPalm.armor, 'normal'),
    sArmSlapN = geomAttr(supportSlapPalm.armor, 'normal'),
    sArmRackN = geomAttr(supportRackPalm.armor, 'normal'),
    canMorphSupport =
      sFabOpenP.array.length === sFabMagP.array.length &&
      sFabOpenP.array.length === sFabSlapP.array.length &&
      sFabOpenP.array.length === sFabRackP.array.length &&
      sArmOpenP.array.length === sArmMagP.array.length &&
      sArmOpenP.array.length === sArmSlapP.array.length &&
      sArmOpenP.array.length === sArmRackP.array.length;
  let lastSupportMag = -1,
    lastSupportSlap = -1,
    lastSupportRack = -1;
  const setSupportHandPose = function setSupportHandPose(
    wMag: number,
    wSlap: number,
    wRack: number,
  ): void {
    let wm = saturate(wMag),
      ws = saturate(wSlap),
      wr = saturate(wRack);
    const sum = wm + ws + wr;
    if (sum > 1) {
      const inv = 1 / sum;
      wm *= inv;
      ws *= inv;
      wr *= inv;
    }
    if (
      !canMorphSupport ||
      (Math.abs(wm - lastSupportMag) < 0.004 &&
        Math.abs(ws - lastSupportSlap) < 0.004 &&
        Math.abs(wr - lastSupportRack) < 0.004)
    ) {
      return;
    }
    lastSupportMag = wm;
    lastSupportSlap = ws;
    lastSupportRack = wr;
    const blendAttr = (
      dstGeo: BufferGeometry,
      openP: BufferAttribute,
      magP: BufferAttribute,
      slapP: BufferAttribute,
      rackP: BufferAttribute,
      openN: BufferAttribute,
      magN: BufferAttribute,
      slapN: BufferAttribute,
      rackN: BufferAttribute,
    ): void => {
      const pos = geomAttr(dstGeo, 'position'),
        nrm = geomAttr(dstGeo, 'normal'),
        opArr = openP.array,
        mpArr = magP.array,
        spArr = slapP.array,
        rpArr = rackP.array,
        onArr = openN.array,
        mnArr = magN.array,
        snArr = slapN.array,
        rnArr = rackN.array;
      for (let i = 0; i < opArr.length; i += 1) {
        const op = opArr[i] ?? 0,
          on = onArr[i] ?? 0;
        pos.array[i] =
          op +
          ((mpArr[i] ?? 0) - op) * wm +
          ((spArr[i] ?? 0) - op) * ws +
          ((rpArr[i] ?? 0) - op) * wr;
        nrm.array[i] =
          on +
          ((mnArr[i] ?? 0) - on) * wm +
          ((snArr[i] ?? 0) - on) * ws +
          ((rnArr[i] ?? 0) - on) * wr;
      }
      pos.needsUpdate = true;
      nrm.needsUpdate = true;
    };
    blendAttr(
      supportFabricMesh.geometry,
      sFabOpenP,
      sFabMagP,
      sFabSlapP,
      sFabRackP,
      sFabOpenN,
      sFabMagN,
      sFabSlapN,
      sFabRackN,
    );
    blendAttr(
      supportArmorMesh.geometry,
      sArmOpenP,
      sArmMagP,
      sArmSlapP,
      sArmRackP,
      sArmOpenN,
      sArmMagN,
      sArmSlapN,
      sArmRackN,
    );
  };
  // Camera-space 2-bone IK arm sleeves anchored to fixed shoulders with outward/downward elbows.
  const armsRoot = new Group();
  armsRoot.name = 'viewmodel-arms';
  const makeArmRig = (cfg: (typeof DEFAULT_ARM_IK)['left']) => {
    const upperGeo = buildArmSegment(cfg.upperLen, 0.052, 0.044, false);
    const lowerGeo = buildArmSegment(cfg.lowerLen, 0.044, 0.035, true);
    return {
      cfg,
      upperGeo,
      lowerGeo,
      upper: makeMesh(upperGeo, gloveMaterial),
      lower: makeMesh(lowerGeo, gloveMaterial),
      ik: createArmIkOutput(),
    };
  };
  const leftArm = makeArmRig(DEFAULT_ARM_IK.left);
  const rightArm = makeArmRig(DEFAULT_ARM_IK.right);
  armsRoot.add(leftArm.upper, leftArm.lower, rightArm.upper, rightArm.lower);
  armsRoot.traverse((object: Object3D): void => {
    object.layers.set(qualityScale);
  });
  ctx.camera.add(armsRoot);
  const _weaponToCam = new Matrix4(),
    _handToCam = new Matrix4(),
    _wristCam = new Vector3(),
    _wristHintCam = new Vector3();
  const updateArmIk = (): void => {
    const showArms = root.visible && root.parent === ctx.camera;
    armsRoot.visible = showArms;
    if (!showArms) {
      return;
    }
    root.updateMatrix();
    pivotGroup.updateMatrix();
    weaponBody.updateMatrix();
    _weaponToCam.multiplyMatrices(root.matrix, pivotGroup.matrix).multiply(weaponBody.matrix);

    supportHandGroup.updateMatrix();
    _handToCam.multiplyMatrices(_weaponToCam, supportHandGroup.matrix);
    _wristCam.fromArray(WRIST_ANCHOR_LEFT).applyMatrix4(_handToCam);
    _wristHintCam.set(0, 1, 0).transformDirection(_handToCam);
    solveArmIk(leftArm.cfg, _wristCam, leftArm.ik, _wristHintCam);
    leftArm.upper.position.copy(leftArm.ik.shoulder);
    leftArm.upper.quaternion.copy(leftArm.ik.upperQuat);
    leftArm.upper.scale.set(1, leftArm.ik.upperScaleY, 1);
    leftArm.lower.position.copy(leftArm.ik.elbow);
    leftArm.lower.quaternion.copy(leftArm.ik.lowerQuat);
    leftArm.lower.scale.set(1, leftArm.ik.lowerScaleY, 1);

    triggerHandGroup.updateMatrix();
    _handToCam.multiplyMatrices(_weaponToCam, triggerHandGroup.matrix);
    _wristCam.fromArray(WRIST_ANCHOR_RIGHT).applyMatrix4(_handToCam);
    _wristHintCam.set(0, 1, 0).transformDirection(_handToCam);
    solveArmIk(rightArm.cfg, _wristCam, rightArm.ik, _wristHintCam);
    rightArm.upper.position.copy(rightArm.ik.shoulder);
    rightArm.upper.quaternion.copy(rightArm.ik.upperQuat);
    rightArm.upper.scale.set(1, rightArm.ik.upperScaleY, 1);
    rightArm.lower.position.copy(rightArm.ik.elbow);
    rightArm.lower.quaternion.copy(rightArm.ik.lowerQuat);
    rightArm.lower.scale.set(1, rightArm.ik.lowerScaleY, 1);
  };
  let prevAdsLin = 0,
    lastStepIndex = 0;
  /** Support hand forearm point (hand local; mirrored from left, x flipped). */
  const supportForearm = new ViewmodelTmpVecB(
    -(SUPPORT_HAND.forearm?.[0] ?? 0),
    SUPPORT_HAND.forearm?.[1] ?? 0,
    SUPPORT_HAND.forearm?.[2] ?? 1,
  );
  if (ctx.viewCamera) {
    ctx.viewCamera.fov = rigSpec.viewFovHip;
    ctx.viewCamera.updateProjectionMatrix?.();
  }
  const halfFov = ((ctx.viewCamera?.fov ?? rigSpec.viewFovHip) * Math.PI) / 360;
  /**
   * The position of the gun on the switch. With the right hand holding the handle, the gun turns around the wrists of the handle, not flat:
   * (a) Turn around the barrel axle, turn one 152 to the point of view of the gun (e.g. opening of a magazine well);
   * The point where you have to work (focus) below the middle line rectified below the middle line (in half a field asks for the wrist to be raised first.
   * WRIST LIFT) at most, it is not enough to lift the whole gun up by the arm.
   * Returns the 6 deviations in the rifle orbit, and the conversion of the camera coordinates under this position.
   */
  const present = (axis: Vector3, facing: number, focus: Vector3, below: number) => {
    const p0 = new ViewmodelTmpVecB().fromArray(viewmodelIdlePose.p),
      e0 = new Euler(...(viewmodelIdlePose.r as [number, number, number]), 'YXZ' as EulerOrder),
      q0 = new ViewmodelTmpQuat().setFromEuler(e0),
      wrist = new ViewmodelTmpVecB().fromArray(RIFLE.grip),
      pivot = wrist.clone().applyQuaternion(q0).add(p0),
      barrel = new ViewmodelTmpVecB(0, 0, -1).applyQuaternion(q0),
      flat = (v: Vector3): Vector3 => v.clone().addScaledVector(barrel, -v.dot(barrel)).normalize(),
      axisCam = flat(axis.clone().applyQuaternion(q0)),
      toEye = flat(focus.clone().applyQuaternion(q0).add(p0).negate()),
      full = Math.atan2(axisCam.clone().cross(toEye).dot(barrel), axisCam.dot(toEye)),
      roll = Math.sign(full) * Math.max(Math.abs(full) - facing, 0),
      qRoll = new ViewmodelTmpQuat().setFromAxisAngle(barrel, roll).multiply(q0),
      side = new ViewmodelTmpVecB(1, 0, 0),
      posed = (lift: number) => {
        const q = new ViewmodelTmpQuat().setFromAxisAngle(side, lift).multiply(qRoll),
          p = pivot.clone().sub(wrist.clone().applyQuaternion(q));
        return { q, p, at: focus.clone().applyQuaternion(q).add(p) };
      },
      want = -below * Math.tan(halfFov);
    // The higher we lift, the closer we get Possible, the closer we get to the image: two to the focus y / depth = want
    let lo = 0,
      hi = WRIST_LIFT;
    for (let k = 0; k < 30; k += 1) {
      const mid = (lo + hi) / 2,
        { at } = posed(mid);
      if (at.y / -at.z < want) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    // When the wrist is not high enough, the rest of the gun is carried up by the arm.
    const { q: q1, p: p1, at: atFinal } = posed(lo);
    if (atFinal.y / -atFinal.z < want) {
      p1.y += want * -atFinal.z - atFinal.y;
    }
    const e1 = new Euler().setFromQuaternion(q1, 'YXZ'),
      inv = q1.clone().invert(),
      wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    return {
      offset: [
        p1.x - p0.x,
        p1.y - p0.y,
        p1.z - p0.z,
        wrap(e1.x - e0.x),
        wrap(e1.y - e0.y),
        wrap(e1.z - e0.z),
      ],
      toRifle: (cam: Vector3): Vector3 => cam.clone().sub(p1).applyQuaternion(inv),
      toRifleDir: (cam: Vector3): Vector3 => cam.clone().applyQuaternion(inv),
      /**
       * When the hand is close to the eye, the front arm is behind it: turn your hand and let the Salary arm (local direction of the hand) be in the camera towards hang (lower left)
       * Return this hand in the direction of the gun coordinates.
       */
      hang: (q: Quaternion, forearm: Vector3, hang: Vector3): Quaternion => {
        const cam = q1.clone().multiply(q),
          now = forearm.clone().applyQuaternion(cam).normalize();
        return inv
          .clone()
          .multiply(new ViewmodelTmpQuat().setFromUnitVectors(now, hang.clone().normalize()))
          .multiply(cam);
      },
    };
  };
  // Switching cartridges: The opening of the well of the magazine goes up to the vertical line of view (90°) and looks reaffirms from the side the wellhead and the whole magazine; the mid-point of the magazine is carried 25% below the middle line of the picture.
  // Thrust: Turn the left side of the gun to 60° and look at it.
  const showWell = present(
      new ViewmodelTmpVecB(0, -1, 0),
      Math.PI / 2,
      new ViewmodelTmpVecB(magPos.x, magPos.y - MAG.len / 2, magPos.z),
      0.25,
    ),
    showLeft = present(
      new ViewmodelTmpVecB(-1, 0, 0),
      Math.PI / 3,
      new ViewmodelTmpVecB().fromArray(RIFLE.handlePos),
      0.25,
    );
  /** Wallet position outside the image (camera coordinates): At a depth Keeping 0.25 m from the eye, 20 c 6,000 cm below the image, a little left. */
  const pouchInView = (): Vector3 => {
    const depth = 0.25;
    return new ViewmodelTmpVecB(-0.08, -(Math.tan(halfFov) * depth + 0.2), -depth);
  };
  const palmGripOffset = new ViewmodelTmpVecB(0, -0.015, -0.055),
    /** Hand position: heading towards q, the point of infset falls on the att of the gun. */
    handPoseAt = (
      q: Quaternion,
      at: readonly number[],
      offset: Vector3 = palmGripOffset,
    ): HandPose => ({
      q: q.clone(),
      p: new ViewmodelTmpVecB().fromArray(at).sub(offset.clone().applyQuaternion(q)),
    }),
    supportRestPose = handPoseAt(supportHandQuat, rigSpec.sockets.foregrip),
    // Beer-Can Grip: the palms close to the lower part of the cartridge, the left side of the wall, and the four fingers close to the front ridge and the right side along the cartridge.
    // The thumbs are pressurized upwards along the vertical axis of the magazine, avoiding both the wellhead and the right hand trigger.
    magGripPose = ((): HandPose => {
      const lowerOffset = 0.082,
        magCenterY = magPos.y - MAG.upper - lowerOffset * Math.cos(MAG.rake),
        magCenterZ = magPos.z - lowerOffset * Math.sin(MAG.rake),
        q = viewmodelEulerToQuat(MAG.rake, 0, 0)
          .multiply(viewmodelEulerToQuat(0, 0, Math.PI / 2))
          .multiply(viewmodelEulerToQuat(0.16, -0.1, -0.14));
      return handPoseAt(q, [-MAG.half - 0.005, magCenterY, magCenterZ + 0.008]);
    })(),
    // Thrust the handle: pull it up from the bottom left.
    handlePose = handPoseAt(
      showLeft.hang(
        supportHandQuat.clone().multiply(viewmodelEulerToQuat(0.45, 0, 0)),
        supportForearm,
        FOREARM_HANG,
      ),
      [
        (RIFLE.handlePos[0] ?? 0) - 0.013,
        (RIFLE.handlePos[1] ?? 0) - 0.006,
        (RIFLE.handlePos[2] ?? 0) + 0.008,
      ],
    ),
    // Pull the handle with the gun crew.
    rackTravel = RIFLE.boltTravel,
    reloadPlans = buildReloadPlans({
      rest: supportRestPose,
      grip: magGripPose,
      handle: handlePose,
      well: magPos.clone(),
      magAxis: new ViewmodelTmpVecB(0, -1, 0),
      magPull: MAG.upper + 0.01,
      magRake: MAG.rake,
      left: new ViewmodelTmpVecB(-1, 0, 0),
      pouch: showWell.toRifle(pouchInView()),
      rackTravel,
      showWell: showWell.offset,
      showLeft: showLeft.offset,
      down: showWell.toRifleDir(new ViewmodelTmpVecB(0, -1, 0)),
    }),
    // Position of the cartridge relative to hand: Production relative to the moment of residence in a slot
    magInHandQuat = magGripPose.q.clone().invert(),
    magInHandPos = magPos.clone().sub(magGripPose.p).applyQuaternion(magInHandQuat),
    handSample: number[] = [0, 0, 0, 0, 0, 0],
    handTurn: number[] = [0, 0, 0],
    handPoseSample: number[] = [0, 0, 0],
    rifleOffset: number[] = [0, 0, 0, 0, 0, 0],
    sampledQuat = new ViewmodelTmpQuat(),
    dropAxis = new ViewmodelTmpVecB();
  supportHandGroup.position.copy(supportRestPose.p);
  supportHandGroup.quaternion.copy(supportRestPose.q);
  root.traverse((object: Object3D): void => {
    object.layers.set(qualityScale);
  });
  ctx.camera.add(root);
  const triangleCount =
    Object.values(skinColors).reduce((sum, geo): number => sum + viewmodelTriangleCount(geo), 0) +
    viewmodelTriangleCount(triggerPalm.fabric) +
    viewmodelTriangleCount(indexOpen) +
    viewmodelTriangleCount(supportPalm.fabric) +
    viewmodelTriangleCount(leftArm.upperGeo) +
    viewmodelTriangleCount(leftArm.lowerGeo) +
    viewmodelTriangleCount(rightArm.upperGeo) +
    viewmodelTriangleCount(rightArm.lowerGeo) +
    (handLeft ? viewmodelTriangleCount(handLeft.geometry) : 0) +
    2;
  let meshCount = 0;
  root.traverse((object: Object3D): void => {
    if (object instanceof Mesh) {
      meshCount += 1;
    }
  });
  armsRoot.traverse((object: Object3D): void => {
    if (object instanceof Mesh) {
      meshCount += 1;
    }
  });
  log.info(
    `[weapon] ${RIFLE.name}: ${Math.round(triangleCount)} tris, ${meshCount} meshes (flash only while firing)`,
  );
  const random = (() => {
      if (ctx.rng && ctx.rng.fork) {
        return ctx.rng.fork();
      }
      return Math.random;
    })(),
    weaponState = {
      t: 0,
      cooldown: 0,
      prevFire: false,
      dryDone: false,
      autoReload: -1,
      reload: null as ReloadAnim | null,
      burst: 0,
      lastShot: -9,
      bloom: 0,
      heat: 0,
      smoke: 0,
      smokeTick: 0,
      adsLin: 0,
      adsE: 0,
      sprintT: 0,
      bobPhase: 0,
      bobAmt: 0,
      finger: 0,
      boltT: 9,
      boltLocked: false,
      flashT: 0,
      flashDur: handfeel.weapon.muzzleLightDuration,
      recPhase: 0,
      wasGround: true,
      lastVy: 0,
      spreadS: handfeel.weapon.spreadHip,
      idleT: 0,
      inspect: -1,
      meleeT: -1,
      meleeHit: false,
      meleeCd: 0,
      meleeW: 0,
      semiQueued: false,
      semiQueuedAt: 0,
      kZ: viewmodelSpring(520, 30),
      kP: viewmodelSpring(380, 26),
      kY: viewmodelSpring(300, 22),
      kR: viewmodelSpring(300, 20),
      swY: viewmodelSpring(110, 15),
      swP: viewmodelSpring(110, 15),
      jY: viewmodelSpring(140, 13),
      jP: viewmodelSpring(140, 13),
      bump: viewmodelSpring(600, 30),
    },
    debug: WeaponDebug = {
      freeze: false,
      reloadT: null,
      empty: false,
      flash: false,
      noFire: false,
    },
    weapon = {
      name: RIFLE.name,
      fireMode: readFireMode(),
      ammo: handfeel.weapon.magSize,
      magSize: handfeel.weapon.magSize,
      reserve: handfeel.weapon.reserve,
      state: 'idle',
      ads: 0,
      spread: handfeel.weapon.spreadHip,
      damage: handfeel.weapon.damage,
      rpm: handfeel.weapon.rpm,
      root: root,
      debug: debug,
      info: { tris: Math.round(triangleCount), meshes: meshCount },
      update: updateWeapon,
      reset: resetWeapon,
      setVisible(visible: boolean): void {
        root.visible = visible;
        armsRoot.visible = visible && root.parent === ctx.camera;
      },
      muzzleWorld: muzzleWorldFn,
      reloadNow: startReload,
      addAmmo(amount: number): void {
        weapon.reserve += amount;
      },
      setWetness(wetness: number): void {
        viewmodelRainAmountUniform.value = Math.max(0, Math.min(1, wetness || 0));
      },
      snap(): void {
        weaponState.adsLin = ctx.input.ads ? 1 : 0;
        for (const springKey of recoilSprings) {
          weaponState[springKey].x = 0;
          weaponState[springKey].v = 0;
        }
        weaponState.sprintT = ctx.player.sprinting ? 1 : 0;
      },
    };
  function resetWeapon(): void {
    weapon.ammo = handfeel.weapon.magSize;
    weapon.reserve = handfeel.weapon.reserve;
    weapon.state = 'idle';
    weapon.ads = 0;
    Object.assign(weaponState, {
      cooldown: 0,
      prevFire: false,
      dryDone: false,
      autoReload: -1,
      reload: null,
      burst: 0,
      lastShot: -9,
      bloom: 0,
      heat: 0,
      smoke: 0,
      adsLin: 0,
      adsE: 0,
      sprintT: 0,
      boltT: 9,
      boltLocked: false,
      flashT: 0,
      idleT: 0,
      inspect: -1,
      meleeT: -1,
      meleeHit: false,
      meleeCd: 0,
      meleeW: 0,
      semiQueued: false,
    });
    for (const springKey of recoilSprings) {
      weaponState[springKey].x = 0;
      weaponState[springKey].v = 0;
    }
    roundMesh.visible = true;
    magGroup.visible = true;
    magGroup.position.copy(magPos);
    magGroup.quaternion.identity();
    supportHandGroup.position.copy(supportRestPose.p);
    supportHandGroup.quaternion.copy(supportRestPose.q);
    setSupportHandPose(0, 0, 0);
    root.position.fromArray(viewmodelIdlePose.p);
    root.rotation.set(
      readDefined(viewmodelIdlePose.r[0]),
      readDefined(viewmodelIdlePose.r[1]),
      readDefined(viewmodelIdlePose.r[2]),
      'YXZ',
    );
    pivotGroup.rotation.set(0, 0, 0, 'YXZ');
    prevAdsLin = 0;
    lastStepIndex = 0;
    if (ctx.viewCamera) {
      ctx.viewCamera.fov = rigSpec.viewFovHip;
      ctx.viewCamera.updateProjectionMatrix?.();
    }
    updateArmIk();
  }
  const localToWorld = function localToWorld(localPos: readonly number[], out: Vector3): Vector3 {
    root.updateMatrix();
    pivotGroup.updateMatrix();
    weaponBody.updateMatrix();
    _weaponToCam.multiplyMatrices(root.matrix, pivotGroup.matrix).multiply(weaponBody.matrix);
    out.fromArray(localPos).applyMatrix4(_weaponToCam);
    const camera = ctx.camera,
      fovScale =
        Math.tan((camera.fov * Math.PI) / 360) / Math.tan((ctx.viewCamera.fov * Math.PI) / 360);
    return (
      (out.x *= fovScale),
      (out.y *= fovScale),
      out.applyQuaternion(camera.quaternion).add(camera.position)
    );
  };
  function muzzleWorldFn(out: Vector3 = new ViewmodelTmpVecB()): Vector3 {
    return localToWorld(RIFLE.muzzle, out);
  }
  function startReload(): boolean {
    // Melee can't change a bullet until he's finished.
    if (weaponState.meleeT >= 0) {
      return false;
    }
    if (
      !canStartReload({
        reloading: Boolean(weaponState.reload),
        ammo: weapon.ammo,
        magSize: weapon.magSize,
        reserve: weapon.reserve,
      })
    ) {
      return false;
    }
    const magEmpty = weapon.ammo <= 0;
    return (
      (weaponState.reload = {
        t: 0,
        T: magEmpty ? reloadPlans.empty.T : reloadPlans.tactical.T,
        empty: magEmpty,
        f: {},
      }),
      (weaponState.autoReload = -1),
      ctx.events.emit(GameEvents.WeaponReload, { phase: 'start', empty: magEmpty }),
      true
    );
  }
  /** Ratified: 4 ); */
  const TRACER_EVERY = 4;
  const shotDirection = new ViewmodelTmpVecB(),
    muzzlePosition = new ViewmodelTmpVecB(),
    hitPosition = new ViewmodelTmpVecB(),
    ejectDir = new ViewmodelTmpVecB(),
    shellVelocity = new ViewmodelTmpVecB(),
    shotOrigin = new ViewmodelTmpVecB();
  const fireShot = function fireShot(): void {
    const player = ctx.player,
      camera = ctx.camera,
      feel = handfeel.weapon;
    weapon.ammo -= 1;
    weaponState.burst += 1;
    weaponState.lastShot = weaponState.t;
    weaponState.heat = Math.min(feel.heatCap, weaponState.heat + feel.heatPerShot);
    const spreadAngle = weapon.spread,
      spreadPhase = random() * Math.PI * 2;
    const spreadOffset = fireSpreadOffset(spreadPhase, Math.tan(spreadAngle), random());
    shotDirection
      .set(spreadOffset.x, spreadOffset.y, -1)
      .normalize()
      .applyQuaternion(camera.quaternion);
    shotOrigin.copy(player.eye ?? camera.position);
    let hit = null;
    try {
      hit = ctx.combat.playerShot(shotOrigin, shotDirection, {
        damage: feel.damage,
        range: feel.range,
      });
    } catch {}
    if (hit && hit.point) {
      hitPosition.copy(hit.point);
    } else {
      hitPosition.copy(shotOrigin).addScaledVector(shotDirection, feel.range);
    }
    muzzleWorldFn(muzzlePosition);
    const fx = ctx.fx;
    if (fx) {
      if (fx.tracer) {
        fx.tracer(muzzlePosition, hitPosition, { tracer: weapon.ammo % TRACER_EVERY === 0 });
      }
      if (fx.shell) {
        localToWorld(RIFLE.eject, ejectDir);
        shellVelocity
          .set(2 + random() * 1.2, 1.2 + random() * 0.8, 0.5 - random() * 0.6)
          .applyQuaternion(camera.quaternion);
        if (player.vel) {
          shellVelocity.add(player.vel);
        }
        fx.shell(ejectDir, shellVelocity);
      }
    }
    if (ctx.render && ctx.render.lightPool) {
      ctx.render.lightPool.flash(
        muzzlePosition,
        feel.muzzleLightColor,
        feel.muzzleLightIntensity,
        feel.muzzleLightDistance,
        feel.muzzleLightDuration,
      );
    }
    ctx.events.emit(GameEvents.WeaponFire, {
      suppressed: Boolean((ctx as { loadout?: { suppressor?: boolean } }).loadout?.suppressor),
      origin: shotOrigin,
      dir: shotDirection,
      muzzle: muzzlePosition,
      ads: weaponState.adsE,
    });
    const recoilScale = fireRecoilScale(weaponState.adsE, Boolean(player.crouching)),
      burstCount = weaponState.burst,
      pitchScale = burstPitchScale(burstCount),
      yawImpulse = fireYawImpulse(burstCount, recoilScale, random(), weaponState.recPhase);
    if (player.addRecoil) {
      player.addRecoil(firePitchImpulse(recoilScale, pitchScale, random()), yawImpulse);
    }
    if (player.addShake) {
      player.addShake(feel.shakePerShot * recoilScale);
    }
    weaponState.kZ.v += feel.springKickZ * lerp(1, 0.6, weaponState.adsE);
    weaponState.kP.v += feel.springKickP * recoilScale;
    weaponState.kY.v += (random() - 0.5) * feel.springKickY * recoilScale;
    weaponState.kR.v += (random() - 0.5) * feel.springKickRoll * recoilScale;
    weaponState.bloom = Math.min(feel.bloomCap, weaponState.bloom + feel.bloomPerShot);
    weaponState.flashT = weaponState.flashDur = feel.flashBase + random() * feel.flashJitter;
    const flashUniforms = handsRoot.material.uniforms;
    const uSeed = flashUniforms['uSeed'];
    const uJet = flashUniforms['uJet'];
    if (uSeed) {
      uSeed.value = random() * 100;
    }
    if (uJet) {
      uJet.value = 0.6 + random() * 0.6;
    }
    handsRoot.rotation.z = (random() - 0.5) * 0.4;
    const flashScale = (0.8 + random() * 0.5) * lerp(1, 0.62, weaponState.adsE);
    handsRoot.scale.set(flashScale, flashScale, flashScale * (0.8 + random() * 0.5));
    weaponState.boltT = 0;
    if (weapon.ammo <= 0) {
      weaponState.boltLocked = true;
      roundMesh.visible = false;
    }
  };
  /** Cut-off mode: Remember the choice, the trigger line was empty, the gun was light. Multiple shots were fired. */
  function setFireMode(mode: FireMode): void {
    weapon.fireMode = mode;
    weaponState.semiQueued = false;
    weaponState.kR.v += 0.35;
    weaponState.bump.v -= 0.04;
    try {
      localStorage.setItem(FIRE_MODE_KEY, mode);
    } catch {
      // I can't save it. It's only here.
    }
    ctx.events.emit(GameEvents.WeaponFireMode, { mode });
  }
  const meleeEye = new ViewmodelTmpVecB(),
    meleeForward = new ViewmodelTmpVecB();
  /** Melee: As determined by the subsequent 0.1 s hand, the whole WIPO action 0.42 s; cannot fire and cannot change the bullet when s Percentage of sprinting, reloading cannot be Melee. */
  function updateMelee(dt: number): void {
    const input = ctx.input,
      player = ctx.player,
      tune = handfeel.combat;
    weaponState.meleeCd -= dt;
    if (
      input.pressed &&
      input.pressed('melee') &&
      weaponState.meleeCd <= 0 &&
      !weaponState.reload &&
      weaponState.sprintT < 0.45 &&
      root.visible &&
      !debug.noFire
    ) {
      weaponState.meleeT = 0;
      weaponState.idleT = 0;
      weaponState.meleeHit = false;
      weaponState.meleeCd = tune.meleeCooldown;
      weaponState.inspect = -1;
      ctx.events.emit(GameEvents.WeaponMelee, {});
    }
    if (weaponState.meleeT < 0) {
      weaponState.meleeW = 0;
      return;
    }
    const t = (weaponState.meleeT += dt);
    if (!weaponState.meleeHit && t >= MELEE_CONTACT_SEC) {
      weaponState.meleeHit = true;
      meleeEye.copy(player.eye ?? ctx.camera.position);
      meleeForward.set(0, 0, -1).applyQuaternion(ctx.camera.quaternion);
      const point = ctx.combat.playerMelee?.(meleeEye, meleeForward);
      if (point) {
        player.addShake?.(0.35);
        weaponState.kZ.v += 0.6;
      }
    }
    weaponState.meleeW =
      t < MELEE_CONTACT_SEC
        ? viewmodelSmootherstep(t / MELEE_CONTACT_SEC)
        : 1 - viewmodelSmootherstep((t - MELEE_CONTACT_SEC - 0.06) / 0.26);
    if (t >= MELEE_TOTAL_SEC) {
      weaponState.meleeT = -1;
      weaponState.meleeW = 0;
    }
  }
  function updateWeapon(dt: number): void {
    const player = ctx.player,
      input = ctx.input;
    if (!player || !input || !player.alive) {
      weaponState.prevFire = false;
      weaponState.semiQueued = false;
      if (handsRoot) {
        handsRoot.visible = false;
      }
      return;
    }
    weaponState.t += dt;
    const controlSample = {
      fire: Boolean(input.fire),
      ads: Boolean(input.ads),
      sprinting: Boolean(player.sprinting),
      reloading: Boolean(weaponState.reload),
      visible: root.visible,
      noFire: Boolean(debug.noFire),
      sprintBlend: weaponState.sprintT,
    };
    const wantsFire = wantFire(controlSample);
    if (semiShotQueued(weapon.fireMode, wantsFire, weaponState.prevFire)) {
      weaponState.semiQueued = true;
      weaponState.semiQueuedAt = weaponState.t;
    }
    weaponState.prevFire = wantsFire;
    if (input.pressed && input.pressed('firemode') && !weaponState.reload) {
      setFireMode(nextFireMode(weapon.fireMode));
    }
    if (!wantsFire) {
      weaponState.dryDone = false;
    }
    const sprintPose = wantSprintPose(controlSample, wantsFire);
    weaponState.sprintT = damp(weaponState.sprintT, sprintPose ? 1 : 0, 9, dt);
    if (input.pressed && input.pressed('reload')) {
      startReload();
    }
    updateMelee(dt);
    // Pulling the pole in is a dispersed move.
    selectorLever.rotation.x = damp(
      selectorLever.rotation.x,
      SELECTOR_ANGLE[weapon.fireMode],
      30,
      dt,
    );
    if (weaponState.autoReload >= 0 && weaponState.meleeT < 0) {
      weaponState.autoReload -= dt;
      if (weaponState.autoReload < 0) {
        startReload();
      }
    }
    let rackPull = 0;
    if (debug.reloadT !== null && !weaponState.reload) {
      weaponState.reload = {
        t: 0,
        T: debug.empty ? reloadPlans.empty.T : reloadPlans.tactical.T,
        empty: debug.empty,
        f: {},
      };
    }
    rifleOffset.fill(0);
    if (weaponState.reload) {
      const reload = weaponState.reload;
      if (debug.reloadT !== null) {
        reload.t = debug.reloadT;
      } else {
        reload.t += dt;
      }
      const plan = reload.empty ? reloadPlans.empty : reloadPlans.tactical,
        t = reload.t,
        cue = (phase: string, at: number): boolean => {
          if (t < at || reload.f[phase]) {
            return false;
          }
          reload.f[phase] = 1;
          ctx.events.emit(GameEvents.WeaponReload, { phase, empty: reload.empty });
          return true;
        };
      // Impulse scaling from physical mass ratio (mag / hand / bolt carrier relative to rifle).
      const tactile = debug.reloadT === null;
      if (tactile) {
        for (const camCue of plan.camCues) {
          const flagKey = `cam_${camCue.id}`;
          if (t >= camCue.t && !reload.f[flagKey]) {
            reload.f[flagKey] = 1;
            player.addCameraImpulse?.(camCue.pitch, camCue.yaw, camCue.roll);
          }
        }
      }
      if (cue('magout', plan.cues.magout)) {
        weaponState.bump.v += RECOIL_FEEL * (MASS.mag / MASS.rifle) * plan.speeds.magout;
        weaponState.kR.v -= 0.55;
        if (tactile) player.addShake?.(0.02);
      }
      if (t >= plan.fresh && !reload.f.fresh) {
        reload.f.fresh = 1;
        roundMesh.visible = true;
      }
      if (cue('magin', plan.cues.magin)) {
        weaponState.bump.v += RECOIL_FEEL * (MASS.mag / MASS.rifle) * plan.speeds.magin;
        weaponState.kP.v += 0.45;
        weaponState.kR.v += 0.65;
        if (tactile) player.addShake?.(0.032);
        const loaded = Math.min(weapon.magSize - weapon.ammo, weapon.reserve);
        weapon.ammo += loaded;
        weapon.reserve -= loaded;
        if (!reload.empty) {
          weaponState.boltLocked = false;
        }
      }
      if (t >= plan.cues.tap && !reload.f.tap) {
        reload.f.tap = 1;
        weaponState.bump.v +=
          RECOIL_FEEL * (MASS.hand / MASS.rifle) * plan.speeds.tap * HOLD_TRANSFER;
        weaponState.kP.v += 0.65;
        weaponState.kR.v += 0.4;
        if (tactile) player.addShake?.(0.045);
      }
      if (plan.rack) {
        const rack = plan.rack;
        if (t >= rack.grab && t < rack.release) {
          sampleKeys(plan.hand, t, handSample);
          rackPull = saturate((handSample[2]! - rack.z0) / (rack.z1 - rack.z0));
        } else if (t >= rack.release) {
          const s = t - rack.release,
            w = RACK_SPRING.omega,
            z = RACK_SPRING.zeta,
            wd = w * Math.sqrt(1 - z * z);
          rackPull =
            wd * s >= Math.PI - Math.atan2(Math.sqrt(1 - z * z), z)
              ? 0
              : Math.max(
                  0,
                  Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s)),
                );
        }
        if (plan.cues.bolt !== undefined && cue('bolt', plan.cues.bolt)) {
          weaponState.boltLocked = false;
          const carrierSpeed = RACK_SPRING.omega * rackTravel;
          weaponState.kZ.v -=
            RECOIL_FEEL * (MASS.carrier / MASS.rifle) * carrierSpeed * HOLD_TRANSFER;
          weaponState.kP.v -= 0.55;
          weaponState.kR.v -= 0.7;
          if (tactile) player.addShake?.(0.055);
        }
      }
      // Support hand transform & 4-pose morph blend (rest, mag, palm-slap, charging-handle hook).
      sampleKeys(plan.hand, t, handSample);
      supportHandGroup.position.set(handSample[0]!, handSample[1]!, handSample[2]!);
      handTurn[0] = handSample[3]!;
      handTurn[1] = handSample[4]!;
      handTurn[2] = handSample[5]!;
      fromRotationVector(supportRestPose.q, handTurn, sampledQuat);
      supportHandGroup.quaternion.copy(sampledQuat);
      sampleKeys(plan.handPose, t, handPoseSample);
      setSupportHandPose(handPoseSample[0]!, handPoseSample[1]!, handPoseSample[2]!);
      const magState = magStateAt(plan, t);
      if (magState === 'hand') {
        magGroup.quaternion.copy(sampledQuat).multiply(magInHandQuat);
        magGroup.position
          .copy(magInHandPos)
          .applyQuaternion(sampledQuat)
          .add(supportHandGroup.position);
      } else if (magState === 'drop' && plan.drop) {
        const { t: t0, v, g, spin } = plan.drop,
          fall = t - t0;
        magGroup.position.set(
          magPos.x + v[0] * fall + 0.5 * g[0] * fall * fall,
          magPos.y + v[1] * fall + 0.5 * g[1] * fall * fall,
          magPos.z + v[2] * fall + 0.5 * g[2] * fall * fall,
        );
        dropAxis.fromArray(spin);
        const rate = dropAxis.length();
        magGroup.quaternion.setFromAxisAngle(dropAxis.divideScalar(rate), rate * fall);
        roundMesh.visible = false;
      } else {
        magGroup.quaternion.identity();
        magGroup.position.copy(magPos);
      }
      // Rifle counter-motion.
      sampleKeys(plan.rifle, t, rifleOffset);
      if (t >= reload.T && debug.reloadT === null) {
        weaponState.reload = null;
        rifleOffset.fill(0);
        ctx.events.emit(GameEvents.WeaponReload, { phase: 'done' });
        supportHandGroup.position.copy(supportRestPose.p);
        supportHandGroup.quaternion.copy(supportRestPose.q);
        setSupportHandPose(0, 0, 0);
        magGroup.quaternion.identity();
        magGroup.position.copy(magPos);
      }
    }
    weaponState.cooldown -= dt;
    const canFire = !weaponState.reload && weaponState.sprintT < 0.45 && weaponState.meleeT < 0;
    if (weapon.fireMode === 'semi') {
      // Semi-automatic: one round of triggers every time; line up faster than the speed of the firing, cool as soon as it arrives, without refilling
      if (weaponState.semiQueued && canFire && weapon.ammo > 0 && weaponState.cooldown <= 0) {
        weaponState.semiQueued = false;
        fireShot();
        weaponState.cooldown =
          Math.max(weaponState.cooldown, 0) + shotIntervalSec(handfeel.weapon.rpm);
      } else if (
        weaponState.reload ||
        weapon.ammo <= 0 ||
        weaponState.t - weaponState.semiQueuedAt > SEMI_QUEUE_SEC
      ) {
        // Sprinted to take the gun, and Melee kept it until he was finished.
        weaponState.semiQueued = false;
      }
    }
    if (wantsFire && canFire) {
      if (weapon.ammo > 0) {
        let shotsThisFrame = 0;
        for (
          ;
          weapon.fireMode === 'auto' &&
          weaponState.cooldown <= 0 &&
          weapon.ammo > 0 &&
          shotsThisFrame < 3;
        ) {
          fireShot();
          weaponState.cooldown += shotIntervalSec(handfeel.weapon.rpm);
          shotsThisFrame += 1;
        }
      } else {
        if (!weaponState.dryDone) {
          weaponState.dryDone = true;
          ctx.events.emit(GameEvents.WeaponDry, {});
          weaponState.bump.v -= 0.08;
          if (weapon.reserve > 0) {
            weaponState.autoReload = 0.32;
          }
        }
      }
    }
    if (weaponState.cooldown < 0) {
      weaponState.cooldown = Math.max(weaponState.cooldown, -0.001);
    }
    if (weaponState.t - weaponState.lastShot > 0.24) {
      if (weaponState.burst > 0) {
        weaponState.recPhase = random() * 6.28;
      }
      weaponState.burst = 0;
    }
    weaponState.bloom = Math.max(0, weaponState.bloom - dt * handfeel.weapon.bloomDecay);
    if (
      weaponState.t - weaponState.lastShot > 0.11 &&
      weaponState.t - weaponState.lastShot < 0.11 + dt * 1.5 &&
      weaponState.heat > 0.4
    ) {
      weaponState.smoke = Math.min(1.6, weaponState.heat * 1.3);
    }
    if (weaponState.smoke > 0) {
      weaponState.smoke -= dt;
      weaponState.smokeTick -= dt;
      if (weaponState.smokeTick <= 0 && ctx.fx && ctx.fx.smoke) {
        weaponState.smokeTick = 0.085;
        muzzleWorldFn(muzzlePosition);
        ctx.fx.smoke(muzzlePosition, {
          size: 0.1 + weaponState.smoke * 0.06,
          life: 1.3,
          rise: 0.5,
          count: 1,
          alpha: 0.22,
        });
      }
    }
    weaponState.heat = Math.max(0, weaponState.heat - dt * 0.2);
    const wantsAds = wantAds({
      ...controlSample,
      reloading: Boolean(weaponState.reload),
      sprintBlend: weaponState.sprintT,
    });
    weaponState.adsLin = clamp(
      weaponState.adsLin + (wantsAds ? dt : -dt) / handfeel.weapon.adsBlendSec,
      0,
      1,
    );
    // Subtle inertia when settling into or releasing ADS.
    if (prevAdsLin < 0.88 && weaponState.adsLin >= 0.88) {
      weaponState.kZ.v += 0.045;
      weaponState.kR.v += 0.14;
      player.addCameraImpulse?.(0.035, 0, 0.055);
    } else if (prevAdsLin > 0.25 && weaponState.adsLin <= 0.25) {
      weaponState.kR.v -= 0.12;
    }
    prevAdsLin = weaponState.adsLin;
    weaponState.adsE = viewmodelSmootherstep(weaponState.adsLin);
    weapon.ads = weaponState.adsE;
    if (ctx.viewCamera) {
      const targetViewFov = lerp(rigSpec.viewFovHip, rigSpec.viewFovAds, weaponState.adsE);
      if (Math.abs(ctx.viewCamera.fov - targetViewFov) > 0.02) {
        ctx.viewCamera.fov = targetViewFov;
        ctx.viewCamera.updateProjectionMatrix?.();
      }
    }
    const speed = player.speed || 0,
      speedNorm = saturate(speed / 6),
      targetSpread = targetSpreadCone({
        adsE: weaponState.adsE,
        speedNorm: speedNorm,
        bloom: weaponState.bloom,
        airborne: player.onGround === false,
        crouching: Boolean(player.crouching),
      });
    weaponState.spreadS = damp(weaponState.spreadS, targetSpread, handfeel.weapon.spreadDamp, dt);
    weapon.spread = weaponState.spreadS;
    if (
      shouldResetIdleInspect({
        firing: wantsFire,
        ads: Boolean(input.ads),
        reloading: Boolean(weaponState.reload),
        moveSpeed: speed,
        lookDelta: input.look ? Math.abs(input.look.dx) + Math.abs(input.look.dy) : 0,
        sprintBlend: weaponState.sprintT,
      })
    ) {
      weaponState.idleT = 0;
      if (weaponState.inspect >= 0) {
        weaponState.inspect = Math.max(weaponState.inspect, 2.9);
      }
    } else {
      weaponState.idleT += dt;
    }
    if (weaponState.inspect < 0 && weaponState.idleT > 24) {
      weaponState.inspect = 0;
    }
    let inspectTilt = 0,
      inspectTwist = 0,
      inspectBlend = 0;
    if (weaponState.inspect >= 0) {
      const inspectTime = (weaponState.inspect += dt);
      inspectTilt =
        viewmodelSmootherstep(inspectTime / 0.5) * (1 - smoothstep((inspectTime - 1.4) / 0.5));
      inspectTwist =
        viewmodelSmootherstep((inspectTime - 1.5) / 0.5) *
        (1 - viewmodelSmootherstep((inspectTime - 2.8) / 0.5));
      inspectBlend =
        viewmodelSmootherstep(inspectTime / 0.5) * (1 - smoothstep((inspectTime - 2.9) / 0.5));
      if (inspectTime > 3.5) {
        weaponState.inspect = -1;
        weaponState.idleT = 0;
      }
    }
    weapon.state = weaponState.reload
      ? 'reloading'
      : weaponState.inspect >= 0
        ? 'inspect'
        : weaponState.sprintT > 0.5
          ? 'sprinting'
          : weaponState.t - weaponState.lastShot < 0.14
            ? 'firing'
            : 'idle';
    weaponState.boltT += dt;
    const boltCycle = 0.072;
    let boltOffset =
      weaponState.boltT < boltCycle ? Math.sin((Math.PI * weaponState.boltT) / boltCycle) : 0;
    if (weaponState.boltLocked && weaponState.boltT > boltCycle * 0.5) {
      boltOffset = Math.max(boltOffset, 0.86);
    }
    boltMesh.position.z = RIFLE.boltTravel * Math.max(boltOffset * 0.95, rackPull);
    // The handle only moves when you pull it.
    handleMesh.position.z = rackTravel * rackPull;
    weaponState.finger = damp(
      weaponState.finger,
      ((): 0 | 1 => {
        if ((wantsFire && canFire) || debug.flash) {
          return 1;
        }
        return 0;
      })(),
      30,
      dt,
    );
    setTriggerFinger(weaponState.finger);
    const flashUniforms = handsRoot.material.uniforms;
    const flashSeed = flashUniforms['uSeed'];
    const flashInt = flashUniforms['uInt'];
    const flashHeat = flashUniforms['uHeat'];
    if (debug.flash) {
      weaponState.flashT = weaponState.flashDur = 0.05;
      if (flashSeed) {
        flashSeed.value = 3.7;
      }
    }
    weaponState.flashT -= dt;
    if (flashInt) {
      flashInt.value =
        weaponState.flashT > 0
          ? 9.5 * Math.sqrt(Math.max(0, weaponState.flashT / weaponState.flashDur))
          : 0;
    }
    if (flashHeat) {
      // Heat only tints the flash while a shot is lit — never keeps the jet mesh on.
      flashHeat.value =
        typeof flashInt?.value === 'number' && flashInt.value > 0
          ? saturate((weaponState.heat - 0.45) / 0.8) * 2.2
          : 0;
    }
    // Flash quads must only show during the fire flash. Gating on heat alone
    // left long additive beams stuck on the muzzle between shots.
    handsRoot.visible = (typeof flashInt?.value === 'number' ? flashInt.value : 0) > 0;
    if (debug.freeze) {
      updateArmIk();
      return;
    }
    const onGround = player.onGround !== false,
      velocityY = player.vel ? player.vel.y : 0;
    weaponState.bobAmt = damp(weaponState.bobAmt, onGround ? saturate(speed / 3.6) : 0, 8, dt);
    const walking = speed > 0.3 && onGround;
    weaponState.bobPhase += dt * (walking ? 5.2 + speed * 1.55 : 0);
    if (walking) {
      const stepIndex = Math.floor(weaponState.bobPhase / Math.PI);
      if (stepIndex !== lastStepIndex) {
        lastStepIndex = stepIndex;
        const stepSign = stepIndex % 2 === 0 ? 1 : -1;
        const stepAmt =
          weaponState.bobAmt * lerp(1, 0.15, weaponState.adsE) * (1 + weaponState.sprintT * 0.7);
        weaponState.jY.v -= 0.055 * stepAmt;
        weaponState.kR.v += stepSign * 0.14 * stepAmt;
      }
    }
    const bobPhase = weaponState.bobPhase,
      bobAmount =
        weaponState.bobAmt * lerp(1, 0.12, weaponState.adsE) * (1 + weaponState.sprintT * 1.4),
      bobX = Math.sin(bobPhase) * 0.0075 * bobAmount,
      bobY =
        (Math.sin(2 * bobPhase) * 0.0048 -
          (0.5 + 0.5 * Math.cos(2 * bobPhase + 0.6)) ** 4 * 0.0042) *
        bobAmount,
      idleSwayScale = lerp(1, 0.3, weaponState.adsE),
      time = weaponState.t,
      lookSwayScale = lerp(1, 0.4, weaponState.adsE);
    weaponState.swY.v += clamp(input.look ? input.look.dx : 0, -0.2, 0.2) * 3.2 * lookSwayScale;
    weaponState.swP.v += clamp(input.look ? input.look.dy : 0, -0.2, 0.2) * 2.6 * lookSwayScale;
    viewmodelSplitSegment(weaponState.swY, 0, dt);
    viewmodelSplitSegment(weaponState.swP, 0, dt);
    weaponState.swY.x = clamp(weaponState.swY.x, -0.09, 0.09);
    weaponState.swP.x = clamp(weaponState.swP.x, -0.07, 0.07);
    if (weaponState.wasGround && !onGround && velocityY > 1) {
      weaponState.jY.v -= 0.22;
      weaponState.jP.v += 0.7;
    }
    if (!weaponState.wasGround && onGround) {
      const landImpact = clamp(-weaponState.lastVy * 0.06, 0, 0.6);
      weaponState.jY.v -= landImpact;
      weaponState.jP.v -= landImpact * 3.2;
      weaponState.kR.v += (random() - 0.5) * landImpact * 2;
    }
    weaponState.wasGround = onGround;
    if (!onGround) {
      weaponState.lastVy = velocityY;
    }
    viewmodelSplitSegment(
      weaponState.jY,
      onGround ? 0 : clamp(-velocityY * 0.0045, -0.02, 0.024),
      dt,
    );
    viewmodelSplitSegment(weaponState.jP, onGround ? 0 : clamp(velocityY * 0.012, -0.06, 0.06), dt);
    viewmodelSplitSegment(weaponState.kZ, 0, dt);
    viewmodelSplitSegment(weaponState.kP, 0, dt);
    viewmodelSplitSegment(weaponState.kY, 0, dt);
    viewmodelSplitSegment(weaponState.kR, 0, dt);
    viewmodelSplitSegment(weaponState.bump, 0, dt);
    const moveX = input.move ? input.move.x : 0,
      moveY = input.move ? input.move.y : 0,
      hipWeight = 1 - weaponState.adsE,
      adsWeight = weaponState.adsE,
      adsArc = 4 * adsWeight * hipWeight,
      sprintWeight = weaponState.sprintT,
      positionX =
        lerp(readDefined(viewmodelIdlePose.p[0]), readDefined(viewmodelSightPose.p[0]), adsWeight) +
        readDefined(readDefined(viewmodelAimPose).p[0]) * sprintWeight +
        rifleOffset[0]! +
        bobX +
        Math.sin(time * 0.85 + 1) * 0.0012 * idleSwayScale -
        weaponState.swY.x * 0.06 -
        moveX * 0.004 * hipWeight -
        0.035 * inspectBlend,
      positionY =
        lerp(readDefined(viewmodelIdlePose.p[1]), readDefined(viewmodelSightPose.p[1]), adsWeight) +
        readDefined(readDefined(viewmodelAimPose).p[1]) * sprintWeight +
        rifleOffset[1]! +
        bobY -
        0.008 * adsArc +
        Math.sin(time * 1.7) * 0.0016 * idleSwayScale +
        weaponState.swP.x * 0.05 +
        weaponState.jY.x +
        weaponState.bump.x * 0.6 +
        0.03 * weaponState.meleeW +
        0.045 * inspectBlend,
      positionZ =
        lerp(readDefined(viewmodelIdlePose.p[2]), readDefined(viewmodelSightPose.p[2]), adsWeight) +
        readDefined(readDefined(viewmodelAimPose).p[2]) * sprintWeight +
        rifleOffset[2]! +
        weaponState.kZ.x * 0.55 -
        0.17 * weaponState.meleeW +
        moveY * 0.004 * hipWeight * (1 - sprintWeight),
      baseRotX = readDefined(readDefined(viewmodelIdlePose).r[0]) * hipWeight + rifleOffset[3]!,
      baseRotY = readDefined(readDefined(viewmodelIdlePose).r[1]) * hipWeight + rifleOffset[4]!,
      baseRotZ = readDefined(readDefined(viewmodelIdlePose).r[2]) * hipWeight + rifleOffset[5]!,
      procRotX =
        readDefined(readDefined(viewmodelAimPose).r[0]) * sprintWeight +
        Math.sin(time * 1.7 + 0.8) * 0.0035 * idleSwayScale +
        Math.sin(2 * bobPhase + 0.5) * 0.009 * bobAmount +
        weaponState.swP.x +
        weaponState.jP.x +
        weaponState.kP.x +
        weaponState.bump.x * 1.5 -
        0.3 * weaponState.meleeW +
        0.3 * inspectBlend,
      procRotY =
        readDefined(readDefined(viewmodelAimPose).r[1]) * sprintWeight +
        Math.sin(time * 0.6) * 0.002 * idleSwayScale +
        Math.sin(bobPhase) * 0.011 * bobAmount +
        weaponState.swY.x +
        weaponState.kY.x +
        0.18 * inspectBlend +
        0.25 * inspectTwist,
      procRotZ =
        readDefined(readDefined(viewmodelAimPose).r[2]) * sprintWeight +
        Math.sin(bobPhase) * 0.016 * bobAmount +
        weaponState.swY.x * 0.7 -
        moveX * 0.035 * hipWeight +
        weaponState.kR.x -
        0.095 * adsArc +
        0.45 * weaponState.meleeW -
        0.75 * inspectTilt +
        0.55 * inspectTwist +
        Math.sin(time * 0.5) * 0.004 * idleSwayScale;
    root.position.set(positionX, positionY, positionZ);
    root.rotation.set(baseRotX, baseRotY, baseRotZ, 'YXZ');
    pivotGroup.rotation.set(procRotX, procRotY, procRotZ, 'YXZ');
    updateArmIk();
  }
  return (resetWeapon(), weapon);
}

export const weaponModule = {};
