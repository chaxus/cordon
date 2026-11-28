/**
 * 程序化结果的持久缓存（IndexedDB）：高度图、法线图这类每次启动都一样的计算，第二次进入直接取。
 *
 * 用法：启动早期 `await loadBakeCache()` 把已存的结果读进内存；生成处同步调用 `cached(key, compute)`；
 * 进入游戏后 `pruneBakeCache()` 删掉这次没用到的旧结果。
 *
 * 失效靠 key：key 里带生成函数所在模块的 `import.meta.url`。生产构建里它是带内容哈希的分包地址，
 * 代码一改哈希就变；开发模式的地址不带哈希，`cached` 直接计算、不读不写，免得缓存住正在改的代码。
 * IndexedDB 打不开（隐私模式、被禁用、超时）时同样退化成每次计算，不影响启动。
 */

import { log } from './log';

const DB_NAME = 'cordon-bake';
const STORE = 'results';
/** 打开数据库的最长等待：超过就当没有缓存，不拖慢启动。 */
const OPEN_TIMEOUT_MS = 300;
/** 生产构建的分包名：name-<8 位内容哈希>.js（Vite 默认），后面可以接查询串或 key 的 `|名字`。 */
const HASHED_MODULE = /-[\w-]{8}\.js(?:[?#|]|$)/;

let db: IDBDatabase | null = null;
const memory = new Map<string, unknown>();
const used = new Set<string>();
const stats = { hits: 0, misses: 0 };

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const openDb = (): Promise<IDBDatabase | null> =>
  new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      resolve(null);
    }, OPEN_TIMEOUT_MS);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      clearTimeout(timer);
      const opened = req.result;
      // 超时后才打开的连接已经没人用：关掉，免得挡住别的标签页升级数据库
      if (timedOut) {
        opened.close();
        return;
      }
      opened.onversionchange = () => opened.close();
      resolve(opened);
    };
    req.onerror = () => {
      clearTimeout(timer);
      log.warn('[bake] cache unavailable', req.error);
      resolve(null);
    };
  });

/** 读出已存的全部结果（启动早期调用一次）。 */
export const loadBakeCache = async (): Promise<void> => {
  db = await openDb();
  if (!db) return;
  try {
    const store = db.transaction(STORE, 'readonly').objectStore(STORE);
    const [keys, values] = await Promise.all([
      request(store.getAllKeys()),
      request(store.getAll()),
    ]);
    keys.forEach((key, i) => memory.set(String(key), values[i]));
  } catch (error: unknown) {
    log.warn('[bake] cache read failed', error);
  }
};

/** key 能不能缓存：必须带生产构建的模块地址（见文件头）。 */
const cacheable = (key: string): boolean => db !== null && HASHED_MODULE.test(key);

/**
 * 有就取，没有就算并异步存下。`compute` 的结果要能被结构化克隆（TypedArray、普通对象）。
 * key 用 `${import.meta.url}|名字 | 参数`，import.meta.url 取生成函数所在的模块。
 */
export const cached = <T>(key: string, compute: () => T): T => {
  if (!cacheable(key)) return compute();
  used.add(key);
  if (memory.has(key)) {
    stats.hits += 1;
    return memory.get(key) as T;
  }
  stats.misses += 1;
  const value = compute();
  memory.set(key, value);
  try {
    const tx = db!.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    // 写失败（包括配额用满）事务都会 abort：只在这里报一次
    tx.onabort = () => log.warn('[bake] cache write failed', tx.error);
  } catch (error: unknown) {
    log.warn('[bake] cache write failed', error);
  }
  return value;
};

/** 删掉旧版本分包留下的过期结果（保留同一版本下其他地图的缓存），并释放启动期间暂存的内存副本。 */
export const pruneBakeCache = (): void => {
  log.info(`[bake] hits ${stats.hits} misses ${stats.misses}`);
  if (!db) {
    memory.clear();
    return;
  }
  const activeModules = new Set<string>();
  for (const key of used) {
    const sep = key.indexOf('|');
    activeModules.add(sep >= 0 ? key.slice(0, sep) : key);
  }
  const stale = [...memory.keys()].filter((key) => {
    const sep = key.indexOf('|');
    const mod = sep >= 0 ? key.slice(0, sep) : key;
    return activeModules.size > 0 && !activeModules.has(mod);
  });
  if (stale.length) {
    try {
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
      for (const key of stale) {
        store.delete(key);
      }
    } catch (error: unknown) {
      log.warn('[bake] cache prune failed', error);
    }
  }
  memory.clear();
};
