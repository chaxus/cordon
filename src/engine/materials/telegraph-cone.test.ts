import { describe, expect, it } from 'vitest';
import { ShaderMaterial } from 'three';

import { createTelegraphConeMaterial } from './telegraph-cone';

describe('telegraph cone material', () => {
  it('builds a ShaderMaterial with uColor / uGain uniforms', () => {
    const mat = createTelegraphConeMaterial({
      color: [0.2, 0.8, 1],
      gain: 0.7,
    });
    expect(mat).toBeInstanceOf(ShaderMaterial);
    expect(mat.name).toBe('telegraph-cone');
    expect(mat.uniforms['uGain']?.value).toBe(0.7);
    expect(mat.uniforms['uColor']?.value.r).toBeCloseTo(0.2, 5);
    // 渲染器靠这个标记画预警锥；每个敌人用的是克隆，标记要跟着复制
    expect(mat.userData['gpuSpec']).toBe('telegraph');
    expect(mat.clone().userData['gpuSpec']).toBe('telegraph');
    mat.dispose();
  });
});
