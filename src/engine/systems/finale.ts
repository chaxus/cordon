/**
 * 九号码头的终局（LevelDef.mast）：交互点都完成后，信号桅杆的护板打开。
 * - 打：三颗核心各有血量，子弹先于敌人和场景判定（combat.ts 的 targets）；
 * - 探照灯：没发现人时绕塔慢转，扫到玩家（在光束的水平夹角里、距离够、看得见）就锁住跟着照，
 *   锁住期间隔几秒从桅杆附近叫来一架探照机；看不见人一阵子就松开，接着转；
 * - 核心全打掉：桅杆倒下，开始限时撤离；时间到还没上艇就失败（上艇的那几秒倒计时暂停）。
 * 这里只管状态和判定，刷怪、文字、结算由 game.ts 通过 hooks 处理。
 */
import { Vector3 } from '../three/binds';

/** 探照灯的参数：转速、俯角、发现的距离和夹角、锁住后叫探照机的间隔。 */
export const MAST_TUNE = {
  /** 核心的命中半径（m）：比柱子本身粗一点，打舱口附近也算。 */
  coreHitR: 0.36,
  sweepSpeed: 0.42,
  /** 没锁住时光束落在离塔多远的地上（m）。 */
  sweepReach: 22,
  seeRange: 55,
  /** 光束的水平半角（弧度）：玩家方位和光束方向差在这以内才算被照到。 */
  seeHalfAngle: 0.15,
  /** 锁住后第一次叫探照机前的秒数、之后的间隔、整场最多叫几次。 */
  firstCall: 1.4,
  callEvery: 7,
  maxCalls: 6,
  /** 看不见人多少秒后松开。 */
  loseAfter: 2.2,
} as const;

export type MastPhase = 'idle' | 'fight' | 'escape' | 'done';

export interface MastLevel {
  prop: { userData: Record<string, unknown> };
  pos: Vector3;
  cores: readonly Vector3[];
  head: Vector3;
  coreHp: number;
  escapeSeconds: number;
}

export interface MastHooks {
  /** 看不看得见（场景遮挡）。 */
  lineOfSight(from: Vector3, to: Vector3): boolean;
  /** 探照灯锁住了玩家（每次锁住调一次）。 */
  onSpotted(): void;
  /** 叫一架探照机到 pos。 */
  callSpotter(pos: Vector3): void;
  /** 打掉一颗核心：left 是还剩几颗，pos 是它的位置。 */
  onCore(left: number, pos: Vector3): void;
  /** 核心全打掉，桅杆倒下，开始撤离。 */
  onDown(): void;
  /** 撤离时间到了。 */
  onTimeout(): void;
}

const setState = (mast: MastLevel, state: string): void => {
  (mast.prop.userData['setState'] as ((s: string) => void) | undefined)?.(state);
};
const setCore = (mast: MastLevel, index: number, alive: boolean): void => {
  (mast.prop.userData['setCore'] as ((i: number, a: boolean) => void) | undefined)?.(index, alive);
};
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** 世界方向的 yaw：沿 +z 为 0，往 +x 为正（同 Object3D.rotation.y 转 +z）。 */
const yawTo = (from: Vector3, to: Vector3): number => Math.atan2(to.x - from.x, to.z - from.z);

