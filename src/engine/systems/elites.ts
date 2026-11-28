/**
 * 精英敌人：原有的犬机和鸥机加一个词缀，血多一半，眼睛变成紫色。
 * 这里只有"出不出精英、出哪个词缀"的纯逻辑；词缀的效果在 
 */

export type EliteAffix = 'armored' | 'swift' | 'volatile';

/** 精英的血量倍数。 */
export const ELITE_HP = 1.5;
/** 词缀"迅捷"的移动速度倍数。 */
export const SWIFT_SPEED = 1.35;
/** 词缀"装甲"受到的伤害倍数：犬机打弱点不减，鸥机没有弱点、整体减得少一点。 */
export const ARMOR_LURCHER = 0.5,
  ARMOR_SPOTTER = 0.6;
/** 词缀"易爆"的犬机死时爆炸的半径、伤害（鸥机坠毁本来就会炸，不给这个词缀）。 */
export const VOLATILE_RADIUS = 4.5,
  VOLATILE_DAMAGE = 40;

const AFFIXES: Record<string, readonly EliteAffix[]> = {
  lurcher: ['armored', 'swift', 'volatile'],
  spotter: ['armored', 'swift'],
};

/** 出精英的概率：压力越大越多；每切断一个中继再加 5%。 */
export const eliteChance = (pressure: string, relaysCut: number): number =>
  (pressure === 'hot' ? 0.18 : pressure === 'calm' ? 0.05 : 0.1) + 0.05 * Math.max(0, relaysCut);

/** 掷一次：不出精英返回 null，否则返回词缀。 */
export const rollElite = (type: string, chance: number, rand: () => number): EliteAffix | null => {
  const affixes = AFFIXES[type];
  if (!affixes || rand() >= chance) return null;
  return affixes[Math.floor(rand() * affixes.length)] ?? null;
};

/** 某种敌人能拿的词缀（港务长巡逻的精英犬机也从这里挑）。 */
export const affixesFor = (type: string): readonly EliteAffix[] => AFFIXES[type] ?? [];

/** 给刚出生的敌人套上精英：记下词缀、血量 ×1.5、迅捷的加速。 */
export const applyElite = (
  enemy: { hp?: number; elite?: EliteAffix | null; speedMul?: number },
  affix: EliteAffix,
): void => {
  enemy.elite = affix;
  if (typeof enemy.hp === 'number') enemy.hp *= ELITE_HP;
  enemy.speedMul = affix === 'swift' ? SWIFT_SPEED : 1;
};
