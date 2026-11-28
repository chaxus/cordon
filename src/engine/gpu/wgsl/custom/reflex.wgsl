// 红点镜片（systems/weapon/reflex-lens.ts）。
//
// 分划：准直瞄具把 LED 的像放在无穷远，所以分划只和"视线相对瞄具的方向"有关、和镜片上的位置无关。
// 顶点里把视线方向转到瞄具（模型）自己的坐标里，片元里 d.xy / −d.z 就是视线偏离光轴的角度（弧度）。
// 尺寸按真实瞄具的规格写，单位 MOA（1 MOA = 1/60°），再保证点至少 2 个像素、圆线至少 1 个像素宽。
//
// 镜片：两层玻璃面的透射率（菲涅尔）决定挡掉多少背景；反射带一点增透膜的残余色（随角度在淡紫和淡绿之间变）；
// 下雨时镜片上挂着水珠，有的慢慢往下滑。
struct LensOut {
  @builtin(position) clip: vec4f,
  @location(0) sightDir: vec3f,  // 眼睛到片元的方向，瞄具坐标
  @location(1) lensUv: vec2f,
  @location(2) worldPos: vec3f,
};
@vertex fn vs_main(v: VIn) -> LensOut {
  var o: LensOut;
  let world = obj.model * vec4f(v.pos, 1.0);
  o.worldPos = world.xyz;
  // 模型矩阵只有旋转、平移和等比缩放：转置就是逆旋转，缩放在片元里归一化掉
  o.sightDir = transpose(model3Of(obj)) * (world.xyz - frame.camPos.xyz);
  o.lensUv = v.uv;
  o.clip = frame.viewProj * world;
  return o;
}

const MOA: f32 = 0.000290888;

// lowbias32（Chris Wellons，公有领域）：32 位整数混洗，给水珠的格子取随机数
fn mix32(x0: u32) -> u32 {
  var x = x0;
  x = x ^ (x >> 16u);
  x = x * 0x7feb352du;
  x = x ^ (x >> 15u);
  x = x * 0x846ca68bu;
  x = x ^ (x >> 16u);
  return x;
}
fn rand2(cell: vec2f, salt: u32) -> f32 {
  let c = vec2i(cell);
  let h = mix32(bitcast<u32>(c.x) ^ mix32(bitcast<u32>(c.y) ^ salt));
  return f32(h >> 8u) / 16777216.0;
}

// 覆盖率：离形状边界的有符号距离 sd（里面为负），按一个像素宽 px 过渡
fn cover(sd: f32, px: f32) -> f32 {
  return clamp(0.5 - sd / px, 0.0, 1.0);
}

// 分划（角度坐标 a，弧度）：2 MOA 的点、直径 60 MOA 的圆断成四段（缺口在上下左右），
// 正下方 14–20 MOA 处一个尖朝上的小三角
fn reticle(a: vec2f, px: f32) -> f32 {
  let r = length(a);
  let dotSd = r - max(1.0 * MOA, px);
  let ringSd = abs(r - 30.0 * MOA) - max(0.6 * MOA, 0.5 * px);
  let theta = atan2(abs(a.y), abs(a.x));
  let gap = smoothstep(0.42, 0.46, abs(theta - 0.7854));
  let arc = cover(ringSd, px) * (1.0 - gap);
  let down = -a.y / MOA;
  let half = max((down - 14.0) / 6.0, 0.0) * 2.2 * MOA;
  let triSd = max(abs(a.x) - half, max(14.0 - down, down - 20.0) * MOA);
  return max(cover(dotSd, px), max(arc, cover(triSd, px)));
}

