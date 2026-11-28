// 海面（world/sea.ts、world/sea-waves.ts）。
// 浪表 uWaveA[i] = (方向 x, 方向 z, 振幅, 波数 k)，uWaveB[i] = (此刻的相位, —, Gerstner 系数 q, 组)。
// 三组浪按位置各有权重（groupWeights，和 world/sea-waves.ts 的同名函数一个式子，常数经 uGate、uBreakwater 传进来）。
// 光：水是电介质（折射率 1.33，F0 0.02）；反射取平面反射图（world/mirror.ts，画在海面高度上），被浪的法线打碎，
// 图外和远处退回环境图；透射的部分是港口浑水往上散出来的光，浪尖迎着太阳时透出绿色；泡沫贴着岸壁、货轮吃水线，堤外浪尖有白头浪。

const WAVES = 14;
/**
 * 港口浑水往上散出来的光占入射的比例：近岸二类水体（浑浊、偏绿）的遥感反射率 Rrs 约 0.0025 / 0.006 / 0.002 sr⁻¹
 * （443 / 555 / 670 nm，IOCCG Report 3 的近岸水体量级），辐照度反射率 R = π·Rrs，按 RGB 取 670 / 555 / 443。
 */
const WATER_ALBEDO = vec3f(0.0063, 0.0188, 0.0079);
/** 浪尖透光的颜色：薄水层透过来的光，按上面的水色取偏绿的那部分。 */
const CREST_TINT = vec3f(0.08, 0.2, 0.12);
/** 雨里的消光系数（1/m）：能见度约 3 km（Koschmieder，3.9 / 能见度；远景的东西不加雾，海面再浓就和它们对不上）。 */
const HAZE = 0.0012;
/** 雨雾的前向散射（Henyey–Greenstein，g 0.7）：朝着太阳看，地平线的天色偏暖。 */
const HAZE_G = 0.7;
/** 静水面本身的微观粗糙度（GGX 的 alpha）：看得见的波纹以外，水面还有更细的抖动。 */
const CALM_ALPHA = 0.02;

struct SeaOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) weight: vec3f,
  @location(2) lift: f32,
};

fn groupWeights(xz: vec2f) -> vec3f {
  if (cu.uSwell < 0.5) { return vec3f(0.0, 0.0, 1.0); }
  let b = cu.uBreakwater;
  let g = cu.uGate;
  let outside = smoothstep(b.x - g.x, b.x + g.x, xz.x);
  let lit = smoothstep(b.y - g.y, b.y, xz.y) * smoothstep(b.z + g.y, b.z, xz.y);
  let through = (g.z + g.w * lit) * exp(-max(0.0, b.x - xz.x) / b.w);
  return vec3f(outside + (1.0 - outside) * through, outside, 1.0 - outside);
}
fn weightOf(w: vec3f, group: f32) -> f32 {
  return select(select(w.z, w.y, group < 1.5), w.x, group < 0.5);
}
fn theta(i: i32, xz: vec2f) -> f32 {
  let a = cu.uWaveA[i];
  return a.w * dot(a.xy, xz) + cu.uWaveB[i].x;
}
/** 网格在 xz 处的格子边长（world/sea-waves.ts 的 cellAt）。 */
fn cellAt(xz: vec2f) -> f32 {
  let g0 = cu.uGrid[0];
  let g1 = cu.uGrid[1];
  let dx = xz.x - cu.uLevel.x;
  let sea = min(g0.z, g0.x + g0.y * max(dx, 0.0));
  let land = min(g1.y, g0.w + g1.x * max(-dx, 0.0));
  let cx = select(land, sea, dx >= 0.0);
  let cz = min(g0.z, g1.z + g1.w * abs(xz.y));
  return max(cx, cz);
}

@vertex fn vs_main(v: VIn) -> SeaOut {
  var o: SeaOut;
  let p = (obj.model * vec4f(v.pos, 1.0)).xyz;
  let w = groupWeights(p.xz);
  let cell = cellAt(p.xz);
  var d = vec3f(0.0);
  for (var i = 0; i < WAVES; i++) {
    let a = cu.uWaveA[i];
    if (a.z <= 0.0) { continue; }
    // 短于四格的浪不做位移（锯齿），八格以上全做（world/sea-waves.ts 的 shownOnGrid）
    let k = weightOf(w, cu.uWaveB[i].w) * smoothstep(4.0 * cell, 8.0 * cell, 6.2832 / a.w);
    let t = theta(i, p.xz);
    let h = cu.uWaveB[i].z * a.z * cos(t) * k;
    d += vec3f(a.x * h, a.z * sin(t) * k, a.y * h);
  }
  o.world = p + d;
  o.weight = w;
  o.lift = d.y;
  o.clip = frame.viewProj * vec4f(o.world, 1.0);
  return o;
}

