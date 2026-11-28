/**
 * 扑击机的决策（敌人 AI 9d-2）：每帧决定往哪走、多快、瞄哪看哪、蹲多低、要不要开火或扑。
 * 数值沿用既有数值（见 LURCHER），规则是 9b 定下的那一套（lurcher-tactics.ts）。
 *
 * 结构：
 * - 心思（mode，感知给的：patrol / investigate / search / engage）决定用哪一种走法；
 * - 交战时再分阶段（phase），每个阶段一个处理函数（PHASES），换阶段只走 enter()，计时都在那里设；
 * - 导航：goTo 设目标，walk 沿 A* 路径走，到了返回 true；
 * - 决策写进扑击机的状态（wantYaw、maxSpeed，和原来一样由运动层 lurcher-motion.ts 去追），
 *   瞄准、看、蹲、扑这几样交给调用方的放在返回的 Intent 里。
 * 开火（枪口、弹道、特效）在 weapon/actors.ts：它要读骨骼。这里只在该打的那一刻调 world.fire()。
 */
import { Vector3 } from '../../three/binds';
import type { LurcherState, WeaponPlayer } from '../weapon/types';
import {
  BREAK,
  scoreFireSpot,
  scoreHideSpot,
  SEARCH,
  shouldBreakOff,
  TOKEN_WAIT,
} from './lurcher-tactics';
import { ENGAGE } from './tuning';

/**
 * 它们决定难度；9d-2 只换写法，难度用 scripts/ai-eval.mjs 按种子配对对比。
 */
export const LURCHER = {
  hp: 140,
  shotDamage: 5,
  burst: 4,
  burstGap: 0.11,
  telegraph: 0.5,
  cooldown: [1.8, 3] as const,
  runSpeed: 4.5,
  stalkSpeed: 2,
  patrolSpeed: 1.5,
  accel: 7,
  turnRate: 2.5,
  rangeMin: 8,
  rangeMax: 18,
  spreadFar: 0.12,
  spreadNear: 0.045,
  lungeRange: 3,
  lungeDamage: 15,
  lungeCooldown: 3.5,
  lungeSpeed: 9.5,
  /** 扑出去多久（s）、扑中的距离（m）、扑完缓多久（s）、扑完剩几成速度。 */
  lungeTime: 0.36,
  lungeHit: 1.35,
  recover: 0.55,
  lungeKeep: 0.3,
  replan: 0.6,
  smokeBelow: 0.4,
  /** 走到离目标多近算到了（m）；看丢后走到最后知道的位置多近就停下张望（m）；多近开始放慢潜行（m）。 */
  arrive: 0.45,
  lastKnownReach: 2.2,
  stalkWithin: 8,
  /** 巡逻到点后停多久（s，范围随机）。 */
  patrolWait: [1.5, 4.5] as const,
  /** 走位：至少走多久才可能边走边停下开火（s）、开火的概率每秒、最多走多久就停下（s）；射程两头放宽多少（m）。 */
  moveMin: 1.4,
  moveFireRate: 0.7,
  moveMax: 7,
  rangeSlack: [1, 2] as const,
  /** 玩家走开多远（m）就重新挑射击位。 */
  replanFar: 7,
  /** 瞄准：玩家贴得比射程近多少（m）、瞄了多久（s）就换位置；对准到多少弧度才开火；看不见多久（s）或瞄了多久（s）就换位置。 */
  tooClose: 3,
  tooCloseAfter: 0.8,
  aimTolerance: 0.14,
  lostAfter: 1.1,
  aimMax: 3,
  /** 打完一轮：再打一轮的概率（否则换位置）。 */
  secondBurst: 0.4,
} as const;

/** 数值表的形状（可以改：weapon/actors.ts 传进来的是一份可改的副本，开发时 TUNE 能实时调）。 */
export type LurcherStats = {
  -readonly [K in keyof typeof LURCHER]: (typeof LURCHER)[K] extends readonly [number, number]
    ? readonly [number, number]
    : number;
};

