@group(2) @binding(0) var mapTex: texture_2d<f32>;
@group(2) @binding(1) var normalTex: texture_2d<f32>;
@group(2) @binding(2) var ormTex: texture_2d<f32>;
@group(2) @binding(3) var mapSamp: sampler;

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) wpos: vec3f,
  @location(1) nrm: vec3f,
  @location(2) uv: vec2f,
  @location(3) col: vec3f,
  @location(4) opos: vec3f,   // 原始顶点位置（三平面映射用，同 decals vSlPos = position）
  @location(5) onrm: vec3f,   // 原始顶点法线（三平面权重）
  @location(6) ax: vec3f,     // 物体 x / y 轴的世界方向（三平面法线贴图的基）
  @location(7) ay: vec3f,
  @interpolate(flat) @location(8) objIdx: u32,
};

fn finish(obj: Obj, objIdx: u32, world: vec4f, n: vec3f, v: VIn, tint: vec3f, axis: mat3x3f) -> VOut {
  var o: VOut;
  o.clip = frame.viewProj * world;
  o.wpos = world.xyz;
  o.nrm = n;
  o.uv = v.uv;
  let vc = select(vec3f(1.0), v.col, (flagsOf(obj) & FLAG_VERTEX_COLORS) != 0u);
  o.col = vc * tint;
  o.opos = v.pos;
  o.onrm = v.nrm;
  let m3 = model3Of(obj);
  o.ax = m3 * (axis * vec3f(1.0, 0.0, 0.0));
  o.ay = m3 * (axis * vec3f(0.0, 1.0, 0.0));
  o.objIdx = objIdx;
  return o;
}

@vertex fn vs_static(v: VIn, @builtin(instance_index) objIdx: u32) -> VOut {
  let obj = objs[objIdx];
  return finish(obj, objIdx, obj.model * vec4f(v.pos, 1.0), normalMatOf(obj) * v.nrm, v, vec3f(1.0), mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0));
}

@vertex fn vs_instanced(
  v: VIn,
  @location(4) m0: vec4f, @location(5) m1: vec4f, @location(6) m2: vec4f, @location(7) m3: vec4f,
  @location(8) ic: vec3f,
) -> VOut {
  let obj = objs[0u];
  let im = mat4x4f(m0, m1, m2, m3);
  // three 的实例法线：先除以各列长度平方（处理非均匀缩放），再乘实例矩阵
  let im3 = mat3x3f(m0.xyz, m1.xyz, m2.xyz);
  let scaled = v.nrm / vec3f(dot(m0.xyz, m0.xyz), dot(m1.xyz, m1.xyz), dot(m2.xyz, m2.xyz));
  let n = normalMatOf(obj) * (im3 * scaled);
  return finish(obj, 0u, obj.model * im * vec4f(v.pos, 1.0), n, v, ic, im3);
}

@vertex fn vs_skinned(
  v: VIn,
  @location(4) si: vec4f, @location(5) sw: vec4f,
  @builtin(instance_index) objIdx: u32,
) -> VOut {
  let obj = objs[objIdx];
  let sm = skinMatrix(si, sw);
  let p = sm * vec4f(v.pos, 1.0);
  let n = (sm * vec4f(v.nrm, 0.0)).xyz;
  return finish(obj, objIdx, obj.model * p, normalMatOf(obj) * n, v, vec3f(1.0), mat3x3f(sm[0].xyz, sm[1].xyz, sm[2].xyz));
}

