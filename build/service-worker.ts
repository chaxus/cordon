/**
 * Build-time service worker: fills scripts/sw-template.js with a version and the precache list and emits dist/sw.js.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const rootDir = fileURLToPath(new URL('..', import.meta.url));

/**
 * Same-origin files the page head links (manifest, icons) and the icons the manifest lists: unhashed files from
 * public/, read from index.html so the list follows the head without a second copy.
 */
const shellFiles = (): string[] => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const files = new Set<string>();
  for (const [tag] of html.matchAll(/<link\b[^>]*>/g)) {
    const rel = /\brel="([^"]+)"/.exec(tag)?.[1] ?? '';
    const href = /\bhref="(\/[^/"][^"]*)"/.exec(tag)?.[1];
    if (href && /\b(manifest|icon|apple-touch-icon)\b/.test(rel)) files.add(href);
  }
  for (const file of files) {
    if (!file.endsWith('.webmanifest')) continue;
    const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'public', file), 'utf8')) as {
      icons?: { src: string }[];
    };
    for (const icon of manifest.icons ?? []) if (icon.src.startsWith('/')) files.add(icon.src);
  }
  return [...files].sort();
};

/** Emit dist/sw.js at build time: precache entry + dynamic engine closure, styles, and fonts (lazy icons & non-English locales cached on demand via /assets/ cache-first). */
const CORE_CHUNKS = new Set(['index', 'chrome', 'prop-builders', 'level-kit', 'fx-synth']);

export const serviceWorker = (): Plugin => ({
  name: 'cordon-service-worker',
  apply: 'build',
  generateBundle(_options, bundle) {
    const wanted = new Set<string>();
    const queue: string[] = [];
    for (const [file, item] of Object.entries(bundle)) {
      if (!file.startsWith('assets/') || file.endsWith('.map')) continue;
      if (item.type === 'asset') {
        if (file.endsWith('.css') || file.endsWith('.woff2')) wanted.add(file);
      } else if (item.isEntry || CORE_CHUNKS.has(item.name)) {
        queue.push(file);
        // Entry dynamically imports `./engine`; include its dynamic targets so offline boot works.
        if (item.isEntry) {
          for (const dyn of item.dynamicImports) {
            if (dyn.startsWith('assets/')) queue.push(dyn);
          }
        }
      }
    }
    while (queue.length) {
      const file = queue.pop()!;
      if (wanted.has(file)) continue;
      wanted.add(file);
      const item = bundle[file];
      if (item && item.type === 'chunk') {
        for (const imp of item.imports) {
          if (imp.startsWith('assets/') && !wanted.has(imp)) queue.push(imp);
        }
      }
    }
    const shell = shellFiles();
    const assets = [...[...wanted].sort().map((file) => `/${file}`), ...shell];
    // public/ files keep their names across builds, so their bytes go into the version too
    const hash = createHash('sha256').update(assets.join('\n'));
    for (const file of shell) hash.update(fs.readFileSync(path.join(rootDir, 'public', file)));
    const version = hash.digest('hex').slice(0, 12);
    const template = fs.readFileSync(path.resolve(rootDir, 'scripts/sw-template.js'), 'utf8');
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: template
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(assets)),
    });
  },
});