/** 扑击机看东西 / 开枪的高度（m）：站着看玩家从机身上方 0.95 m，蹲着从 LOW_EYE。 */
const STAND_EYE = 0.95;
const LOW_EYE = 0.45;
/** 躲着的扑击机在感知放弃交战前多少秒探出来（s）。 */
const HIDE_PEEK_MARGIN = 0.6;

/** 决策要的外部世界（weapon/actors.ts 给）。 */
export interface LurcherWorld {
  rng: () => number;
  player: () => WeaponPlayer | null;
  findPath: (from: Vector3, to: Vector3) => Vector3[] | null;
  randomPoint: (center: Vector3, radius: number) => Vector3 | null;
  isWalkable: (x: number, z: number) => boolean;
  groundHeight: (x: number, z: number, hint: number) => number;
  lineOfSight: (from: Vector3, to: Vector3) => boolean;
  coverPoints: () => readonly Vector3[] | undefined;
  /** 场上的敌人（挑射击位时避开交战的同伴）。 */
  others: () => readonly {
    alive: boolean;
    type?: string;
    mode?: string;
    lurcherPhase?: string;
    firePos?: Vector3;
    pos: Vector3;
  }[];
  requestToken: () => boolean;
  releaseToken: () => void;
  /** 亮预警（melee：扑咬的预警）。 */
  telegraph: (time: number, melee: boolean) => void;
  /** 扑中了玩家。 */
  bit: () => void;
  /** 开一枪。 */
  fire: () => void;
  /** 扑咬预警多久（s）、预警时镜头亮起来多快（每秒）：这一局的预警表（core/run-variations.ts）。 */
  meleeTelegraph: () => number;
  flareRamp: () => number;
}

/** 这一帧的意图里交给调用方的部分（朝向和速度上限写在状态的 wantYaw、maxSpeed 上）。 */
export interface LurcherIntent {
  aimAt: Vector3 | null;
  lookAt: Vector3 | null;
  crouch: number;
  lunging: boolean;
}

type Phase = 'move' | 'aim' | 'cool' | 'tele' | 'burst' | 'wind' | 'lunge' | 'recover' | 'hide';

const between = (rng: () => number, range: readonly [number, number]) =>
  range[0] + rng() * (range[1] - range[0]);
const angleDelta = (to: number, from: number) => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};

