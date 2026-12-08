import { describe, expect, it } from 'vitest';
import { minifyWgsl } from './wgsl-minify';

describe('minifyWgsl (wgslender)', () => {
  it('strips comments, nested block comments, and redundant whitespace safely', async () => {
    const input = `
      // Line comment with /* fake block start
      /* Outer /* nested */ comment */
      fn   foo(x: f32) -> f32 { // inline comment
        let/*inline*/y = x * 2.0;
        return y;
      }
    `;
    const out = await minifyWgsl(input);
    expect(out).not.toContain('Line comment');
    expect(out).not.toContain('Outer');
    expect(out).toContain('fn foo(x:f32)->f32');
    expect(out).toContain('let y=x*2.0;');
  });

  it('preserves enable directives and division operators', async () => {
    const input = `
      enable f16;
      const INV = 1.0 / 2.0; // half
    `;
    const out = await minifyWgsl(input);
    expect(out).toContain('enable f16;');
    expect(out).toContain('1.0/2.0');
  });
});
