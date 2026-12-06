/**
 * Build-time WGSL minifier for `?raw` shader imports.
 *
 * Strips block/line comments, leading/trailing indentation, and empty lines during production
 * builds (`apply: 'build'`). Dev mode keeps untouched WGSL so compiler line numbers stay 1:1.
 * WGSL has no string literals, so comment stripping is syntactically exact.
 */
import type { Plugin } from 'vite';

/** Strip WGSL comments and redundant whitespace while preserving newline-delimited statements. */
export function minifyWgsl(source: string): string {
  const noBlock = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const noLine = noBlock.replace(/\/\/[^\n\r]*/g, '');
  const lines: string[] = [];
  for (const raw of noLine.split(/\r?\n/)) {
    const trimmed = raw.trim().replace(/[ \t]{2,}/g, ' ');
    if (trimmed.length > 0) {
      lines.push(trimmed);
    }
  }
  return lines.join('\n');
}

export const wgslMinify = (): Plugin => ({
  name: 'cordon-wgsl-minify',
  apply: 'build',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('.wgsl?raw')) {
      return null;
    }
    // Vite's ?raw loader hasn't wrapped the file yet when enforce: 'pre' runs on the raw module,
    // or if another plugin already exported `export default "..."`, decode and re-minify cleanly.
    if (/^\s*export\s+default\s+"/.test(code)) {
      const match = /^\s*export\s+default\s+("(?:\\.|[^"\\])*");?\s*$/.exec(code);
      if (!match?.[1]) return null;
      const decoded = JSON.parse(match[1]) as string;
      return {
        code: `export default ${JSON.stringify(minifyWgsl(decoded))};`,
        map: null,
      };
    }
    return {
      code: minifyWgsl(code),
      map: null,
    };
  },
});
