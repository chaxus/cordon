/**
 * Level registry + thin loader.
 *
 * Authorship: add a `LevelDef` under `./` (see berth4.ts), register it in
 * `LEVEL_DEFS`, then boot with `?level=<id>` (default railyard), or pick it under Settings → Map.
 */

import { BERTH4_LEVEL } from './berth4';
import { OFFICE_LEVEL } from './office';
import { RAILYARD_LEVEL } from './railyard';
import type { LevelDef, LevelMissionDef } from './types';

export { BERTH4_LEVEL } from './berth4';
export { OFFICE_LEVEL } from './office';
export { RAILYARD_LEVEL } from './railyard';
export type { LevelDef, LevelMissionDef, LevelRelayDef, LevelSpawnDef } from './types';

/** 起始地图：货运站；之后是办公区，港口（Berth 4）放在最后。 */
export const DEFAULT_LEVEL_ID = 'railyard';

/** 顺序就是设置里地图的顺序，也是故事的顺序。 */
export const LEVEL_DEFS: Readonly<Record<string, LevelDef>> = {
  railyard: RAILYARD_LEVEL,
  office: OFFICE_LEVEL,
  berth4: BERTH4_LEVEL,
};

/** 设置里选的地图存在这里（localStorage）；URL 上的 `?level=` 优先。boot.ts 在启动时读它。 */
export const LEVEL_STORAGE_KEY = 'cordon.level';

export const listLevelIds = (): string[] => Object.keys(LEVEL_DEFS);

export const getLevelDef = (id: string = DEFAULT_LEVEL_ID): LevelDef => {
  const found = LEVEL_DEFS[id];
  if (found) {
    return found;
  }
  return RAILYARD_LEVEL;
};

/** Resolve from URL/search params (`?level=office`). Unknown → default. */
export const resolveLevelId = (
  params: Record<string, string | undefined> | null | undefined,
): string => {
  const raw = params?.['level'];
  if (typeof raw === 'string' && raw && Object.hasOwn(LEVEL_DEFS, raw)) {
    return raw;
  }
  return DEFAULT_LEVEL_ID;
};

export const resolveLevelDef = (
  params: Record<string, string | undefined> | null | undefined,
): LevelDef => getLevelDef(resolveLevelId(params));

/** Merge HUD timing defaults with optional level.mission overrides. */
export const mergeMissionFlow = <T extends LevelMissionDef>(
  defaults: T,
  mission: LevelMissionDef | null | undefined,
): T => {
  if (!mission) {
    return { ...defaults };
  }
  return { ...defaults, ...mission };
};
