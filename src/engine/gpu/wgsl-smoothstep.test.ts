import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintWgsl, parseWgsl } from 'ranlexer/wgsl';
import { describe, expect, it } from 'vitest';
import { allShaderSources } from './shader-sources';

const wgslRoot = fileURLToPath(new URL('./wgsl', import.meta.url));

const walkWgsl = (dir: string): string[] => {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkWgsl(full));
    else if (entry.name.endsWith('.wgsl') || entry.name.endsWith('.wesl')) out.push(full);
  }
  return out.sort();
};

/**
 * AST-based WGSL static lint powered by `ranlexer/wgsl`:
 * - `no-reverse-smoothstep`: WGSL specifies undefined behavior when `smoothstep(low, high, x)` has `low >= high`.
 * - `no-struct-shadowing`: local declarations shadowing module-scope structs break Tint type resolution.
 * - `no-duplicate-binding`: catches duplicate `@group/@binding` slots across assembled modules.
 */
describe('WGSL static lint & smoothstep guard (ranlexer/wgsl)', () => {
  it('passes ranlexer/wgsl AST lint across every .wgsl / .wesl source file', () => {
    const files = walkWgsl(wgslRoot);
    expect(files.length).toBeGreaterThan(20);
    const violations: string[] = [];
    for (const file of files) {
      const rel = path.relative(wgslRoot, file);
      const src = fs.readFileSync(file, 'utf8');
      const diags = lintWgsl(parseWgsl(src));
      for (const d of diags) {
        violations.push(`${rel}:${d.line}:${d.column} [${d.rule}] ${d.message}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('passes ranlexer/wgsl AST lint across every assembled f32 and f16 shader', () => {
    const violations: string[] = [];
    for (const f16 of [false, true]) {
      for (const { label, code } of allShaderSources(f16)) {
        const diags = lintWgsl(parseWgsl(code));
        for (const d of diags) {
          violations.push(
            `[${label} ${f16 ? 'f16' : 'f32'}] L${d.line}:${d.column} [${d.rule}] ${d.message}`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
