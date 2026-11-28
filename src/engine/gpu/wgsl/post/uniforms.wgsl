
struct U {
  expo: vec4f,      // x manual exposure, y key, z min auto exposure, w max
  misc: vec4f,      // x auto exposure on/off, y near, z far, w time
  cam: vec4f,       // x tanHalfX, y tanHalfY, z aspect (tanX / tanY), w farZ
  res: vec4f,       // x half-res width, y height, z full-res width, w height
  camWorld: mat4x4f,
  invViewProj: mat4x4f,   // GL clip space (z ∈ [−1, 1])
  prevViewProj: mat4x4f,
  shadowMat: mat4x4f,     // far cascade WebGPU clip matrix
  camPos: vec4f,    // w has shadows
  sunRad: vec4f,    // w volumetric max distance
  amb: vec4f,       // w sigma
  sunDir: vec4f,    // w far haze
  hor: vec4f,       // w interior dust
  horAway: vec4f,   // w AO radius
  boxMin: vec4f,    // w AO intensity
  boxMax: vec4f,    // w AO blend strength
  sunCol: vec4f,    // w AO on/off
  g1: vec4f,        // x volumetrics on, yz sun screen uv (GL), w sun visibility weight
  g2: vec4f,        // bloom, dirt, streak, flare
  g3: vec4f,        // chromatic aberration, vignette, damage, low health
  g4: vec4f,        // ADS, flash, fade, saturation
  g5: vec4f,        // AgX mix, shutter, bloom upsample mix, thunder
  fin: vec4f,       // grain, sharpen, FXAA
};
struct P { a: vec4f, b: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var linS: sampler;
@group(0) @binding(2) var nearS: sampler;
@group(0) @binding(3) var<uniform> pu: P;