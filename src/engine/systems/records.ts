/**
 * 最好成绩：每张图、每种压力档位各存一份最快用时和最高评级，存在 localStorage。
 * 纯逻辑不碰 DOM（读写 localStorage 的两个函数除外），方便单测。
 */

/** bestScore 是后加的（变异卡带来了分数），旧条目读出来时按 0。 */
export type RecordEntry = { bestTime: number; bestTier: number; bestScore: number; runs: number };
export type RecordBook = Record<string, RecordEntry>;
export type RunResult = { time: number; tier: number; score: number };
export type RecordOutcome = {
  /** 记下这一局之后的成绩。 */
  entry: RecordEntry;
  /** 这一局之前的成绩；第一次通关是 null。 */
  prev: RecordEntry | null;
  newTime: boolean;
  newTier: boolean;
  newScore: boolean;
};

/** v2：评级改成 grading.ts 的 D–S（0–4），和 v1 的 0–5 档不混用。 */
export const RECORDS_KEY = 'cordon.records.v2';
/** 评级最高档（grading.ts 的 S）。 */
export const MAX_TIER = 4;

/** 一张图、一种压力档位一份。 */
export const recordKey = (levelId: string, pressure: string): string => `${levelId}:${pressure}`;

const isEntry = (value: unknown): value is RecordEntry => {
  const v = value as Partial<RecordEntry> | null;
  return (
    !!v &&
    Number.isFinite(v.bestTime) &&
    (v.bestTime ?? -1) > 0 &&
    Number.isInteger(v.bestTier) &&
    (v.bestTier ?? -1) >= 0 &&
    (v.bestTier ?? 99) <= MAX_TIER &&
    Number.isInteger(v.runs) &&
    (v.runs ?? -1) >= 0
  );
};

/** 把存档里读出来的东西洗干净：形状不对的条目丢掉。 */
export const parseRecordBook = (raw: string | null): RecordBook => {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: RecordBook = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (isEntry(value)) {
        const score = (value as { bestScore?: unknown }).bestScore;
        out[key] = {
          ...value,
          bestScore: Number.isFinite(score) && (score as number) >= 0 ? (score as number) : 0,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
};

/** 记一局：用时更短、评级更高、分数更高才算新纪录，三项分开算；第一次通关都算。 */
export const applyRun = (
  book: RecordBook,
  key: string,
  run: RunResult,
): { book: RecordBook; outcome: RecordOutcome } => {
  const prev = book[key] ?? null;
  const newTime = !prev || run.time < prev.bestTime;
  const newTier = !prev || run.tier > prev.bestTier;
  const newScore = !prev || run.score > prev.bestScore;
  const entry: RecordEntry = {
    bestTime: newTime ? run.time : (prev?.bestTime ?? run.time),
    bestTier: newTier ? run.tier : (prev?.bestTier ?? run.tier),
    bestScore: newScore ? run.score : (prev?.bestScore ?? run.score),
    runs: (prev?.runs ?? 0) + 1,
  };
  return { book: { ...book, [key]: entry }, outcome: { entry, prev, newTime, newTier, newScore } };
};

/** 读存档、记一局、写回；存不了时照样返回这一局的比较结果。 */
export const recordRun = (key: string, run: RunResult): RecordOutcome => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(RECORDS_KEY);
  } catch {
    // 读不了就当没有记录
  }
  const { book, outcome } = applyRun(parseRecordBook(raw), key, run);
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(book));
  } catch {
    // 存不了只影响下次
  }
  return outcome;
};
