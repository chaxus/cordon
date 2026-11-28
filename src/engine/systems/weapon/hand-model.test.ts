import { describe, expect, it } from 'vitest';
import { buildHand, SUPPORT_HAND, SUPPORT_MAG_HAND } from './hand-model';

describe('hand-model morph topology', () => {
  it('keeps identical vertex counts between SUPPORT_HAND and SUPPORT_MAG_HAND for smooth reload morphing', () => {
    const rest = buildHand(SUPPORT_HAND);
    const mag = buildHand(SUPPORT_MAG_HAND);
    expect(rest.fabric.getAttribute('position')?.count).toBeGreaterThan(0);
    expect(rest.fabric.getAttribute('position')?.count).toBe(
      mag.fabric.getAttribute('position')?.count,
    );
    expect(rest.armor.getAttribute('position')?.count).toBe(
      mag.armor.getAttribute('position')?.count,
    );
  });
});
