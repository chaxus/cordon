import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const CHUNK_SIZE_WARNING_LIMIT_KB = 2000;
const DEV_PORT = 5174;
const rootDir = path.dirname(fileURLToPath(import.meta.url));
/** 构建时输出 dist/sw.js：把入口及其静态依赖（含引擎主分包）、样式和字体写进预缓存清单（懒加载图标由 /assets/ 缓存优先按需缓存）。 */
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

/** 包所在目录：模块路径里最后一个 node_modules 之后的包名（带 @scope 的取两段）。 */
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
 * 构建时输出 dist/licenses.txt：字体的 OFL（src/assets/fonts/OFL.txt），加上打进包里的 npm 包（JS 模块和入口样式表 @import 的包）的许可全文。
 * 清单从本次构建的模块里取，依赖增减时不用手动维护。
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
          // 被摇树摇掉了，没打进包
          continue;
        }
        if (id.startsWith('\0')) {
          // 插件生成的虚拟模块：Vite 自己的 preload 辅助代码算 Vite 的，其余（如 CommonJS 包装）不是文件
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
    // 入口样式表以 ?inline 内联进 JS，它 @import 的包（ranui 的样式和字体）不在模块清单里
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
