// 敌人 AI 的评测台：一个脚本玩家在关卡开局处守着打，跑几局（不同的种子），统计敌人给的压力和玩家的战果。
// 改敌人 AI 前后各跑一遍，按种子配对比较各项指标，确认难度没有变（docs/content-gap-and-roadmap.md "敌人 AI"）。
// 
//
//   node scripts/ai-eval.mjs                                   # 本地 dev（5174），6 局，每局 150 s（导演照常）
//   node scripts/ai-eval.mjs --focus lurcher --runs 12         # 9b 前置：只扑击机、关导演、玩家会躲，更多局
//   node scripts/ai-eval.mjs --focus spotter --runs 12         # 9c 用：只探照机
//   node scripts/ai-eval.mjs --runs 8 --seconds 90 --level berth4
//   node scripts/ai-eval.mjs --variant main=http://127.0.0.1:4194/ --variant new=http://127.0.0.1:4180/
//   node scripts/ai-eval.mjs ... --out /tmp/eval.json          # 每局的原始结果另存一份（默认存到系统临时目录）
// 要本机装了 Chrome（Playwright 的 channel: 'chrome'，开 WebGPU）。
//
// 默认场景：正常开一局（autostart），关卡自己的导演照常出怪；另外场上的活敌人少于 KEEP 个（两种各一半）时，
// 脚本在关卡自己的出生点补一个。开局和每次补怪都把 300 m 内没交战的敌人引到玩家处查看 → 持续交火。
//
// --focus lurcher|spotter：加上 &aieval=1&aifocus=…（game.ts）。关导演增援与波次，开局只放聚焦那种；
// KEEP 只补同一种；脚本玩家会往最近掩体点躲（挨打后更积极）。用来量 9b/9c，并压同种子分叉
// （9a 遗留：异步加载让导演出怪时机漂；关掉导演后出怪只跟脚本种子 + 游戏时间）。
//
// 可重复：固定步长 &dt=1/60；脚本随机（手抖、横移、补怪点、躲掩体）都由种子决定；&seed 也定 runVariations，
// 敌人的随机跟 &eseed，导航取随机点（巡逻、找位置）跟 runVariations 的种子（physics/index.ts）。
// 只比较同一种子的两局。残留噪声：资源异步加载仍可能影响首帧前的 rng 消耗 —— 聚焦模式比默认小得多。
//
// 脚本玩家：打最近可见敌人；准星指数追踪 + OU 手抖；点射；横移；聚焦时挨打后朝掩体走。不会死。
// 指标：dmgPerMin、killsPerMin、ttk、life、hitDist、enemyShotsPerMin（详见 9a changelog）。
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const opt = { runs: 6, seconds: 150, level: '', out: '', focus: '', variants: [] };
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === '--runs') opt.runs = Number(args[++i]);
  else if (a === '--seconds') opt.seconds = Number(args[++i]);
  else if (a === '--level') opt.level = args[++i];
  else if (a === '--out') opt.out = args[++i];
  else if (a === '--focus') opt.focus = String(args[++i] ?? '');
  else if (a === '--variant') {
    const [name, url] = (args[++i] ?? '').split(/=(.*)/s);
    opt.variants.push({ name, url });
  } else {
    console.error(`unknown argument ${a}`);
    process.exit(2);
  }
}
const bad = (why) => {
  console.error(why);
  process.exit(2);
};
if (!(opt.runs >= 1) || !(opt.seconds > 0)) bad('--runs 要是正整数，--seconds 要是正数');
if (opt.focus && opt.focus !== 'lurcher' && opt.focus !== 'spotter') {
  bad('--focus 只能是 lurcher 或 spotter');
}
for (const v of opt.variants) if (!v.name || !v.url) bad('--variant 要写成 名字=地址');
if (!opt.variants.length) opt.variants.push({ name: 'local', url: 'http://127.0.0.1:5174/' });
opt.out ||= join(tmpdir(), `ai-eval-${Date.now()}.json`);

const BOT = {
  REACTION: 0.45,
  TRACK: 6,
  AIM_JITTER: 1.5,
  FIRE_CONE: 2.5,
  BURST_ON: 0.5,
  BURST_OFF: 0.35,
  STRAY: opt.focus ? 14 : 6,
  KEEP: 4,
  RANGE: 60,
  /** 聚焦模式：挨打后这几秒优先往掩体跑。 */
  COVER_AFTER_HIT: 2.5,
  focus: opt.focus || '',
};
/** 固定的游戏步长（s）。 */
const STEP = 1 / 60;
const withParams = (url, kv) => url + (url.includes('?') ? '&' : '?') + kv;