export const createMastFight = function createMastFight(mast: MastLevel, hooks: MastHooks) {
  const hp = mast.cores.map(() => mast.coreHp),
    eye = new Vector3(),
    losFrom = new Vector3(),
    toCore = new Vector3(),
    point = new Vector3(),
    normal = new Vector3();
  const state = {
    phase: 'idle' as MastPhase,
    yaw: 0,
    pitch: Math.atan2(mast.head.y, MAST_TUNE.sweepReach),
    locked: false,
    unseenT: 0,
    callT: 0,
    calls: 0,
    escapeLeft: mast.escapeSeconds,
  };
  const coresLeft = (): number => hp.filter((value) => value > 0).length;
  const aim = (): void => {
    mast.prop.userData['aim'] = [state.yaw, state.pitch];
  };

  const fight = {
    state,
    coresLeft,
    reset(): void {
      hp.fill(mast.coreHp);
      Object.assign(state, {
        phase: 'idle',
        yaw: 0,
        pitch: Math.atan2(mast.head.y, MAST_TUNE.sweepReach),
        locked: false,
        unseenT: 0,
        callT: 0,
        calls: 0,
        escapeLeft: mast.escapeSeconds,
      });
      setState(mast, 'armed');
      aim();
    },
    start(): void {
      state.phase = 'fight';
      setState(mast, 'exposed');
    },
    /** 子弹判定：最近一颗还在的核心（只在交战阶段），没打中返回 null。 */
    raycast(origin: Vector3, dir: Vector3, maxDist: number) {
      if (state.phase !== 'fight') {
        return null;
      }
      let best = -1,
        bestDist = maxDist;
      mast.cores.forEach((core, index) => {
        if (hp[index]! <= 0) {
          return;
        }
        toCore.copy(core).sub(origin);
        const along = toCore.dot(dir),
          missSq = toCore.lengthSq() - along * along,
          r = MAST_TUNE.coreHitR;
        if (along <= 0 || missSq > r * r) {
          return;
        }
        const dist = along - Math.sqrt(r * r - missSq);
        if (dist >= 0 && dist < bestDist) {
          best = index;
          bestDist = dist;
        }
      });
      if (best < 0) {
        return null;
      }
      const core = mast.cores[best]!;
      point.copy(origin).addScaledVector(dir, bestDist);
      normal.copy(point).sub(core).normalize();
      return {
        dist: bestDist,
        point: point.clone(),
        normal: normal.clone(),
        hit: (amount: number): boolean => fight.damage(best, amount),
      };
    },
    /** 给第 index 颗核心扣血，返回这一下打没打掉。 */
    damage(index: number, amount: number): boolean {
      if (state.phase !== 'fight' || !(hp[index]! > 0)) {
        return false;
      }
      hp[index] = Math.max(0, hp[index]! - amount);
      if (hp[index]! > 0) {
        return false;
      }
      setCore(mast, index, false);
      const left = coresLeft();
      hooks.onCore(left, mast.cores[index]!);
      if (left === 0) {
        state.phase = 'escape';
        state.locked = false;
        setState(mast, 'down');
        hooks.onDown();
      }
      return true;
    },
    /** boarding：玩家正在上艇（那几秒不扣撤离时间）。 */
    update(dt: number, player: { pos: Vector3; alive: boolean }, boarding: boolean): void {
      if (state.phase === 'escape') {
        if (!boarding && player.alive) {
          state.escapeLeft = Math.max(0, state.escapeLeft - dt);
          if (state.escapeLeft <= 0) {
            state.phase = 'done';
            hooks.onTimeout();
          }
        }
        return;
      }
      if (state.phase !== 'fight') {
        return;
      }
      eye.copy(player.pos).setY(player.pos.y + 1.5);
      const dx = eye.x - mast.head.x,
        dz = eye.z - mast.head.z,
        flat = Math.hypot(dx, dz),
        bearing = yawTo(mast.head, eye),
        inRange = player.alive && flat < MAST_TUNE.seeRange && flat > 2,
        // 从灯头往人的方向挪出塔身的碰撞体再看，免得视线先撞上桅杆自己
        seen =
          inRange &&
          hooks.lineOfSight(
            losFrom.set(
              mast.head.x + (dx / flat) * 0.8,
              mast.head.y,
              mast.head.z + (dz / flat) * 0.8,
            ),
            eye,
          );
      if (state.locked) {
        state.unseenT = seen ? 0 : state.unseenT + dt;
        if (state.unseenT > MAST_TUNE.loseAfter) {
          state.locked = false;
        } else {
          // 锁住时跟着人转（有一点滞后，像电机），光束压到人身上
          const follow = 1 - Math.exp(-4 * dt);
          state.yaw += wrapAngle(bearing - state.yaw) * follow;
          state.pitch += (Math.atan2(mast.head.y - eye.y, flat) - state.pitch) * follow;
          state.callT -= dt;
          if (seen && state.callT <= 0 && state.calls < MAST_TUNE.maxCalls) {
            state.calls += 1;
            state.callT = MAST_TUNE.callEvery;
            const side = state.calls % 2 ? 1 : -1;
            hooks.callSpotter(
              new Vector3(
                mast.pos.x + Math.cos(bearing) * 5 * side,
                mast.head.y - 3,
                mast.pos.z - Math.sin(bearing) * 5 * side,
              ),
            );
          }
        }
      } else {
        state.yaw = wrapAngle(state.yaw + MAST_TUNE.sweepSpeed * dt);
        state.pitch +=
          (Math.atan2(mast.head.y, MAST_TUNE.sweepReach) - state.pitch) * (1 - Math.exp(-2 * dt));
        if (seen && Math.abs(wrapAngle(bearing - state.yaw)) < MAST_TUNE.seeHalfAngle) {
          state.locked = true;
          state.unseenT = 0;
          state.callT = MAST_TUNE.firstCall;
          hooks.onSpotted();
        }
      }
      aim();
    },
  };
  fight.reset();
  return fight;
};

export type MastFight = ReturnType<typeof createMastFight>;
