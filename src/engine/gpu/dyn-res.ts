/**
 * 动态分辨率的判断（renderer.ts 的 updateDynamicResolution 调它）。两种输入：
 * - 有 GPU 计时（gpu-timer.ts 的 span）：按显示器一帧的预算判断。玩家真的在掉帧（帧间隔平均超过预算的
 *   MISS_AT）且 GPU 时间超过预算的 DOWN_AT 才降，GPU 低于 UP_AT 才升。预算是显示器刷新间隔：60 Hz 屏
 *   16.7 ms，120 Hz 屏 8.3 ms。GPU 取一段里的中位数：进游戏后加载那几帧的尖峰不该让分辨率降一档；
 * - 没有：沿用旧版 updateDynRes 按 rAF 帧间隔的阈值（> 21.5 ms 降，< 17.4 ms 升），那是按 60 Hz 定的。
 */

/** GPU 时间超过预算的这个比例就降：留 10% 给 CPU 提交和合成器。 */
const DOWN_AT = 0.9;
/** 低于预算的这个比例才升：升一档（0.1 的边长 ≈ 多 20% 像素）后仍在 DOWN_AT 以下，不来回跳。 */
const UP_AT = 0.7;
/** 帧间隔平均超过预算的这个比例才算掉帧（vsync 抖动在 ±5% 以内）。 */
const MISS_AT = 1.05;
const FLOOR = 0.6;
const MAX_HZ = 120;

export type DynResInput = {
  scale: number;
  /** 这一段 rAF 帧间隔的平均，毫秒。 */
  frameMs: number;
  /** 这一段 GPU 时间的中位数，毫秒；没有 GPU 计时时不用。 */
  gpuMs: number;
  /** 显示器一帧的毫秒数；undefined 表示没有 GPU 计时，用旧阈值。 */
  budgetMs: number | undefined;
};

/** 下一档分辨率比例（0.6–1，步长 0.1）；down 为 true 表示这次是因为太慢而降。 */
export const dynResStep = ({
  scale,
  frameMs,
  gpuMs,
  budgetMs,
}: DynResInput): { next: number; down: boolean; canUp: boolean } => {
  const avgMs = budgetMs ? gpuMs : frameMs;
  const [downMs, upMs] = budgetMs ? [budgetMs * DOWN_AT, budgetMs * UP_AT] : [21.5, 17.4];
  const missing = budgetMs ? frameMs > budgetMs * MISS_AT : true;
  // 大幅超出时一次降两档，再大直接到底。旧阈值路径照旧版：> 30 ms 两档、> 45 ms 到底；
  // GPU 路径：超过预算的 1.4 倍两档、2.1 倍到底
  const [twoMs, floorMs] = budgetMs ? [budgetMs * 1.4, budgetMs * 2.1] : [30, 45];
  if (missing && avgMs > downMs && scale > FLOOR) {
    const next = avgMs > floorMs ? FLOOR : Math.max(FLOOR, scale - (avgMs > twoMs ? 0.2 : 0.1));
    return { next: Math.round(next * 10) / 10, down: true, canUp: false };
  }
  return { next: scale, down: false, canUp: avgMs < upMs };
};

/**
 * 显示器刷新间隔的估计：rAF 间隔按 0.25 ms 分档计数，取"占全部样本至少 MIN_SHARE"的最短一档，
 * 再吸附到常见刷新率。
 * 不取最短的单个间隔：一帧很慢之后，下一帧的 rAF 常常紧跟着来（2026-11-26 在 60 Hz 的无头 Chrome 里
 * 见过 8 ms 的间隔，按最小值会把 60 Hz 当成 120 Hz，分辨率白降到 0.7）。
 * 调用方只喂 GPU 不是瓶颈的帧（renderer.ts：GPU 时间小于帧间隔的 85%）：GPU 卡在 30 fps 时，
 * 那些 33 ms 的间隔说明不了刷新率，喂进来几分钟后会把 60 Hz 估成 30 Hz。
 */
const BIN = 0.25;
const MIN_MS = 4;
const MAX_MS = 40;
const MIN_SHARE = 0.05;
const MIN_COUNT = 30;
const DECAY_AT = 1200;
export const createRefreshEstimate = () => {
  const bins = new Uint32Array(Math.ceil((MAX_MS - MIN_MS) / BIN));
  let total = 0;
  const RATES = [240, 165, 144, 120, 90, 75, 60, 50, 30];
  return {
    sample(dtMs: number): void {
      if (dtMs < MIN_MS || dtMs >= MAX_MS) return;
      bins[Math.floor((dtMs - MIN_MS) / BIN)]! += 1;
      total += 1;
      // 旧样本按半衰淡出（约每 DECAY_AT 帧减半）：窗口换到别的显示器、或长时间卡在低帧率时，
      // 估计跟得上；只累加的话几分钟后刷新间隔那档会跌破 5%，预算被估成两倍
      if (total >= DECAY_AT) {
        total = 0;
        for (let i = 0; i < bins.length; i += 1) {
          bins[i] = bins[i]! >> 1;
          total += bins[i]!;
        }
      }
    },
    /** 毫秒；样本还不够时 undefined。 */
    ms(): number | undefined {
      const need = Math.max(MIN_COUNT, total * MIN_SHARE);
      const i = bins.findIndex((n) => n >= need);
      if (i < 0) return undefined;
      const seen = MIN_MS + (i + 0.5) * BIN;
      // 吸附到不快于观测值的最近刷新率：观测 8.1 ms → 120 Hz，16.4 ms → 60 Hz
      const hz = RATES.find((r) => 1000 / r >= seen * 0.97) ?? 30;
      // 目标是 120 FPS（AGENTS.md）：144 / 240 Hz 屏或不锁帧的浏览器也按 120 算，不为更高帧率一路降到 0.6
      return 1000 / Math.min(hz, MAX_HZ);
    },
  };
};