export const createLurcherBrain = (
  l: LurcherState,
  world: LurcherWorld,
  stats: LurcherStats = LURCHER as unknown as LurcherStats,
) => {
  const intent: LurcherIntent = { aimAt: null, lookAt: null, crouch: 0, lunging: false },
    // 看视线的射线起点、背离玩家那一圈的候选点：每台一份，不每次新建
    eyeAt = new Vector3(),
    ringSpot = new Vector3();

  // —— 导航 ——

  /** 设目标；force 为假时，和现在的目标不到 0.5 m 就不重设（不重新规划路径）。 */
  const goTo = (to: Vector3, force: boolean) => {
    if (!force && l.hasGoal && l.goal.distanceToSquared(to) < 0.25) return;
    l.goal.copy(to);
    l.hasGoal = true;
    l.planT = 0;
    l.stuckT = 0;
  };

  const plan = () => {
    l.planT = stats.replan + world.rng() * 0.15;
    const path = world.findPath(l.pos, l.goal);
    l.path = path && path.length ? path : null;
    // 路径的第一个点就在脚下：从第二个点开始走
    l.pathIdx = l.path && l.path.length > 1 && l.path[0]!.distanceToSquared(l.pos) < 0.36 ? 1 : 0;
  };

  /** 沿路径朝目标走，速度上限 speed；到了（或没有目标）返回 true。转弯太急先原地转，离目标近了放慢。 */
  const walk = (dt: number, speed: number): boolean => {
    if (!l.hasGoal) {
      l.maxSpeed = 0;
      return true;
    }
    if ((l.planT -= dt) <= 0) plan();
    let waypoint = l.goal;
    if (l.path) {
      const last = l.path.length - 1;
      while (l.pathIdx < last) {
        const p = l.path[l.pathIdx]!;
        if (Math.hypot(p.x - l.pos.x, p.z - l.pos.z) >= 0.55) break;
        l.pathIdx += 1;
      }
      waypoint = l.path[Math.min(l.pathIdx, last)] ?? l.goal;
    }
    const left = Math.hypot(l.goal.x - l.pos.x, l.goal.z - l.pos.z);
    if (left < stats.arrive) {
      l.hasGoal = false;
      l.maxSpeed = 0;
      return true;
    }
    l.wantYaw = Math.atan2(waypoint.x - l.pos.x, waypoint.z - l.pos.z);
    const turn = Math.abs(angleDelta(l.wantYaw, l.yaw));
    l.maxSpeed = turn > 1.1 ? 0 : Math.min(speed * (1 - turn * 0.5), 0.4 + left * 2.6);
    return false;
  };

  // —— 挑位置（lurcher-tactics.ts 的打分） ——

  const viewFrom = (spot: Vector3, eye: Vector3, lowToo: boolean) => {
    eyeAt.set(spot.x, spot.y + STAND_EYE, spot.z);
    const standing = world.lineOfSight(eyeAt, eye);
    if (!standing || !lowToo) return { standing, low: false };
    eyeAt.set(spot.x, spot.y + LOW_EYE, spot.z);
    return { standing, low: world.lineOfSight(eyeAt, eye) };
  };

  /** 候选点：关卡标的掩体点（优惠 2 分），再加 around 周围 radius 米内 samples 个随机可走点（抬到地面高度）。 */
  const candidates = (
    around: Vector3,
    radius: number,
    samples: number,
    consider: (spot: Vector3, bias: number) => void,
  ) => {
    for (const cover of world.coverPoints() ?? []) consider(cover, -2);
    for (let i = 0; i < samples; i += 1) {
      const p = world.randomPoint(around, radius);
      if (!p) continue;
      p.y = world.groundHeight(p.x, p.z, around.y + 1);
      consider(p, 0);
    }
  };

  /** 交战时挑射击位走过去（scoreFireSpot：散开、包抄、真实视线、半身掩体）。 */
  const pickFireSpot = () => {
    const player = world.player();
    if (!player) return;
    const eye = player.eye ?? player.pos,
      allies: Vector3[] = [];
    for (const o of world.others()) {
      if (o === (l as unknown) || !o.alive || o.type !== 'lurcher' || o.mode !== 'engage') continue;
      allies.push(o.lurcherPhase === 'move' && o.firePos ? o.firePos : o.pos);
    }
    let best = Infinity;
    const consider = (spot: Vector3, bias: number) => {
      const range = Math.hypot(spot.x - player.pos.x, spot.z - player.pos.z);
      if (range < stats.rangeMin || range > stats.rangeMax) return;
      if (!world.isWalkable(spot.x, spot.z)) return;
      const score = scoreFireSpot(
        {
          spot,
          self: l.pos,
          player: player.pos,
          playerYaw: player.yaw ?? 0,
          allies,
          bias,
          noise: world.rng(),
          view: (s) => viewFrom(s, eye, true),
        },
        best,
      );
      if (score < best) {
        best = score;
        l.firePos.set(spot.x, spot.y, spot.z);
      }
    };
    candidates(player.pos, stats.rangeMax, 7, consider);
    // 背离玩家的那半边再撒一圈：往侧后方绕，而不是迎着玩家走
    const away = Math.atan2(l.pos.z - player.pos.z, l.pos.x - player.pos.x);
    for (let i = 0; i < 5; i += 1) {
      const a = away + (world.rng() - 0.5) * 2.6,
        r = stats.rangeMin + 1 + world.rng() * (stats.rangeMax - stats.rangeMin - 2),
        x = player.pos.x + Math.cos(a) * r,
        z = player.pos.z + Math.sin(a) * r;
      ringSpot.set(x, world.groundHeight(x, z, player.pos.y + 1), z);
      consider(ringSpot, 1);
    }
    if (best === Infinity) l.firePos.copy(l.pos);
    l.firePlayer.copy(player.pos);
    goTo(l.firePos, true);
    enter('move');
  };

  /** 挨了几枪：退到挡住视线的地方躲一会（scoreHideSpot）；附近没有能躲的就照常打，过一秒再找。 */
  const breakOff = () => {
    const player = world.player();
    if (!player) return;
    const eye = player.eye ?? player.pos;
    let best = Infinity;
    candidates(l.pos, BREAK.reach, 6, (spot) => {
      const score = scoreHideSpot(
        {
          spot,
          self: l.pos,
          player: player.pos,
          noise: world.rng(),
          view: (s) => viewFrom(s, eye, false),
        },
        best,
      );
      if (score < best) {
        best = score;
        l.firePos.set(spot.x, spot.y, spot.z);
      }
    });
    if (best === Infinity) {
      l.breakCd = 1;
      return;
    }
    world.releaseToken();
    goTo(l.firePos, true);
    enter('hide');
    l.hurt = 0;
    l.breakCd = BREAK.cooldown;
  };

  // —— 交战的阶段 ——

  /** 换阶段：每个阶段要的计时在这里设。 */
  const enter = (phase: Phase) => {
    l.lurcherPhase = phase;
    switch (phase) {
      case 'move':
        l.esT = 0;
        l.moveT = 0;
        l.bursts = 0;
        l.tokenWaitT = 0;
        break;
      case 'aim':
      case 'cool':
        l.esT = 0;
        l.hasGoal = false;
        break;
      case 'tele': {
        const time = stats.telegraph;
        l.esT = time;
        world.telegraph(time, false);
        break;
      }
      case 'burst':
        l.shots = stats.burst;
        l.esT = 0;
        break;
      case 'wind': {
        const time = world.meleeTelegraph();
        l.esT = time;
        world.releaseToken();
        world.telegraph(time, true);
        break;
      }
      case 'lunge':
        l.esT = stats.lungeTime;
        l.speed = stats.lungeSpeed;
        break;
      case 'recover':
        l.esT = stats.recover;
        l.lungeCd = stats.lungeCooldown;
        l.speed *= stats.lungeKeep;
        break;
      case 'hide':
        l.esT = between(world.rng, BREAK.hide);
        l.moveT = 0;
        break;
    }
  };

  interface Ctx {
    dt: number;
    player: WeaponPlayer;
    /** 到玩家的水平距离和方向（弧度，和 yaw 同一套）。 */
    dist: number;
    toward: number;
  }

  const PHASES: Record<Phase, (c: Ctx) => void> = {
    move: (c) => {
      l.moveT += c.dt;
      const arrived = walk(c.dt, stats.runSpeed),
        inRange =
          c.dist > stats.rangeMin - stats.rangeSlack[0] &&
          c.dist < stats.rangeMax + stats.rangeSlack[1];
      if (
        arrived ||
        (l.moveT > stats.moveMin && l.los && inRange && world.rng() < c.dt * stats.moveFireRate) ||
        l.moveT > stats.moveMax
      ) {
        enter('aim');
      } else if (c.player.pos.distanceToSquared(l.firePlayer) > stats.replanFar ** 2) {
        pickFireSpot();
      }
    },
    aim: (c) => aimOrCool(c),
    cool: (c) => aimOrCool(c),
    tele: (c) => {
      l.wantYaw = c.toward;
      l.flare = Math.min(1, l.flare + c.dt * world.flareRamp());
      intent.crouch = 0.05;
      if ((l.esT -= c.dt) <= 0) enter('burst');
    },
    burst: (c) => {
      l.wantYaw = c.toward;
      l.flare = 1;
      intent.crouch = 0.05;
      if ((l.esT -= c.dt) <= 0) {
        l.esT = stats.burstGap;
        l.shots -= 1;
        world.fire();
      }
      if (l.shots > 0) return;
      world.releaseToken();
      l.cool = between(world.rng, stats.cooldown);
      l.bursts += 1;
      // 打完一轮：有时原地再打一轮，否则换位置
      if (l.bursts >= 1 + (world.rng() < stats.secondBurst ? 1 : 0)) pickFireSpot();
      else enter('cool');
    },
    wind: (c) => {
      l.wantYaw = c.toward;
      intent.crouch = 0.16;
      l.sP.v += 3 * c.dt;
      if ((l.esT -= c.dt) <= 0) {
        enter('lunge');
        l.yaw = c.toward;
      }
    },
    lunge: (c) => {
      intent.lunging = true;
      l.wantYaw = c.toward;
      l.maxSpeed = stats.lungeSpeed;
      l.speed = stats.lungeSpeed;
      l.esT -= c.dt;
      if (c.dist < stats.lungeHit && c.player.alive) {
        c.player.damage(stats.lungeDamage, l.pos);
        world.bit();
        l.esT = 0;
        l.sP.v -= 4;
      }
      if (l.esT <= 0) enter('recover');
    },
    recover: (c) => {
      l.wantYaw = c.toward;
      if ((l.esT -= c.dt) <= 0) pickFireSpot();
    },
    hide: (c) => {
      // 先跑到躲的地方，到了蹲着等；等够了（或路上跑太久、或感知快要放弃交战了）就重新挑射击位探出来
      l.moveT += c.dt;
      if (walk(c.dt, stats.runSpeed)) {
        intent.crouch = 0.16;
        l.esT -= c.dt;
      }
      if (l.esT <= 0 || l.moveT > 6 || l.noSeeT > ENGAGE.loseSight - HIDE_PEEK_MARGIN) {
        pickFireSpot();
      }
    },
  };

  /** 瞄准 / 冷却：看得见就对准，冷却好了拿名额亮预警；看不见、太近、等名额太久都换位置。 */
  const aimOrCool = (c: Ctx) => {
    l.wantYaw = c.toward;
    l.esT += c.dt;
    if (!l.los) {
      if (l.noSeeT > stats.lostAfter || l.esT > stats.aimMax) pickFireSpot();
      return;
    }
    if (c.dist < stats.rangeMin - stats.tooClose && l.esT > stats.tooCloseAfter) {
      pickFireSpot();
      return;
    }
    const ready =
      l.cool <= 0 &&
      c.player.alive &&
      Math.abs(angleDelta(c.toward - l.yaw, l.tyaw)) < stats.aimTolerance;
    if (!ready) {
      l.tokenWaitT = 0;
      return;
    }
    if (world.requestToken()) {
      l.tokenWaitT = 0;
      enter('tele');
    } else if ((l.tokenWaitT += c.dt) > TOKEN_WAIT.wait) {
      // 名额被别人占着：等太久就换个位置，不站在原地挨打
      pickFireSpot();
    }
  };

  /** 能不能起扑：在走位、躲、瞄准、冷却，贴得够近，扑咬冷却好了。 */
  const canLunge = (c: Ctx) =>
    (l.lurcherPhase === 'move' ||
      l.lurcherPhase === 'hide' ||
      l.lurcherPhase === 'aim' ||
      l.lurcherPhase === 'cool') &&
    c.dist < stats.lungeRange &&
    l.lungeCd <= 0 &&
    c.player.alive;

  // —— 不交战时 ——

  const patrol = (dt: number) => {
    if (l.hasGoal) {
      if (walk(dt, stats.patrolSpeed)) l.waitT = between(world.rng, stats.patrolWait);
    } else l.waitT -= dt;
    if (l.waitT > 0) return;
    if (l.patrolLine) {
      l.patrolI = (l.patrolI + 1) % l.patrolLine.length;
      goTo(l.patrolLine[l.patrolI]!, true);
      return;
    }
    const p = world.randomPoint(l.home, l.patrolR);
    if (p) goTo(p, true);
    else l.waitT = 1;
  };

  /** 查看 / 搜：走到最后知道的位置（远了跑、近了潜行），没看见人就在附近再搜几个点（SEARCH），再原地张望。 */
  const search = (dt: number) => {
    intent.lookAt = l.lastKnown;
    if (l.lastKnown.distanceTo(l.searchAt) > SEARCH.moved) {
      l.searchAt.copy(l.lastKnown);
      l.searchLeft = SEARCH.points;
      l.hasGoal = false;
    }
    const toLastKnown = Math.hypot(l.lastKnown.x - l.pos.x, l.lastKnown.z - l.pos.z),
      sweeping = l.searchLeft < SEARCH.points;
    if (sweeping && l.hasGoal) {
      walk(dt, stats.stalkSpeed);
      intent.lookAt = null;
      return;
    }
    if (sweeping || toLastKnown <= stats.lastKnownReach) {
      const next = l.searchLeft > 0 ? world.randomPoint(l.searchAt, SEARCH.radius) : null;
      if (next) {
        l.searchLeft -= 1;
        goTo(next, true);
        return;
      }
      l.searchLeft = 0;
      l.hasGoal = false;
      l.scan += dt;
      l.wantYaw = l.yaw + Math.sin(l.scan * 0.8) * 0.9;
      intent.lookAt = null;
      return;
    }
    goTo(l.lastKnown, false);
    walk(dt, toLastKnown < stats.stalkWithin ? stats.stalkSpeed : stats.runSpeed);
  };

  return {
    /** 心思变了（感知刚换过）：清掉导航，交战就挑射击位，不交战了就收起没打完的这一轮。 */
    modeChanged() {
      l.hasGoal = false;
      l.path = null;
      l.waitT = 0;
      l.searchLeft = SEARCH.points;
      l.searchAt.copy(l.lastKnown);
      if (l.mode === 'engage') pickFireSpot();
      else if (l.lurcherPhase === 'tele' || l.lurcherPhase === 'burst') {
        world.releaseToken();
        l.lurcherPhase = 'move';
      }
    },
    /** 卡住了：交战中走位或躲的重新挑射击位，巡逻的换个点。 */
    stuck() {
      l.planT = 0;
      if (l.mode === 'engage' && (l.lurcherPhase === 'move' || l.lurcherPhase === 'hide'))
        pickFireSpot();
      else if (l.mode === 'patrol') l.hasGoal = false;
    },
    /** 想一帧：写 wantYaw、maxSpeed，返回瞄准、看、蹲、扑。 */
    update(dt: number): LurcherIntent {
      intent.aimAt = null;
      intent.lookAt = null;
      intent.crouch = 0;
      intent.lunging = false;
      l.wantYaw = l.yaw;
      l.maxSpeed = 0;
      l.cool -= dt;
      l.lungeCd -= dt;
      const player = world.player();
      if (l.mode === 'patrol') patrol(dt);
      else if (l.mode === 'investigate' || l.mode === 'search') search(dt);
      else if (player) {
        intent.aimAt = player.pos;
        intent.lookAt = player.pos;
        const c: Ctx = {
          dt,
          player,
          dist: Math.hypot(player.pos.x - l.pos.x, player.pos.z - l.pos.z),
          toward: Math.atan2(player.pos.x - l.pos.x, player.pos.z - l.pos.z),
        };
        if (player.alive && shouldBreakOff(l.hurt, stats.hp, l.lurcherPhase, l.breakCd)) breakOff();
        if (canLunge(c)) enter('wind');
        PHASES[l.lurcherPhase as Phase]?.(c);
      }
      return intent;
    },
  };
};
