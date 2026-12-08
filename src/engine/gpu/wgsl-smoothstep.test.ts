import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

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

const parseNumericLiteral = (raw: string): number | null => {
  const trimmed = raw.trim().replace(/[fh]$/, '');
  if (!/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
};

/**
 * WGSL specifies undefined behavior when `smoothstep(low, high, x)` has `low >= high`
 * (and newer Tint rejects constant-evaluated reverse edges at compile time).
 * Fast unit-test guard so regressions are caught in milliseconds without waiting for e2e.
 */
describe('WGSL smoothstep edge ordering', () => {
  it('never calls smoothstep(low, high, x) with numeric literal low >= high', () => {
    const violations: string[] = [];
    for (const file of walkWgsl(wgslRoot)) {
      const rel = path.relative(wgslRoot, file);
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      for (const [idx, rawLine] of lines.entries()) {
        const line = rawLine.replace(/\/\/.*$/, '');
        for (const match of line.matchAll(/\bsmoothstep\(\s*([^,]+),\s*([^,]+),/g)) {
          const low = parseNumericLiteral(match[1] ?? '');
          const high = parseNumericLiteral(match[2] ?? '');
          if (low !== null && high !== null && low >= high) {
            violations.push(
              `${rel}:${idx + 1} -> smoothstep(${match[1]?.trim()}, ${match[2]?.trim()}, ...)`,
            );
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('never uses obvious runtime reverse-edge patterns (x + d, x - d) or (x, x * k < 1)', () => {
    const violations: string[] = [];
    for (const file of walkWgsl(wgslRoot)) {
      const rel = path.relative(wgslRoot, file);
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      for (const [idx, rawLine] of lines.entries()) {
        const line = rawLine.replace(/\/\/.*$/, '');
        for (const match of line.matchAll(/\bsmoothstep\(\s*([^,]+),\s*([^,]+),/g)) {
          const a = (match[1] ?? '').trim();
          const b = (match[2] ?? '').trim();
          // Pattern 1: smoothstep(x, x * k, ...) where 0 < k < 1
          const scaled = new RegExp(
            `^${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\*\\s*(0\\.\\d+)$`,
          );
          if (scaled.test(b)) {
            violations.push(`${rel}:${idx + 1} -> smoothstep(${a}, ${b}, ...)`);
          }
          // Pattern 2: smoothstep(base + delta, base, ...) or smoothstep(base + delta, base - delta, ...)
          const plusMatch = /^([a-zA-Z_][\w.]*)\s*\+\s*([a-zA-Z0-9_.* ]+)$/.exec(a);
          if (plusMatch && (b === plusMatch[1] || b.startsWith(`${plusMatch[1]} -`))) {
            violations.push(`${rel}:${idx + 1} -> smoothstep(${a}, ${b}, ...)`);
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
