import { Mesh, Vector3 } from '../three/binds';
import type { Object3D } from 'three';
import { readDefined, makeBoxGeometry } from '../core/prelude';
import { EMP, GRENADE, onContact, stepGrenade, type GrenadeState } from './grenades';
import type { GameContext } from '../context';
import { GameEvents } from '../core/events';
import { atKey, saturate, clamp, damp, smoothstep, createRng } from '../core/prelude';
import { dailySeed, isDailyDate } from './daily';
import { createRunFacts } from './run-facts';
import { AI_EVAL_PATROL, aiEvalFocus, isAiEval } from './ai-eval-mode';
import { holdSpawns, initialDirector, stepDirector, type DirectorState } from './director';
import { affixesFor, applyElite, eliteChance, rollElite } from './elites';
import {
  evaluateChallenges,
  loadChallengeState,
  saveChallengeState,
  unlockedLoadout,
  type ChallengeId,
  type LoadoutId,
} from './challenges';
import { onLocaleChange, translate } from '../../i18n';
import {
  hudStrings,
  hudRadioLines,
  hudCompassPoints,
  mTitleMain,
  hudLoadSettings,
  levelKey,
} from './hud';
import { wantInteract, wantPause, wantResume } from './game-intent';
import { runVariations } from '../core/run-variations';
import { applyRun, recordKey, recordRun, type RecordOutcome } from './records';
import { GRADE_LETTERS, gradeRun, type RunGrades } from './grading';
import {
  drawMutations,
  mutationMultiplier,
  parseMutations,
  runScore,
  type MutationId,
} from './mutations';
import { handfeel, patchHandfeel } from './handfeel';
import { createMastFight, type MastLevel } from './finale';
import { DEFAULT_LEVEL_ID, mergeMissionFlow, type LevelMissionDef } from '../world/levels';

import { log } from '../core/log';
/** 出生点超过这个距离开始扣分：敌人的视距和听枪声的距离都是 45 m（systems/enemies/tuning.ts 的 SIGHT.range、HEARING.gunshot）。 */
const SPAWN_MAX_DIST = 45;

interface GamePost {
  saturation?: number;
  fade?: number;
  flash?: number;
}
interface RelayObj {
  id?: string;
  label?: string;
  pos: Vector3;
  object?: { userData?: { setState?: (state: string) => void } };
}
interface CineNode {
  pos: number[];
  look: number[];
}
interface GameSpawn {
  type: string;
  pos: Vector3;
}
interface GamePlayer {
  pos: Vector3;
  eye: Vector3;
  forward: Vector3;
  enabled: boolean;
  alive: boolean;
  health: number;
  maxHealth: number;
  invulnerable: boolean;
  reset(start: { pos: Vector3 } | null | undefined): void;
  addShake(amount: number): void;
}
interface GameLevel {
  id?: string;
  objectives?: RelayObj[];
  cinematicPath?: CineNode[];
  playerStart?: { pos: Vector3 } | null;
  extraction?: { pos: Vector3; radius?: number } | null;
  /** 交互点都完成后、撤离前的守点（LevelDef.hold）；gate 是在充能的大门。 */
  hold?: {
    pos: Vector3;
    radius: number;
    seconds: number;
    gate: { userData: { setState?: (state: string) => void; charge?: number } };
  } | null;
  /** 终局的信号桅杆（LevelDef.mast）：交互点都完成后打核心，打掉后限时撤离。 */
  mast?: MastLevel | null;
  enemySpawns?: GameSpawn[];
  mission?: LevelMissionDef | null;
}
interface Marker {
  id: string;
  short: string;
  label: string;
  pos: Vector3;
  kind: string;
}
interface GameHud {
  root?: { classList: { contains(name: string): boolean } };
  reset?: () => void;
  setRelays?: (cut: number, total: number, labelKey?: string) => void;
  setTimer?: (seconds: number | null) => void;
  setMarkers?: (markers: Marker[]) => void;
  show(on: boolean): void;
  setObjective(text: string, silent?: boolean): void;
  message(text: string, seconds: number): void;
  setPrompt?: (text: string | null, progress?: number) => void;
  warn?: (text: string, seconds: number) => void;
  radio?: (line: string | undefined, seconds: number) => void;
  clearRadio?: () => void;
}
interface GameInput {
  requestLock(): void;
  exitLock(): void;
  setGameplay?: (on: boolean) => void;
  describeMode(): string;
  onModeChange?: (fn: () => void) => void;
  down(action: string): boolean;
  pressed(action: string): boolean;
  mode: string;
  locked: boolean;
  touch: boolean;
}
interface GameEnemy {
  alive: boolean;
  mode?: string;
  pos?: Vector3;
}
interface GameEnemies {
  stub?: boolean;
  list: GameEnemy[];
  spawn(type: string, pos: Vector3, opts: object): unknown;
  aliveCount?: () => number;
}
interface GrenadeHost {
  scene?: { add(o: Object3D): void; remove(o: Object3D): void };
  mats?: { get(name: string, opts?: object): unknown };
  fx?: { explosion?: (pos: Vector3, size?: number) => void };
  combat?: { explode?: (pos: Vector3, radius: number, damage: number, from?: string) => void };
  physics: { raycast(origin: Vector3, dir: Vector3, range: number): { dist: number } | null };
  enemies: { raycast(origin: Vector3, dir: Vector3, range: number): { dist: number } | null };
}
interface GameHost {
  render?: { post?: GamePost };
  player: GamePlayer;
  level: GameLevel;
  hud: GameHud;
  input: GameInput;
  events: {
    on(event: string, handler: (payload?: unknown) => void): void;
    emit(event: string, payload?: unknown): void;
  };
  camera: {
    position: Vector3;
    lookAt(target: Vector3): void;
    rotation: { z: number };
    fov: number;
    updateProjectionMatrix(): void;
  };
  time: { t: number };
  params: {
    fov?: string;
    shot?: string;
    autostart?: string;
    mutations?: string;
    daily?: string;
    /** 评测台：关导演增援，只按脚本补怪（scripts/ai-eval.mjs）。 */
    aieval?: string;
    /** 评测台聚焦的敌种：默认 lurcher，可写 spotter。 */
    aifocus?: string;
  };
  rng: () => number;
  physics: {
    terrain: { min: readonly [number, number]; max: readonly [number, number]; quayX: number };
    lineOfSight(from: Vector3, to: Vector3): boolean;
    nav: { isWalkable(x: number, z: number): boolean };
  };
  enemies: GameEnemies;
  audio?: object;
  fx?: object;
  combat?: { stats?: { shots: number; hits: number; kills: number } };
  pickups?: { reset?: () => void };
  weapon?: { reserve?: number; fireMode?: string };
  ground?: { rainLevel?: number };
  /** 这一局的变异卡（pickups 按它翻倍）。 */
  mutations?: { ids: readonly MutationId[] };
  /** 这一局的步枪改装和剩下的榴弹（部署时定下）。 */
  loadout?: { suppressor: boolean; ap: boolean; launcher: boolean; grenades: number; emps: number };
  /** 导演的当前状态，调试和探针读。 */
  director?: { tension: number; phase: string };
  /** 子弹能打的关卡目标（终局桅杆的核心），combat.ts 读。 */
  targets?: { raycast: ReturnType<typeof createMastFight>['raycast'] } | null;
}
interface RunRelay {
  o: RelayObj;
  id: string;
  short: string;
  t: number;
  cut: boolean;
  cutting: boolean;
}

/** 变异卡的数值，见 docs/design-notes.md。 */
const GLASS_HEALTH = 60,
  GLASS_DAMAGE = 1.4,
  SWARM_SPOTTER_HP = 0.6,
  PATROL_ELITES = 2,
  DOWNPOUR_STEP_GAIN = 0.35;
/** 多近的交战敌人算进导演的紧张度，米。 */
const DIRECTOR_NEAR_M = 15;
/** 挑战解锁的开局装备的数值（challenges.ts 的 LOADOUT）。 */
const EXTRA_MAG_ROUNDS = 30,
  MED_POUCH_HEALTH = 20,
  GRIP_SPREAD = 0.85;
