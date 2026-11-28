
struct Sky {
  invViewRot: mat4x4f,   // (ndc.x, ndc.y, 1, 1) → 世界方向（未归一化）
  sunDir: vec4f,         // w 时间
  zen: vec4f,            // w uEnv（环境捕获：无日盘，地平线下偏暗）
  hor: vec4f,            // w 闪电强度
  horAway: vec4f,
  sunCol: vec4f,
  flashDir: vec4f,
  // 天气（gpu/sky.ts SkyParams）：x 云量偏移（正数云更多），y 阴天（0..1：压成一层灰云、遮住日盘），
  // z 落日暖色的倍数，w 未用。默认 (0, 0, 1, 0)，此时天空和加这几个参数之前一模一样
  weather: vec4f,
  // 晴空部分的色调倍数（rgb），默认 1
  tint: vec4f,
};
@group(0) @binding(0) var<uniform> sky: Sky;
@group(0) @binding(1) var tNoise: texture_2d<f32>;
@group(0) @binding(2) var noiseSamp: sampler;