/**
 * 在页面里跑的脚本玩家和计数（页面加载前注入，序列化后执行，不能引用外面的变量）。
 */
const botInPage = ([bot, seed, seconds]) => {
  const ready = setInterval(() => {
    const G = window.__G;
    if (!G?.input?.update || !G.player || !G.enemies?.list || !G.events || !G.combat?.explode)
      return;
    clearInterval(ready);
    install(G);
  }, 1);
  const install = (G) => {
    const P = G.player,
      input = G.input,
      focus = bot.focus || '',
      S = {
        t: 0,
        done: false,
        frame0: -1,
        dmg: 0,
        hitDist: [],
        kills: 0,
        killsByType: {},
        ttk: [],
        life: [],
        enemyShots: 0,
        targetT: 0,
        fireT: 0,
        shots: 0,
        coverT: 0,
      },
      engagedAt = new Map(),
      bornAt = new Map(),
      deg = Math.PI / 180;
    window.__botStats = S;

    let rngState = seed >>> 0 || 1;
    const rand = () => (rngState = (rngState * 16_807) % 2_147_483_647) / 2_147_483_647,
      gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

    const hurt = P.damage.bind(P);
    P.damage = (amount, from) => {
      P.health = P.maxHealth;
      if (focus) S.coverT = bot.COVER_AFTER_HIT;
      return hurt(amount, from);
    };
    let exploding = false;
    const explode = G.combat.explode.bind(G.combat);
    G.combat.explode = (...a) => {
      exploding = true;
      try {
        return explode(...a);
      } finally {
        exploding = false;
      }
    };
    const counting = () => S.frame0 >= 0 && !S.done;
    G.events.on('player:hit', (e) => {
      if (!counting() || !e?.fromPos || exploding) return;
      S.dmg += e.amount;
      S.hitDist.push(Math.hypot(e.fromPos.x - P.pos.x, e.fromPos.z - P.pos.z));
      if (focus) S.coverT = bot.COVER_AFTER_HIT;
    });
    G.events.on('enemy:spawn', (e) => {
      if (!e?.enemy) return;
      bornAt.set(e.enemy, S.t);
      engagedAt.delete(e.enemy);
    });
    G.events.on('enemy:alert', (e) => {
      if (counting() && e && e.enemy && !e.noise && !engagedAt.has(e.enemy))
        engagedAt.set(e.enemy, S.t);
    });
    G.events.on('enemy:killed', (e) => {
      if (!counting()) return;
      S.kills += 1;
      const type = e?.type ?? e?.enemy?.type ?? '?';
      S.killsByType[type] = (S.killsByType[type] ?? 0) + 1;
      const engaged = e && engagedAt.get(e.enemy),
        born = e && bornAt.get(e.enemy);
      if (engaged !== undefined) S.ttk.push(S.t - engaged);
      if (born !== undefined) S.life.push(S.t - born);
      if (e) {
        engagedAt.delete(e.enemy);
        bornAt.delete(e.enemy);
      }
    });
    G.events.on('enemy:fire', () => counting() && (S.enemyShots += 1));
    G.events.on('weapon:fire', () => counting() && (S.shots += 1));

    const spawns = (G.level?.enemySpawns ?? [])
      .map((s) => ({
        type: s.type === 'air' ? 'spotter' : 'lurcher',
        pos: s.pos,
      }))
      .filter((s) => !focus || s.type === focus);
    const keep = () => {
      const alive = { spotter: 0, lurcher: 0 };
      for (const e of G.enemies.list) if (e.alive) alive[e.type] = (alive[e.type] ?? 0) + 1;
      const kinds = focus ? [focus] : ['lurcher', 'spotter'];
      const need = focus ? bot.KEEP : bot.KEEP / 2;
      for (const type of kinds) {
        if ((alive[type] ?? 0) >= need) continue;
        const pool = spawns.filter((s) => s.type === type);
        if (!pool.length) continue;
        const at = pool[Math.floor(rand() * pool.length)].pos;
        if (G.enemies.spawn(type, at.clone ? at.clone() : at)) G.enemies.alert(P.eye.clone(), 300);
      }
    };

    const nearestCover = () => {
      const pts = G.level?.coverPoints;
      if (!pts?.length) return null;
      let best = null,
        bestD = Infinity;
      for (const c of pts) {
        const d = Math.hypot(c.x - P.pos.x, c.z - P.pos.z);
        if (d > 1.2 && d < bestD && d < bot.STRAY) {
          best = c;
          bestD = d;
        }
      }
      return best;
    };

    let start = null,
      keepT = 0,
      target = null,
      seen = 0,
      pickT = 0,
      strafe = 1,
      strafeT = 2,
      returning = false,
      jitterYaw = 0,
      jitterPitch = 0;
    const visible = (e) => G.physics.lineOfSight(P.eye, e.sensor);
    const pick = () => {
      let best = null,
        bestD = Infinity;
      for (const e of G.enemies.list) {
        if (!e.alive) continue;
        if (focus && e.type !== focus) continue;
        const d = Math.hypot(e.pos.x - P.pos.x, e.pos.z - P.pos.z);
        if (d < bestD && d < bot.RANGE && visible(e)) {
          best = e;
          bestD = d;
        }
      }
      return best;
    };
    const aim = (dt) => {
      const p = target.sensor,
        dx = p.x - P.eye.x,
        dy = p.y - P.eye.y,
        dz = p.z - P.eye.z,
        wantYaw = Math.atan2(-dx, -dz),
        wantPitch = Math.atan2(dy, Math.hypot(dx, dz)),
        k = Math.exp(-dt * 0.7),
        kick = bot.AIM_JITTER * deg * Math.sqrt(1 - k * k);
      jitterYaw = jitterYaw * k + gauss() * kick;
      jitterPitch = jitterPitch * k + gauss() * kick;
      let dYaw = wantYaw + jitterYaw - P.yaw;
      dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
      const follow = 1 - Math.exp(-bot.TRACK * dt);
      P.yaw += dYaw * follow;
      P.pitch += (wantPitch + jitterPitch - P.pitch) * follow;
      return Math.hypot(
        Math.atan2(Math.sin(wantYaw - P.yaw), Math.cos(wantYaw - P.yaw)),
        wantPitch - P.pitch,
      );
    };
    const begin = () => {
      S.frame0 = G.time?.frame ?? 0;
      start = { x: P.pos.x, z: P.pos.z };
      for (const e of G.enemies.list) if (e.alive) bornAt.set(e, 0);
      G.enemies.alert(P.eye.clone(), 300);
    };
    const step = (dt) => {
      if (S.frame0 < 0) begin();
      if (S.done) return;
      if (S.t + dt > seconds) {
        S.done = true;
        input.fire = false;
        input.move.x = input.move.y = 0;
        return;
      }
      S.t += dt;
      if (S.coverT > 0) S.coverT -= dt;
      if ((keepT -= dt) <= 0) {
        keepT = 0.5;
        keep();
      }
      if ((pickT -= dt) <= 0) {
        pickT = 0.1;
        const next = pick();
        if (next !== target) seen = 0;
        target = next;
      }
      if (target && !target.alive) target = null;
      if ((strafeT -= dt) <= 0) {
        strafeT = 1.5 + 1.5 * rand();
        strafe = -strafe;
      }

      // 聚焦：挨打后往最近掩体点跑（仍在 STRAY 内）；否则横移
      if (focus && S.coverT > 0) {
        const cover = nearestCover();
        if (cover) {
          const dx = cover.x - P.pos.x,
            dz = cover.z - P.pos.z,
            dist = Math.hypot(dx, dz);
          if (dist > 1.4) {
            P.yaw = Math.atan2(-dx, -dz);
            input.move.x = 0;
            input.move.y = 1;
            input.fire = false;
            return;
          }
        }
      }

      const away = Math.hypot(P.pos.x - start.x, P.pos.z - start.z);
      if (away > bot.STRAY) returning = true;
      else if (away < bot.STRAY / 2) returning = false;
      input.move.x = returning ? 0 : strafe;
      input.move.y = returning ? 1 : 0;
      if (returning) {
        P.yaw = Math.atan2(-(start.x - P.pos.x), -(start.z - P.pos.z));
        input.fire = false;
        return;
      }
      if (!target) {
        input.fire = false;
        return;
      }
      seen += dt;
      S.targetT += dt;
      const err = aim(dt),
        burst = S.t % (bot.BURST_ON + bot.BURST_OFF) < bot.BURST_ON;
      input.fire = burst && seen > bot.REACTION && err < bot.FIRE_CONE * deg;
      if (input.fire) S.fireT += dt;
    };
    const update = input.update.bind(input);
    input.update = (dt, ...rest) => {
      const r = update(dt, ...rest);
      if (G.game?.state === 'playing') step(dt);
      return r;
    };
  };
};

