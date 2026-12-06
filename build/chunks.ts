/**
 * Chunk split: keep visual quality assets together; split the shell, synth, level kit and prop builders for parse cost.
 */
export const manualChunks = (id: string): string | undefined => {
  // Keep non-English locale catalogs as tiny on-demand lazy chunks rather than bundling them into chrome.
  if (id.includes('/src/i18n/locales/') && !id.endsWith('/locales/en.ts')) {
    return undefined;
  }
  if (id.includes('/src/shell/') || id.includes('/src/i18n/') || id.includes('@alixex/ranview')) {
    return 'chrome';
  }
  if (id.includes('/systems/fx-synth')) {
    return 'fx-synth';
  }
  if (id.includes('/world/level-kit')) {
    return 'level-kit';
  }
  if (
    id.includes('/props/portable/') ||
    id.includes('/props/structures/') ||
    id.includes('/props/machines/') ||
    id.includes('/props/kit.ts')
  ) {
    return 'prop-builders';
  }
  return undefined;
};
