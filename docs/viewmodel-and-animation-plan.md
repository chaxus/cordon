# First-Person Viewmodel, Reload & Multi-Weapon Animation Plan

This document analyzes why Cordon's current first-person weapon framing and reload animations feel stiff, summarizes how AAA FPS titles (_Call of Duty: Modern Warfare 2019–MWIII_, _Battlefield_, _Titanfall 2 / Apex Legends_, _Escape from Tarkov_) solve first-person feel, and defines a 3-stage architecture designed to scale cleanly to a **multi-weapon roster** (assault rifles, SMGs, shotguns, pistols) with zero external asset bloat.

---

## 1. Root-Cause Diagnosis of Current Implementation

### A. Holding / Framing Feel (`viewmodel.ts`, `create.ts`, `hand-model.ts`)

1. **Rigid wrist-welded sleeves ("detached hands on sticks")**:
   `hand-model.ts` extrudes a fixed 6 cm / 12 cm sleeve tube along a constant local `forearm` vector welded directly to each palm mesh. Whenever the wrist rotates (reloading, racking, inspecting, sprinting), the whole forearm swings rigidly in space instead of staying anchored to a shoulder with an anatomically constrained elbow and forearm twist.
2. **Receiver-origin rotation instead of shoulder/grip pivot**:
   `create.ts` applies recoil, look sway, locomotion bob, sprint, and reload Euler rotations directly around `root` (receiver origin). Real shouldered rifles pivot around the **stock/grip fulcrum**; rotating around the receiver makes the gun feel weightless and floating.
3. **Linear ADS transition & static viewmodel FOV**:
   `viewCamera.fov` stays fixed at `54°` (`core/prelude.ts`) while the main camera zooms on ADS, creating perspective mismatch between the optic housing and the world. ADS interpolation is a straight `lerp` + `smootherstep` with no parabolic arc, transient cant, or cheek-weld settle impulse.
4. **Locomotion & sprint lack weight**:
   Walk/run bob is a simple sine wave; sprint (`viewmodelAimPose`) tilts the rifle 35° sideways without a distinct tactical-sprint arc or synchronized footstep impact drop.

### B. Reload Animation Stiffness (`reload-anim.ts`, `create.ts`)

1. **Frozen rifle during reload**:
   In `reload-anim.ts`, the tactical reload `rifle` track has only **4 keys**: `0 → grip (showWell, hold) → slap> (showWell, hold) → end`. For over 1.5 seconds (mag grab, pull, pouch swap, insert, slap), the rifle hangs almost immobile in mid-air except for small `bump` spring ticks.
2. **Uniform-speed Catmull-Rom + mechanical dead stops**:
   `lay()` computes segment durations as `dist / speed` with zero-tangent `hold` stops. Movements glide at uniform velocity and snap to a rigid freeze—missing **anticipation**, **snappy ease-out**, and **overshoot settle**.
3. **Only 2 left-hand morph poses (`SUPPORT_HAND` ↔ `SUPPORT_MAG_HAND`)**:
   Slapping the magazine base (`slap`) and hooking the charging handle (`handle`) reuse the beer-can magazine grip or handguard grip, visibly breaking immersion up close.
4. **No directional camera animation**:
   Reload cues only trigger isotropic random `player.addShake()`. AAA titles inject 0.5°–2.5° **directional pitch/yaw/roll camera impulses** coupled to the action's force vector so the player _feels_ their own body driving the reload.

---

## 2. AAA FPS Design Principles Applied to Cordon

| Pillar                               | AAA Practice (MW19 / Battlefield / Apex / Tarkov)                                                                                                                                                                                                                              | Cordon Realization                                                                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dual Pivot & Framing**             | Rotate sway/recoil/ADS around grip/shoulder pivot; narrow viewmodel FOV slightly in ADS; parabolic ADS arc + transient cant.                                                                                                                                                   | Split `root` (translation + aim) and `pivotGroup` (centered on `WeaponRigSpec.pivot`); lerp `viewCamera.fov` with `adsE`; add ADS arc, transient cant, and cheek-weld settle. |
| **Weapon-Driven Counter-Motion**     | Every hand action produces equal-and-opposite weight shift on the rifle (dip on support-hand release, downward tug on mag-out, unload pop, expectant tilt during pouch swap, upward jolt on seat/slap, rearward pull + forward slam on bolt rack, settle overshoot on return). | Expand `rifle` track to 10–14 keyed counter-motion beats synced to every hand phase + spring impulse layering.                                                                |
| **Snappy Timing & Curves**           | Fast departure, deliberate staging holds, subtle anticipation & overshoot (`OutQuart`, `OutBack`, `InOutCubic`), never constant-speed robotic sliding.                                                                                                                         | Per-step easing curves (`snappy` / `anticipation` / `overshoot` / `smooth` / `linear`) inside `reload-anim.ts`.                                                               |
| **Directional Camera Track**         | Subtle 0.5°–2° directional camera pitch/yaw/roll impulses coupled to mag pull, mag seat, slap, bolt release, ADS snap, and footstep landing.                                                                                                                                   | Second-order damped camera impulse springs (`addCameraImpulse(pitch, yaw, roll)`) in `systems/player.ts`.                                                                     |
| **2-Bone Arm IK + Multi-Pose Hands** | Detached forearm/upper-arm driven by analytic 2-Bone IK from camera-space shoulders to weapon wrist sockets, with elbow pole vector + forearm pronation/supination twist; distinct hand poses per action.                                                                      | `arm-ik.ts` analytic 2-Bone IK solver (camera-space shoulders → wrist sockets) + 4 topology-matched left-hand poses (`grip`, `mag`, `slap`, `rack`).                          |
| **Multi-Weapon Architecture**        | Weapons declare standardized sockets and timings (`WeaponRigSpec`); one shared controller/IK/reload/camera pipeline drives rifles, SMGs, shotguns, and pistols.                                                                                                                | Define `WeaponRigSpec` socket contract in Stage 1–2; upgrade to GPU-skinned full arm skeleton + data-driven clips in Stage 3.                                                 |

