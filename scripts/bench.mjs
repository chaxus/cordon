// 交替跑分：每轮依次跑每个变体，每个固定机位数 2 秒 rAF，取各轮中位数；同时读 __stats 的 CPU 拆分和命令数。
// 方法见 docs/performance-roadmap.md。需要本机 Chrome（Playwright 的 channel: 'chrome'）和一个开着的服务器。
//
//   node scripts/bench.mjs                                    # 本地 dev（5174），3 轮，DPR 1
//   node scripts/bench.mjs --uncapped --rounds 5 --dpr 2
//   node scripts/bench.mjs --variant ours=http://127.0.0.1:5174/?dynres=0 --variant live=https://cordon.chaxus.com/
//   node scripts/bench.mjs --variant nomsaa=http://127.0.0.1:5174/@0  # @n：进游戏后把 MSAA 设成 n
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const opt = { rounds: 3, dpr: 1, uncapped: false, variants: [] };
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === '--rounds') opt.rounds = Number(args[++i]);
  else if (a === '--dpr') opt.dpr = Number(args[++i]);
  else if (a === '--uncapped') opt.uncapped = true;
  else if (a === '--variant') {
    const [name, rest] = args[++i].split(/=(.*)/s);
    const m = /^(.*)@(\d+)$/.exec(rest);
    opt.variants.push({ name, url: m ? m[1] : rest, msaa: m ? Number(m[2]) : null });
  } else {
    console.error(`unknown argument ${a}`);
    process.exit(2);
  }
}
if (!opt.variants.length)
  opt.variants.push({ name: 'local', url: 'http://127.0.0.1:5174/', msaa: null });

const withParam = (url, kv) => url + (url.includes('?') ? '&' : '?') + kv;
const scenes = [
  ['yard', null],
  ['shedW', [-2, 0, -19.5, Math.PI / 2]],
  ['shedE', [-2, 0, -19.5, -Math.PI / 2]],
  ['quay', [26, 0, 8, -Math.PI / 2]],
  // 北侧集装箱堆场的通道里，朝东看（world/levels/berth4-north.ts）
  ['stacks', [-34, 0, 44, -Math.PI / 2]],
];
// developer features：去掉 timestamp query 的 100 µs 量化（gpu/gpu-timer.ts）
const launchArgs = ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features'];
if (opt.uncapped) launchArgs.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
const viewport = opt.dpr > 1 ? { width: 1440, height: 900 } : { width: 1280, height: 720 };

const results = {};
const push = (variant, key, value) => ((results[variant] ??= {})[key] ??= []).push(value);

for (let round = 0; round < opt.rounds; round += 1) {
  for (const v of opt.variants) {
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: launchArgs });
    try {
      const page = await browser.newPage({ viewport, deviceScaleFactor: opt.dpr });
      const started = Date.now();
      await page.goto(withParam(v.url, 'noaudio=1'), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => /done/.test(document.querySelector('#boot')?.className ?? ''),
        null,
        {
          timeout: 60_000,
        },
      );
      push(v.name, 'boot s', (Date.now() - started) / 1000);
      await page.locator('[data-act="deploy"]').click();
      if (v.msaa !== null) {
        await page.evaluate(
          (m) => window.__G.render.setQuality({ ...window.__G.quality, msaa: m }),
          v.msaa,
        );
      }
      await page.waitForTimeout(3500);
      for (const [scene, pose] of scenes) {
        if (pose) {
          await page.evaluate((p) => {
            const pl = window.__G.player;
            pl.pos.x = p[0];
            pl.pos.y = p[1];
            pl.pos.z = p[2];
            pl.yaw = p[3];
            pl.pitch = -0.05;
          }, pose);
        }
        await page.waitForTimeout(1500);
        const fps = await page.evaluate(
          () =>
            new Promise((resolve) => {
              let n = 0;
              const t0 = performance.now();
              const tick = () => {
                n += 1;
                if (performance.now() - t0 < 2000) requestAnimationFrame(tick);
                else resolve(n / ((performance.now() - t0) / 1000));
              };
              requestAnimationFrame(tick);
            }),
        );
        push(v.name, `${scene} fps`, fps);
        const s = await page.evaluate(() => window.__stats?.() ?? {});
        if (s.cpuMs) {
          push(v.name, `${scene} sim ms`, s.perf?.cpuMs?.sim ?? NaN);
          push(v.name, `${scene} extract ms`, s.cpuMs.extract);
          push(v.name, `${scene} prepare ms`, s.cpuMs.prepare);
          push(v.name, `${scene} encode ms`, s.cpuMs.encode);
          push(v.name, `${scene} acquire ms`, s.cpuMs.acquire);
          push(v.name, `${scene} submit ms`, s.cpuMs.submit);
          push(v.name, `${scene} commands`, s.commands);
          push(v.name, `${scene} pipeline changes`, s.pipelineChanges);
          push(v.name, `${scene} writeBuffers`, s.writeBuffers);
        }
        // 一帧的 GPU 时间（timestamp query 的 span，最近 120 帧；gpu/gpu-timer.ts）。
        // 逐 pass 的数字在 Apple GPU 上互相重叠、不可加，这里不打印
        if (s.gpuMs) {
          push(v.name, `${scene} gpu p50 ms`, s.gpuMs.span.p50);
          push(v.name, `${scene} gpu p95 ms`, s.gpuMs.span.p95);
        }
      }
    } finally {
      await browser.close();
    }
  }
}

const median = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const fmt = (x) => (Number.isFinite(x) ? (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(1)) : '—');
console.log(
  `rounds ${opt.rounds} · DPR ${opt.dpr} · ${opt.uncapped ? 'uncapped' : 'vsync'} · median per variant [min–max of rounds]`,
);
// 各轮的最小–最大值一起打出来：两个变体的差小于自己的波动时，结论不成立
for (const [name, rows] of Object.entries(results)) {
  console.log(`\n${name}`);
  for (const [key, xs] of Object.entries(rows)) {
    const ok = xs.filter(Number.isFinite);
    const range = ok.length > 1 ? ` [${fmt(Math.min(...ok))}–${fmt(Math.max(...ok))}]` : '';
    console.log(`  ${key.padEnd(24)} ${fmt(median(xs))}${range}`);
  }
}
