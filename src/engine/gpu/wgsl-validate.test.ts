import { parseWgsl, reflectWgsl } from 'ranlexer/wgsl';
import { beforeAll, describe, expect, it } from 'vitest';
import { link } from 'wesl';
import { initialize, validate } from 'wgslender';
import { FROXEL_INJECT_SHADER, FROXEL_U_FLOATS } from './froxel';
import { allShaderSources } from './shader-sources';
import froxelInjectReflected from './wgsl/post/froxel-inject.wesl?reflect';

describe('WGSL static compilation & semantic validation (wgslender)', () => {
  beforeAll(async () => {
    await initialize();
  });

  it('validates every assembled f32 shader with zero errors', () => {
    const shaders = allShaderSources(false);
    expect(shaders.length).toBeGreaterThan(20);
    const failures: string[] = [];
    for (const { label, code } of shaders) {
      const res = validate(code);
      if (!res.valid) {
        const msgs = res.diagnostics
          .filter((d) => d.severity === 'error')
          .map((d) => `  L${d.line}:${d.column} ${d.message}`)
          .join('\n');
        failures.push(`[${label}] (${res.errorCount} errors)\n${msgs}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('validates every assembled f16 shader with zero errors', () => {
    const shaders = allShaderSources(true);
    const failures: string[] = [];
    for (const { label, code } of shaders) {
      const res = validate(code);
      if (!res.valid) {
        const msgs = res.diagnostics
          .filter((d) => d.severity === 'error')
          .map((d) => `  L${d.line}:${d.column} ${d.message}`)
          .join('\n');
        failures.push(`[${label}] (${res.errorCount} errors)\n${msgs}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('links WESL modules at build time with DCE and produces valid WGSL', async () => {
    expect(FROXEL_INJECT_SHADER).not.toMatch(/^\s*import\s+/m);
    expect(FROXEL_INJECT_SHADER).toContain('fn horizonColorP');
    expect(FROXEL_INJECT_SHADER).toContain('fn skyToSunP');

    const linked = await link({
      rootModuleName: 'main',
      weslSrc: {
        'main.wesl': `
          import package::util::usedHelper;
          @compute @workgroup_size(1)
          fn main() {
            let v = usedHelper(1.0);
            _ = v;
          }
        `,
        'util.wesl': `
          fn usedHelper(x: f32) -> f32 { return x * 2.0; }
          fn unusedDeadHelper(x: f32) -> f32 { return x * 999.0; }
        `,
      },
    });
    const code = linked.dest;
    expect(code).toContain('fn usedHelper');
    expect(code).not.toContain('unusedDeadHelper');
    const res = validate(code);
    expect(res.valid).toBe(true);
  });

  it('reflects FroxelU layout and bindings via ranlexer/wgsl and ?reflect extension', () => {
    const reflection = reflectWgsl(parseWgsl(FROXEL_INJECT_SHADER));
    const froxelU = reflection.structs['FroxelU'];
    expect(froxelU).toBeDefined();
    expect(froxelU?.size).toBe(FROXEL_U_FLOATS * 4);
    expect(reflection.entryPoints.map((e) => e.name)).toContain('cs_inject');

    expect(froxelInjectReflected.structs['FroxelU']?.size).toBe(FROXEL_U_FLOATS * 4);
    expect(froxelInjectReflected.bindings.length).toBeGreaterThan(0);
    expect(validate(froxelInjectReflected.code).valid).toBe(true);
  });
});
