/**
 * 敌人的感知和心思：看不看得见玩家、什么时候进入交战、什么时候转去搜、听到动静去查看、互相通报。
 * （见 tuning.ts 开头）。
 *
 * 心思（mode）只有四种：巡逻 patrol → 查看 investigate（听到动静、被同伴叫来、挨了打）→ 交战 engage（认出玩家）
 * → 搜 search（看丢了）→ 时间到回去巡逻。数都在 tuning.ts。
 */
import type { Vector3 } from '../../three/binds';
import { between } from '../particles/sample';
import { ALERTED_REACTION, ENGAGE, HEARING, SEE_DECAY, SIGHT } from './tuning';

/** 感知要读写的敌人字段（两种敌人的状态都有这些）。 */
export interface Senser {
  alive: boolean;
  passive?: boolean;
  type: string;
  mode: string;
  modeT: number;
  pos: Vector3;
  /** 看东西的那个点（镜头、头）和脸朝的方向（水平）。 */
  sensor: Vector3;
  fwd: Vector3;
  los: boolean;
  seeT: number;
  noSeeT: number;
  senseT: number;
  exposure: number;
  lastKnown: Vector3;
  home: Vector3;
}

interface Player {
  alive?: boolean;
  pos: Vector3;
  eye?: Vector3;
}

export interface PerceptionDeps {
  rand: () => number;
  player: () => Player | null;
  lineOfSight: (from: Vector3, to: Vector3) => boolean;
  /** 场上的敌人（通报、查看时挨个看）。 */
  list: () => readonly Senser[];
  /** 交战的敌人看丢了玩家：还回开火的名额。 */
  stopFiring: (e: Senser) => void;
  /** 有敌人认出了玩家（noise：只是听到动静起了疑心）。 */
  alerted: (e: Senser, noise: boolean) => void;
}

const COS_HALF_CONE = Math.cos(((SIGHT.coneDeg / 2) * Math.PI) / 180);

export const createPerception = (deps: PerceptionDeps) => {
  const span = (r: readonly [number, number]) => between(deps.rand, r[0], r[1]);
  // 每个敌人最近一次被报点的游戏时间（report）
  const reported = new WeakMap<Senser, number>();

  /** 叫 radius 米内还没交战的同伴去 target 查看。 */
  const rally = (from: Vector3, radius: number, target: Vector3, caller: Senser | null) => {
    for (const o of deps.list()) {
      if (o === caller || !o.alive || o.passive || o.mode === 'engage') continue;
      if (o.pos.distanceToSquared(from) > radius * radius) continue;
      o.lastKnown.copy(target);
      o.mode = 'investigate';
      o.modeT = span(HEARING.investigate);
    }
  };

  /** 这一刻能不能看见玩家：在看得见的距离里、在视野里（交战中或贴身时不看朝向），中间没东西挡。 */
  const look = (e: Senser, p: Player) => {
    if (p.alive === false) return false;
    const eye = p.eye ?? p.pos,
      dx = eye.x - e.sensor.x,
      dy = eye.y - e.sensor.y,
      dz = eye.z - e.sensor.z,
      dist = Math.hypot(dx, dy, dz);
    if (dist >= SIGHT.range) return false;
    const flat = Math.hypot(dx, dz) || 1e-4,
      facing = (dx * e.fwd.x + dz * e.fwd.z) / flat;
    if (e.mode !== 'engage' && facing <= COS_HALF_CONE && dist >= SIGHT.near) return false;
    return deps.lineOfSight(e.sensor, eye);
  };

  return {
    /** 每帧想一下：看、记、换心思。reaction 是这种敌人巡逻时认出玩家要连续看见多久（s）。 */
    think(e: Senser, dt: number, reaction: number) {
      const p = deps.player();
      if (e.passive || !p) {
        e.los = false;
        return;
      }
      if ((e.senseT -= dt) <= 0) {
        e.senseT = span(SIGHT.interval);
        e.los = look(e, p);
      }
      if (e.los) {
        e.seeT += dt;
        e.noSeeT = 0;
        e.lastKnown.copy(p.pos);
        e.exposure = Math.min(1, e.exposure + dt * ENGAGE.exposureUp);
      } else {
        e.noSeeT += dt;
        e.seeT = Math.max(0, e.seeT - dt * SEE_DECAY);
        e.exposure = Math.max(0, e.exposure - dt * ENGAGE.exposureDown);
      }
      if (e.mode === 'engage') {
        if (e.noSeeT > ENGAGE.loseSight || p.alive === false) {
          e.mode = 'search';
          e.modeT = span(ENGAGE.searchTime);
          deps.stopFiring(e);
        }
        return;
      }
      const needed = e.mode === 'patrol' ? reaction : reaction * ALERTED_REACTION;
      if (e.los && e.seeT > needed) {
        e.mode = 'engage';
        e.noSeeT = 0;
        deps.alerted(e, false);
        rally(e.pos, HEARING.rally, p.pos, e);
        return;
      }
      if (e.mode !== 'patrol' && (e.modeT -= dt) <= 0) {
        // 查看、搜完了：就在这里接着巡逻
        e.mode = 'patrol';
        e.home.x = e.pos.x;
        e.home.z = e.pos.z;
      }
    },
    /**
     * 报点（9c，探照机给扑击机）：radius 米内 type 种、在巡逻或搜的敌人去 target 查看；巡逻的算起了疑心（发警觉）。
     * 已经在查看的不重报，免得报点一直续它们的时间、永远不回去巡逻；同一个敌人 again 秒内只报一次，免得查完回去巡逻
     * 又马上被叫走、一遍遍发警觉。now 是游戏时间（s）。
     */
    report(
      caller: Senser,
      radius: number,
      target: Vector3,
      type: string,
      now: number,
      again: number,
    ) {
      for (const o of deps.list()) {
        if (o === caller || !o.alive || o.passive || o.type !== type) continue;
        if (o.mode !== 'patrol' && o.mode !== 'search') continue;
        if (o.pos.distanceToSquared(caller.pos) > radius * radius) continue;
        if (now - (reported.get(o) ?? -Infinity) < again) continue;
        reported.set(o, now);
        o.lastKnown.copy(target);
        if (o.mode === 'patrol') deps.alerted(o, true);
        o.mode = 'investigate';
        o.modeT = span(HEARING.investigate);
      }
    },
    /** 挨了打：没交战的马上去查看玩家在的地方，再叫附近的同伴。 */
    provoke(e: Senser) {
      const p = deps.player();
      if (!p || e.passive || !e.alive) return;
      if (e.mode !== 'engage') {
        e.lastKnown.copy(p.pos);
        e.mode = 'investigate';
        e.modeT = HEARING.provokeInvestigate;
        e.seeT = 1;
        e.senseT = 0;
      }
      rally(e.pos, HEARING.provoke, p.pos, e);
    },
    /** 动静（枪声、爆炸）：radius 米内没交战的去 at 查看；本来在巡逻的算起了疑心。 */
    alert(at: Vector3, radius: number) {
      for (const e of deps.list()) {
        if (!e.alive || e.passive || e.mode === 'engage') continue;
        if (e.pos.distanceToSquared(at) > radius * radius) continue;
        e.lastKnown.copy(at);
        // 动静多半是在人站着的高度上（枪口、手雷），查看的是他脚下
        e.lastKnown.y = Math.max(0, at.y - 1.6);
        if (e.mode === 'patrol') deps.alerted(e, true);
        e.mode = 'investigate';
        e.modeT = span(HEARING.investigate);
      }
    },
  };
};