/** 到货轮吃水线的水平距离（m，船外为正）：uHull = (中线 x, 船尾 z, 船头 z, 有没有船)，uHullW 是 16 个站的半宽。 */
fn hullDistance(xz: vec2f) -> f32 {
  let h = cu.uHull;
  if (h.w < 0.5) { return 1e4; }
  let f = clamp((xz.y - h.y) / (h.z - h.y), 0.0, 1.0) * 15.0;
  let i = min(i32(f), 14);
  let a = cu.uHullW[i / 4][i % 4];
  let b = cu.uHullW[(i + 1) / 4][(i + 1) % 4];
  let half = mix(a, b, f - f32(i));
  let along = max(h.y - xz.y, xz.y - h.z);
  return max(abs(xz.x - h.x) - half, along);
}

struct Surface { n: vec3f, alpha2: f32, crest: f32 };
/**
 * 浪的法线：每道浪的斜率按权重叠加。比几个像素还短的浪画不出来，它的斜率方差 (a·k)²/2 加进 GGX 的 alpha²
 * （alpha² 约是两倍的斜率方差）：远处的海面变"毛"，太阳的亮带拉宽。
 */
fn waveSurface(xz: vec2f, w: vec3f, footprint: f32) -> Surface {
  var s: Surface;
  var slope = vec2f(0.0);
  var lost = 0.0;
  var crest = 0.0;
  for (var i = 0; i < WAVES; i++) {
    let a = cu.uWaveA[i];
    if (a.z <= 0.0) { continue; }
    let g = weightOf(w, cu.uWaveB[i].w);
    let ak = a.z * a.w * g;
    let seen = smoothstep(2.0 * footprint, 6.0 * footprint, 6.2832 / a.w);
    let t = theta(i, xz);
    slope += a.xy * ak * cos(t) * seen;
    lost += 0.5 * ak * ak * (1.0 - seen);
    crest += g * a.z * sin(t);
  }
  s.n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  s.alpha2 = 2.0 * lost;
  s.crest = crest;
  return s;
}

/** 细节贴图第 i 层（world/sea.ts 的 LAYERS）在 xz 处的 uv：缩放、（粗波纹）旋转、此刻的漂移。 */
fn layerUv(i: i32, xz: vec2f) -> vec2f {
  let l0 = cu.uLayers[0];
  let l1 = cu.uLayers[1];
  let scale = select(select(select(select(l1.x, l0.w, i == 3), l0.z, i == 2), l0.y, i == 1), l0.x, i == 0);
  let p = select(xz, vec2f(l1.y * xz.x + l1.z * xz.y, -l1.z * xz.x + l1.y * xz.y), i == 1);
  let s = cu.uScroll[i / 2];
  return p * scale + select(s.zw, s.xy, i % 2 == 0);
}

/** 泡沫的覆盖率（0–1）。 */
fn foamCover(xz: vec2f, s: Surface, w: vec3f, lift: f32) -> f32 {
  // 岸壁（有墙的那段）和船壳：浪打上去卷起的一条泡沫，离边越远越稀，浪抬得越高打得越远
  let shore = select(1e4, xz.x - cu.uLevel.x, xz.x > cu.uLevel.x - 1.0 && abs(xz.y) < cu.uLevel.z);
  let edge = max(min(shore, hullDistance(xz)), 0.0);
  let band = exp(-edge / (0.8 + 3.0 * max(lift, 0.0)));
  // 堤外的白头浪：浪尖抬到三四十厘米以上开始破
  let caps = w.y * smoothstep(0.3, 0.6, s.crest);
  let amount = max(band, caps);
  // 泡沫团：两层噪声，泡沫越多，越多的地方越过门槛
  let cover = textureSample(uDetail, uDetailSamp, layerUv(3, xz)).g * 0.55
    + textureSample(uDetail, uDetailSamp, layerUv(4, xz)).a * 0.45;
  return clamp((cover - (1.0 - amount)) * 5.0, 0.0, 1.0);
}

/**
 * 反射的光：平面反射图，图外和远处退回环境图。水面斜了，倒影里离水面 L 远的东西挪开约 L·斜率：
 * 取样点在世界里沿法线的水平分量挪开（倒影里的东西多在几十米内，L 取离相机的距离、最多 60 m）。
 */
