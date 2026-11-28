// 码头地面（world/apron.ts）。
// 分区：岸线往陆地到 uApronX 是现浇混凝土的码头前沿（分仓、缩缝），再往陆地是铺面沥青（翻修补丁、灌缝的裂缝）。
// 水：uMask.r 是路面高度（world/apron-field.ts），比水位 uWater.x 低的地方积水；地面在雨里整片湿，水洼边上有一圈浸透带；
// 湿了的地面按孔隙变暗（多孔的沥青比混凝土暗得多），水膜填平微观粗糙，水洼是一层水面：菲涅耳反射、平面倒影、雨点的涟漪。

/** 地面的反照率：新铺的沥青约 0.05，几年后骨料露出来、氧化发灰到 0.1–0.15；新混凝土 0.3 以上，码头上日晒雨淋、沾了油泥的老混凝土约 0.2–0.25。 */
const ASPHALT_NEW = vec3f(0.05, 0.05, 0.055);
const ASPHALT_OLD = vec3f(0.13, 0.128, 0.125);
const CONCRETE = vec3f(0.22, 0.215, 0.2);
/**
 * 道路标线漆：RAL 1023 交通黄（sRGB 247, 181, 0）、RAL 9016 交通白（241, 240, 234）换成线性，
 * 再乘 0.55：码头上的漆被轮胎和油泥弄脏、磨薄，反照率只剩新漆的一半多。
 */
const PAINT_YELLOW = vec3f(0.93, 0.46, 0.0) * 0.55;
const PAINT_WHITE = vec3f(0.88, 0.87, 0.82) * 0.55;
/** 灌缝胶、补丁接缝的沥青：几乎是黑的。 */
const SEALANT = vec3f(0.025, 0.025, 0.028);
/** 积了泥沙的水的颜色（水深几厘米以上时透出来）。 */
const SILT = vec3f(0.045, 0.04, 0.03);
/** 雨点涟漪：一圈毛细波的波长（m）、往外传的速度（m/s，毛细重力波的群速度），衰减时间（s）。 */
const RIPPLE_LAMBDA = 0.018;
const RIPPLE_SPEED = 0.23;
const RIPPLE_DECAY = 0.35;
/** 涟漪的格子（m）：每格一个落点。 */
const RIPPLE_CELL = 0.3;
/** 高度贴图边上淡出的宽度（m）：外面当作平的、不积水的路面，不留一条直线。 */
const MASK_FADE = 3.0;

struct ApronOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
};

@vertex fn vs_main(v: VIn) -> ApronOut {
  var o: ApronOut;
  let w = obj.model * vec4f(v.pos, 1.0);
  o.world = w.xyz;
  o.clip = frame.viewProj * w;
  return o;
}

/** PCG 哈希（Jarzynski & Olano 2020, "Hash Functions for GPU Rendering"）。 */
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
/** 整数格子 → 两个 0–1 的随机数。 */
fn cellRand(c: vec2i, salt: u32) -> vec2f {
  let h = pcg(bitcast<u32>(c.x) ^ pcg(bitcast<u32>(c.y) ^ salt));
  return vec2f(f32(h & 0xffffu), f32(h >> 16u)) / 65535.0;
}

/** 高度贴图的三次 B 样条取样（四次双线性取样拼成，GPU Gems 2 第 20 章）：像素有 20 cm 大，直接双线性看得出方格。 */
fn maskSmooth(uv: vec2f) -> vec4f {
  let res = vec2f(textureDimensions(uMask));
  let p = uv * res - 0.5;
  let i = floor(p);
  let f = p - i;
  let w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  let w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  let w3 = f * f * f / 6.0;
  let w2 = 1.0 - w0 - w1 - w3;
  let a = w0 + w1;
  let b = w2 + w3;
  let lo = (i - 0.5 + w1 / a) / res;
  let hi = (i + 1.5 + w3 / b) / res;
  let s00 = textureSampleLevel(uMask, uMaskSamp, vec2f(lo.x, lo.y), 0.0);
  let s10 = textureSampleLevel(uMask, uMaskSamp, vec2f(hi.x, lo.y), 0.0);
  let s01 = textureSampleLevel(uMask, uMaskSamp, vec2f(lo.x, hi.y), 0.0);
  let s11 = textureSampleLevel(uMask, uMaskSamp, vec2f(hi.x, hi.y), 0.0);
  return (s00 * a.x + s10 * b.x) * a.y + (s01 * a.x + s11 * b.x) * b.y;
}