// 水珠：镜片 uv 分成格子，每格按雨量决定有没有一颗；有的格子整列慢慢往下滑。
// 返回（覆盖，暗边，下沿亮弧，高光）
fn droplets(uv: vec2f, aspect: f32, rain: f32) -> vec4f {
  var best = vec4f(0.0);
  let t = frame.misc.z;
  for (var layer = 0u; layer < 2u; layer = layer + 1u) {
    let scale = 4.0 + f32(layer) * 2.7;
    let q = vec2f(uv.x * aspect, uv.y) * scale;
    let column = floor(q.x);
    let slide = rand2(vec2f(column, 3.0), layer) * rand2(vec2f(column, 5.0), layer);
    let qs = vec2f(q.x, q.y + t * slide * 0.3);
    let cell = floor(qs);
    let live = step(rand2(cell, 11u + layer), rain * 0.22);
    let centre = cell + vec2f(0.3, 0.3) + 0.4 * vec2f(rand2(cell, 17u), rand2(cell, 23u));
    // 中心离格子边至少 0.3，半径（含往下坠的 1.12 倍）不超过 0.27，不会被格子边切直
    let radius = 0.12 + 0.12 * rand2(cell, 29u);
    let d = (qs - centre) / vec2f(radius, radius * 1.12);
    let r = length(d);
    let px = max(fwidth(r), 1e-4);
    let inside = cover(r - 1.0, px) * live;
    let rim = smoothstep(0.62, 0.97, r) * inside;
    let lower = smoothstep(0.1, 0.75, -d.y) * (1.0 - smoothstep(0.6, 0.98, r)) * inside;
    let glint = cover(length(d - vec2f(-0.38, 0.42)) - 0.16, max(px * 1.5, 0.02)) * inside;
    best = max(best, vec4f(inside, rim, lower, glint));
  }
  return best;
}

@fragment fn fs_main(in: LensOut) -> @location(0) vec4f {
  let sight = normalize(in.sightDir);
  let a = sight.xy / max(-sight.z, 1e-4);
  let px = max(length(fwidth(a)), 1e-6);
  // 饱和的红光 LED（带一点点绿和蓝，泛光的晕不会是纯红的色块）
  let led = vec3f(1.0, 0.05, 0.025) * cu.uGlow;
  var light = led * reticle(a, px);

  // 镜片朝向：瞄具的 +z 轴（朝眼睛）在世界里的方向
  let n = normalize(model3Of(obj) * vec3f(0.0, 0.0, 1.0));
  let view = normalize(in.worldPos - frame.camPos.xyz);
  let cosI = abs(dot(view, n));
  // 一层玻璃面的反射率（Schlick，n = 1.5）；前后两层面，透过 (1 − R)²
  let refl = 0.04 + 0.96 * pow(1.0 - cosI, 5.0);
  var through = (1.0 - refl) * (1.0 - refl);
  // 增透膜的残余反射色：膜里的光程随折射角的余弦变（n = 1.5），三个通道错开相位，近似出淡紫 / 淡绿的变化
  // （不是严格的薄膜干涉计算；反射率仍按无膜玻璃算）
  let phase = 2.2 * sqrt(max(1.0 - (1.0 - cosI * cosI) / 2.25, 0.0));
  let film = 0.55 + 0.45 * cos(6.2832 * (phase + vec3f(0.0, 0.36, 0.68)));
  let bounce = reflect(view, n);
  var sky = mix(cu.uHor, cu.uZen, clamp(bounce.y * 1.6, 0.0, 1.0));
  sky += frame.sunColor.rgb * frame.sunDir.w * 3.0 * pow(max(dot(bounce, frame.sunDir.xyz), 0.0), 220.0);
  light += sky * film * (refl * 2.0);

  // 镜片边缘：光从斜面和镜身内壁进来，透过率往窗口边上降
  let edge = min(min(in.lensUv.x, 1.0 - in.lensUv.x) * cu.uAspect, min(in.lensUv.y, 1.0 - in.lensUv.y));
  through *= mix(0.35, 1.0, smoothstep(0.0, 0.1, edge));

  if (cu.uRain > 0.01) {
    let drop = droplets(in.lensUv, cu.uAspect, cu.uRain);
    // 高光是水珠表面反射的天空，不是固定的白色：对着暗处时也只是一点天光
    light = light * (1.0 - drop.x * 0.35) + sky * (drop.z * 1.4 + drop.w * 2.5);
    through *= 1.0 - drop.y * 0.6 - drop.x * 0.1;
  }
  // 预乘混合：背景乘上透过率，再加镜片自己的光
  return vec4f(light, clamp(1.0 - through, 0.0, 1.0));
}
