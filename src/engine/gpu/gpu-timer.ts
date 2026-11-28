/**
 * GPU 计时：timestamp query 写在每个 pass 的开头和结尾，帧末 resolve 到缓冲，
 * 拷进回读缓冲后异步 map，在之后的帧里汇总（不等 GPU）。适配器没有 `timestamp-query` 时整个计时器是空的。
 *
 * 一帧的 GPU 时间取 span：第一个 pass 开始到最后一个 pass 结束。逐 pass 的数字在 Apple GPU（分块渲染，
 * 相邻 pass 在 GPU 上重叠执行）上不可加：2026-11-26 实测一帧各 pass 之和约 150 ms、span 约 10 ms，
 * 1 × 1 的测光 pass 也读到 5 ms。逐 pass 只在立即渲染的独立显卡上可信，这里照样记下但不当结论用。
 *
 * 精度：Chrome 默认把时间戳量化到 100 µs（防侧信道），单个 pass 的数字粗；跑分时启动参数加
 * `--enable-webgpu-developer-features` 可去掉量化（scripts/bench.mjs 已加）。
 */

/** 一帧最多给多少个 pass 计时（同名 pass 一帧出现多次时各占一个，结果按名字累加）。超出的不计时。 */
const MAX_PASSES = 64;
/** 回读缓冲的份数：GPU 一般落后 1–2 帧；三份都还在回读时，这一帧不计时。 */
const RING = 3;
/** 统计窗口：最近多少帧。 */
const WINDOW = 120;

export type GpuTimeStats = {
  /** 窗口里有几帧。 */
  frames: number;
  /** 一帧的 GPU 时间：第一个 pass 开始到最后一个 pass 结束，毫秒（含同一帧几次提交之间的空隙）。 */
  span: { p50: number; p95: number };
  /** 每个 pass 名的一帧合计，毫秒，按 p50 从大到小。分块渲染的 GPU 上 pass 互相重叠，不可加（见文件头）。 */
  passes: Record<string, { p50: number; p95: number }>;
  /** 时间戳是否被浏览器量化（最小间隔看起来是 100 µs 的整数倍）。 */
  quantized: boolean;
};

export type GpuTimer = {
  /** 这一帧开始；在第一个 pass 之前调。 */
  begin(): void;
  /** 展开进 pass 描述：`{ ...timer.pass('world') }`。计时器关着、这帧轮不到或超出上限时是空对象。 */
  pass(name: string): { timestampWrites?: GPURenderPassTimestampWrites };
  /** 这一帧结束：在最后一次 submit 的 encoder 上调，之后再 submit。 */
  end(enc: GPUCommandEncoder): void;
  /** 提交之后调：开始异步回读这一帧。 */
  afterSubmit(): void;
  stats(): GpuTimeStats | null;
  /** 最近一帧回读到的 span 毫秒（没有时为 null），给动态分辨率用。 */
  latestMs(): number | null;
  dispose(): void;
};

/** 升序数组的分位数（最近秩）。 */
export const percentile = (sorted: readonly number[], p: number): number => {
  if (!sorted.length) return NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i]!;
};

const summary = (xs: readonly number[]): { p50: number; p95: number } => {
  const s = [...xs].sort((a, b) => a - b);
  return { p50: +percentile(s, 0.5).toFixed(3), p95: +percentile(s, 0.95).toFixed(3) };
};

/** 一帧回读到的原始时间戳（纳秒）变成逐 pass 合计和 span（毫秒）。 */
export const frameTimes = (
  stamps: BigUint64Array | readonly bigint[],
  names: readonly string[],
): { span: number; passes: Map<string, number> } => {
  const passes = new Map<string, number>();
  let first: bigint | null = null;
  let last: bigint | null = null;
  for (let i = 0; i < names.length; i += 1) {
    const a = stamps[2 * i]!;
    const b = stamps[2 * i + 1]!;
    // 驱动偶尔给出 0 或倒退的值（规范允许），这种 pass 不计
    if (a === 0n || b < a) continue;
    const ms = Number(b - a) / 1e6;
    passes.set(names[i]!, (passes.get(names[i]!) ?? 0) + ms);
    if (first === null || a < first) first = a;
    if (last === null || b > last) last = b;
  }
  const span = first !== null && last !== null ? Number(last - first) / 1e6 : 0;
  return { span, passes };
};

type Slot = {
  set: GPUQuerySet;
  resolve: GPUBuffer;
  read: GPUBuffer;
  names: string[];
  busy: boolean;
};

