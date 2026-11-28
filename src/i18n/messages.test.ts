import { describe, expect, it } from 'vitest';

import { en, zh, type MessageKey } from './messages';

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

const placeholders = (text: string): string[] => {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER)) {
    const name = match[1];
    if (name !== undefined) {
      found.add(name);
    }
  }
  return [...found].sort();
};

describe('i18n catalog', () => {
  const enKeys = Object.keys(en) as MessageKey[];
  const zhKeys = Object.keys(zh) as Array<keyof typeof zh>;

  it('keeps en and zh key sets identical', () => {
    expect([...zhKeys].map(String).sort()).toEqual([...enKeys].map(String).sort());
  });

  it('has non-empty values in both locales', () => {
    for (const key of enKeys) {
      expect(en[key].trim().length, `en.${key}`).toBeGreaterThan(0);
      const zhValue = zh[key as keyof typeof zh];
      if (typeof zhValue !== 'string') {
        expect.fail(`zh.${key} missing`);
        continue;
      }
      expect(zhValue.trim().length, `zh.${key}`).toBeGreaterThan(0);
    }
  });

  it('keeps interpolation placeholders in parity', () => {
    for (const key of enKeys) {
      const zhValue = zh[key as keyof typeof zh];
      if (typeof zhValue !== 'string') {
        expect.fail(`zh.${key} missing`);
        continue;
      }
      expect(placeholders(zhValue), `zh.${key}`).toEqual(placeholders(en[key]));
    }
  });

  it('only keeps chrome.lang* and ui.* keys', () => {
    for (const key of enKeys) {
      const ok = key.startsWith('chrome.lang') || key.startsWith('ui.');
      expect(ok, key).toBe(true);
    }
  });
});
