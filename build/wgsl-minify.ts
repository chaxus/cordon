/**
 * Build-time WGSL minifier for `?raw` shader imports backed by `wgslender` (WASM WGSL parser).
 *
 * Uses a real WGSL parser instead of regexes so nested block comments, `//` inside block comments,
 * and token boundaries are handled per the WGSL spec. Runs only during `vite build` (`apply: 'build'`)
 * so dev/test keep untouched WGSL with 1:1 compiler line numbers.
 */
import type { Plugin } from 'vite';
import { initialize, minify } from 'wgslender';

let ready: Promise<void> | null = null;

export const ensureWgslender = (): Promise<void> => {
  if (!ready) ready = initialize();
  return ready;
};

/**
 * Minify a WGSL source or partial fragment using `wgslender`'s parser.
 * Keeps identifiers and declarations intact (`minifyIdentifiers: false`, `treeShaking: false`)
 * because Cordon composes many `.wgsl?raw` partials at runtime.
 */
export async function minifyWgsl(source: string): Promise<string> {
  await ensureWgslender();
  const result = minify(source, {
    minifyWhitespace: true,
    minifyIdentifiers: false,
    minifySyntax: false,
    treeShaking: false,
  });
  if (result.errors.length > 0) {
    const first = result.errors[0]!;
    throw new Error(`wgslender parse error at ${first.line}:${first.column}: ${first.message}`);
  }
  return result.code;
}

export const wgslMinify = (): Plugin => ({
  name: 'cordon-wgsl-minify',
  apply: 'build',
  async buildStart() {
    await ensureWgslender();
  },
  async transform(code, id) {
    if (!id.endsWith('.wgsl?raw') && !id.endsWith('.wesl?static')) {
      return null;
    }
    const rawMatch = /^\s*export\s+default\s+("(?:\\.|[^"\\])*");?\s*$/.exec(code);
    if (rawMatch?.[1]) {
      const decoded = JSON.parse(rawMatch[1]) as string;
      return {
        code: `export default ${JSON.stringify(await minifyWgsl(decoded))};`,
        map: null,
      };
    }
    const weslMatch =
      /^\s*export\s+const\s+wgsl\s*=\s*("(?:\\.|[^"\\])*");?\s*export\s+default\s+wgsl;?\s*$/.exec(
        code,
      );
    if (weslMatch?.[1]) {
      const decoded = JSON.parse(weslMatch[1]) as string;
      return {
        code: `export const wgsl = ${JSON.stringify(await minifyWgsl(decoded))};\nexport default wgsl;`,
        map: null,
      };
    }
    return {
      code: await minifyWgsl(code),
      map: null,
    };
  },
});