fn reflected(world: vec3f, N: vec3f, V: vec3f, rough: f32, dist: f32) -> vec3f {
  let R = reflect(-V, N);
  var col = envSample(normalize(mix(R, N, rough * rough)), rough, false) * envI();
  if (cu.uReflOn > 0.5) {
    let at = world + vec3f(N.x, 0.0, N.z) * min(dist, 60.0);
    let c = cu.uReflMatrix * vec4f(at.x, cu.uLevel.y, at.z, 1.0);
    let uv = vec2f(c.x / max(c.w, 1e-4), 1.0 - c.y / max(c.w, 1e-4));
    let inside = smoothstep(0.0, 0.03, min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y)));
    let planar = textureSampleLevel(uRefl, uReflSamp, clamp(uv, vec2f(0.001), vec2f(0.999)), cu.uReflLod + rough * 8.0).rgb;
    col = mix(col, planar, inside * (1.0 - smoothstep(150.0, 400.0, dist)));
  }
  return col;
}

/** 雨里的大气透视：越远越接近地平线的天色，朝太阳那边按 HG 相函数偏向太阳那侧的地平线色。 */
fn haze(col: vec3f, V: vec3f, dist: f32) -> vec3f {
  let c = dot(-V, frame.sunDir.xyz);
  let k = 1.0 + HAZE_G * HAZE_G - 2.0 * HAZE_G * c;
  let peak = (1.0 - HAZE_G) * (1.0 - HAZE_G) * (1.0 - HAZE_G);
  let toward = clamp(peak / (k * sqrt(k)), 0.0, 1.0);
  return mix(mix(cu.uHorizonAway, cu.uHorizon, toward), col, exp(-HAZE * dist));
}

@fragment fn fs_main(in: SeaOut) -> @location(0) vec4f {
  let xz = in.world.xz;
  let toCam = frame.camPos.xyz - in.world;
  let dist = length(toCam);
  let V = toCam / max(dist, 1e-3);
  let s = waveSurface(xz, in.weight, max(length(dpdx(xz)), length(dpdy(xz))));

  // 细波纹（风、雨点打出来的）、粗波纹、远处阵风扫过的风纹；近处看不清的细波纹进粗糙度
  let near = 1.0 - smoothstep(15.0, 120.0, dist);
  let far = smoothstep(40.0, 200.0, dist) * (1.0 - smoothstep(500.0, 800.0, dist));
  let fine = textureSample(uDetailN, uDetailNSamp, layerUv(0, xz)).ba - 0.5;
  let coarse = textureSample(uDetailN, uDetailNSamp, layerUv(1, xz)).ba - 0.5;
  let gusts = textureSample(uDetailN, uDetailNSamp, layerUv(2, xz)).ba - 0.5;
  let ripple = (fine * (0.15 + 0.35 * cu.uRain) + coarse * 0.35) * near + gusts * 0.5 * far;
  let N = normalize(s.n + vec3f(-ripple.x, 0.0, -ripple.y));
  // GGX 的 alpha² 按方差相加：静水面、看不清的浪、雨点打的小坑、远处看不清的细波纹
  let alpha2 = CALM_ALPHA * CALM_ALPHA + s.alpha2 + 0.002 * cu.uRain + 0.002 * (1.0 - near);
  let rough = clamp(sqrt(sqrt(alpha2)), 0.05, 0.7);

  let foam = foamCover(xz, s, in.weight, in.lift);
  let F = 0.02 + 0.98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  let shadow = sunShadow(in.world, vec3f(0.0, 1.0, 0.0), in.clip.xy);
  let refl = reflected(in.world, N, V, rough, dist);

  // 透射：浑水往上散出来的光（天光 + 太阳），浪尖迎着太阳时薄的那一层透出绿光
  let sun = frame.sunColor.rgb * frame.sunDir.w * shadow;
  let sky = PI * envSample(N, 1.0, false) * envI();
  let L = frame.sunDir.xyz;
  let lit = sky + sun * max(dot(N, L), 0.0);
  let thin = smoothstep(0.0, 0.25, s.crest) * pow(clamp(dot(-V, L) * 0.5 + 0.5, 0.0, 1.0), 4.0);
  // R 是辐照度之比，往上的辐亮度 = R / π × 入射辐照度
  let body = (WATER_ALBEDO * lit + CREST_TINT * sun * thin * 0.15) / PI;

  // 太阳的高光（GGX，粗糙度含了看不清的小浪）
  let d = directAll(in.world, N, V, vec3f(0.0), vec3f(0.02), rough, shadow);
  var col = body * (1.0 - F) + refl * F + d.spec;
  // 泡沫是一层白色的漫反射面（反照率约 0.7）
  col = mix(col, vec3f(0.7) * lit / PI, foam * 0.85);
  return vec4f(haze(col, V, dist), 1.0);
}
