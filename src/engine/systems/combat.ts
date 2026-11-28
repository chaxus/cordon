import { Vector3 } from '../three/binds';
import type { GameContext } from '../context';
import { GameEvents } from '../core/events';
import { handfeel } from './handfeel';
import { pickMeleeTarget, type MeleeCandidate } from './melee';
import { ARMOR_SPOTTER, ARMOR_LURCHER } from './elites';

/** 消音器的伤害倍数。 */
const SUPPRESSOR_DAMAGE = 0.9;

interface CombatEnemy {
  alive: boolean;
  type?: string;
  pos: Vector3;
  damage(amount: number, point: Vector3, dir: Vector3, part: string): boolean;
}
interface RayHit {
  dist: number;
  point: Vector3;
  normal: Vector3;
  surface?: string;
}
interface EnemyHit {
  part: string;
  enemy: CombatEnemy;
  point: Vector3;
  normal?: Vector3;
  dist: number;
}
/** 关卡里能打的目标（终局桅杆的核心）：hit 扣血，返回打没打掉。 */
interface TargetHit {
  dist: number;
  point: Vector3;
  normal: Vector3;
  hit(amount: number): boolean;
}
interface CombatHost {
  events: {
    on(event: string, handler: (payload?: unknown) => void): void;
    emit(event: string, payload?: unknown): void;
  };
  physics: {
    raycast(origin: Vector3, dir: Vector3, range: number): RayHit | null;
    lineOfSight(from: Vector3, to: Vector3): boolean;
  };
  enemies: {
    raycast(origin: Vector3, dir: Vector3, range: number): EnemyHit | null;
    list: CombatEnemy[];
  };
  player: { alive: boolean; pos: Vector3; damage(amount: number, point: Vector3): void } | null;
  targets?: { raycast(origin: Vector3, dir: Vector3, maxDist: number): TargetHit | null } | null;
}

