import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const CHUNK_SIZE_WARNING_LIMIT_KB = 2000;
const DEV_PORT = 5174;
const rootDir = path.dirname(fileURLToPath(import.meta.url));
/** Emit dist/sw.js at build time: precache entry static import closure (including main engine chunk), styles, and fonts (lazy icons cached on demand via /assets/ cache-first). */
const serviceWorker = (): Plugin => ({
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

/** Package directory: package name after the last node_modules in the module path (two segments for @scope). */
const packageDirOf = (id: string): string | null => {
  const at = id.lastIndexOf('/node_modules/');
  if (at < 0) {
    return null;
  }
  const rest = id.slice(at + '/node_modules/'.length).split('/');
  const name = rest[0]?.startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  return name ? id.slice(0, at + '/node_modules/'.length) + name : null;
};

/**
 * Emit dist/licenses.txt at build time: font OFL (src/assets/fonts/OFL.txt) plus full licenses for npm packages
 * bundled in (JS modules and packages @import'd from the entry stylesheet). The list comes from this build's
 * modules, so dependency changes do not need a hand-maintained inventory.
 */
const licenseNotices = (): Plugin => ({
  name: 'cordon-license-notices',
  apply: 'build',
  generateBundle(_options, bundle) {
    const dirs = new Set<string>();
    for (const item of Object.values(bundle)) {
      if (item.type !== 'chunk') {
        continue;
      }
      for (const [id, info] of Object.entries(item.modules)) {
        if (info.renderedLength === 0) {
          // Tree-shaken away; not in the bundle
          continue;
        }
        if (id.startsWith('\0')) {
          // Plugin virtual modules: Vite's own preload helpers count as Vite; others (e.g. CJS wrappers) are not files
          if (id.startsWith('\0vite/')) {
            dirs.add(fs.realpathSync(path.resolve(rootDir, 'node_modules/vite')));
          }
          continue;
        }
        const dir = packageDirOf(id.split('?')[0] ?? id);
        if (dir) {
          dirs.add(fs.realpathSync(dir));
        }
      }
    }
    // Entry stylesheet is inlined via ?inline; packages it @imports (ranui styles/fonts) are not in the module list
    const css = fs.readFileSync(path.resolve(rootDir, 'src/styles.css'), 'utf8');
    for (const [, spec] of css.matchAll(/@import\s+['"]([^'".][^'"]*)['"]/g)) {
      const name = spec?.startsWith('@')
        ? spec.split('/').slice(0, 2).join('/')
        : spec?.split('/')[0];
      if (name) {
        dirs.add(fs.realpathSync(path.resolve(rootDir, 'node_modules', name)));
      }
    }
    const sections = [...dirs]
      .map((dir) => {
        const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
          name: string;
          version: string;
          license?: string;
        };
        const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)([.-]|$)/i.test(f));
        const text = file
          ? fs.readFileSync(path.join(dir, file), 'utf8').trim()
          : `License: ${pkg.license ?? 'unknown'} (no license file in the package)`;
        return `${pkg.name}@${pkg.version}\n${'-'.repeat(60)}\n${text}`;
      })
      .sort();
    const fonts = fs.readFileSync(path.resolve(rootDir, 'src/assets/fonts/OFL.txt'), 'utf8');
    this.emitFile({
      type: 'asset',
      fileName: 'licenses.txt',
      source:
        [
          'Third-party software and fonts in Cordon',
          '='.repeat(60),
          fonts.trim(),
          ...sections,
        ].join('\n\n\n') + '\n',
    });
  },
});

export default defineConfig({
  base: '/',
  plugins: [serviceWorker(), licenseNotices()],
  resolve: {
    alias: {
      three: path.resolve(rootDir, 'src/engine/three/shim.ts'),
    },
  },
  server: { port: DEV_PORT },
  build: {
    chunkSizeWarningLimit: CHUNK_SIZE_WARNING_LIMIT_KB,
    emptyOutDir: true,
    outDir: 'dist',
    rollupOptions: {
      output: {
        // Keep visual quality assets together; split vendor / synth / kit for parse cost.
        manualChunks(id: string): string | undefined {
          if (
            id.includes('/src/shell/') ||
            id.includes('/src/i18n/') ||
            id.includes('@alixex/ranview')
          ) {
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
        },
      },
    },
  },
});
