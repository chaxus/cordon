/**
 * Build-time service worker: fills scripts/sw-template.js with a version and the precache list and emits dist/sw.js.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const rootDir = fileURLToPath(new URL('..', import.meta.url));

/** Emit dist/sw.js at build time: precache entry static import closure (including main engine chunk), styles, and fonts (lazy icons cached on demand via /assets/ cache-first). */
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
      } else if (item.isEntry || item.name === 'index') {
        queue.push(file);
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
    const assets = [...wanted].sort().map((file) => `/${file}`);
    const version = createHash('sha256').update(assets.join('\n')).digest('hex').slice(0, 12);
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
