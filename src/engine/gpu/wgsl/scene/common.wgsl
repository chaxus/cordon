const PI = 3.141592653589793;
const MAX_POINT_LIGHTS = 16u;

struct PointLight { posRange: vec4f, colorDecay: vec4f };
struct Frame {
  viewProj: mat4x4f,
  camPos: vec4f,
  sunDir: vec4f,      // xyz 指向太阳，w 强度
  sunColor: vec4f,
  env: vec4f,         // x 室外环境强度（scene.environmentIntensity），y 室内探针默认强度，z 本 pass 用室内探针，w 最大 lod
  envAux: vec4f,      // x 有天空环境图，y 有室内探针，z 正在拍室内探针（室内材质不取环境光），w −1 = 镜像视图
  lvp0: mat4x4f,
  lvp1: mat4x4f,
  misc: vec4f,        // x 级联分界距离，y 是否采样阴影，z 时间，w 点光源数
  shadowExtent: vec4f, // x 近级宽（米），y 远级宽，z 深度跨度（米）
  points: array<PointLight, 16>,
  view: mat4x4f,      // 视图矩阵（自定义材质的公告板等要相机右 / 上方向）
  screen: vec4f,      // x 目标像素高，y 投影矩阵 [5]（一像素在距离 1 处的世界尺寸 = 2 / (y · x)）
};
// 256 字节（动态偏移步长）
struct Obj {
  model: mat4x4f,
  n0: vec4f, n1: vec4f, n2: vec4f,   // 法线矩阵（model 3×3 的逆转置）
  color: vec4f,                      // rgb 线性（three 的 diffuse），a 不透明度
  emissive: vec4f,                   // rgb 自发光，w aoMapIntensity
  params: vec4f,                     // x 粗糙度，y 金属度，z 标志位，w alphaTest
  uv0: vec4f,                        // 贴图 uv 变换第一行；w normalScale.x
  uv1: vec4f,                        // 第二行；w normalScale.y
  slWetP: vec4f,                     // decals uSlWetP：x 变暗，y 湿时粗糙度倍数，z 竖直流痕，w 水珠
  slMacro: vec4f,                    // uSlMacro：x 反照率起伏，y 粗糙度起伏，z 频率，w 污渍
  slMisc: vec4f,                     // x 三平面缩放（uSlUv.z），y 室内湿润系数（uSlX.x），z SL_TINT，w 补丁标志位
  slWet: vec4f,                      // x 全局湿润（uSlWet）
};
struct Skin { bind: mat4x4f, bindInv: mat4x4f, bones: array<mat4x4f> };

const FLAG_VERTEX_COLORS = 1u;
const FLAG_UNLIT = 2u;
const FLAG_RECEIVE_SHADOW = 4u;
const FLAG_MAP = 8u;
const FLAG_NORMAL_MAP = 16u;
const FLAG_ROUGH_MAP = 32u;
const FLAG_METAL_MAP = 64u;
const FLAG_AO_MAP = 128u;
const FLAG_DOUBLE_SIDED = 256u;
const FLAG_BACK_SIDE = 512u;
const FLAG_INTERIOR = 1024u;
const FLAG_RIFLE = 2048u;
const SL_ON = 1u;
const SL_TRIPLANAR = 2u;
const SL_FX = 4u;
const SL_ACUT = 8u;

@group(3) @binding(0) var<storage, read> skin: Skin;

struct VIn {
  @location(0) pos: vec3f,
  @location(1) nrm: vec3f,
  @location(2) uv: vec2f,
  @location(3) col: vec3f,
};

fn flagsOf(o: Obj) -> u32 { return u32(o.params.z); }
fn slBitsOf(o: Obj) -> u32 { return u32(o.slMisc.w); }
fn normalMatOf(o: Obj) -> mat3x3f { return mat3x3f(o.n0.xyz, o.n1.xyz, o.n2.xyz); }
fn model3Of(o: Obj) -> mat3x3f { return mat3x3f(o.model[0].xyz, o.model[1].xyz, o.model[2].xyz); }

// three 蒙皮：bindMatrixInverse · Σ wᵢ·boneᵢ · bindMatrix
fn skinMatrix(si: vec4f, sw: vec4f) -> mat4x4f {
  let m = skin.bones[u32(si.x)] * sw.x + skin.bones[u32(si.y)] * sw.y
        + skin.bones[u32(si.z)] * sw.z + skin.bones[u32(si.w)] * sw.w;
  return skin.bindInv * m * skin.bind;
}