const NOOP: GpuTimer = {
  begin: () => {},
  pass: () => ({}),
  end: () => {},
  afterSubmit: () => {},
  stats: () => null,
  latestMs: () => null,
  dispose: () => {},
};

export const createGpuTimer = (device: GPUDevice): GpuTimer => {
  if (!device.features.has('timestamp-query')) return NOOP;
  const bytes = MAX_PASSES * 2 * 8;
  const slots: Slot[] = Array.from({ length: RING }, () => ({
    set: device.createQuerySet({ type: 'timestamp', count: MAX_PASSES * 2 }),
    resolve: device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    }),
    read: device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    }),
    names: [],
    busy: false,
  }));
  let current: Slot | null = null;
  let pending: Slot | null = null;
  let disposed = false;
  const hist = { span: [] as number[], passes: new Map<string, number[]>() };
  let frames = 0;
  let quantized = true;
  let latest: number | null = null;

  const push = (xs: number[], x: number): void => {
    xs.push(x);
    if (xs.length > WINDOW) xs.shift();
  };

  const harvest = (slot: Slot): void => {
    const n = slot.names.length;
    let t: ReturnType<typeof frameTimes>;
    try {
      // 只映射了前 n 个 pass 的那一段，读的时候也只能读这一段（不传范围会按整块读，map 失败）
      const stamps = new BigUint64Array(slot.read.getMappedRange(0, n * 16).slice(0));
      t = frameTimes(stamps, slot.names);
      // 量化检测：只要有一个间隔不是 100 µs 的整数倍，就说明没被量化
      if (quantized) {
        for (let i = 0; i < n; i += 1) {
          const d = stamps[2 * i + 1]! - stamps[2 * i]!;
          if (d > 0n && d % 100_000n !== 0n) {
            quantized = false;
            break;
          }
        }
      }
    } finally {
      slot.read.unmap();
      slot.busy = false;
    }
    if (!t.passes.size) return;
    frames += 1;
    latest = t.span;
    push(hist.span, t.span);
    // 这一帧没出现的 pass 记 0，否则跳过某个 pass 的帧会把它的分位数抬高
    for (const name of hist.passes.keys()) if (!t.passes.has(name)) t.passes.set(name, 0);
    for (const [name, ms] of t.passes) {
      let xs = hist.passes.get(name);
      if (!xs) hist.passes.set(name, (xs = []));
      push(xs, ms);
    }
  };

  return {
    begin(): void {
      current = slots.find((s) => !s.busy) ?? null;
      if (current) current.names = [];
    },
    pass(name: string): { timestampWrites?: GPURenderPassTimestampWrites } {
      const slot = current;
      if (!slot || slot.names.length >= MAX_PASSES) return {};
      const i = slot.names.length;
      slot.names.push(name);
      return {
        timestampWrites: {
          querySet: slot.set,
          beginningOfPassWriteIndex: 2 * i,
          endOfPassWriteIndex: 2 * i + 1,
        },
      };
    },
    end(enc: GPUCommandEncoder): void {
      const slot = current;
      if (!slot || !slot.names.length) {
        current = null;
        return;
      }
      enc.resolveQuerySet(slot.set, 0, slot.names.length * 2, slot.resolve, 0);
      enc.copyBufferToBuffer(slot.resolve, 0, slot.read, 0, slot.names.length * 16);
      pending = slot;
      current = null;
    },
    afterSubmit(): void {
      const slot = pending;
      pending = null;
      if (!slot) return;
      slot.busy = true;
      slot.read.mapAsync(GPUMapMode.READ, 0, slot.names.length * 16).then(
        () => {
          if (!disposed) harvest(slot);
        },
        () => {
          // 设备丢失或销毁时 map 会被拒绝，这一帧就不计了
          slot.busy = false;
        },
      );
    },
    stats(): GpuTimeStats | null {
      if (!frames) return null;
      const passes: Record<string, { p50: number; p95: number }> = {};
      [...hist.passes.entries()]
        .map(([name, xs]) => [name, summary(xs)] as const)
        .sort((a, b) => b[1].p50 - a[1].p50)
        .forEach(([name, s]) => (passes[name] = s));
      return {
        frames: hist.span.length,
        span: summary(hist.span),
        passes,
        quantized,
      };
    },
    latestMs: () => latest,
    dispose(): void {
      disposed = true;
      for (const s of slots) {
        s.set.destroy();
        s.resolve.destroy();
        s.read.destroy();
      }
    },
  };
};
