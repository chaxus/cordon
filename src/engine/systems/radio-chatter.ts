/**
 * 无线电闲聊：在任务台词之外，按战况补几句短的（挨打、犬机扑过来、连杀、快没子弹、捡到补给……）。
 * 只在无线电空着时说（hud.radio 的 ifIdle），不打断任务台词；冷却规则在 radio-gate.ts。
 */
import type { GameContext } from '../context';
import { GameEvents } from '../core/events';
import { translate, type MessageKey } from '../../i18n';
import { createChatterGate, type ChatterKey } from './radio-gate';

/** 多久没有切断进度就提醒看罗盘，秒。 */
const IDLE_SEC = 75;
/** 几秒内击杀几个算连杀。 */
const STREAK_WINDOW_SEC = 6,
  STREAK_COUNT = 3;

const LINES: Record<ChatterKey, readonly MessageKey[]> = {
  hit: ['ui.chat.hit0', 'ui.chat.hit1'],
  lurcher: ['ui.chat.lurcher'],
  spotters: ['ui.chat.spotters'],
  streak: ['ui.chat.streak'],
  melee: ['ui.chat.melee'],
  ammoLow: ['ui.chat.ammoLow'],
  med: ['ui.chat.med'],
  ammo: ['ui.chat.ammo'],
  idle: ['ui.chat.idle'],
  recovered: ['ui.chat.recovered'],
  dead: ['ui.chat.dead'],
};

type ChatterHost = {
  events: { on(event: string, fn: (payload?: unknown) => void): void };
  time?: { t: number };
  hud?: { radio?: (text: string, secs?: number, opts?: { ifIdle?: boolean }) => boolean };
  player?: { health: number; maxHealth: number; alive: boolean };
  weapon?: { ammo?: number; reserve?: number };
};

export const createRadioChatter = function createRadioChatter(raw: GameContext) {
  const ctx = raw as unknown as ChatterHost,
    gate = createChatterGate();
  // 自己的计时：只在 update 里（开场和游戏进行中）走，暂停、标题画面不算
  let playT = 0;
  const now = (): number => playT;
  let runStart = 0,
    lastProgress = 0,
    relaysLeft = true,
    lowSeen = false,
    kills: number[] = [],
    spotterSpawns: number[] = [],
    variant = 0;

  const say = (key: ChatterKey, secs = 3): void => {
    const t = now();
    if (!gate.canSay(key, t)) return;
    const keys = LINES[key];
    const text = translate(keys[variant++ % keys.length] ?? keys[0] ?? 'ui.chat.idle');
    // 死亡那句不等无线电空出来
    if (ctx.hud?.radio?.(text, secs, { ifIdle: key !== 'dead' })) gate.mark(key, t);
  };

  const resetRun = (): void => {
    gate.reset();
    runStart = lastProgress = now();
    relaysLeft = true;
    lowSeen = false;
    kills = [];
    spotterSpawns = [];
  };

  ctx.events.on(GameEvents.GameState, (payload): void => {
    const p = payload as { state?: string; prev?: string } | undefined;
    if (p?.state === 'intro' || (p?.state === 'playing' && p.prev !== 'paused')) resetRun();
  });
  ctx.events.on(GameEvents.PlayerHit, (): void => {
    const player = ctx.player;
    // 血少时由任务台词 ui.radioLow 提醒，这里只管还撑得住的时候
    if (player && player.health > player.maxHealth * 0.4) say('hit');
  });
  ctx.events.on(GameEvents.EnemyTelegraph, (payload): void => {
    if ((payload as { melee?: boolean } | undefined)?.melee) say('lurcher', 3.2);
  });
  ctx.events.on(GameEvents.EnemySpawn, (payload): void => {
    const enemy = (payload as { enemy?: { type?: string } } | undefined)?.enemy;
    const t = now();
    // 开局那一批不算；短时间里又来了两只才说
    if (enemy?.type !== 'spotter' || t - runStart < 20) return;
    spotterSpawns = [...spotterSpawns.filter((s) => t - s < 6), t];
    if (spotterSpawns.length >= 2) say('spotters');
  });
  ctx.events.on(GameEvents.PlayerHitEnemy, (payload): void => {
    const hit = payload as { melee?: boolean; killed?: boolean } | undefined;
    if (hit?.melee && hit.killed) say('melee', 2.4);
  });
  ctx.events.on(GameEvents.EnemyKilled, (): void => {
    const t = now();
    kills = [...kills.filter((k) => t - k < STREAK_WINDOW_SEC), t];
    if (kills.length >= STREAK_COUNT) {
      say('streak', 2.4);
      kills = [];
    }
  });
  ctx.events.on(GameEvents.Pickup, (payload): void => {
    say((payload as { kind?: string } | undefined)?.kind === 'med' ? 'med' : 'ammo', 2.4);
  });
  ctx.events.on(GameEvents.ObjectiveProgress, (): void => {
    lastProgress = now();
  });
  ctx.events.on(GameEvents.ObjectiveDone, (): void => {
    lastProgress = now();
  });
  ctx.events.on(GameEvents.ObjectiveAll, (): void => {
    relaysLeft = false;
  });
  ctx.events.on(GameEvents.PlayerDead, (): void => {
    // game 在同一个死亡事件里会清空无线电队列（它后订阅，后执行），所以等这一轮事件处理完再排；
    // 死亡时 HUD 已经隐藏，这句只念出来
    setTimeout((): void => say('dead', 3), 0);
  });

  return {
    /** 开场和游戏进行中每帧跑（boot 的游戏循环）。 */
    update(dt: number): void {
      playT += dt;
      const t = now(),
        player = ctx.player,
        weapon = ctx.weapon;
      if (!player?.alive) return;
      if (relaysLeft && t - lastProgress > IDLE_SEC) {
        say('idle');
        lastProgress = t;
      }
      if (weapon && weapon.reserve === 0 && (weapon.ammo ?? 0) <= 8) say('ammoLow', 3.2);
      if (player.health < player.maxHealth * 0.35) lowSeen = true;
      else if (lowSeen && player.health >= player.maxHealth * 0.9) {
        say('recovered', 2.4);
        lowSeen = false;
      }
    },
  };
};
