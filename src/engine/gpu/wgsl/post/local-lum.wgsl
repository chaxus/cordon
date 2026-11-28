// 局部曝光可分离保边模糊第 2 步（纵向 9-tap，接在 local-lum-h 之后）：从 9×9（81 tap）降为 9+9（18 tap），
// 再与很宽的模糊按 LE_BLEND 混合，输出 r16float。
const LE_RADIUS = 4;
const LE_SPATIAL = 2.5;   // 空间高斯的 σ（1/8 分辨率的像素）
const LE_RANGE = 1.0;     // 亮度差的 σ（档）
const LE_BLEND = 0.6;
fn leLog(c: vec3f) -> f32 { return log2(max(luma(c), 1e-4)); }
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(tSrc));
  let center = tSrcAt(in.vUv).r;
  var sum = 0.0;
  var ws = 0.0;
  for (var y = -LE_RADIUS; y <= LE_RADIUS; y++) {
    let l = tSrcAt(in.vUv + vec2f(0.0, f32(y) * texel.y)).r;
    let d = l - center;
    let w = exp(-f32(y * y) / (2.0 * LE_SPATIAL * LE_SPATIAL) - d * d / (2.0 * LE_RANGE * LE_RANGE));
    sum += l * w;
    ws += w;
  }
  let edgeAware = sum / ws;
  let wide = leLog(tWideAt(in.vUv).rgb);
  return vec4f(mix(edgeAware, wide, LE_BLEND), 0.0, 0.0, 1.0);
}