/**
 * 一道宽 width（m）的线在像素里占多少：d 是离线中心的距离，aa 是这个方向上一个像素多宽。
 * 线比像素细时按面积变淡（远处的缝不会变成一像素宽的黑格子）。
 */
fn lineCover(d: f32, width: f32, aa: f32) -> f32 {
  let half = 0.5 * width;
  return (1.0 - smoothstep(half - 0.5 * aa, half + 0.5 * aa, d)) * min(1.0, width / max(aa, 1e-5));
}

/** 沥青的翻修补丁：7 m 一格，约四分之一的格子里有一块 2–5 m 的新沥青。返回 (在补丁里, 补丁接缝)。 */
fn patches(xz: vec2f, aa: vec2f) -> vec2f {
  let cell = floor(xz / 7.0);
  let r = cellRand(vec2i(cell), 17u);
  if (r.x > 0.25) { return vec2f(0.0); }
  let size = mix(vec2f(2.0), vec2f(5.0), cellRand(vec2i(cell), 29u));
  let lo = cell * 7.0 + (7.0 - size) * r.y;
  let off = abs(xz - lo - size * 0.5) - size * 0.5;
  let inside = (1.0 - smoothstep(-aa.x, aa.x, off.x)) * (1.0 - smoothstep(-aa.y, aa.y, off.y));
  // 接缝：贴着补丁四边、5 cm 宽的胶
  let seam = max(lineCover(abs(off.x), 0.05, aa.x) * step(off.y, 0.0), lineCover(abs(off.y), 0.05, aa.y) * step(off.x, 0.0));
  return vec2f(inside, seam);
}

/** 混凝土分仓的缩缝：缝约 6 mm 锯开、灌缝后表面那道胶约 2.5 cm 宽，两个方向各一组，按各自方向的像素宽度抗锯齿。 */
fn joints(xz: vec2f, bay: f32, aa: vec2f) -> f32 {
  let f = fract(xz / bay);
  let d = min(f, 1.0 - f) * bay;
  return max(lineCover(d.x, 0.025, aa.x), lineCover(d.y, 0.025, aa.y));
}

/**
 * 雨点打在水面上的涟漪：每 RIPPLE_CELL 一格一个落点，落点按雨强随机地一次次打下来；每次是一圈往外走的毛细波包
 * （正弦乘高斯包络，随时间衰减）。返回水面斜率（xz）。只在近处的水洼里算（九格）。
 */
fn ripples(xz: vec2f, t: f32, perCell: f32) -> vec2f {
  let base = vec2i(floor(xz / RIPPLE_CELL));
  var slope = vec2f(0.0);
  for (var dz = -1; dz <= 1; dz++) {
    for (var dx = -1; dx <= 1; dx++) {
      let c = base + vec2i(dx, dz);
      let r = cellRand(c, 41u);
      let period = 1.0 / max(perCell * (0.6 + 0.8 * r.x), 1e-3);
      let age = fract(t / period + r.y) * period;
      // 每一次落点各自取随机数（落点编号混进哈希里）
      let hitN = u32(i32(floor(t / period + r.y)) & 0xffff);
      let at = (vec2f(c) + cellRand(c, 53u ^ pcg(hitN))) * RIPPLE_CELL;
      let off = xz - at;
      let dist = length(off);
      let front = dist - RIPPLE_SPEED * age;
      let envelope = exp(-front * front / (0.0004 + 0.0016 * age)) * exp(-age / RIPPLE_DECAY);
      let k = 6.2832 / RIPPLE_LAMBDA;
      slope += off / max(dist, 1e-4) * cos(k * front) * k * 0.0004 * envelope;
    }
  }
  return slope;
}

