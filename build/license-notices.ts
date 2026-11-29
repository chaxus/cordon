/**
 * Build-time third-party notices: emits dist/licenses.txt from the packages this build actually bundles.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const rootDir = fileURLToPath(new URL('..', import.meta.url));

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
export const licenseNotices = (): Plugin => ({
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