// ---- systems/weapon/viewmodel.ts rifleDetail（viewmodelWeaponShader）：枪身划痕、拉丝、雨滴 ----
fn dh3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn dn3(p: vec3f) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(dh3(i), dh3(i + vec3f(1.0, 0.0, 0.0)), f.x), mix(dh3(i + vec3f(0.0, 1.0, 0.0)), dh3(i + vec3f(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(dh3(i + vec3f(0.0, 0.0, 1.0)), dh3(i + vec3f(1.0, 0.0, 1.0)), f.x), mix(dh3(i + vec3f(0.0, 1.0, 1.0)), dh3(i + vec3f(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
fn dh2(p: vec2f) -> vec2f { return fract(sin(vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)))) * 43758.5453); }
fn dDrops(uv: vec2f, cell: f32, seed: f32) -> vec2f {
  let g = uv / cell;
  let i = floor(g);
  let f = fract(g);
  var best = 0.0;
  for (var a = -1; a <= 1; a++) {
    for (var b = -1; b <= 1; b++) {
      let o = vec2f(f32(a), f32(b));
      let r = dh2(i + o + seed);
      let keep = step(0.70, fract(r.x * 7.31 + r.y * 3.17));
      let c = o + 0.2 + 0.6 * r;
      let rad = (0.16 + 0.22 * fract(r.x * 13.7)) * keep;
      let d = length(f - c);
      best = max(best, sqrt(max(rad * rad - d * d, 0.0)));
    }
  }
  return vec2f(best * cell, step(1e-6, best));
}
/** 这条管线开了 alpha-to-coverage（主画面多重采样、镂空材质），见 gpu/scene-draw.ts。 */
override ALPHA_COVERAGE: bool = false;
// 法线贴图按两倍的屏幕导数取样（早一级 mipmap）：细过像素的起伏不再闪成摩尔纹，丢掉的起伏由下面的法线长度项折进粗糙度
const NRM_LOD = 2.0;
struct Pac { rough: f32, wet: f32, drop: f32, h: f32 };
fn rifleDetail(dP: vec3f, oN: vec3f, wN: vec3f, kind: f32, rain: f32) -> Pac {
  let dAn = abs(oN);
  let dUV = select(select(dP.xy, dP.zy, dAn.x > dAn.z), dP.xz, dAn.y > dAn.x && dAn.y > dAn.z);
  let dSm = dn3(dP * 36.0);
  let dSm2 = dn3(dP * 150.0 + 7.0);
  let dFine = dn3(dP * 2400.0);
  var dHt = 0.0;
  var dR = 0.0;
  if (kind < 0.5) {
    let scuff = smoothstep(0.70, 0.9, dn3(dP * vec3f(420.0, 420.0, 26.0) + 3.0));
    let smudge = smoothstep(0.55, 0.8, dn3(dP * 55.0 + 11.0));
    dR = (dSm - 0.5) * 0.20 + (dSm2 - 0.5) * 0.10 + (dFine - 0.5) * 0.08 + scuff * 0.18 - smudge * 0.12;
    dHt = dFine * 0.000010 - scuff * 0.000015;
  } else if (kind < 1.5) {
    let ring = sin(dP.z * 5200.0) * 0.5 + 0.5;
    let streak = dn3(vec3f(dP.z * 950.0, 1.0, 2.0));
    dR = (streak - 0.5) * 0.26 + (dSm - 0.5) * 0.14 + (dFine - 0.5) * 0.10;
    dHt = ring * 0.000014 + dFine * 0.000010;
  } else {
    let st = dn3(dP * 1500.0) * 0.6 + dn3(dP * 3100.0 + 5.0) * 0.4;
    dR = (dSm - 0.5) * 0.18 + (st - 0.5) * 0.14 - smoothstep(0.6, 0.85, dSm2) * 0.10;
    dHt = st * 0.000075;
  }
  let dUp = smoothstep(0.30, 0.75, wN.y) * rain;
  // 水珠只落在朝上的面：dUp 为 0 时结果本来就乘没了，跳过 18 次取格（dDrops 不取导数，非一致分支无妨）
  var dD1 = vec2f(0.0);
  var dD2 = vec2f(0.0);
  if (dUp > 0.0) {
    dD1 = dDrops(dUV, 0.0046, 3.0);
    dD2 = dDrops(dUV + 0.31, 0.0023, 9.0);
  }
  var o: Pac;
  o.drop = max(dD1.y, dD2.y) * dUp;
  o.wet = dUp * (0.5 + 0.5 * smoothstep(0.3, 0.7, dSm));
  o.rough = dR;
  o.h = dHt + max(dD1.x, dD2.x) * dUp * 0.32;
  return o;
}

// ---- decals.ts applyDecalPatch (slH / slN3 noise) ----
fn slH(q: vec3f) -> f32 {
  var p = fract(q * 0.3183099 + vec3f(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
fn slN3(x: vec3f) -> f32 {
  let i = floor(x);
  var f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(slH(i), slH(i + vec3f(1.0, 0.0, 0.0)), f.x), mix(slH(i + vec3f(0.0, 1.0, 0.0)), slH(i + vec3f(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(slH(i + vec3f(0.0, 0.0, 1.0)), slH(i + vec3f(1.0, 0.0, 1.0)), f.x), mix(slH(i + vec3f(0.0, 1.0, 1.0)), slH(i + vec3f(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
struct Tri { ux: vec2f, uy: vec2f, uz: vec2f, w: vec3f, dx: vec3f, dy: vec3f };
fn triSample(t: texture_2d<f32>, tri: Tri) -> vec4f {
  var acc = vec4f(0.0);
  if (tri.w.x > 0.005) { acc += textureSampleGrad(t, mapSamp, tri.ux, tri.dx.zy, tri.dy.zy) * tri.w.x; }
  if (tri.w.y > 0.005) { acc += textureSampleGrad(t, mapSamp, tri.uy, tri.dx.xz, tri.dy.xz) * tri.w.y; }
  if (tri.w.z > 0.005) { acc += textureSampleGrad(t, mapSamp, tri.uz, tri.dx.xy, tri.dy.xy) * tri.w.z; }
  return acc;
}

@fragment fn fs_pbr(in: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  // ---- 导数一律在开头算（WGSL 要求一致控制流），分支内用 textureSampleGrad ----
  let obj = objs[in.objIdx];
  let f = flagsOf(obj);
  let sl = slBitsOf(obj);
  let triplanar = (sl & SL_TRIPLANAR) != 0u;
  let mapUv = vec2f(dot(obj.uv0.xyz, vec3f(in.uv, 1.0)), dot(obj.uv1.xyz, vec3f(in.uv, 1.0)));
  let uvDx = dpdx(mapUv);
  let uvDy = dpdy(mapUv);
  let triQ = in.opos * obj.slMisc.x;
  let triDx = dpdx(triQ);
  let triDy = dpdy(triQ);
  // GL 约定（y 向上）的导数，供 three 的切线空间推导使用
  // 拍立方体图时视图是左手系（屏幕 x 镜像）：x 向导数反号还原，面法线与切线框才朝对
  let mirrorX = select(1.0, -1.0, frame.envAux.w < 0.0);
  let posDx = dpdx(in.wpos) * mirrorX;
  let posDy = -dpdy(in.wpos);
  let stDx = uvDx * mirrorX;
  let stDy = -uvDy;
  let slPos = select(in.wpos, in.opos, triplanar);
  let slPosWidth = length(fwidth(slPos));
  let mapUvWidth = fwidth(mapUv);
  let faceN = normalize(cross(posDx, posDy));
  // rifle 细节：在条件内算高度，dpdx/dpdy 在顶层一致控制流里取
  var pac = Pac(0.0, 0.0, 0.0, 0.0);
  let pacOn = (f & FLAG_RIFLE) != 0u;
  if (pacOn) {
    pac = rifleDetail(in.opos, in.onrm, normalize(model3Of(obj) * in.onrm), obj.n1.w, obj.n2.w);
  }
  let pacHd = vec2f(dpdx(pac.h) * mirrorX, -dpdy(pac.h));

  let faceDir = select(-1.0, 1.0, front);
  let hasN = dot(in.nrm, in.nrm) > 1e-8;
  // 顶点法线：双面材质背面翻转（three faceDirection），BackSide 恒翻转（FLIP_SIDED，只画背面时 faceDir 恒为 -1）
  let flipN = (f & (FLAG_DOUBLE_SIDED | FLAG_BACK_SIDE)) != 0u;
  let vertN = select(faceN, select(1.0, faceDir, flipN) * normalize(in.nrm), hasN);
  // 阴影坐标与屏幕导数在顶层一致控制流里算好；实际 PCSS 采样延迟到 alpha discard 之后、并跳过背对太阳的面
  var scN = vec3f(0.0); var dxN = vec3f(0.0); var dyN = vec3f(0.0);
  var scF = vec3f(0.0); var dxF = vec3f(0.0); var dyF = vec3f(0.0);
  if (frame.misc.y > 0.5) {
    let geoN = select(faceN, normalize(in.nrm), hasN);
    let sw = vec4f(in.wpos + geoN * SHADOW_NORMAL_BIAS, 1.0);
    scN = shadowUvz(frame.lvp0 * sw);
    scF = shadowUvz(frame.lvp1 * sw);
    dxN = dpdx(scN); dyN = dpdy(scN);
    dxF = dpdx(scF); dyF = dpdy(scF);
  }

  // ---- 贴图采样 ----
  var tri: Tri;
  if (triplanar) {
    let on = normalize(in.onrm);
    let w3 = pow(abs(on), vec3f(6.0));
    tri.w = w3 / (w3.x + w3.y + w3.z);
    tri.ux = triQ.zy;
    tri.uy = triQ.xz;
    tri.uz = triQ.xy;
    tri.dx = triDx;
    tri.dy = triDy;
  }
  var sampled = vec4f(1.0);
  if ((f & FLAG_MAP) != 0u) {
    if (triplanar) { sampled = triSample(mapTex, tri); }
    else { sampled = textureSampleGrad(mapTex, mapSamp, mapUv, uvDx, uvDy); }
  }
  var sampledAlphaFw = 0.0;
  if (ALPHA_COVERAGE) {
    sampledAlphaFw = fwidth(sampled.a);
  }
  var orm = vec4f(1.0);
  if ((f & (FLAG_ROUGH_MAP | FLAG_METAL_MAP | FLAG_AO_MAP)) != 0u) {
    if (triplanar) { orm = triSample(ormTex, tri); }
    else { orm = textureSampleGrad(ormTex, mapSamp, mapUv, uvDx, uvDy); }
  }

  // ---- decals SL_FX：宏观变化、污渍、湿润、水珠 ----
  var slWetK = 0.0;
  var slUp = 0.0;
  var slMac = 0.5;
  var slMac2 = 0.5;
  var slBead = 0.0;
  if ((sl & SL_FX) != 0u) {
    let slWN = vertN;
    let slMp = slPos * obj.slMacro.z;
    slMac = slN3(slMp);
    slMac2 = slN3(slMp * 3.7 + 11.3);
    let slM = slMac * 0.65 + slMac2 * 0.35 - 0.5;
    sampled = vec4f(sampled.rgb * (1.0 + obj.slMacro.x * slM * 2.0), sampled.a);
    let slGr = smoothstep(0.5, 0.85, slMac * 0.6 + slMac2 * 0.4 + (1.0 - orm.r) * 0.3) * obj.slMacro.w;
    sampled = vec4f(sampled.rgb * (1.0 - slGr * 0.35), sampled.a);
    if (u32(obj.slMisc.z) == 1u) { sampled.a *= 1.0 - slGr * 0.2; }
    slUp = smoothstep(0.15, 0.85, slWN.y);
    let slExpo = smoothstep(-0.4, -0.05, slWN.y);
    var slStreak = 0.0;
    if (!triplanar) {
      let slSc = slPos.x + slPos.z;
      slStreak = slN3(vec3f(slSc * 9.0, slPos.y * 0.55, slSc * 0.7 + 3.0)) * slN3(vec3f(slSc * 29.0, slPos.y * 1.1, 7.0));
      slStreak = smoothstep(0.12, 0.42, slStreak) * smoothstep(0.3, 0.7, slN3(vec3f(slSc * 1.1, slPos.y * 0.25, 1.7)));
    }
    let slW = obj.slWet.x * obj.slMisc.y * slExpo;
    slWetK = slW * mix(obj.slWetP.z * (0.55 + 0.9 * slStreak), 0.75 + 0.5 * slMac, slUp);
    if (!triplanar) {
      let slLow = smoothstep(0.5, 0.0, slPos.y) * (1.0 - slUp) * slExpo;
      slWetK += slW * slLow * 0.6;
      let slLg = 1.0 - slLow * min(obj.slMacro.w, 0.5) * 0.45;
      sampled = vec4f(sampled.rgb * slLg, sampled.a);
      if (u32(obj.slMisc.z) == 1u) { sampled.a *= slLg; }
    }
    slWetK = clamp(slWetK, 0.0, 1.0);
    let slBf = clamp(1.0 - slPosWidth * 120.0, 0.0, 1.0);
    if (obj.slWetP.w > 0.0 && slBf > 0.0) {
      let slB = slN3(slPos * 170.0) * 0.6 + slN3(slPos * 410.0 + 5.0) * 0.4;
      slBead = smoothstep(0.6, 0.68, slB) * obj.slWetP.w * slW * slBf * (0.4 + 0.6 * slUp + 0.5 * slStreak);
    }
  }

  // ---- 反照率：three map_fragment / decals SL_TINT，然后顶点色 ----
  let diffuseU = obj.color.rgb;
  var diffuseColor = vec4f(diffuseU, obj.color.a);
  if ((sl & SL_ON) != 0u) {
    let tint = u32(obj.slMisc.z);
    if (tint == 1u) {
      diffuseColor = vec4f(sampled.rgb + diffuseU * sampled.a, diffuseColor.a);
    } else if (tint == 2u) {
      let slL = clamp(dot(sampled.rgb, vec3f(0.3333)) / 0.19, 0.55, 1.35);
      diffuseColor = vec4f(mix(sampled.rgb, diffuseU * slL, sampled.a * 0.96), diffuseColor.a);
    } else if (tint == 3u) {
      diffuseColor *= sampled;
    } else {
      diffuseColor = vec4f(diffuseColor.rgb * sampled.rgb, diffuseColor.a);
    }
  } else if ((f & FLAG_MAP) != 0u) {
    diffuseColor *= sampled;
  }
  if ((sl & SL_FX) != 0u) {
    let slLum = dot(diffuseColor.rgb, vec3f(0.299, 0.587, 0.114));
    diffuseColor = vec4f(mix(vec3f(slLum), diffuseColor.rgb, 1.0 + 0.25 * slWetK * obj.slWetP.x * 2.0) * (1.0 - obj.slWetP.x * slWetK), diffuseColor.a);
  }
  // three color_fragment（顶点 / 实例色）在 map_fragment 补丁（湿润饱和度）之后
  diffuseColor = vec4f(diffuseColor.rgb * in.col, diffuseColor.a);
  // 镂空：SL_ACUT 远处抖动成稳定的约 1/3 覆盖；否则 three 的 alphaTest
  if ((sl & SL_ACUT) != 0u) {
    let slFw = mapUvWidth * 512.0;
    let slLod = log2(max(max(slFw.x, slFw.y), 1e-4));
    let slThC = 0.5 * exp2(-clamp(slLod - 1.0, 0.0, 4.0));
    let slIgn = fract(52.9829189 * fract(dot(in.clip.xy, vec2f(0.06711056, 0.00583715))));
    let slTh = mix(slThC, 0.05 + slIgn * 0.80, smoothstep(3.5, 5.5, slLod));
    if (ALPHA_COVERAGE) {
      // 多重采样时由硬件把 alpha 换成采样覆盖：近处把镂空边缘锐化到一个像素宽，远处直接用 mipmap 平均出来的覆盖率，
      // 网眼远看是均匀的半透明，不再是抖动出来的噪点和条纹。
      let edge = clamp((sampled.a - 0.5) / max(sampledAlphaFw, 1e-4) + 0.5, 0.0, 1.0);
      let far = smoothstep(1.5, 4.5, slLod);
      // 远处的真实覆盖率只有一成多，网会看不见：放大一倍，夹在 0.3–0.6，和近处的网一样醒目
      let farA = clamp(sampled.a * 2.0, 0.3, 0.6);
      diffuseColor = vec4f(diffuseColor.rgb * mix(1.0, 0.45, far), mix(edge, farA, far));
    } else {
      diffuseColor = vec4f(diffuseColor.rgb * mix(1.0, 0.45, smoothstep(1.5, 4.5, slLod)), select(0.0, 1.0, sampled.a > slTh));
    }
  }
  if (diffuseColor.a < obj.params.w) { discard; }

  let isUnlit = (f & FLAG_UNLIT) != 0u;

  // ---- 法线：three normal_fragment_maps / decals 三平面版 ----
  var N = vertN;
  var rawNormalLen = 1.0;
  if (!isUnlit && (f & FLAG_NORMAL_MAP) != 0u) {
    let nScale = vec2f(obj.uv0.w, obj.uv1.w);
    if (triplanar) {
      let on = normalize(in.onrm);
      var noAcc = vec3f(0.0);
      if (tri.w.x > 0.005) {
        var tx = textureSampleGrad(normalTex, mapSamp, tri.ux, tri.dx.zy * NRM_LOD, tri.dy.zy * NRM_LOD).xyz * 2.0 - 1.0;
        tx = vec3f(tx.xy * nScale + on.zy, abs(tx.z) * on.x);
        noAcc += tx.zyx * tri.w.x;
      }
      if (tri.w.y > 0.005) {
        var ty = textureSampleGrad(normalTex, mapSamp, tri.uy, tri.dx.xz * NRM_LOD, tri.dy.xz * NRM_LOD).xyz * 2.0 - 1.0;
        ty = vec3f(ty.xy * nScale + on.xz, abs(ty.z) * on.y);
        noAcc += ty.xzy * tri.w.y;
      }
      if (tri.w.z > 0.005) {
        var tz = textureSampleGrad(normalTex, mapSamp, tri.uz, tri.dx.xy * NRM_LOD, tri.dy.xy * NRM_LOD).xyz * 2.0 - 1.0;
        tz = vec3f(tz.xy * nScale + on.xy, abs(tz.z) * on.z);
        noAcc += tz.xyz * tri.w.z;
      }
      let no = normalize(noAcc);
      let a = normalize(in.ax);
      let b = normalize(in.ay);
      N = normalize(a * no.x + b * no.y + cross(a, b) * no.z);
      if ((f & FLAG_DOUBLE_SIDED) != 0u) { N *= faceDir; }
    } else {
      // three getTangentFrame（由屏幕导数推切线空间）
      let q1perp = cross(posDy, N);
      let q0perp = cross(N, posDx);
      let T = q1perp * stDx.x + q0perp * stDy.x;
      let B = q1perp * stDx.y + q0perp * stDy.y;
      // three：DOUBLE_SIDED 时 tbn[0]、tbn[1] 乘 faceDirection
      let tbnFlip = select(1.0, faceDir, (f & FLAG_DOUBLE_SIDED) != 0u);
      let det = max(dot(T, T), dot(B, B));
      let sc = select(0.0, inverseSqrt(det), det > 0.0);
      var mapN = textureSampleGrad(normalTex, mapSamp, mapUv, uvDx * NRM_LOD, uvDy * NRM_LOD).xyz * 2.0 - 1.0;
      rawNormalLen = length(mapN);
      let wetFlatten = select(1.0, 1.0 - 0.45 * slWetK * slUp, (sl & SL_FX) != 0u);
      mapN = vec3f(mapN.xy * nScale * wetFlatten, mapN.z);
      N = normalize(mat3x3f(T * (sc * tbnFlip), B * (sc * tbnFlip), N) * mapN);
    }
  }

  // three dBump（viewmodelColorShader）：法线按细节高度起伏
  if (!isUnlit && pacOn) {
    let r1 = cross(posDy, N);
    let r2 = cross(N, posDx);
    let det = dot(posDx, r1);
    let g = sign(det) * (pacHd.x * r1 + pacHd.y * r2);
    N = normalize(abs(det) * N - g);
  }
  // 几何高光抗锯齿导数需在一致控制流（isUnlit 提前返回之前）内计算
  let dNx = dpdx(N);
  let dNy = dpdy(N);
  if (isUnlit) {
    return vec4f(diffuseColor.rgb + obj.emissive.rgb, diffuseColor.a);
  }

  // ---- 粗糙度 / 金属度（three + decals roughnessmap 补丁） ----
  var rough = obj.params.x;
  if ((f & FLAG_ROUGH_MAP) != 0u) { rough *= orm.g; }
  if (pacOn) {
    rough = clamp(rough + pac.rough, 0.10, 1.0);
    rough = mix(rough, rough * 0.5, pac.wet);
    rough = mix(rough, 0.10, pac.drop);
    diffuseColor = vec4f(diffuseColor.rgb * (1.0 - 0.18 * pac.wet), diffuseColor.a);
  }
  if ((sl & SL_FX) != 0u) {
    rough += obj.slMacro.y * ((slMac2 - 0.5) * 1.4 + (slMac - 0.5) * 0.8);
    rough = mix(rough, rough * obj.slWetP.y, slWetK);
    rough = mix(rough, 0.05, slBead);
  }
  if ((sl & SL_ON) != 0u && (f & FLAG_NORMAL_MAP) != 0u && !triplanar) {
    rough = sqrt(rough * rough + clamp(1.0 - rawNormalLen, 0.0, 1.0) * 0.6);
  }
  // 几何高光抗锯齿：法线在一个像素里变化越大，粗糙度加得越多，细密的瓦楞、压纹远看不会出摩尔纹
  // （Tokuyoshi & Kaplanyan 2019 的屏幕导数近似：方差 ≈ |dN/dx|² + |dN/dy|²，上限 0.18）
  let nVar = 0.25 * (dot(dNx, dNx) + dot(dNy, dNy));
  rough = sqrt(rough * rough + min(2.0 * nVar, 0.18));
  rough = clamp(rough, 0.0525, 1.0);
  var metal = obj.params.y;
  if ((f & FLAG_METAL_MAP) != 0u) { metal *= orm.b; }
  metal = clamp(metal, 0.0, 1.0);
  let ao = select(1.0, (orm.r - 1.0) * obj.emissive.w + 1.0, (f & FLAG_AO_MAP) != 0u);

  let base = diffuseColor.rgb;
  let diffuse = base * (1.0 - metal);
  let spec = mix(vec3f(0.04), base, metal);
  let V = normalize(frame.camPos.xyz - in.wpos);
  let dotNV = clamp(dot(N, V), 0.0, 1.0);
  let fab = dfgApprox(rough, dotNV);
  var color = vec3f(0.0);
  let dk = directKFromFab(fab, spec);
  if (dot(N, frame.sunDir.xyz) > 0.0) {
    var shadow = 1.0;
    if (frame.misc.y > 0.5 && (f & FLAG_RECEIVE_SHADOW) != 0u) {
      shadow = sunShadowEval(in.wpos, scN, dxN, dyN, scF, dxF, dyF, in.clip.xy);
    }
    color += directLight(frame.sunDir.xyz, frame.sunColor.rgb * frame.sunDir.w * shadow, N, V, diffuse, spec, rough, dk);
  }
  let count = min(u32(frame.misc.w), MAX_POINT_LIGHTS);
  for (var i = 0u; i < count; i++) {
    let pl = frame.points[i];
    let toL = pl.posRange.xyz - in.wpos;
    let d2 = dot(toL, toL);
    let range = pl.posRange.w;
    if (range > 0.0 && d2 >= range * range) { continue; }
    if (dot(N, toL) <= 0.0) { continue; }
    let d = sqrt(d2);
    var falloff = 1.0 / max(pow(d, pl.colorDecay.w), 0.01);
    if (range > 0.0) {
      let q = d / range;
      let q2 = q * q;
      let r = max(0.0, 1.0 - q2 * q2);
      falloff *= r * r;
    }
    color += directLight(toL / max(d, 1e-4), pl.colorDecay.rgb * falloff, N, V, diffuse, spec, rough, dk);
  }
  // three r180 IBL：getIBLIrradiance / getIBLRadiance + RE_IndirectSpecular_Physical（多次散射），aomap_fragment
  let isInterior = (f & FLAG_INTERIOR) != 0u;
  let matInterior = isInterior && frame.envAux.y > 0.5;
  let interior = frame.env.z > 0.5 || matInterior;
  // 拍探针时室内材质只受灯与太阳照亮（与旧版探针读回的暗暖色一致），不让室外天空光穿墙进来
  let envI = select(select(frame.env.x, obj.n0.w, matInterior), 0.0, isInterior && frame.envAux.z > 0.5) * frame.envAux.x;
  let irradiance = PI * envSample(N, 1.0, interior) * envI;
  let rvec = normalize(mix(reflect(-V, N), N, rough * rough));
  let radiance = envSample(rvec, rough, interior) * envI;
  let fssEss = spec * fab.x + vec3f(fab.y);
  let ems = 1.0 - (fab.x + fab.y);
  let fAvg = spec + (1.0 - spec) * 0.047619;
  let fms = fssEss * fAvg / (1.0 - ems * fAvg);
  let multi = fms * ems;
  let total = fssEss + multi;
  let diffuseI = diffuse * (1.0 - max(max(total.r, total.g), total.b));
  let cwIrr = irradiance / PI;
  color += diffuseI * cwIrr * ao;
  color += (radiance * fssEss + multi * cwIrr) * specOcclusion(dotNV, ao, rough);
  color += obj.emissive.rgb;
  return vec4f(color, diffuseColor.a);
}

// Enemy telegraph cone; uGain is already folded into obj.color
@fragment fn fs_telegraph(in: VOut) -> @location(0) vec4f {
  let obj = objs[in.objIdx];
  let N = normalize(in.nrm);
  let V = normalize(frame.camPos.xyz - in.wpos);
  var f = abs(dot(N, V));
  f = f * f * (3.0 - 2.0 * f);
  let t = clamp(1.0 - in.uv.y, 0.0, 1.0);
  let k = pow(1.0 - t, 1.7) * (0.35 + 0.65 * smoothstep(0.0, 0.06, t));
  return vec4f(obj.color.rgb * f * k, 1.0);
}
