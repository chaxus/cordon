import { describe, expect, it } from 'vitest';
import { aiEvalFocus, isAiEval } from './ai-eval-mode';

describe('ai-eval-mode', () => {
  it('isAiEval 只认 aieval=1', () => {
    expect(isAiEval(undefined)).toBe(false);
    expect(isAiEval({})).toBe(false);
    expect(isAiEval({ aieval: '' })).toBe(false);
    expect(isAiEval({ aieval: '1' })).toBe(true);
    expect(isAiEval({ aieval: '0' })).toBe(false);
    expect(isAiEval({ aieval: 'lurcher' })).toBe(false);
  });

  it('aiEvalFocus 默认扑击机，只有 spotter 才换', () => {
    expect(aiEvalFocus({})).toBe('lurcher');
    expect(aiEvalFocus({ aifocus: 'lurcher' })).toBe('lurcher');
    expect(aiEvalFocus({ aifocus: 'both' })).toBe('lurcher');
    expect(aiEvalFocus({ aifocus: 'spotter' })).toBe('spotter');
  });
});