const median = (a) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y),
    h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
const meanSd = (a) => {
  const m = a.reduce((s, v) => s + v, 0) / a.length,
    sd = Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1));
  return { m, sd, n: a.length };
};
const T95 = [
  NaN,
  12.71,
  4.3,
  3.18,
  2.78,
  2.57,
  2.45,
  2.36,
  2.31,
  2.26,
  2.23,
  2.2,
  2.18,
  2.16,
  2.14,
  2.13,
  2.12,
  2.11,
  2.1,
  2.09,
  2.09,
  2.08,
  2.07,
  2.07,
  2.06,
  2.06,
  2.06,
  2.05,
  2.05,
  2.05,
  2.04,
];
const ci95 = ({ sd, n }) => (n > 1 ? (T95[n - 1] ?? 1.96) * (sd / Math.sqrt(n)) : NaN);

const runOnce = async (browser, url, seed) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => console.error('pageerror', String(e).slice(0, 200)));
  try {
    let params = `noaudio=1&dynres=0&autostart=1&dt=${STEP}&seed=${seed}&eseed=${seed}`;
    if (opt.level) params += `&level=${opt.level}`;
    if (opt.focus) params += `&aieval=1&aifocus=${opt.focus}`;
    await page.addInitScript(botInPage, [BOT, seed, opt.seconds]);
    await page.goto(withParams(url, params), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__botStats?.frame0 >= 0, null, {
      timeout: 120_000,
      polling: 500,
    });
    await page.waitForFunction(() => window.__botStats?.done, null, {
      timeout: opt.seconds * 6000,
      polling: 1000,
    });
    const S = await page.evaluate(() => window.__botStats),
      min = S.t / 60;
    return {
      frame0: S.frame0,
      dmgPerMin: S.dmg / min,
      killsPerMin: S.kills / min,
      ttk: median(S.ttk),
      ttkN: S.ttk.length,
      life: median(S.life),
      hitDist: median(S.hitDist),
      enemyShotsPerMin: S.enemyShots / min,
      targetShare: S.targetT / S.t,
      fireShare: S.fireT / S.t,
      shotsPerMin: S.shots / min,
      kills: S.killsByType,
    };
  } finally {
    await page.close();
  }
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu'],
});
const results = {};
const save = () => writeFileSync(opt.out, JSON.stringify({ opt, bot: BOT, results }, null, 2));
for (let r = 0; r < opt.runs; r += 1) {
  const seed = 1_000 + r * 37;
  for (const v of opt.variants) {
    let one;
    try {
      one = { seed, ...(await runOnce(browser, v.url, seed)) };
    } catch (err) {
      one = { seed, error: String(err).slice(0, 300) };
    }
    (results[v.name] ??= []).push(one);
    console.error(`${v.name} seed ${seed}: ${JSON.stringify(one)}`);
    save();
  }
}
await browser.close();