struct Ground { albedo: vec3f, rough: f32, porous: f32, nxz: vec2f, grain: f32 };
/** 干的路面：分区、骨料、斑驳、补丁、裂缝、缩缝、轨道边的磨亮、油污。mk = (高度, 车轮磨亮, 油污, —)。 */
fn dryGround(xz: vec2f, mk: vec4f) -> Ground {
  var g: Ground;
  let d1 = textureSample(uDetail, uDetailSamp, xz / 1.6);
  let d2 = textureSample(uDetail, uDetailSamp, xz / 9.0);
  let d3 = textureSample(uDetail, uDetailSamp, xz / 20.0);
  let n1 = textureSample(uDetailN, uDetailNSamp, xz / 1.6);
  let aa = vec2f(fwidth(xz.x), fwidth(xz.y)) + 0.001;
  let concrete = smoothstep(cu.uApronX - aa.x, cu.uApronX + aa.x, xz.x + (d2.g - 0.5) * 0.04);
  // 沥青：骨料亮点、老化程度随斑驳和大块明暗变，补丁是新沥青（更黑），裂缝和补丁接缝灌了胶
  let aging = clamp(d2.g * 0.7 + d2.a * 0.5 - 0.1, 0.0, 1.0);
  var asphalt = mix(ASPHALT_NEW, ASPHALT_OLD, aging) * (0.75 + 0.5 * d1.r);
  let repair = patches(xz, aa);
  asphalt = mix(asphalt, ASPHALT_NEW * (0.85 + 0.3 * d1.r), repair.x * 0.85);
  // 裂缝网：一块贴图 20 m、五个胞，胞约 4 m；灌缝胶的带子约 4 cm 宽，老化重的地方裂得多
  let crackAa = fwidth(d3.b) + 0.002;
  let crack = smoothstep(0.9 - crackAa, 0.92 + crackAa, d3.b) * smoothstep(0.3, 0.5, d2.a) * (1.0 - repair.x);
  asphalt = mix(asphalt, SEALANT, max(crack, repair.y) * 0.9);
  // 混凝土：斑驳、大块的污渍（集卡、吊具底下滴的油泥）、骨料，分仓之间的缩缝
  var conc = CONCRETE * (0.82 + 0.36 * d2.g) * (0.9 + 0.2 * d1.r) * (0.7 + 0.45 * d3.a);
  conc = mix(conc, SEALANT * 2.0, joints(xz, cu.uBay, aa) * 0.85);
  // 施工缝：沥青和混凝土交界那道（沿 z 走，按 x 方向的像素宽度）
  let seam = lineCover(abs(xz.x - cu.uApronX), 0.025, aa.x);
  g.albedo = mix(mix(asphalt, conc, concrete), SEALANT, seam * 0.8);
  // 车轮磨亮（变浅、变光滑），油污（反照率约减半、更光滑）
  g.albedo = mix(g.albedo, g.albedo * 1.25 + 0.02, mk.g * (1.0 - concrete * 0.5) * 0.5);
  g.albedo *= 1.0 - 0.5 * mk.b;
  g.rough = clamp(mix(0.88, 0.72, concrete) - 0.25 * mk.g - 0.3 * mk.b - 0.15 * max(crack, repair.y) + (d1.r - 0.5) * 0.15, 0.3, 1.0);
  // 孔隙（0–1）：沥青的开级配表面吸水多，混凝土少，斑驳的地方有疏有密，磨亮和油污的地方几乎不吸
  g.porous = clamp(mix(0.9, 0.8, concrete) * (0.75 + 0.5 * d2.g) * (1.0 - 0.6 * mk.g) * (1.0 - mk.b), 0.0, 1.0);
  g.nxz = (n1.rg - 0.5) * mix(1.4, 0.6, concrete);
  g.grain = d1.r;
  return g;
}

