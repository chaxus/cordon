// 局部曝光的"底子"：1/8 分辨率上 log2 亮度的保边模糊，再和很宽的模糊按 LE_BLEND 混合
// （UE Local Exposure 的 BlurredLuminanceBlend，默认 0.6；ThreeRT 的 post 链同样做法）。
// 保边：邻居的权重乘 exp(−Δ² / 2σ²)，Δ 是它和中心的 log2 亮度差（档）。σ 取 1 档：
// 一盏钠灯和旁边的暗墙差 4–6 档，权重几乎为 0，灯不会把墙"拉亮"成一圈光晕。
const LE_RADIUS = 4;
const LE_SPATIAL = 2.5;   // 空间高斯的 σ（1/8 分辨率的像素）
const LE_RANGE = 1.0;     // 亮度差的 σ（档）
const LE_BLEND = 0.6;
fn leLog(c: vec3f) -> f32 { return log2(max(luma(c), 1e-4)); }
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(tSrc));
  let center = leLog(tSrcAt(in.vUv).rgb);
  var sum = 0.0;
  var ws = 0.0;
  for (var y = -LE_RADIUS; y <= LE_RADIUS; y++) {
    for (var x = -LE_RADIUS; x <= LE_RADIUS; x++) {
      let l = leLog(tSrcAt(in.vUv + vec2f(f32(x), f32(y)) * texel).rgb);
      let d = l - center;
      let w = exp(-f32(x * x + y * y) / (2.0 * LE_SPATIAL * LE_SPATIAL) - d * d / (2.0 * LE_RANGE * LE_RANGE));
      sum += l * w;
      ws += w;
    }
  }
  let edgeAware = sum / ws;
  let wide = leLog(tWideAt(in.vUv).rgb);
  return vec4f(mix(edgeAware, wide, LE_BLEND), 0.0, 0.0, 1.0);
}
