/**
 * 每日一局：用 UTC 日期定出种子、地图和变异卡，同一天所有人打的是同一局。
 * 纯函数，方便单测；boot.ts 用它改写 URL 参数，game.ts 用它抽卡和记成绩。
 */

/** UTC 日期，YYYY-MM-DD；全世界同一时刻是同一天。 */
export const dailyDate = (now: Date): string => now.toISOString().slice(0, 10);

/**
 * 合法的每日日期：真实存在（2026-02-30 这种各浏览器处理不一样，一律不认），且不晚于 today（不能提前打明天的）。
 */
export const isDailyDate = (
  value: unknown,
  today: string = dailyDate(new Date()),
): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value && value <= today
  );
};

/**
 * 每日一局轮换的地图，上线后只能往后追加：顺序一变，已经过去的日期也会换图，记下的成绩就对不上了。
 * （2026-11-24 改成故事顺序时还没部署过，所以直接改了。）
 */
export const DAILY_LEVELS = ['railyard', 'office', 'berth4'] as const;

/** 日期的 FNV-1a 散列，落在 1…2^31−1（boot 的种子要非 0 的正整数）。 */
export const dailySeed = (date: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < date.length; i += 1) {
    hash ^= date.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash % 2147483646) + 1;
};

/** 每日一局里不认的手动参数（会让同一天各人打的不一样）；标题画面进出每日一局时也清掉它们。 */
export const DAILY_STRIPPED = ['pressure', 'mood', 'relayJitter', 'mutations', 'eseed'] as const;

/** 这一天打哪张图：按种子在地图列表里轮。 */
export const dailyLevel = (date: string, levelIds: readonly string[]): string =>
  levelIds[dailySeed(date) % Math.max(1, levelIds.length)] ?? levelIds[0] ?? 'railyard';

/**
 * `?daily=YYYY-MM-DD` 时改写参数：种子、地图由日期决定，压力、天气、中继抖动、变异卡这些手动参数去掉，
 * 免得同一天各人打的不一样。返回是不是每日一局。
 */
export const applyDailyParams = (
  params: Record<string, string>,
  levelIds: readonly string[] = DAILY_LEVELS,
  today: string = dailyDate(new Date()),
): boolean => {
  const date = params['daily'];
  if (!isDailyDate(date, today)) {
    delete params['daily'];
    return false;
  }
  for (const key of DAILY_STRIPPED) delete params[key];
  params['seed'] = String(dailySeed(date));
  params['level'] = dailyLevel(date, levelIds);
  return true;
};
