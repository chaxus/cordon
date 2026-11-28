// 烟、尘、水滴的片元部分（systems/particles/layer.ts 的 smoke 层，预乘透明度）。
// 烟尘：薄的地方是单次散射（Henyey–Greenstein 相函数，g 0.55：逆光时边缘发亮），厚的地方按图集法线的漫反射，
// 再加环境光；太阳光在顶点里按阴影图算好。液体：菲涅耳反射环境、太阳的高光。
// 环境光和场景的材质一样取：相机在室内时取室内探针，拍室内探针时不取（免得天光穿墙进来）。

const SMOKE_G = 0.55;

fn hgPhase(cosT: f32, g: f32) -> f32 {
  let d = 1.0 + g * g - 2.0 * g * cosT;
  return (1.0 - g * g) / (12.566371 * d * sqrt(d));
}

@fragment fn fs_main(in: PartOut) -> @location(0) vec4f {
  let t = textureSample(uTex, uTexSamp, in.uv);
  let toCam = frame.camPos.xyz - in.world;
  let dist = length(toCam);
  var a = t.a * in.tint.a;
  // 贴着地的一团：沉到地面以下的那一截渐隐，不在地上切出一条直边
  if (in.info.z < 1.5) { a *= smoothstep(0.0, 0.3 * in.info.w, in.world.y - in.info.y); }
  // 相机钻进一团烟时：离相机半米内淡掉，不糊满整屏、也不被近裁剪面硬切
  a *= smoothstep(0.2, 0.2 + max(0.3, in.info.w), dist);
  if (a < 0.003) { discard; }
  let V = toCam / max(dist, 1e-4);
  let n2 = t.rg * 2.0 - 1.0;
  let third = select(V, in.face, in.info.z > 1.5);
  let N = normalize(in.tanX * n2.x + in.tanY * n2.y + third * sqrt(max(0.0, 1.0 - dot(n2, n2))));
  let L = frame.sunDir.xyz;
  let interior = frame.env.z > 0.5;
  let envScale = select(frame.env.x * frame.envAux.x, 0.0, frame.envAux.z > 0.5);
  var col: vec3f;
  if (in.info.x > 0.5) {
    // 液体：水的 F0 0.02。透过来的那部分：一颗小水珠像个小球透镜，把四周的景物缩成一个倒像，
    // 看到的约是四周光的平均，取环境图最模糊的一级
    let F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    let refl = envSample(reflect(-V, N), 0.05, interior) * envScale;
    let through = envSample(N, 1.0, interior) * envScale * in.tint.rgb;
    let H = normalize(L + V);
    let glint = in.sun * pow(max(dot(N, H), 0.0), 120.0) * 2.0;
    col = mix(through, refl, F) + glint;
  } else {
    // 散射角：光的传播方向（−L）和射向相机的方向（V）的夹角；对着太阳看时是前向散射
    let single = hgPhase(dot(-L, V), SMOKE_G);
    let diffuse = max(dot(N, L), 0.0) / 3.14159265;
    let ambient = envSample(N, 1.0, interior) * envScale;
    col = in.tint.rgb * (ambient + in.sun * mix(single, diffuse, t.b));
  }
  return vec4f(col * a, a);
}