function createGame(raw: GameContext) {
  const ctx = raw as unknown as GameHost;
  const post: GamePost = (ctx.render && ctx.render.post) ?? {},
    baseSaturation = typeof post.saturation === 'number' ? post.saturation : 1,
    player = ctx.player,
    level = ctx.level,
    hud = ctx.hud,
    // 变异卡改动的原值，换一局不带卡时恢复
    baseMaxHealth = ctx.player.maxHealth,
    baseRain = ctx.ground?.rainLevel ?? 0.6,
    input = ctx.input,
    callOptional = (
      target: object | null | undefined,
      methodName: string,
      ...callArgs: unknown[]
    ): unknown => {
      try {
        if (target) {
          const fn = (target as Record<string, unknown>)[methodName];
          if (typeof fn === 'function') {
            return (fn as (...args: unknown[]) => unknown).apply(target, callArgs);
          }
        }
      } catch (error: unknown) {
        log.error(`[game] ${methodName} threw`, error);
      }
      return undefined;
    },
    menus = mTitleMain(ctx as unknown as Parameters<typeof mTitleMain>[0], {
      deploy(): void {
        try {
          callOptional(ctx.audio, 'resume');
        } catch {
          /* audio unlock is best-effort */
        }
        try {
          input.requestLock();
        } catch {
          /* pointer lock may be unavailable in some browsers */
        }
        startRun({});
      },
      resume(): void {
        resumeGame(true);
      },
      restart(): void {
        callOptional(ctx.audio, 'resume');
        input.requestLock();
        run.retries += 1;
        startRun({ quick: true, keepRetries: true });
      },
      retry(): void {
        callOptional(ctx.audio, 'resume');
        input.requestLock();
        run.retries += 1;
        startRun({ quick: true, keepRetries: true });
      },
      redeploy(): void {
        callOptional(ctx.audio, 'resume');
        input.requestLock();
        startRun({ quick: true });
      },
    });
  menus.applySettings();
  const run: {
    time: number;
    retries: number;
    relays: RunRelay[];
    cut: number;
    allCut: boolean;
    queue: { type: string; pos: Vector3; at: number; tries?: number }[];
    waveHot: number;
    alertT: number;
    /** 没触发警报就切断的中继数（评级的"隐蔽"一项）。 */
    quietRelays: number;
    /** 这一次尝试受到的伤害总和（评级的"受伤"一项）。 */
    damage: number;
    pursuitT: number;
    pursuitLeft: number;
    contactSaid: boolean;
    lowSaid: boolean;
    extractHint: number;
    boarding: boolean;
    boardT: number;
    boardSaid: boolean;
    /** 守点：进行中、已守的秒数、守点期间已经压上来的波数、离开圈子提醒的冷却。 */
    holding: boolean;
    holdT: number;
    holdWaves: number;
    holdHint: number;
    /** 终局：撤离时间到了没上艇（阵亡页的说法不同）。 */
    escapeFailed: boolean;
    intensity: number;
    used: Map<object, number>;
  } = {
    time: 0,
    retries: 0,
    relays: [],
    cut: 0,
    allCut: false,
    queue: [],
    waveHot: 0,
    alertT: 0,
    quietRelays: 0,
    damage: 0,
    pursuitT: 0,
    pursuitLeft: 0,
    contactSaid: false,
    lowSaid: false,
    extractHint: 0,
    boarding: false,
    boardT: 0,
    boardSaid: false,
    holding: false,
    holdT: 0,
    holdWaves: 0,
    holdHint: 0,
    escapeFailed: false,
    intensity: 0.15,
    used: new Map<object, number>(),
  };
  const missionFlow = (): typeof hudStrings =>
    mergeMissionFlow(hudStrings, level.mission) as typeof hudStrings;
  const mastMarkerPos = level.mast ? level.mast.pos.clone().setY(7) : null;
  const mastFight = level.mast
    ? createMastFight(level.mast, {
        lineOfSight: (from, to) => ctx.physics.lineOfSight(from, to),
        onSpotted(): void {
          run.alertT = Math.max(run.alertT, 8);
          hud.warn?.(translate('ui.mastSpotted'), 2.6);
        },
        callSpotter(pos): void {
          run.queue.push({ type: 'spotter', pos, at: run.time + 0.6 });
          run.waveHot = Math.max(run.waveHot, 12);
        },
        onCore(left, pos): void {
          const total = level.mast?.cores.length ?? 3;
          callOptional(ctx.fx, 'explosion', pos, 0.9);
          player.addShake(0.22);
          hud.setRelays?.(total - left, total, 'ui.hudCores');
          if (left > 0) {
            hud.radio?.(translate(left === 1 ? 'ui.radioCore1' : 'ui.radioCore0'), 3);
            queueWave(run.cut - 1 + (total - left));
            hud.setObjective(objectiveText());
          }
        },
        onDown(): void {
          callOptional(ctx.enemies, 'alert', player.pos, 500);
          finishObjectives();
          hud.setTimer?.(level.mast?.escapeSeconds ?? null);
          hud.setObjective(objectiveText());
          refreshMarkers();
        },
        onTimeout(): void {
          run.escapeFailed = true;
          hud.setTimer?.(null);
          if (!player.invulnerable) {
            (player as unknown as { damage(amount: number, point: Vector3): void }).damage(
              player.maxHealth * 10,
              player.pos,
            );
          }
        },
      })
    : null;
  ctx.targets = mastFight ? { raycast: mastFight.raycast } : null;
  let stateTime = 0,
    introDuration = missionFlow().introSeconds,
    locationCardShown = false,
    introRadioSaid = false,
    pauseInputDelay = 0,
    hadLock = false,
    lastLookMode = '',
    lockHintTimer = 0.8,
    lastDebrief: {
      time: number;
      accuracy: number | null;
      kills: number;
      retries: number;
      tier: number;
      record: RecordOutcome;
      grades: RunGrades;
      challenges: { done: ChallengeId[]; unlocked: LoadoutId[]; total: number };
      score: number;
      multiplier: number;
      mutations: MutationId[];
      /** 记成绩时的压力档位；结算页按它显示，不再读当前的。 */
      pressure: string;
    } | null = null;
  /** 每日一局的 UTC 日期；平时是 null。 */
  const dailyRun = isDailyDate(ctx.params['daily']) ? ctx.params['daily'] : null;
  /** 评测台：关导演增援，开局只放聚焦的那种敌人（scripts/ai-eval.mjs）。 */
  const aiEval = isAiEval(ctx.params),
    aiFocus = aiEvalFocus(ctx.params);
  /** 记一局的成绩。评测台的局只比较不存档：关了导演的局不该进纪录。 */
  const saveRun: typeof recordRun = aiEval ? (key, r) => applyRun({}, key, r).outcome : recordRun;
  // 挑战要用的这一局情况（开了几枪、近战击杀……）
  const runFacts = createRunFacts(
    ctx.events,
    () => run.time,
    () => ctx.weapon?.fireMode,
  );
  /** 飞行中的榴弹。 */
  const flying: { g: GrenadeState; mesh: Object3D | null; kind: 'he' | 'emp' }[] = [],
    grenadeFrom = new Vector3(),
    grenadeDir = new Vector3(),
    grenadeTo = new Vector3();
  /** AI 导演（director.ts）和这一帧攒下的伤害、击杀。 */
  let director: DirectorState = initialDirector(),
    directorDamage = 0,
    directorKills = 0,
    lastRain = -1;
  ctx.events.on(GameEvents.EnemyKilled, (): void => {
    if (game.state === 'playing') {
      directorKills += 1;
    }
  });
  let mutations: MutationId[] = [],
    /** 稳定握把装着时，装之前的散布；null = 没装。 */
    gripSpreadBefore: { hip: number; ads: number } | null = null,
    /** 这一局带的开局装备（部署时定下）。 */
    runGear: LoadoutId[] = [],
    /** 玻璃大炮开着时，开之前的枪伤害；null = 没开。 */
    glassDamageBefore: number | null = null,
    downpourOn = false;
  const scratchPos = new Vector3(),
    scratchLook = new Vector3(),
    levelObjectives = () => (level && level.objectives) ?? [],
    game = {
      state: 'title' as string,
      get flow() {
        return missionFlow();
      },
      run: run,
      /** 终局桅杆的状态（没有终局的关卡是 null），探针读。 */
      mast: mastFight,
      menus: menus,
      start(options: { skipIntro?: boolean; quick?: boolean } = {}): void {
        startRun({
          ...(options.skipIntro !== undefined ? { skipIntro: options.skipIntro } : {}),
          ...(options.quick !== undefined ? { quick: options.quick } : {}),
        });
      },
      pause(): void {
        pauseGame();
      },
      resume(): void {
        resumeGame(false);
      },
      update: updateGame,
      debugCut(): void {
        const relay = run.relays.find((candidate): boolean => !candidate.cut);
        if (relay) {
          completeRelay(relay);
        }
      },
    };
  const setGameState = function setGameState(next: string): void {
    const prevState = game.state;
    if (next !== prevState) {
      game.state = next;
      stateTime = 0;
      // 死了、撤离、回标题：空中的榴弹不再更新，直接清掉，免得冻在半空
      if (next === 'dead' || next === 'complete' || next === 'title') {
        clearGrenades();
      }
      // 回到标题画面：这一局的变异卡效果都撤掉（暴雨、玻璃大炮不留到下一局开始前）
      // 回到标题：雨回到这一局天气的原样（导演按紧张度调过）
      if (next === 'title' && !hasMutation('downpour')) {
        callOptional(ctx.ground, 'setRain', baseRain);
        lastRain = -1;
      }
      if (next === 'title' && mutations.length) {
        mutations = [];
        ctx.mutations = { ids: mutations };
        applyMutations();
        menus.setMutations('');
      }
      ctx.events.emit(GameEvents.GameState, { state: next, prev: prevState });
    }
  };
  const titlePath: { pos: Vector3[]; look: Vector3[]; len: number; t: number } = {
    pos: [],
    look: [],
    len: 1,
    t: 0,
  };
  const buildCinematicPath = function buildCinematicPath(): void {
    const nodes = (level && level.cinematicPath) ?? [];
    titlePath.pos = nodes.map(
      (node): Vector3 => new Vector3(node.pos[0] ?? 0, node.pos[1] ?? 0, node.pos[2] ?? 0),
    );
    titlePath.look = nodes.map(
      (node): Vector3 => new Vector3(node.look[0] ?? 0, node.look[1] ?? 0, node.look[2] ?? 0),
    );
    if (titlePath.pos.length < 2) {
      const startPos = (level && level.playerStart && level.playerStart.pos) ?? new Vector3();
      titlePath.pos = [
        new Vector3(startPos.x, 2.2, startPos.z),
        new Vector3(startPos.x + 8, 2, startPos.z),
      ];
      titlePath.look = [
        new Vector3(startPos.x + 30, 2.5, startPos.z - 2),
        new Vector3(startPos.x + 40, 3, startPos.z - 2),
      ];
    }
    let totalLength = 0;
    for (let pointIndex = 1; pointIndex < titlePath.pos.length; pointIndex += 1) {
      const curr = titlePath.pos[pointIndex];
      const prev = titlePath.pos[pointIndex - 1];
      if (curr && prev) {
        totalLength += curr.distanceTo(prev);
      }
    }
    titlePath.len = Math.max(totalLength, 4);
  };
  const sampleCatmull = function sampleCatmull(
    pts: Vector3[],
    progress: number,
    out: Vector3,
  ): Vector3 {
    const lastIndex = pts.length - 1,
      scaled = clamp(progress, 0, 1) * lastIndex,
      segment = Math.min(lastIndex - 1, Math.floor(scaled)),
      local = scaled - segment,
      p0 = pts[Math.max(0, segment - 1)],
      p1 = pts[segment],
      p2 = pts[segment + 1],
      p3 = pts[Math.min(lastIndex, segment + 2)],
      localSquared = local * local,
      localCubed = localSquared * local,
      catmullRom = (v0: number, v1: number, v2: number, v3: number): number =>
        0.5 *
        (2 * v1 +
          (-v0 + v2) * local +
          (2 * v0 - 5 * v1 + 4 * v2 - v3) * localSquared +
          (-v0 + 3 * v1 - 3 * v2 + v3) * localCubed);
    if (!p0 || !p1 || !p2 || !p3) {
      return out;
    }
    return out.set(
      catmullRom(p0.x, p1.x, p2.x, p3.x),
      catmullRom(p0.y, p1.y, p2.y, p3.y),
      catmullRom(p0.z, p1.z, p2.z, p3.z),
    );
  };
  const updateTitleCam = function updateTitleCam(dt: number): void {
    const loopSeconds = Math.max(26, titlePath.len / missionFlow().titleSpeed);
    titlePath.t += dt;
    if (titlePath.t >= loopSeconds) {
      titlePath.t = 0;
    }
    const phase = titlePath.t / loopSeconds,
      easedPhase = phase * phase * (3 - 2 * phase) * 0.25 + phase * 0.75,
      camera = ctx.camera,
      now = ctx.time.t;
    sampleCatmull(titlePath.pos, easedPhase, scratchPos);
    sampleCatmull(titlePath.look, easedPhase, scratchLook);
    scratchPos.x += Math.sin(now * 0.31) * 0.05;
    scratchPos.y += Math.sin(now * 0.43 + 1.7) * 0.035;
    scratchPos.z += Math.sin(now * 0.27 + 0.6) * 0.05;
    scratchLook.y += Math.sin(now * 0.19) * 0.12;
    scratchLook.x += Math.sin(now * 0.13 + 2) * 0.2;
    camera.position.copy(scratchPos);
    camera.lookAt(scratchLook);
    camera.rotation.z += Math.sin(now * 0.21) * 0.006;
    if (!ctx.params.fov && Math.abs(camera.fov - missionFlow().titleFov) > 0.01) {
      camera.fov = missionFlow().titleFov;
      camera.updateProjectionMatrix();
    }
    post.fade = Math.max(
      1 - smoothstep(0, 1.8, titlePath.t),
      smoothstep(loopSeconds - 1.6, loopSeconds, titlePath.t),
    );
  };
  const resetRun = function resetRun(): void {
    callOptional(ctx.enemies, 'clear');
    callOptional(ctx.fx, 'clear');
    callOptional(ctx.combat, 'reset');
    callOptional(ctx.weapon, 'reset');
    callOptional(ctx.pickups, 'reset');
    run.time = 0;
    run.cut = 0;
    run.allCut = false;
    run.queue.length = 0;
    run.waveHot = 0;
    run.alertT = 0;
    run.quietRelays = 0;
    run.damage = 0;
    run.pursuitT = 0;
    run.pursuitLeft = 0;
    run.contactSaid = false;
    run.lowSaid = false;
    run.extractHint = 0;
    run.boarding = false;
    run.boardT = 0;
    run.boardSaid = false;
    run.holding = false;
    run.holdT = 0;
    run.holdWaves = 0;
    run.holdHint = 0;
    run.escapeFailed = false;
    mastFight?.reset();
    hud.setTimer?.(null);
    if (level.hold) {
      level.hold.gate.userData.charge = 0;
      level.hold.gate.userData.setState?.('locked');
    }
    run.used.clear();
    run.relays = levelObjectives().map((objective, objectiveIndex) => {
      const shortLabel = (
        /([a-z0-9])$/i.exec(objective.id || '') ?? [0, String.fromCharCode(65 + objectiveIndex)]
      )[1].toUpperCase();
      return (
        setRelayVisual(objective, 'live'),
        {
          o: objective,
          id: objective.id || `relay_${objectiveIndex}`,
          short: shortLabel,
          t: 0,
          cut: false,
          cutting: false,
        }
      );
    });
    applyMutations();
    runFacts.reset();
    director = initialDirector();
    directorDamage = directorKills = 0;
    lastRain = -1;
    const gear = runGear;
    // 急救包：生命上限 +20（在变异卡之后加，玻璃大炮时是 80）
    if (gear.includes('med_pouch')) {
      player.maxHealth += MED_POUCH_HEALTH;
    }
    applyGrip(gear.includes('steady_grip'));
    clearGrenades();
    if (ctx.loadout) {
      ctx.loadout.grenades = ctx.loadout.launcher ? GRENADE.rounds : 0;
      // EMP 人人都有，不用解锁
      ctx.loadout.emps = EMP.count;
    }
    player.reset(level.playerStart);
    if (hud.reset) {
      hud.reset();
    }
    // 补给短缺：开局备弹减半（weapon.reset 在前面已经把备弹恢复成满的）
    if (ctx.weapon && hasMutation('scarce')) {
      ctx.weapon.reserve = Math.floor((ctx.weapon.reserve ?? 0) / 2);
    }
    // 多带一个弹匣
    if (ctx.weapon && gear.includes('extra_mag')) {
      ctx.weapon.reserve = (ctx.weapon.reserve ?? 0) + EXTRA_MAG_ROUNDS;
    }
    post.saturation = baseSaturation;
    post.flash = 0;
    refreshMarkers();
    if (hud.setRelays) {
      hud.setRelays(0, run.relays.length);
    }
    spawnPatrols();
  };
  function setRelayVisual(relay: RelayObj, state: string): void {
    try {
      const userData = relay && relay.object && relay.object.userData;
      if (userData && typeof userData.setState === 'function') {
        userData.setState(state);
      }
    } catch (error: unknown) {
      log.error('[game] relay setState threw', error);
    }
  }
  function refreshMarkers(): void {
    if (!hud.setMarkers) {
      return;
    }
    const markers = run.relays
      .filter((relay): boolean => !relay.cut)
      .map((relay) => ({
        id: relay.id,
        short: relay.short,
        label: relay.o.label || translate(levelKey('ui.relayLabel'), { short: relay.short }),
        pos: relay.o.pos,
        kind: 'relay',
      }));
    if (run.holding && level.hold) {
      markers.push({
        id: 'hold',
        short: 'H',
        label: translate(levelKey('ui.holdLabel')),
        pos: level.hold.pos,
        kind: 'relay',
      });
    }
    if (mastFight?.state.phase === 'fight' && mastMarkerPos) {
      markers.push({
        id: 'mast',
        short: 'M',
        label: translate('ui.mastLabel'),
        pos: mastMarkerPos,
        kind: 'relay',
      });
    }
    if (run.allCut && level.extraction) {
      markers.push({
        id: 'extract',
        short: 'EX',
        label: translate(levelKey('ui.boat')),
        pos: level.extraction.pos,
        kind: 'extract',
      });
    }
    hud.setMarkers(markers);
  }
  function startRun({
    skipIntro = false,
    quick = false,
    keepRetries = false,
  }: { skipIntro?: boolean; quick?: boolean; keepRetries?: boolean } = {}): void {
    if (!keepRetries) {
      run.retries = 0;
      // 新的一局才重新抽变异卡；死了重来沿用这一局的卡
      // 每日一局：卡也由日期决定（单独的随机序列，每次部署都一样）；平时看设置开关
      mutations = dailyRun
        ? drawMutations(createRng(dailySeed(dailyRun) + 1))
        : ctx.params['mutations']
          ? parseMutations(ctx.params['mutations'])
          : hudLoadSettings().mutations
            ? drawMutations(() => ctx.rng())
            : [];
      ctx.mutations = { ids: mutations };
      menus.setMutations(mutationNames(mutations));
      // 装备在部署时定下，死了重来不变（暂停时在面板里改了，下一局才生效）
      runGear = equippedLoadout();
      // 步枪改装：combat、weapon、hud 从 ctx.loadout 读
      ctx.loadout = {
        suppressor: runGear.includes('suppressor'),
        ap: runGear.includes('ap_rounds'),
        launcher: runGear.includes('launcher'),
        grenades: 0,
        emps: 0,
      };
    }
    menus.show('none');
    menus.locationCard(false);
    callOptional(ctx.audio, 'setPaused', false);
    resetRun();
    callOptional(ctx.weapon, 'setVisible', true);
    hadLock = false;
    if (skipIntro) {
      post.fade = 0;
      enterPlaying();
      return;
    }
    introDuration = quick ? missionFlow().retryIntroSeconds : missionFlow().introSeconds;
    locationCardShown = quick;
    introRadioSaid = quick;
    player.enabled = false;
    if (input.setGameplay) {
      input.setGameplay(false);
    }
    hud.show(false);
    post.fade = 1;
    callOptional(ctx.audio, 'setIntensity', 0.15);
    setGameState('intro');
  }
  onLocaleChange((): void => {
    menus.setMutations(mutationNames(mutations));
    if (game.state === 'playing' || game.state === 'intro') {
      hud.setObjective(objectiveText());
      refreshMarkers();
    }
    if (game.state === 'paused') {
      syncLookMode(true);
    }
    if (game.state === 'complete' && lastDebrief !== null) {
      menus.setDebrief({
        time: lastDebrief.time,
        accuracy: lastDebrief.accuracy,
        kills: lastDebrief.kills,
        retries: lastDebrief.retries,
        rating: ratingLabel(lastDebrief.tier),
        take: debriefTakeaway(lastDebrief.tier, lastDebrief.retries),
        best: bestInfo(lastDebrief.record, lastDebrief.pressure),
        grades: gradeLetters(lastDebrief.grades),
        score: scoreInfo(lastDebrief),
        challenges: lastDebrief.challenges,
      });
    }
  });
  /** 撤离成功时检查挑战，记下新完成的；返回这一局新完成的、新解锁的装备和总完成数。 */
  function recordChallenges(
    stats: { shots: number; hits: number },
    grades: RunGrades,
    score: number,
    accuracy: number | null,
  ) {
    const state = loadChallengeState(),
      counts = runFacts.snapshot(),
      done = evaluateChallenges(
        {
          level: level?.id ?? DEFAULT_LEVEL_ID,
          pressure: runVariations.pressure.profile,
          daily: dailyRun !== null,
          time: run.time,
          retries: run.retries,
          grades,
          score,
          mutations,
          shots: counts.shots,
          hits: accuracy === null ? 0 : stats.hits,
          autoShots: counts.autoShots,
          kills: counts.kills,
          meleeKills: counts.meleeKills,
          damage: run.damage,
          quietRelays: run.quietRelays,
          relays: run.relays.length,
          pickups: counts.pickups,
          spotterTriple: counts.spotterTriple,
        },
        state.done,
      ),
      before = unlockedLoadout(state.done.length),
      all = [...state.done, ...done];
    if (!aiEval) saveChallengeState({ ...state, done: all });
    return {
      done,
      unlocked: unlockedLoadout(all.length).filter((id) => !before.includes(id)),
      total: all.length,
    };
  }
  /** 结算页的得分一行：分数、变异倍率、这一局的卡名。 */
  function scoreInfo(debrief: { score: number; multiplier: number; mutations: MutationId[] }) {
    return {
      score: debrief.score,
      multiplier: debrief.multiplier,
      cards: mutationNames(debrief.mutations),
    };
  }
  function mutationNames(ids: readonly MutationId[]): string {
    return ids.map((id) => translate(`ui.mut.${id}` as const)).join(' · ');
  }
  /** 结算页四项分档的字母。 */
  function gradeLetters(grades: RunGrades) {
    return {
      time: GRADE_LETTERS[grades.time],
      stealth: GRADE_LETTERS[grades.stealth],
      accuracy: GRADE_LETTERS[grades.accuracy],
      damage: GRADE_LETTERS[grades.damage],
    };
  }
  /** 结算页的最好成绩一栏：这张图、这个压力档位的最快用时和最高评级。 */
  function bestInfo(record: RecordOutcome, pressure: string) {
    return {
      kicker: dailyRun
        ? `${translate('ui.records')} · ${translate('ui.daily')} ${dailyRun}`
        : `${translate('ui.records')} · ${translate(
            pressure === 'hot'
              ? 'ui.pressureHot'
              : pressure === 'calm'
                ? 'ui.pressureCalm'
                : 'ui.pressureStandard',
          )}`,
      time: record.entry.bestTime,
      rating: ratingLabel(record.entry.bestTier),
      score: record.entry.bestScore,
      newScore: record.prev !== null && record.newScore,
      // 第一次通关不算"刷新"纪录，只显示成绩
      newTime: record.prev !== null && record.newTime,
      newTier: record.prev !== null && record.newTier,
    };
  }
  /** 总评：字母加一个词，0 = D … 4 = S（grading.ts）。 */
  function ratingLabel(grade: number): string {
    const word =
      [
        translate('ui.ratingLoud'),
        translate('ui.ratingSteady'),
        translate('ui.ratingClean'),
        translate('ui.ratingSharp'),
        translate('ui.ratingSurgical'),
      ][grade] ?? translate('ui.ratingClean');
    return `${GRADE_LETTERS[grade as 0] ?? 'B'} · ${word}`;
  }
  function enterPlaying(): void {
    player.enabled = true;
    hud.show(true);
    if (input.setGameplay) {
      input.setGameplay(true);
    }
    hud.setObjective(objectiveText());
    setGameState('playing');
    syncLookMode(true);
  }
  function objectiveText(): string {
    if (run.boarding) {
      const remain = Math.max(1, Math.ceil(missionFlow().boardSeconds - run.boardT));
      return translate(levelKey('ui.objHoldBoat'), { sec: remain });
    }
    if (run.allCut) {
      return translate(levelKey('ui.objBoat'));
    }
    // 守点的进度在提示条上（每次改目标文字都会重新打字、闪一下，不放倒计时）
    if (run.holding) {
      return translate(levelKey('ui.objHold'));
    }
    if (mastFight?.state.phase === 'fight') {
      return translate('ui.objMast', { left: mastFight.coresLeft() });
    }
    const remaining = run.relays.length - run.cut;
    if (run.cut === 0) {
      return translate(levelKey('ui.objCutThree'));
    }
    if (remaining === 1) {
      return translate(levelKey('ui.objCutLast'));
    }
    return translate('ui.objCutRemaining', { count: remaining });
  }
  function deadTakeaway(cut: number, total: number): string {
    if (run.escapeFailed) {
      return translate('ui.takeLaunchLeft');
    }
    if (mastFight?.state.phase === 'fight') {
      return translate('ui.takeAtMast', { left: mastFight.coresLeft() });
    }
    if (cut <= 0) {
      return translate(levelKey('ui.takeFellEarly'));
    }
    if (cut >= total) {
      return translate(levelKey('ui.takeNearBoat'));
    }
    return translate(levelKey('ui.takeMidRun'), { cut, total });
  }
  function debriefTakeaway(tier: number, retries: number): string {
    if (retries > 0) {
      return translate('ui.takeRetried', { n: retries });
    }
    if (tier >= 4) {
      return translate('ui.takeSurgical');
    }
    if (tier >= 2) {
      return translate('ui.takeSteady');
    }
    return translate('ui.takeLoud');
  }
  function syncLookMode(force: boolean): void {
    const lookMode = input.describeMode ? input.describeMode() : '';
    menus.setLookMode(lookMode);
    if (!(!force && lookMode === lastLookMode)) {
      lastLookMode = lookMode;
      ((): false | void => {
        if (
          game.state === 'playing' &&
          (input.mode === 'drag' ||
            (input.mode === 'lock' && !input.locked && !ctx.params.shot && !ctx.params.autostart))
        ) {
          return hud.message(lookMode, input.mode === 'drag' ? 7 : 4);
        }
        return game.state === 'playing' && input.locked && hud.message('', 0);
      })();
    }
  }
  if (input.onModeChange) {
    input.onModeChange((): void => {
      syncLookMode(false);
    });
  }
  ctx.events.on(GameEvents.InputLock, (payload): void => {
    const lockPayload = (payload ?? {}) as { locked?: boolean };
    if (lockPayload.locked) {
      hadLock = true;
      syncLookMode(false);
      return;
    }
    if (game.state === 'playing' && hadLock) {
      pauseGame();
    }
    hadLock = false;
  });
  document.addEventListener('visibilitychange', (): void => {
    if (document.hidden && game.state === 'playing') {
      pauseGame();
    }
  });
  addEventListener('keydown', (event: KeyboardEvent): void => {
    if (
      !(
        game.state !== 'title' ||
        menus.panelOpen ||
        (event.code !== 'Enter' && event.code !== 'NumpadEnter') ||
        // 按住不放时的自动重复不算（入场时按 Enter 跳过，一直按着也不该接着开局）
        event.repeat ||
        (event.target instanceof HTMLElement && event.target.closest('button, r-button'))
      )
    ) {
      callOptional(ctx.audio, 'resume');
      input.requestLock();
      startRun({});
    }
  });
  function pauseGame(): void {
    if (game.state === 'playing') {
      if (input.setGameplay) {
        input.setGameplay(false);
      }
      input.exitLock();
      callOptional(ctx.audio, 'setPaused', true);
      menus.setLookMode(
        ((): string => {
          if (input.mode === 'drag') {
            return input.describeMode();
          }
          if (input.touch) {
            return '';
          }
          return translate('ui.resumeMouse');
        })(),
      );
      hud.show(false);
      menus.show('paused');
      pauseInputDelay = 0.35;
      setGameState('paused');
    }
  }
  function resumeGame(_ignored: boolean): void {
    if (game.state === 'paused') {
      menus.show('none');
      callOptional(ctx.audio, 'setPaused', false);
      hud.show(true);
      if (input.setGameplay) {
        input.setGameplay(true);
      }
      hadLock = false;
      input.requestLock();
      setGameState('playing');
      setTimeout((): void => {
        syncLookMode(true);
      }, 700);
    }
  }
  const spawnPoolFor = function spawnPoolFor(type: string) {
    const zone = type === 'spotter' ? 'air' : 'ground',
      allSpawns = (level && level.enemySpawns) ?? [],
      matching = allSpawns.filter((spawn): boolean => spawn.type === zone);
    return (() => {
      if (matching.length) {
        return matching;
      }
      return allSpawns;
    })();
  };
  const pickSpawn = function pickSpawn(
    type: string,
    {
      minDist = missionFlow().spawnFar,
      from = player.pos,
      preferHidden = true,
    }: {
      minDist?: number;
      from?: Vector3;
      preferHidden?: boolean;
    } = {},
  ): Vector3 {
    const pool = spawnPoolFor(type);
    let best = null,
      bestScore = -1e9;
    for (const spawn of pool) {
      const distance = Math.hypot(spawn.pos.x - from.x, spawn.pos.z - from.z);
      let score = ctx.rng() * 1.5;
      score +=
        distance >= minDist
          ? 2 + Math.min(1, (distance - minDist) / 30) * 0.5
          : -(minDist - distance) / 4;
      // 地图变大后，太远的出生点要很久才能接敌：超出敌人的视听距离就扣分
      if (distance > SPAWN_MAX_DIST) {
        score -= (distance - SPAWN_MAX_DIST) / 8;
      }
      if (preferHidden) {
        scratchPos.copy(spawn.pos);
        scratchPos.y += type === 'spotter' ? 0 : 1;
        let visible = true;
        try {
          visible = ctx.physics.lineOfSight(scratchPos, player.eye);
        } catch {}
        if (!visible) {
          score += 2.5;
        }
      }
      const lastUsed = run.used.get(spawn);
      if (lastUsed !== undefined && run.time - lastUsed < 6) {
        score -= 3;
      }
      if (score > bestScore) {
        bestScore = score;
        best = spawn;
      }
    }
    const result = new Vector3();
    if (best) {
      run.used.set(best, run.time);
      result.copy(best.pos);
      const jitterX = (ctx.rng() - 0.5) * 2.4,
        jitterZ = (ctx.rng() - 0.5) * 2.4;
      let canJitter = type === 'spotter';
      try {
        if (!canJitter) {
          canJitter = ctx.physics.nav.isWalkable(result.x + jitterX, result.z + jitterZ);
        }
      } catch {
        canJitter = false;
      }
      if (canJitter) {
        result.x += jitterX;
        result.z += jitterZ;
      }
    } else {
      const angle = ctx.rng() * Math.PI * 2,
        { terrain } = ctx.physics;
      result.set(
        clamp(from.x + Math.cos(angle) * 26, terrain.min[0] + 6, terrain.quayX - 4),
        0,
        clamp(from.z + Math.sin(angle) * 26, terrain.min[1] + 4, terrain.max[1] - 6),
      );
    }
    return (type === 'spotter' && result.y < 2.5 && (result.y = 6 + ctx.rng() * 3), result);
  };
  const spawnEnemy = function spawnEnemy(
    type: string,
    pos: Vector3,
    opts: object,
    forceElite: ReturnType<typeof rollElite> = null,
  ): unknown {
    let enemy = null;
    try {
      enemy = ctx.enemies.spawn(type, pos, opts);
    } catch (error: unknown) {
      log.error('[game] enemies.spawn threw', error);
    }
    // 鸥机群：每只鸥机血少四成
    const spawned = enemy as { hp?: number } | null;
    if (type === 'spotter' && hasMutation('swarm') && spawned && typeof spawned.hp === 'number') {
      spawned.hp *= SWARM_SPOTTER_HP;
    }
    // 精英：按压力和已切断的中继数掷一次（港务长巡逻的精英另外指定，见 spawnPatrols）
    const affix =
      spawned && !forceElite
        ? rollElite(type, eliteChance(runVariations.pressure.profile, run.cut), () => ctx.rng())
        : forceElite;
    if (spawned && affix) {
      applyElite(spawned, affix);
    }
    return enemy;
  };
  /** 这一局的变异卡效果；不在卡里的都恢复原样（同一页面里上一局可能开过）。 */
  /**
   * 这一局的变异卡效果。只在某张卡开或关的那一刻改动，关掉时还原成开之前的值，
   * 不碰没变的东西（调试时用 __patchHandfeel 改过的伤害不会被每次部署冲掉）。
   */
  function applyMutations(): void {
    player.maxHealth = hasMutation('glass') ? GLASS_HEALTH : baseMaxHealth;
    const glass = hasMutation('glass');
    if (glass && glassDamageBefore === null) {
      glassDamageBefore = handfeel.weapon.damage;
      patchHandfeel({ weapon: { damage: glassDamageBefore * GLASS_DAMAGE } });
    } else if (!glass && glassDamageBefore !== null) {
      patchHandfeel({ weapon: { damage: glassDamageBefore } });
      glassDamageBefore = null;
    }
    const downpour = hasMutation('downpour');
    if (downpour !== downpourOn) {
      downpourOn = downpour;
      callOptional(ctx.ground, 'setRain', downpour ? 1 : baseRain);
      callOptional(ctx.audio, 'setStepGain', downpour ? DOWNPOUR_STEP_GAIN : 1);
    }
  }
  /** 挑战解锁的开局装备；每日一局里不带，大家一样。 */
  function equippedLoadout(): LoadoutId[] {
    return dailyRun ? [] : loadChallengeState().equipped;
  }
  /** 稳定握把：散布 −15%；只在装上、卸下的那一刻改，卸下时还原。 */
  function applyGrip(on: boolean): void {
    if (on && gripSpreadBefore === null) {
      gripSpreadBefore = { hip: handfeel.weapon.spreadHip, ads: handfeel.weapon.spreadAds };
      patchHandfeel({
        weapon: {
          spreadHip: gripSpreadBefore.hip * GRIP_SPREAD,
          spreadAds: gripSpreadBefore.ads * GRIP_SPREAD,
        },
      });
    } else if (!on && gripSpreadBefore !== null) {
      patchHandfeel({
        weapon: { spreadHip: gripSpreadBefore.hip, spreadAds: gripSpreadBefore.ads },
      });
      gripSpreadBefore = null;
    }
  }
  /** 导演走一帧：喂这一帧的伤害、击杀、附近交战的敌人；刚到高潮时打一声雷；雨跟着紧张度。 */
  function updateDirector(dt: number): void {
    if (aiEval) {
      director = { tension: 0, phase: 'relax', phaseT: 0 };
      ctx.director = { tension: 0, phase: 'relax' };
      return;
    }
    let engagedNear = 0;
    for (const enemy of ctx.enemies.list) {
      if (
        enemy.alive &&
        enemy.mode === 'engage' &&
        enemy.pos &&
        enemy.pos.distanceToSquared(player.pos) < DIRECTOR_NEAR_M * DIRECTOR_NEAR_M
      ) {
        engagedNear += 1;
      }
    }
    const step = stepDirector(
      director,
      { damage: directorDamage, kills: directorKills, engagedNear },
      dt,
    );
    director = step.state;
    directorDamage = directorKills = 0;
    ctx.director = { tension: director.tension, phase: director.phase };
    if (step.peaked) {
      ctx.events.emit(GameEvents.Thunder, { intensity: 0.9 });
    }
    // 暴雨时雨已经最大，不再调
    if (!hasMutation('downpour')) {
      // 只往上加，不比这局原本的雨小
      const rain = Math.min(1, baseRain * (1 + 0.4 * director.tension));
      if (Math.abs(rain - lastRain) > 0.03) {
        lastRain = rain;
        callOptional(ctx.ground, 'setRain', rain);
      }
    }
  }
  /** 下挂榴弹：从眼睛位置沿视线发射，弹道和碰撞见 grenades.ts。 */
  function launchGrenade(): void {
    const loadout = ctx.loadout;
    if (!loadout?.launcher || loadout.grenades <= 0 || !player.alive) {
      return;
    }
    loadout.grenades -= 1;
    const dir = player.forward;
    // 贴着墙开火：枪口到出膛点之间就有墙，这一发是哑弹（不然会从墙里穿过去）
    if ((ctx as unknown as GrenadeHost).physics.raycast(player.eye, dir, 0.7)) {
      ctx.events.emit(GameEvents.WeaponLaunch, { pos: player.eye });
      return;
    }
    const g: GrenadeState = {
      pos: {
        x: player.eye.x + dir.x * 0.6,
        y: player.eye.y + dir.y * 0.6 - 0.1,
        z: player.eye.z + dir.z * 0.6,
      },
      // 沿准星方向出膛，之后只受重力下坠（12 m 处约低 0.9 m）
      vel: { x: dir.x * GRENADE.speed, y: dir.y * GRENADE.speed, z: dir.z * GRENADE.speed },
      travelled: 0,
      age: 0,
    };
    let mesh: Object3D | null = null;
    try {
      const host = ctx as unknown as GrenadeHost;
      mesh = new Mesh(makeBoxGeometry(0.05, 0.05, 0.09), host.mats?.get('steel_dark') as never);
      mesh.position.set(g.pos.x, g.pos.y, g.pos.z);
      host.scene?.add(mesh);
    } catch (error: unknown) {
      log.error('[game] grenade mesh failed', error);
    }
    flying.push({ g, mesh, kind: 'he' });
    ctx.events.emit(GameEvents.WeaponLaunch, { pos: player.eye });
  }
  function updateGrenades(dt: number): void {
    const host = ctx as unknown as GrenadeHost;
    for (let i = flying.length - 1; i >= 0; i -= 1) {
      const shot = flying[i];
      if (!shot) {
        continue;
      }
      const step = stepGrenade(shot.g, dt);
      grenadeFrom.set(step.from.x, step.from.y, step.from.z);
      grenadeDir.set(step.to.x - step.from.x, step.to.y - step.from.y, step.to.z - step.from.z);
      const len = grenadeDir.length();
      grenadeDir.divideScalar(Math.max(len, 1e-6));
      const wall = host.physics.raycast(grenadeFrom, grenadeDir, len),
        foe = host.enemies.raycast(grenadeFrom, grenadeDir, wall ? wall.dist : len),
        hit = foe ?? wall;
      const fuse = shot.kind === 'emp' ? EMP.fuse : GRENADE.fuse;
      if (shot.kind === 'emp' && (hit || step.next.age >= fuse)) {
        empBlast(
          hit
            ? grenadeFrom.clone().addScaledVector(grenadeDir, hit.dist)
            : grenadeTo.set(step.to.x, step.to.y, step.to.z).clone(),
        );
        removeGrenadeMesh(shot.mesh);
        flying.splice(i, 1);
        continue;
      }
      if (hit || step.next.age >= fuse) {
        const at = hit
          ? grenadeFrom.clone().addScaledVector(grenadeDir, hit.dist)
          : grenadeTo.set(step.to.x, step.to.y, step.to.z).clone();
        if (!hit || onContact(step.next) === 'explode') {
          host.fx?.explosion?.(at, 1.4);
          host.combat?.explode?.(at, GRENADE.radius, GRENADE.damage, 'player');
        }
        removeGrenadeMesh(shot.mesh);
        flying.splice(i, 1);
        continue;
      }
      shot.g = step.next;
      shot.mesh?.position.set(step.to.x, step.to.y, step.to.z);
    }
  }
  /** 抛出一个 EMP：比榴弹慢、抛得高，碰到东西或到时间就放电。 */
  function throwEmp(): void {
    const loadout = ctx.loadout;
    if (!loadout || loadout.emps <= 0 || !player.alive) {
      return;
    }
    loadout.emps -= 1;
    // 贴着墙扔：出手点之前就有墙，这个 EMP 直接在手边放电，不会穿墙
    if ((ctx as unknown as GrenadeHost).physics.raycast(player.eye, player.forward, 0.5)) {
      empBlast(player.eye.clone());
      return;
    }
    const dir = player.forward,
      g: GrenadeState = {
        pos: {
          x: player.eye.x + dir.x * 0.4,
          y: player.eye.y - 0.2,
          z: player.eye.z + dir.z * 0.4,
        },
        vel: { x: dir.x * EMP.speed, y: dir.y * EMP.speed + EMP.lift, z: dir.z * EMP.speed },
        travelled: 0,
        age: 0,
      };
    let mesh: Object3D | null = null;
    try {
      const host = ctx as unknown as GrenadeHost;
      mesh = new Mesh(makeBoxGeometry(0.09, 0.05, 0.09), host.mats?.get('paint_blue') as never);
      mesh.position.set(g.pos.x, g.pos.y, g.pos.z);
      host.scene?.add(mesh);
    } catch (error: unknown) {
      log.error('[game] emp mesh failed', error);
    }
    flying.push({ g, mesh, kind: 'emp' });
  }
  /** EMP 放电：范围内的鸥机断电掉下来，犬机定住几秒；不伤玩家。 */
  function empBlast(at: Vector3): void {
    let spotters = 0,
      lurchers = 0;
    for (const enemy of ctx.enemies.list) {
      if (!enemy.alive || !enemy.pos || enemy.pos.distanceTo(at) > EMP.radius) {
        continue;
      }
      // 隔着墙的不受影响（同 combat.explode，看的是敌人身体中间）
      if (!ctx.physics.lineOfSight(at, grenadeTo.copy(enemy.pos).setY(enemy.pos.y + 0.5))) {
        continue;
      }
      const machine = enemy as GameEnemy & {
        type?: string;
        stunT?: number;
        damage?: (amount: number, point: Vector3, dir: Vector3 | null, part: string) => boolean;
      };
      if (machine.type === 'spotter') {
        machine.damage?.(9999, machine.pos ?? at, null, 'body');
        spotters += 1;
      } else if (machine.type === 'lurcher') {
        machine.stunT = EMP.stunSec;
        lurchers += 1;
      }
    }
    const host = ctx as unknown as GrenadeHost & {
      fx?: { sparks?: (pos: Vector3, normal: Vector3 | null, count?: number) => void };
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
    };
    host.fx?.sparks?.(at, null, 60);
    // 一道蓝光
    host.render?.lightPool?.flash(at, 0x66aaff, 90, EMP.radius * 1.6, 0.35);
    ctx.events.emit(GameEvents.EmpBlast, { pos: at, spotters, lurchers });
  }
  function clearGrenades(): void {
    for (const shot of flying) {
      removeGrenadeMesh(shot.mesh);
    }
    flying.length = 0;
  }
  function removeGrenadeMesh(mesh: Object3D | null): void {
    if (!mesh) {
      return;
    }
    (ctx as unknown as GrenadeHost).scene?.remove(mesh);
    (mesh as Object3D & { geometry?: { dispose?: () => void } }).geometry?.dispose?.();
  }
  function hasMutation(id: MutationId): boolean {
    return mutations.includes(id);
  }
  function spawnPatrols(): void {
    const origin = (level.playerStart && level.playerStart.pos) ?? player.pos;
    // 评测台：固定只放聚焦的那种，导演和变异卡的增援都关掉，出怪时机只跟脚本种子走
    if (aiEval) {
      for (let i = 0; i < AI_EVAL_PATROL; i += 1) {
        spawnEnemy(aiFocus, pickSpawn(aiFocus, { minDist: 18, from: origin }), {
          state: 'patrol',
        });
      }
      return;
    }
    const patrol = runVariations.pressure.patrol;
    // 港务长巡逻：多一对精英犬机，血多六成
    if (hasMutation('patrol')) {
      const affixes = affixesFor('lurcher');
      for (let i = 0; i < PATROL_ELITES; i += 1) {
        spawnEnemy(
          'lurcher',
          pickSpawn('lurcher', { minDist: 36, from: origin, preferHidden: true }),
          { state: 'patrol' },
          affixes[Math.floor(ctx.rng() * affixes.length)] ?? 'armored',
        );
      }
    }
    for (const kind of ['spotter', 'lurcher']) {
      for (let spawnIndex = 0; spawnIndex < (atKey(patrol, kind) ?? 0); spawnIndex += 1) {
        spawnEnemy(kind, pickSpawn(kind, { minDist: 32, from: origin, preferHidden: true }), {
          state: 'patrol',
        });
      }
    }
  }
  const queueWave = function queueWave(waveIdx: number): void {
    if (aiEval) {
      return;
    }
    const waves = runVariations.pressure.waves;
    const wave = waves[Math.min(waveIdx, waves.length - 1)],
      kinds = [];
    const spotters = readDefined(wave).spotter * (hasMutation('swarm') ? 2 : 1);
    for (let spotterIndex = 0; spotterIndex < spotters; spotterIndex += 1) {
      kinds.push('spotter');
    }
    for (let lurcherIndex = 0; lurcherIndex < readDefined(wave).lurcher; lurcherIndex += 1) {
      kinds.splice(Math.min(kinds.length, 1 + lurcherIndex * 2), 0, 'lurcher');
    }
    let sumX = 0,
      sumZ = 0;
    kinds.forEach((kind: string, order: number): void => {
      const spawnPos = pickSpawn(kind);
      sumX += spawnPos.x - player.pos.x;
      sumZ += spawnPos.z - player.pos.z;
      run.queue.push({
        type: kind,
        pos: spawnPos,
        at: run.time + 1.6 + order * runVariations.pressure.spawnStagger,
      });
    });
    run.waveHot = 30;
    const bearing = ((Math.atan2(sumX, -sumZ) * 180) / Math.PI + 360) % 360;
    if (hud.warn) {
      const dir = hudCompassPoints()[Math.round(bearing / 45) % 8] ?? translate('ui.compassN');
      hud.warn(translate('ui.contactWarn', { dir }), 3.4);
    }
  };
  const drainSpawnQueue = function drainSpawnQueue(dt: number): void {
    // 评测台：队列一律清空，只靠脚本玩家的 KEEP 补怪（同种子、按游戏时间）
    if (aiEval) {
      run.queue.length = 0;
      return;
    }
    // 导演的喘息期：排着的增援先不放，整体往后挪，间隔不变；追击照常排进队列（也一起等着），
    // 所以总数不少；登船时照常
    const holding = holdSpawns(director) && !run.boarding;
    if (holding) {
      for (const entry of run.queue) {
        entry.at += dt;
      }
    }
    const alive = aliveEnemyCount();
    for (let queueIndex = 0; !holding && queueIndex < run.queue.length; queueIndex += 1) {
      const entry = run.queue[queueIndex];
      if (run.time < readDefined(entry).at) {
        continue;
      }
      if (alive >= runVariations.pressure.maxAlive) {
        readDefined(entry).at = run.time + 1;
        continue;
      }
      if (
        !spawnEnemy(readDefined(entry).type, readDefined(entry).pos, {
          state: 'alert',
          target: player.pos,
        }) &&
        !ctx.enemies.stub &&
        (readDefined(entry).tries = (readDefined(entry).tries || 0) + 1) < 6
      ) {
        readDefined(entry).at = run.time + 1.5;
        continue;
      }
      run.queue.splice(queueIndex, 1);
      callOptional(ctx.enemies, 'alert', player.pos, 60);
      break;
    }
    if (run.allCut) {
      run.pursuitT -= dt;
      if (
        run.pursuitT <= 0 &&
        run.pursuitLeft > 0 &&
        !run.queue.length &&
        alive < runVariations.pressure.pursuitMinAlive
      ) {
        run.pursuitT = runVariations.pressure.pursuitEvery;
        run.pursuitLeft -= 1;
        const kind = ((): 'lurcher' | 'spotter' => {
          if (ctx.rng() < 0.6) {
            return 'spotter';
          }
          return 'lurcher';
        })();
        run.queue.push({
          type: kind,
          pos: pickSpawn(kind),
          at: run.time + 0.5,
        });
      }
      if (run.pursuitT <= 0) {
        run.pursuitT = 4;
        callOptional(ctx.enemies, 'alert', player.pos, 90);
      }
    }
  };
  function aliveEnemyCount(): number {
    try {
      return ctx.enemies.aliveCount
        ? ctx.enemies.aliveCount()
        : ctx.enemies.list.filter((enemy): boolean => enemy.alive).length;
    } catch {
      return 0;
    }
  }
  const enemyNear = function enemyNear(radius: number): boolean {
    const enemies = (ctx.enemies && ctx.enemies.list) ?? [];
    for (let enemyIndex = 0; enemyIndex < enemies.length; enemyIndex += 1) {
      const enemy = enemies[enemyIndex];
      if (
        enemy &&
        enemy.alive &&
        enemy.pos &&
        Math.hypot(enemy.pos.x - player.pos.x, enemy.pos.z - player.pos.z) < radius
      ) {
        return true;
      }
    }
    return false;
  };
  ctx.events.on(GameEvents.EnemyAlert, (): void => {
    run.alertT = 10;
    if (game.state === 'playing' && !run.contactSaid) {
      run.contactSaid = true;
      if (hud.radio) {
        hud.radio(hudRadioLines().contact, 3.2);
      }
    }
  });
  ctx.events.on(GameEvents.PlayerHit, (payload): void => {
    run.alertT = Math.max(run.alertT, 8);
    const amount = (payload as { amount?: number } | undefined)?.amount;
    if (game.state === 'playing' && typeof amount === 'number' && amount > 0) {
      run.damage += amount;
      directorDamage += amount;
    }
  });
  ctx.events.on(GameEvents.PlayerRescued, (): void => {
    if (game.state === 'playing') {
      hud.message(translate('ui.hauledOut'), 2.5);
    }
  });
  const nearestRelay = function nearestRelay() {
    let best = null,
      bestDist = missionFlow().interactRange;
    for (const relay of run.relays) {
      if (relay.cut) {
        continue;
      }
      const dx = relay.o.pos.x - player.pos.x,
        dz = relay.o.pos.z - player.pos.z,
        dist = Math.hypot(dx, dz);
      if (
        !(
          dist > bestDist ||
          Math.abs((relay.o.pos.y || 0) - player.pos.y) > 2.5 ||
          (dist > 0.9 &&
            (dx * player.forward.x + dz * player.forward.z) /
              (dist * Math.max(0.2, Math.hypot(player.forward.x, player.forward.z))) <
              missionFlow().interactFacing)
        )
      ) {
        best = relay;
        bestDist = dist;
      }
    }
    return best;
  };
  const updateObjectives = function updateObjectives(dt: number): void {
    const nearest = (() => {
      if (player.alive) {
        return nearestRelay();
      }
      return null;
    })();
    for (const relay of run.relays) {
      if (!relay.cut) {
        ((): false | void => {
          if (
            wantInteract({
              state: game.state,
              interactHeld: input.down('interact'),
              inRange: relay === nearest,
              facingOk: true,
              objectiveActive: true,
            })
          ) {
            return (
              relay.cutting || ((relay.cutting = true), setRelayVisual(relay.o, 'cutting')),
              (relay.t += dt / missionFlow().cutSeconds),
              ctx.events.emit(GameEvents.ObjectiveProgress, {
                id: relay.id,
                t: Math.min(1, relay.t),
              }),
              relay.t >= 1 && completeRelay(relay)
            );
          }
          return (
            relay.t > 0 &&
            ((relay.t = Math.max(0, relay.t - dt * 1.6)),
            relay.cutting &&
              ((relay.cutting = false),
              setRelayVisual(relay.o, 'live'),
              ctx.events.emit(GameEvents.ObjectiveProgress, {
                id: relay.id,
                t: 0,
              })))
          );
        })();
      }
    }
    if (nearest && !nearest.cut) {
      if (hud.setPrompt) {
        hud.setPrompt(
          translate(levelKey('ui.cutRelayShort'), { short: nearest.short }),
          saturate(nearest.t),
        );
      }
    } else {
      if (hud.setPrompt) {
        hud.setPrompt(null);
      }
    }
    if (run.holding && level.hold) {
      updateHold(dt, level.hold);
    }
    if (mastFight) {
      // 只在人站在撤离点上、正在上艇时停表（离开后 boardT 还在往回退，那段时间不算）
      const exit = level.extraction,
        onBoard =
          run.boarding &&
          !!exit &&
          Math.hypot(exit.pos.x - player.pos.x, exit.pos.z - player.pos.z) < (exit.radius || 2.5);
      mastFight.update(dt, player, onBoard);
      if (mastFight.state.phase === 'escape') {
        hud.setTimer?.(mastFight.state.escapeLeft);
      }
    }
    const extraction = level.extraction;
    if (extraction && extraction.pos) {
      const extractionDist = Math.hypot(
          extraction.pos.x - player.pos.x,
          extraction.pos.z - player.pos.z,
        ),
        inZone =
          extractionDist < (extraction.radius || 2.5) &&
          Math.abs(extraction.pos.y - player.pos.y) < 3.5;
      // GTFO / Payday beat: enter zone → last threat window (boarding hold) → hard clear → debrief.
      if (run.allCut && player.alive) {
        if (inZone) {
          if (!run.boarding) {
            run.boarding = true;
            run.boardT = 0;
            run.pursuitLeft = 0;
            if (!run.queue.length && aliveEnemyCount() < missionFlow().boardMinAlive) {
              const kind = ((): 'lurcher' | 'spotter' => {
                if (ctx.rng() < 0.55) {
                  return 'spotter';
                }
                return 'lurcher';
              })();
              run.queue.push({
                type: kind,
                pos: pickSpawn(kind),
                at: run.time + 0.35,
              });
              run.waveHot = Math.max(run.waveHot, missionFlow().boardSeconds + 2);
            }
            if (!run.boardSaid) {
              run.boardSaid = true;
              if (hud.radio) {
                hud.radio(translate(levelKey('ui.radioBoard')), 3.2);
              }
            }
            run.intensity = 1;
            callOptional(ctx.audio, 'setIntensity', 1);
          }
          const wasBoardTick = run.boardT > 0;
          run.boardT += dt;
          hud.setObjective(objectiveText(), wasBoardTick);
          if (run.boardT >= missionFlow().boardSeconds) {
            finishExtraction();
          }
        } else if (run.boarding) {
          run.boardT = Math.max(0, run.boardT - dt * 1.35);
          if (run.boardT <= 0) {
            run.boarding = false;
            hud.setObjective(objectiveText());
          } else {
            hud.setObjective(objectiveText(), true);
          }
        }
      } else if (inZone && !run.allCut && run.extractHint <= 0) {
        run.extractHint = 8;
        hud.message(translate(levelKey('ui.boatUnderFire')), 3.5);
      }
      run.extractHint = Math.max(0, run.extractHint - dt);
    }
  };
  function completeRelay(relay: RunRelay): void {
    relay.cut = true;
    relay.cutting = false;
    relay.t = 1;
    run.cut += 1;
    // 没触发警报：最近没有敌人发现你、没有挨打（alertT 已经降到 0），场上也没有正在交战的敌人
    if (
      run.alertT <= 0 &&
      !ctx.enemies.list.some((enemy) => enemy.alive && enemy.mode === 'engage')
    ) {
      run.quietRelays += 1;
    }
    setRelayVisual(relay.o, 'cut');
    const total = run.relays.length;
    ctx.events.emit(GameEvents.ObjectiveDone, {
      id: relay.id,
      index: run.cut,
      total: total,
    });
    if (hud.setRelays) {
      hud.setRelays(run.cut, total);
    }
    if (hud.setPrompt) {
      hud.setPrompt(null);
    }
    player.addShake(0.18);
    queueWave(run.cut - 1);
    if (run.cut >= total && level.hold) {
      startHold(level.hold);
    } else if (run.cut >= total && mastFight) {
      mastFight.start();
      hud.radio?.(translate('ui.radioMast'), 4.5);
      hud.setRelays?.(0, level.mast?.cores.length ?? 3, 'ui.hudCores');
    } else if (run.cut >= total) {
      finishObjectives();
    } else {
      if (hud.radio) {
        hud.radio(hudRadioLines().cut[Math.min(run.cut - 1, hudRadioLines().cut.length - 1)], 3.6);
      }
    }
    hud.setObjective(objectiveText());
    refreshMarkers();
  }
  /** 交互点和守点都完成：开始追击，等撤离。 */
  function finishObjectives(): void {
    run.allCut = true;
    run.pursuitLeft = runVariations.pressure.pursuitExtra;
    run.pursuitT = 12;
    ctx.events.emit(GameEvents.ObjectiveAll, {});
    if (hud.radio) {
      hud.radio(hudRadioLines().all, 4.5);
    }
  }
  function startHold(hold: NonNullable<GameLevel['hold']>): void {
    run.holding = true;
    run.holdT = 0;
    run.holdWaves = 0;
    hold.gate.userData.setState?.('charging');
    if (hud.radio) {
      hud.radio(hudRadioLines().hold, 4.5);
    }
  }
  /**
   * 守点：站在圈里才往上涨，离开按一半的速度往回退；守到 1/3、2/3 时各再压一波（接着交互点之后的波次）。
   */
  function updateHold(dt: number, hold: NonNullable<GameLevel['hold']>): void {
    if (!player.alive) {
      return;
    }
    const inside =
      Math.hypot(hold.pos.x - player.pos.x, hold.pos.z - player.pos.z) <= hold.radius &&
      Math.abs(hold.pos.y - player.pos.y) < 3;
    run.holdT = inside ? run.holdT + dt : Math.max(0, run.holdT - dt * 0.5);
    const share = Math.min(1, run.holdT / hold.seconds);
    hold.gate.userData.charge = share;
    while (run.holdWaves < 2 && share >= (run.holdWaves + 1) / 3) {
      run.holdWaves += 1;
      queueWave(run.cut - 1 + run.holdWaves);
    }
    // 进度在大门控制柜的指示条上；人离开圈子、充好的电在往回掉时提醒一句（隔几秒最多一次）
    run.holdHint = Math.max(0, run.holdHint - dt);
    if (!inside && run.holdT > 0 && run.holdHint <= 0) {
      run.holdHint = 6;
      hud.message(translate(levelKey('ui.holdLeft')), 2.5);
    }
    // 只在圈里发进度：人不在圈里时让无线电的"卡住了"提醒照常起作用
    if (inside) {
      ctx.events.emit(GameEvents.ObjectiveProgress, { id: 'hold', t: share });
    }
    if (share >= 1) {
      run.holding = false;
      hold.gate.userData.setState?.('open');
      finishObjectives();
      hud.setObjective(objectiveText());
      refreshMarkers();
    }
  }
  ctx.events.on(GameEvents.PlayerDead, (): void => {
    if (!(game.state !== 'playing' && game.state !== 'paused')) {
      if (input.setGameplay) {
        input.setGameplay(false);
      }
      input.exitLock();
      if (hud.setPrompt) {
        hud.setPrompt(null);
      }
      hud.show(false);
      if (hud.clearRadio) {
        hud.clearRadio();
      }
      menus.setDead({
        time: run.time,
        relays: run.cut,
        total: run.relays.length,
        take: deadTakeaway(run.cut, run.relays.length),
      });
      setGameState('dead');
    }
  });
  function finishExtraction(): void {
    hud.setTimer?.(null);
    player.invulnerable = true;
    player.enabled = false;
    run.boarding = false;
    // Door closed: hard-clear combat before debrief (industry scoreboard freeze).
    run.queue.length = 0;
    run.waveHot = 0;
    run.pursuitLeft = 0;
    callOptional(ctx.enemies, 'clear');
    if (input.setGameplay) {
      input.setGameplay(false);
    }
    input.exitLock();
    if (hud.setPrompt) {
      hud.setPrompt(null);
    }
    hud.show(false);
    ctx.events.emit(GameEvents.ExtractionReached, {});
    if (hud.clearRadio) {
      hud.clearRadio();
    }
    if (hud.radio) {
      hud.radio(hudRadioLines().done, 2.2);
    }
    const stats = (ctx.combat && ctx.combat.stats) ?? {
        shots: 0,
        hits: 0,
        kills: 0,
      },
      accuracy = stats.shots > 0 ? clamp(stats.hits / stats.shots, 0, 1) : null,
      grades = gradeRun({
        time: run.time,
        quietRelays: run.quietRelays,
        relays: run.relays.length,
        accuracy,
        damage: run.damage,
        retries: run.retries,
      }),
      tier = grades.overall,
      multiplier = mutationMultiplier(mutations),
      score = runScore(
        grades.time + grades.stealth + grades.accuracy + grades.damage,
        run.time,
        multiplier,
      ),
      rating = ratingLabel(tier);
    lastDebrief = {
      time: run.time,
      accuracy: accuracy,
      kills: stats.kills || 0,
      retries: run.retries,
      tier: tier,
      // 每日一局单独记，不和平时的混
      record: saveRun(
        dailyRun
          ? `daily:${dailyRun}`
          : recordKey(level?.id ?? DEFAULT_LEVEL_ID, runVariations.pressure.profile),
        {
          time: run.time,
          tier,
          score,
        },
      ),
      score,
      multiplier,
      mutations: [...mutations],
      pressure: runVariations.pressure.profile,
      grades,
      challenges: recordChallenges(stats, grades, score, accuracy),
    };
    menus.setDebrief({
      time: lastDebrief.time,
      accuracy: lastDebrief.accuracy,
      kills: lastDebrief.kills,
      retries: lastDebrief.retries,
      rating: rating,
      take: debriefTakeaway(tier, run.retries),
      best: bestInfo(lastDebrief.record, lastDebrief.pressure),
      grades: gradeLetters(grades),
      score: scoreInfo(lastDebrief),
      challenges: lastDebrief.challenges,
    });
    setGameState('complete');
  }
  function updateGame(dt: number): boolean {
    switch (((stateTime += dt), game.state)) {
      case 'title':
        return (updateTitleCam(dt), false);
      case 'intro':
        return (
          (post.fade = 1 - smoothstep(0.25, Math.min(introDuration, 2.6), stateTime)),
          !locationCardShown &&
            stateTime > 0.5 &&
            ((locationCardShown = true), menus.locationCard(true)),
          !introRadioSaid &&
            stateTime > 1.3 &&
            ((introRadioSaid = true), hud.radio && hud.radio(hudRadioLines().intro, 4.2)),
          stateTime > introDuration - 0.6 &&
            !hud.root?.classList.contains('on') &&
            (hud.show(true), hud.setObjective(objectiveText())),
          stateTime >= introDuration &&
            (menus.locationCard(false), (post.fade = 0), enterPlaying()),
          true
        );
      case 'playing': {
        run.time += dt;
        post.fade = damp(post.fade || 0, 0, 6, dt);
        if (pauseInputDelay > 0) {
          pauseInputDelay -= dt;
        }
        if (wantPause({ state: game.state, pausePressed: input.pressed('pause') })) {
          return (pauseGame(), false);
        }
        updateObjectives(dt);
        if (game.state !== 'playing') {
          return true;
        }
        updateDirector(dt);
        if (input.pressed('launcher')) {
          launchGrenade();
        }
        if (input.pressed('emp')) {
          throwEmp();
        }
        updateGrenades(dt);
        drainSpawnQueue(dt);
        run.alertT = Math.max(0, run.alertT - dt);
        run.waveHot = Math.max(0, run.waveHot - dt);
        const alive = aliveEnemyCount();
        if (run.waveHot > 0 && alive === 0 && !run.queue.length && run.waveHot < 24) {
          run.waveHot = 0;
        }
        const intensity = ((): 1 | 0.6 | 0.15 => {
          if (run.allCut || run.queue.length || (run.waveHot > 0 && alive > 0)) {
            return 1;
          }
          return ((): 0.6 | 0.15 => {
            if (run.alertT > 0 || (alive > 0 && enemyNear(26))) {
              return 0.6;
            }
            return 0.15;
          })();
        })();
        return (
          intensity !== run.intensity &&
            ((run.intensity = intensity), callOptional(ctx.audio, 'setIntensity', intensity)),
          ((): false | void | 0.8 => {
            if (
              input.mode === 'lock' &&
              !input.locked &&
              !input.touch &&
              !ctx.params.shot &&
              !ctx.params.autostart
            ) {
              return (
                (lockHintTimer -= dt),
                lockHintTimer <= 0 && ((lockHintTimer = 2), hud.message(input.describeMode(), 2.6))
              );
            }
            return (lockHintTimer = 0.8);
          })(),
          !run.lowSaid &&
            player.alive &&
            // 按生命上限的三成算：玻璃大炮把上限降到 60 时，30 就成了一半
            player.health < player.maxHealth * 0.3 &&
            ((run.lowSaid = true), hud.radio && hud.radio(hudRadioLines().low, 3)),
          true
        );
      }
      case 'paused':
        return (
          ((): number | false | true | void => {
            if (pauseInputDelay > 0) {
              return (pauseInputDelay -= dt);
            }
            return (
              wantResume({ state: game.state, pausePressed: input.pressed('pause') }) &&
              (menus.closePanel() || resumeGame(false))
            );
          })(),
          false
        );
      case 'dead':
        return (
          (post.saturation = damp(post.saturation ?? 1, 0.12, 2.2, dt)),
          (post.fade = damp(post.fade || 0, 0.55, 1.4, dt)),
          stateTime > 1.5 &&
            menus.screen !== 'dead' &&
            (menus.show('dead'), callOptional(ctx.audio, 'setIntensity', 0.15)),
          true
        );
      case 'complete':
        return (
          (post.fade = damp(post.fade || 0, 0.72, 0.9, dt)),
          (post.saturation = damp(post.saturation ?? 1, baseSaturation * 0.7, 1, dt)),
          // Boarding already sold the "door closing" beat — show debrief sooner.
          stateTime > 1.6 &&
            menus.screen !== 'complete' &&
            (menus.show('complete'), callOptional(ctx.audio, 'setIntensity', 0.15)),
          true
        );
    }
    return false;
  }
  return (
    buildCinematicPath(),
    (player.enabled = false),
    hud.show(false),
    callOptional(ctx.weapon, 'setVisible', false),
    input.setGameplay && input.setGameplay(false),
    callOptional(ctx.audio, 'setIntensity', 0.15),
    ctx.params.shot || ctx.params.autostart || menus.show('title'),
    game
  );
}
export { createGame };
