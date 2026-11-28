// 枪口焰（systems/weapon/muzzle-flash.ts）：aType 选形状，加法混合，亮度乘 uInt（开火瞬间约 9.5，按平方根衰减到 0）。
// 每股火是一条会弯、边缘被噪声撕开的火舌：中线白热，往外经橙到暗红；
// uSeed 每发换一组噪声，所以每一发的火舌弯法、长短、裂口都不一样。
struct FOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) kind: f32 };
@vertex fn vs_main(v: VIn, @location(4) aType: f32) -> FOut {
  var o: FOut;
  o.uv = v.uv;
  o.kind = aType;
  o.clip = frame.viewProj * (obj.model * vec4f(v.pos, 1.0));
  return o;
}

// 二维值噪声：格点上的随机值做平滑插值；uSeed 平移格点，每发一组
fn lattice(p: vec2f) -> f32 {
  let q = p + vec2f(cu.uSeed * 1.37, cu.uSeed * 0.71);
  return fract(sin(dot(floor(q), vec2f(41.3, 289.1))) * 15731.743);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  let a = lattice(i);
  let b = lattice(i + vec2f(1.0, 0.0));
  let c = lattice(i + vec2f(0.0, 1.0));
  let d = lattice(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
}
fn fbm(p: vec2f) -> f32 {
  return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.3 + 3.1) + 0.15 * vnoise(p * 5.1 + 7.7);
}

// 温度 0..1 → 颜色：暗红 → 橙 → 黄白
fn heat(t: f32) -> vec3f {
  let ember = vec3f(0.7, 0.12, 0.02);
  let flame = vec3f(1.0, 0.45, 0.08);
  let white = vec3f(1.0, 0.94, 0.82);
  return mix(mix(ember, flame, smoothstep(0.0, 0.45, t)), white, smoothstep(0.5, 0.95, t));
}

// 一条火舌：x 横向 −1..1，y 从根 0 到尖 1；返回（亮度，温度）。
// 先让中线随噪声弯一点，再按到中线的距离画：轮廓边缘硬、被噪声啃出缺口，中线一条白热的芯。
fn tongue(x: f32, y: f32, width: f32, lane: f32) -> vec2f {
  let bend = (vnoise(vec2f(y * 2.6, lane * 5.0)) - 0.5) * 0.7 * y;
  let d = abs(x - bend);
  let n = fbm(vec2f((x - bend) * 3.0 + lane * 9.0, y * 5.5));
  // 宽度封顶在方片半宽以内，免得被方片边缘切成直线
  let w = min(width * pow(max(1.0 - y, 0.0), 0.75) * (0.55 + 0.9 * n), 0.95);
  let body = 1.0 - smoothstep(w * 0.78, w, d);
  let core = 1.0 - smoothstep(0.0, w * 0.45, d);
  let tip = 1.0 - smoothstep(0.55 + 0.35 * n, 1.0, y);
  let root = smoothstep(0.0, 0.05, y);
  return vec2f(body * tip * root, mix(0.3, 1.0, core) * (1.0 - 0.55 * y));
}

@fragment fn fs_main(in: FOut) -> @location(0) vec4f {
  let p = in.uv * 2.0 - 1.0;
  var f = vec2f(0.0);
  if (in.kind < 0.5) {
    // 前锥：短、窄
    f = tongue(p.x, in.uv.y, 0.6, 0.0);
  } else if (in.kind < 1.5) {
    // 两侧的主火舌：方片按 uJet 的上限 1.2 做长，长短跟着 uJet；左右两股的 aType 差 0.2，噪声取不同的一道
    let y = in.uv.y * 1.2 / max(cu.uJet, 0.3);
    f = tongue(p.x, y, 0.8, in.kind * 10.0);
  } else if (in.kind < 2.5) {
    // 斜上方的小火舌（制退器上排的孔）：更短、更淡
    let y = in.uv.y / max(cu.uJet * 0.8, 0.3);
    f = tongue(p.x, y, 0.65, in.kind * 10.0);
    f.x *= 0.6;
  } else if (in.kind < 3.5) {
    // 核心：有理函数的尖峰（中间很亮、往外拖一条长尾），减去边缘处的值让方片边上正好为 0
    let r = length(p);
    let k = 1.0 / (1.0 + 36.0 * r * r) - 1.0 / 37.0;
    f = vec2f(max(k, 0.0) * 2.1, 1.0 - r * 0.5);
  } else {
    // 余热：枪口外一圈暗红的环，亮度跟着 uHeat（枪管热了才有）和闪光一起衰减
    let r = length(p);
    let band = max(1.0 - abs(r - 0.45) / 0.4, 0.0);
    f = vec2f(band * band * cu.uHeat * 0.15, 0.12);
  }
  return vec4f(heat(clamp(f.y, 0.0, 1.0)) * f.x * cu.uInt * 0.16, 1.0);
}