const keys = ['dmgPerMin', 'killsPerMin', 'ttk', 'life', 'hitDist', 'enemyShotsPerMin'];
const fmt = (x) => (Number.isFinite(x) ? x.toFixed(2) : '—');
for (const v of opt.variants) {
  const rs = results[v.name].filter((x) => !x.error);
  const line = keys
    .map((k) => {
      const s = meanSd(rs.map((x) => x[k]).filter(Number.isFinite));
      return `${k} ${fmt(s.m)}±${fmt(s.sd)}${s.n < rs.length ? ` (${s.n} 局)` : ''}`;
    })
    .join('  ');
  console.log(`${v.name.padEnd(8)} ${line}  [${rs.length}/${opt.runs} 局成功]`);
}
const [base, ...others] = opt.variants;
for (const v of others) {
  const line = keys
    .map((k) => {
      const d = [];
      for (const a of results[base.name]) {
        const b = results[v.name].find((x) => x.seed === a.seed);
        if (b && Number.isFinite(a[k]) && Number.isFinite(b[k])) d.push(b[k] - a[k]);
      }
      const s = meanSd(d);
      return `${k} ${fmt(s.m)} [${fmt(s.m - ci95(s))}, ${fmt(s.m + ci95(s))}] (${s.n} 对)`;
    })
    .join('  ');
  console.log(`${v.name} − ${base.name}: ${line}`);
}
console.log(`原始结果：${opt.out}`);