/** 标线：漆的颜色盖上去，车轮压过的地方磨掉；漆比路面致密、光滑。 */
fn paint(g: Ground, xz: vec2f, mk: vec4f) -> Ground {
  var o = g;
  let kuv = (xz - cu.uMarkRect.xy) * cu.uMarkRect.zw;
  let inside = step(0.0, kuv.x) * step(kuv.x, 1.0) * step(0.0, kuv.y) * step(kuv.y, 1.0);
  let m = textureSample(uMarks, uMarksSamp, kuv).rgb * inside;
  let chip = textureSample(uDetail, uDetailSamp, xz / 0.7).r * 0.5 + textureSample(uDetail, uDetailSamp, xz / 3.1).a * 0.5;
  // 漆的边：标线贴图本身的过渡加上一个像素的宽度，近处清楚、远处不闪
  let edge = max(fwidth(m.r), fwidth(m.g)) + 0.04;
  // 磨损：车轮压得越多（磨亮、胎印）掉得越多，掉的地方跟着骨料颗粒走，是一片片崩掉的
  let worn = clamp(0.15 + 0.7 * mk.g + 0.5 * m.b, 0.0, 0.9);
  let keep = clamp((chip - worn) / max(fwidth(chip), 0.05) + 0.5, 0.0, 1.0);
  let yellow = smoothstep(0.5 - edge, 0.5 + edge, m.r) * keep;
  let white = smoothstep(0.5 - edge, 0.5 + edge, m.g) * keep;
  // 轮胎印和油污（标线贴图的 B）：发黑、发亮
  o.albedo *= 1.0 - 0.5 * m.b;
  o.albedo = mix(o.albedo, PAINT_YELLOW, yellow);
  o.albedo = mix(o.albedo, PAINT_WHITE, white);
  let p = max(yellow, white);
  o.rough = mix(o.rough, 0.55, p) - 0.15 * m.b;
  o.porous *= 1.0 - 0.7 * p;
  return o;
}

/** 平面倒影（world/mirror.ts）：取样点在世界里沿法线的水平分量挪开（倒影里离水面 L 远的东西挪开约 L·斜率）。 */
fn planarAt(world: vec3f, N: vec3f, rough: f32, dist: f32) -> vec4f {
  let at = world + vec3f(N.x, 0.0, N.z) * min(dist, 30.0);
  let c = cu.uReflMatrix * vec4f(at.x, world.y, at.z, 1.0);
  let uv = vec2f(c.x / max(c.w, 1e-4), 1.0 - c.y / max(c.w, 1e-4));
  let inside = smoothstep(0.0, 0.02, min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y)));
  let col = textureSampleLevel(uRefl, uReflSamp, clamp(uv, vec2f(0.001), vec2f(0.999)), cu.uReflLod + rough * 7.0).rgb;
  return vec4f(col, inside);
}

/** 高度贴图（高度、磨亮、油污），边上 MASK_FADE 米内淡到"平的、不积水、没磨亮"的普通路面。 */
fn maskAt(xz: vec2f) -> vec4f {
  let muv = (xz - cu.uMaskRect.xy) * cu.uMaskRect.zw;
  let toEdge = min(min(muv.x, 1.0 - muv.x) / cu.uMaskRect.z, min(muv.y, 1.0 - muv.y) / cu.uMaskRect.w);
  let plain = vec4f((-cu.uWater.y + 0.01) / cu.uWater.z, 0.1, 0.0, 1.0);
  if (toEdge <= 0.0) { return plain; }
  return mix(plain, maskSmooth(clamp(muv, vec2f(0.0), vec2f(1.0))), smoothstep(0.0, MASK_FADE, toEdge));
}

