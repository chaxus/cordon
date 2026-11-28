
struct U {
  expo: vec4f,      // x 手动曝光，y key，z 最小自动曝光，w 最大
  misc: vec4f,      // x 自动曝光开关，y near，z far，w 时间
  cam: vec4f,       // x tanHalfX，y tanHalfY，z 宽高比（tanX / tanY），w farZ
  res: vec4f,       // x 半分辨率宽，y 高，z 全分辨率宽，w 高
  camWorld: mat4x4f,
  invViewProj: mat4x4f,   // GL 裁剪空间（z ∈ [−1, 1]）
  prevViewProj: mat4x4f,
  shadowMat: mat4x4f,     // 远级阴影的 WebGPU 裁剪矩阵
  camPos: vec4f,    // w 有阴影
  sunRad: vec4f,    // w 体积光最大距离
  amb: vec4f,       // w sigma
  sunDir: vec4f,    // w 远景雾
  hor: vec4f,       // w 室内灰尘
  horAway: vec4f,   // w AO 半径
  boxMin: vec4f,    // w AO 强度
  boxMax: vec4f,    // w AO 混合强度
  sunCol: vec4f,    // w AO 开关
  g1: vec4f,        // x 体积光开关，yz 太阳屏幕 uv（GL），w 太阳可见权重
  g2: vec4f,        // bloom, dirt, streak, flare
  g3: vec4f,        // 色差，暗角，受伤，低血量
  g4: vec4f,        // 开镜，闪光，渐隐，饱和度
  g5: vec4f,        // AgX 混合，快门，bloom 上采样混合，雷电
  fin: vec4f,       // 颗粒，锐化，FXAA，保留
  opt: vec4f,       // x 体积光步数，y 平面反射开关（>0.5 时跳过地面重复 SSR），z 室内盒数量（0..4），w 保留
  boxes: array<vec4f, 8>, // 最多 4 个室内盒：[2i] = min, [2i+1] = max
};
struct P { a: vec4f, b: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var linS: sampler;
@group(0) @binding(2) var nearS: sampler;
@group(0) @binding(3) var<uniform> pu: P;
