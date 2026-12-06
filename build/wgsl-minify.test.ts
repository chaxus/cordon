import { describe, expect, it } from 'vitest';
import { minifyWgsl } from './wgsl-minify';

describe('minifyWgsl', () => {
  it('strips line comments, block comments, indentation, and blank lines', () => {
    const input = `
      // Leading comment
      /* Multi-line
         block comment */
      fn   foo(x: f32) -> f32 { // inline comment
        let  y = x * 2.0; /* trailing */

        return y;
      }
    `;
    expect(minifyWgsl(input)).toBe('fn foo(x: f32) -> f32 {\nlet y = x * 2.0;\nreturn y;\n}');
  });

  it('preserves preprocessor/enable directives and WGSL division operators', () => {
    const input = `
      enable f16;
      const INV = 1.0 / 2.0; // half
    `;
    expect(minifyWgsl(input)).toBe('enable f16;\nconst INV = 1.0 / 2.0;');
  });
});