@fragment fn fs_main(in: ApronOut) -> @location(0) vec4f {
  let xz = in.world.xz;
  let dist = length(frame.camPos.xyz - in.world);
  let V = normalize(frame.camPos.xyz - in.world);
  let mk = maskAt(xz);
  let g = paint(dryGround(xz, mk), xz, mk);
  let footprint = length(fwidth(xz));

  // 水：水深 = 水位 − 路面高（骨料让水边有一点不规则）；水面以门槛为中心过渡，和 isPuddle 对得上
  let grain = g.grain;
  let w = cu.uWater;
  let depth = w.x - (w.y + mk.r * w.z) + (grain - 0.5) * 0.0006;
  let water = smoothstep(0.5 * w.w, 1.5 * w.w, depth) * cu.uWetG;
  let deep = smoothstep(w.w, 0.03, depth) * cu.uWetG;
  // 整片在雨里湿透；水洼边上 6 mm 以内毛细吸水，湿得更透
  let film = clamp(cu.uRain * 2.0, 0.0, 1.0) * cu.uWetG;
  let soak = smoothstep(-0.006, 0.0, depth) * cu.uWetG;
  let wet = max(film * 0.8, soak);
  // 湿了变暗：水填满孔隙，光进到材料里多次散射才出来，多孔的地方暗得多（湿透时最多暗一半）
  var albedo = g.albedo * (1.0 - 0.5 * wet * g.porous);
  albedo = mix(albedo, albedo * 0.8 + SILT * 0.2, deep);
  // 粗糙度：水膜填平微观粗糙（约 0.25），水洼是一层水面
  var rough = mix(g.rough, 0.25, wet * 0.85);
  rough = mix(rough, 0.03, water);
  var nxz = g.nxz * (1.0 - 0.6 * wet) * (1.0 - water);
  // 雨点的涟漪：近处的水洼里，按雨强（每格每秒的落点数，大雨滴才打得出看得见的圈）；
  // 一圈波纹比两个像素还细就看不出、只会闪，按像素宽度淡掉
  let rippleSeen = 1.0 - smoothstep(0.25 * RIPPLE_LAMBDA, 0.5 * RIPPLE_LAMBDA, footprint);
  if (water * rippleSeen > 0.01) {
    let perCell = 0.3 + 0.06 * (1.0 + 39.0 * cu.uRain);
    nxz += ripples(xz, cu.uTime, perCell) * water * rippleSeen;
  }
  // 镜面抗锯齿：一个像素里法线变化的方差加进 GGX 的 alpha²（远处的细纹不闪，只是变"毛"）
  let dn = vec2f(length(fwidth(nxz.x)), length(fwidth(nxz.y)));
  let alpha2 = rough * rough * rough * rough + 2.0 * dot(dn, dn);
  let r = clamp(sqrt(sqrt(alpha2)), 0.03, 1.0);
  let N = normalize(vec3f(-nxz.x, 1.0, -nxz.y));
  let spec = vec3f(mix(0.04, 0.02, water));
  let shadow = sunShadow(in.world, vec3f(0.0, 1.0, 0.0), in.clip.xy);
  let d = directAll(in.world, N, V, albedo, spec, r, shadow);
  let irr = PI * envSample(N, 1.0, false) * envI();
  var rad = envSample(normalize(mix(reflect(-V, N), N, r * r)), r, false) * envI();
  if (cu.uReflOn > 0.5) {
    let p = planarAt(in.world, N, r, dist);
    // 湿的路面也有模糊的倒影；干路面太粗糙，倒影糊成环境光，用不着平面倒影
    let weight = max(water, wet * (1.0 - smoothstep(0.3, 0.6, r))) * p.w;
    rad = mix(rad, p.rgb, weight);
  }
  let ind = indirect(N, V, albedo, spec, r, irr, rad);
  return vec4f(d.diff + d.spec + ind.diff + ind.spec, 1.0);
}
