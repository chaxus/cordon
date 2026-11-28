import { describe, expect, it } from 'vitest';
import { frameTimes, percentile } from './gpu-timer';

describe('frameTimes', () => {
  it('sums passes of the same name and spans the frame including gaps', () => {
    // 两次 shadow（各 1 ms）、world 2 ms，中间空 0.5 ms
    const ns = (ms: number): bigint => BigInt(Math.round(ms * 1e6));
    const stamps = [ns(10), ns(11), ns(11), ns(12), ns(12.5), ns(14.5)];
    const t = frameTimes(stamps, ['shadow', 'shadow', 'world']);
    expect(t.passes.get('shadow')).toBeCloseTo(2);
    expect(t.passes.get('world')).toBeCloseTo(2);
    expect(t.span).toBeCloseTo(4.5);
  });

  it('skips a pass whose stamps are zero or go backwards', () => {
    const t = frameTimes([0n, 5n, 9_000_000n, 8_000_000n, 1_000_000n, 2_000_000n], ['a', 'b', 'c']);
    expect([...t.passes.keys()]).toEqual(['c']);
    expect(t.span).toBeCloseTo(1);
  });
});

describe('percentile', () => {
  it('takes the nearest rank', () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(xs, 0.5)).toBe(50);
    expect(percentile(xs, 0.95)).toBe(95);
    expect(percentile([], 0.5)).toBeNaN();
  });
});