const createCombat = function createCombat(raw: GameContext) {
  const ctx = raw as unknown as CombatHost;
  const stats = { shots: 0, hits: 0, kills: 0 };
  return (
    ctx.events.on(GameEvents.EnemyKilled, (): void => {
      stats.kills += 1;
    }),
    {
      stats: stats,
      reset(): void {
        stats.shots = stats.hits = stats.kills = 0;
      },
      playerShot(
        origin: Vector3,
        dir: Vector3,
        {
          damage = handfeel.weapon.damage,
          range = handfeel.weapon.range,
        }: { damage?: number; range?: number } = {},
      ) {
        stats.shots += 1;
        const worldHit = ctx.physics.raycast(origin, dir, range),
          worldDist = worldHit ? worldHit.dist : range,
          targetHit = ctx.targets?.raycast(origin, dir, worldDist) ?? null,
          enemyHit = ctx.enemies.raycast(origin, dir, targetHit ? targetHit.dist : worldDist);
        if (targetHit && !enemyHit) {
          stats.hits += 1;
          const mods = (raw as { loadout?: { suppressor?: boolean } }).loadout,
            destroyed = targetHit.hit(damage * (mods?.suppressor ? SUPPRESSOR_DAMAGE : 1)),
            impact = {
              point: targetHit.point,
              normal: targetHit.normal,
              dist: targetHit.dist,
              surface: 'metal',
              enemy: null,
              dir: dir,
              from: 'player',
            };
          ctx.events.emit(GameEvents.Impact, impact);
          ctx.events.emit(GameEvents.PlayerHitTarget, { destroyed });
          return impact;
        }
        if (enemyHit) {
          stats.hits += 1;
          const mods = (raw as { loadout?: { suppressor?: boolean; ap?: boolean } }).loadout,
            target = enemyHit.enemy as CombatEnemy & { elite?: string | null; type?: string },
            // 穿甲弹：把装甲词缀减掉的伤害补回来（犬机打弱点本来就不减）
            apBoost =
              mods?.ap && target.elite === 'armored'
                ? target.type === 'spotter'
                  ? 1 / ARMOR_SPOTTER
                  : enemyHit.part === 'weak'
                    ? 1
                    : 1 / ARMOR_LURCHER
                : 1,
            damageMultiplier =
              (enemyHit.part === 'weak' ? handfeel.combat.weakMultiplier : 1) *
              (mods?.suppressor ? SUPPRESSOR_DAMAGE : 1) *
              apBoost,
            killed =
              enemyHit.enemy.damage(
                damage * damageMultiplier,
                enemyHit.point,
                dir,
                enemyHit.part,
              ) === true,
            impact = {
              point: enemyHit.point,
              normal: enemyHit.normal ?? dir.clone().negate(),
              dist: enemyHit.dist,
              surface: 'enemy',
              enemy: enemyHit.enemy,
              part: enemyHit.part,
              dir: dir,
              from: 'player',
              killed: killed,
            };
          return (
            ctx.events.emit(GameEvents.Impact, impact),
            ctx.events.emit(GameEvents.PlayerHitEnemy, {
              enemy: enemyHit.enemy,
              part: enemyHit.part,
              killed: killed,
              weak: enemyHit.part === 'weak',
            }),
            impact
          );
        }
        if (worldHit) {
          const impact = {
            point: worldHit.point,
            normal: worldHit.normal,
            dist: worldHit.dist,
            surface: worldHit.surface,
            enemy: null,
            dir: dir,
            from: 'player',
          };
          return (ctx.events.emit(GameEvents.Impact, impact), impact);
        }
        return null;
      },
      /** 近战一击：打中前方扇形里最近的敌人，返回它的命中点；没打中返回 null。 */
      playerMelee(eye: Vector3, forward: Vector3): Vector3 | null {
        const tune = handfeel.combat,
          list = ctx.enemies.list;
        meleeCandidates.length = 0;
        for (const enemy of list) {
          // 猎犬的 pos 在脚下，打它的身体中间（同 enemies.raycast 的抬高）
          const lift = enemy.type === 'lurcher' ? 0.6 : 0;
          meleeCandidates.push({
            alive: enemy.alive,
            x: enemy.pos.x,
            y: enemy.pos.y + lift,
            z: enemy.pos.z,
          });
        }
        const index = pickMeleeTarget(meleeCandidates, eye, forward.x, forward.z, {
          range: tune.meleeRange,
          coneCos: Math.cos(tune.meleeHalfAngle),
          below: tune.meleeBelow,
          above: tune.meleeAbove,
        });
        const enemy = list[index],
          candidate = meleeCandidates[index];
        if (!enemy || !candidate) {
          return null;
        }
        const point = meleePoint.set(candidate.x, candidate.y, candidate.z);
        // 隔着齐腰的掩体时，眼睛看不到猎犬身体中间，但看得到它的头（猎犬也是从头看玩家的）
        if (
          !ctx.physics.lineOfSight(eye, point) &&
          !ctx.physics.lineOfSight(eye, meleeHead.copy(point).setY(point.y + 0.4))
        ) {
          return null;
        }
        const dir = combatZoomFactor.copy(point).sub(eye).setY(0).normalize();
        const killed = enemy.damage(tune.meleeDamage, point, dir, 'body') === true;
        ctx.events.emit(GameEvents.Impact, {
          point: point,
          normal: dir.clone().negate(),
          dist: eye.distanceTo(point),
          surface: 'enemy',
          enemy: enemy,
          part: 'body',
          dir: dir,
          from: 'player',
          killed: killed,
        });
        ctx.events.emit(GameEvents.PlayerHitEnemy, {
          enemy: enemy,
          part: 'body',
          killed: killed,
          weak: false,
          // 近战打中的；挑战和无线电靠它认"近战击杀"，不用按键时间去猜
          melee: true,
        });
        return point;
      },
      enemyShot(
        origin: Vector3,
        dir: Vector3,
        {
          damage = 6,
          range = 200,
          worldHit: preHit,
        }: { damage?: number; range?: number; worldHit?: RayHit | null } = {},
      ): boolean {
        const worldHit = preHit !== undefined ? preHit : ctx.physics.raycast(origin, dir, range),
          maxDistance = worldHit ? worldHit.dist : range,
          player = ctx.player;
        if (player && player.alive) {
          const chestPoint = combatSpawnImpact.copy(player.pos);
          chestPoint.y += 1;
          const alongRay = chestPoint.sub(origin).dot(dir);
          if (alongRay > 0 && alongRay < maxDistance) {
            combatZoomFactor.copy(origin).addScaledVector(dir, alongRay);
            const verticalOffset = Math.abs(combatZoomFactor.y - (player.pos.y + 0.95));
            if (
              Math.hypot(combatZoomFactor.x - player.pos.x, combatZoomFactor.z - player.pos.z) <
                0.38 &&
              verticalOffset < 0.95
            ) {
              return (player.damage(damage, origin), true);
            }
          }
        }
        return (
          worldHit &&
            ctx.events.emit(GameEvents.Impact, {
              point: worldHit.point,
              normal: worldHit.normal,
              dist: worldHit.dist,
              surface: worldHit.surface,
              enemy: null,
              dir: dir,
              from: 'enemy',
            }),
          false
        );
      },
      explode(
        point: Vector3,
        radius: number = 5,
        damage: number = 80,
        _from: string = 'player',
      ): void {
        for (const enemy of ctx.enemies.list) {
          if (!enemy.alive) {
            continue;
          }
          const distance = enemy.pos.distanceTo(point);
          if (
            distance < radius &&
            ctx.physics.lineOfSight(
              point,
              combatSpawnImpact.copy(enemy.pos).setY(enemy.pos.y + 0.5),
            )
          ) {
            enemy.damage(
              damage * (1 - distance / radius),
              enemy.pos,
              combatZoomFactor.copy(enemy.pos).sub(point).normalize(),
              'body',
            );
          }
        }
        const player = ctx.player;
        if (player && player.alive) {
          const playerDistance = combatSpawnImpact
            .copy(player.pos)
            .setY(player.pos.y + 1)
            .distanceTo(point);
          if (
            playerDistance < radius &&
            ctx.physics.lineOfSight(
              point,
              combatSpawnImpact.copy(player.pos).setY(player.pos.y + 1),
            )
          ) {
            player.damage(damage * 0.5 * (1 - playerDistance / radius), point);
          }
        }
      },
    }
  );
};
const combatSpawnImpact = new Vector3(),
  combatZoomFactor = new Vector3();
const meleeCandidates: MeleeCandidate[] = [],
  meleePoint = new Vector3(),
  meleeHead = new Vector3();
export { createCombat };
