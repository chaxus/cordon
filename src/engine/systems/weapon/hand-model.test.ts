import { describe, expect, it } from 'vitest';
import {
  buildArmSegment,
  buildHand,
  SUPPORT_HAND,
  SUPPORT_MAG_HAND,
  SUPPORT_RACK_HAND,
  SUPPORT_SLAP_HAND,
} from './hand-model';

describe('hand-model morph topology', () => {
  it('keeps identical vertex counts across all 4 support hand poses (with and without sleeves)', () => {
    for (const includeSleeve of [true, false]) {
      const rest = buildHand(SUPPORT_HAND, undefined, includeSleeve);
      const mag = buildHand(SUPPORT_MAG_HAND, undefined, includeSleeve);
      const slap = buildHand(SUPPORT_SLAP_HAND, undefined, includeSleeve);
      const rack = buildHand(SUPPORT_RACK_HAND, undefined, includeSleeve);

      const fabCount = rest.fabric.getAttribute('position')?.count ?? 0;
      const armCount = rest.armor.getAttribute('position')?.count ?? 0;
      expect(fabCount).toBeGreaterThan(0);
      expect(armCount).toBeGreaterThan(0);

      for (const pose of [mag, slap, rack]) {
        expect(pose.fabric.getAttribute('position')?.count).toBe(fabCount);
        expect(pose.armor.getAttribute('position')?.count).toBe(armCount);
      }
    }
  });

  it('builds valid detached arm sleeve segments along +Y with optional ribbed cuff', () => {
    const upper = buildArmSegment(0.28, 0.052, 0.044, false);
    const lower = buildArmSegment(0.26, 0.044, 0.035, true);
    const upperPos = upper.getAttribute('position');
    const lowerPos = lower.getAttribute('position');
    expect(upperPos?.count ?? 0).toBeGreaterThan(0);
    expect(lowerPos?.count ?? 0).toBeGreaterThan(upperPos?.count ?? 0);
    expect(upper.getAttribute('normal')?.count).toBe(upperPos?.count);
    expect(lower.getAttribute('normal')?.count).toBe(lowerPos?.count);
    expect(lower.getAttribute('color')?.count).toBe(lowerPos?.count);
  });
});