---

## 3. Three-Stage Implementation Roadmap

### Stage 1: Framing, Procedural Feel, Reload Counter-Motion & Directional Camera — **Done**

Goal: Establish the multi-weapon socket/timing contract and transform holding, ADS, sprinting, and reloading from robotic sliding into snappy, weighted AAA feel.

- **Multi-weapon rig & pose spec (`src/engine/systems/weapon/rig-spec.ts`)**:
  Standardized weapon sockets (`pivot`, `grip`, `foregrip`, `magWell`, `chargingHandle`, `muzzle`) and pose profiles (`idle`, `ads`, `sprint`, `viewFovHip`, `viewFovAds`) so future weapons (SMG, shotgun, sidearm) plug directly into the same viewmodel controller.
- **Dual-pivot viewmodel hierarchy (`viewmodel.ts`, `create.ts`)**:
  Separated camera-space placement (`root`) from grip/shoulder rotational fulcrum (`pivotGroup` / `weaponBody`) for recoil, sway, ADS cant, sprint, and locomotion bob.
- **Upgraded ADS, locomotion & viewmodel FOV (`create.ts`, `player.ts`)**:
  - Parabolic ADS lift + transient roll cant + cheek-weld settle camera impulse;
  - Dynamic `viewCamera.fov` synced smoothly with `adsE` (`56° → 44°`);
  - Figure-8 (Lissajous) walk/sprint bob with footstep-impact drop & roll impulses and tactical-sprint tilt.
- **Curve-driven reload engine & counter-motion (`reload-anim.ts`)**:
  - Per-segment easing profiles (`snappy`, `outBack`, `inOut`, `anticipation`, default `hermite`) in `sampleKeys`;
  - Full 14-key counter-motion `rifle` track across all phases (support release dip, mag-out tug & unload pop, expectant pouch sway, mag-in upward jolt, slap kick, bolt-rack rearward pull & forward lock slam, return `outBack` settle);
  - Per-cue **directional camera impulses** (`camCues`) synced to reload beats.
- **Directional camera impulse channel (`player.ts`)**:
  Exposed `addCameraImpulse(pitch, yaw, roll)` backed by second-order damped springs—distinct from isotropic `addShake()`, without altering `player.forward`.

### Stage 2: Analytic 2-Bone Arm IK & Multi-Pose Hands — **Done**

Goal: Eliminate "detached wrist tubes" and "fisted slap/rack" artifacts across all weapons.

- **Analytic 2-Bone Arm IK (`src/engine/systems/weapon/arm-ik.ts`)**:
  - Camera-space shoulder anchors (`L/R`) + anatomical elbow pole vectors (outward & downward);
  - Exact zero-allocation law-of-cosines 2-Bone solver producing elbow position, upper-arm & forearm orientation, and split forearm pronation/supination twist;
  - Works seamlessly for any weapon's wrist socket positions (rifle, SMG, pistol two-handed or one-handed reload).
- **Detached modular arm sleeves (`hand-model.ts`, `create.ts`)**:
  - Separated palm/glove meshes (`buildHand(..., false)`) from detached sleeve segments (`buildArmSegment`) posed by `arm-ik.ts` every frame instead of rigidly rotating with the wrist;
  - Near-plane safety and triangle winding verified by `spike-diag.test.ts`.
- **4-pose left-hand morphing (`hand-model.ts`, `create.ts`, `reload-anim.ts`)**:
  - `SUPPORT_HAND` (C-clamp / thumb-break handguard grip)
  - `SUPPORT_MAG_HAND` (beer-can magazine grip)
  - `SUPPORT_SLAP_HAND` (open palm heel strike for magazine seat tap)
  - `SUPPORT_RACK_HAND` (index/middle-finger hook for charging handle rack)
  - All 4 poses share identical vertex topology (`hand-model.test.ts` verified) for smooth zero-allocation weighted blending (`setSupportHandPose(wMag, wSlap, wRack)` driven by `plan.handPose`).

### Stage 3: Multi-Weapon Roster, Skinned Arms & Staged Reload Canceling (Mid/Long-Term)

Goal: Scale cleanly to 4+ distinct weapon classes (rifle, SMG, shotgun, sidearm) with shared rig infrastructure.

- **GPU-skinned continuous arm mesh**: Replace segmented upper-arm/forearm/palm tubes with a single continuous `SkinnedMesh` + `Skeleton` (shoulder, elbow, forearm-twist, wrist, 15 finger bones) rendered by the existing WebGPU skinning pipeline (`gpu/scene-draw.ts`), driven by the same `arm-ik.ts` solver.
- **Weapon factory & weapon switch (`weapons/` registry)**: Parameterize weapon creation by `WeaponDef` (`WeaponRigSpec` + `WeaponBallistics` + `ReloadStyle`: `box-mag`, `tube-shell`, `pistol-slide`) with holster/draw equip curves.
- **Staged reload state machine**: Persist reload checkpoints (`MagOut → MagIn → Chambered`) so sprint/melee/weapon-swap cancels resume from the last completed stage instead of replaying from scratch.
- **Optional glTF/JSON clip import**: Allow authoring hero inspect/reload clips externally and sampling them into the same `HandPose` + `rifle` + `camera` tracks while retaining procedural recoil/sway/IK layering on top.
