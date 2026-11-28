// 雨点落下溅起的水花（world/rain.ts）。
// 每个实例和同一下标的雨丝是同一颗雨滴（同一份种子，rain-shared.wgsl 的 dropAt）：水花就是它落到地面、海面或屋顶的那一下，
// 落点、时刻、大小都由雨滴本身定（雨滴越大溅得越大）。水洼里的水花更亮（水面把水珠托起来，看得更清楚）。
// 一处水花画成一块竖着朝相机的四边形，片元里画一圈往外抛的小水珠、中间一柱水和落点上扩开的水纹。

/** 一处水花持续多久（s）：皇冠起落约 0.2 s，水纹再扩一会儿。 */
const SPLASH_LIFE = 0.4;

/** 是不是水洼：路面高度（高度贴图 R，world/apron-field.ts）比水位 uWater.x 低 uWater.w 以上（地面着色器、isPuddle 同一个判断）。 */
fn puddle(xz: vec2f) -> f32 {
  let uv = (xz - cu.uMaskRect.xy) * cu.uMaskRect.zw;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return 0.0; }
  let h = cu.uWater.y + cu.uWater.z * textureSampleLevel(uMask, uMaskSamp, uv, 0.0).r;
  return step(cu.uWater.w, cu.uWater.x - h);
}

@vertex fn vs_main(v: VIn, @location(4) aSeed: vec4f) -> RainOut {
  let cam = frame.camPos.xyz;
  let d = dropAt(aSeed, cam);
  if (!d.keep) { return hiddenOut(); }
  // 雨滴在盒子里从上往下循环：上一次穿过落点面是多久以前（现在已经在面下面，或者已经绕回盒子顶上）
  let hit = landing(d.p.xz);
  let fall = -d.vel.y;
  let h = cu.uBox.y;
  if (abs(hit.x - cam.y) > 0.5 * h) { return hiddenOut(); }
  let since = select((hit.x - d.p.y + h) / fall, (hit.x - d.p.y) / fall, d.p.y <= hit.x);
  let life = since / SPLASH_LIFE;
  // 落下那一下的位置：现在的水平位置往回退这段时间里风吹走的距离
  let xz = d.p.xz - vec2f(d.vel.x, d.vel.z) * since;
  let p = vec3f(xz.x, landing(xz).x + 0.003, xz.y);
  let toP = p - cam;
  let dist = length(toP);
  let reach = dist / (0.5 * cu.uBox.x);
  if (life >= 1.0 || reach >= 1.0 || (indoors(p + vec3f(0.0, 0.1, 0.0)) && hit.y < 1.5)) { return hiddenOut(); }
  var o: RainOut;
  o.uv = v.pos.xy;
  o.life = life;
  // 皇冠的大小约是雨滴直径的二三十倍
  let size = 0.02 + 0.015 * d.dia;
  let side = sideOf(vec3f(0.0, 1.0, 0.0), toP);
  let wp = p + side * (size * 3.0 * v.pos.x) + vec3f(0.0, size * 2.5 * v.pos.y, 0.0);
  let bright = select(1.0, mix(0.6, 1.0, puddle(xz)), hit.y < 0.5);
  // 溅起的水珠比空中的雨滴亮：每颗都是一粒小透镜，把天空和太阳聚成一个亮点
  o.col = rainLight(toP / max(dist, 1e-3)) * 2.5;
  o.a = (1.0 - life) * (1.0 - smoothstep(0.7, 1.0, reach)) * bright;
  o.clip = frame.viewProj * vec4f(wp, 1.0);
  return o;
}

@fragment fn fs_main(in: RainOut) -> @location(0) vec4f {
  // 四边形里的坐标：x −1..1（横），y 0..1（往上）
  let q = vec2f(in.uv.x * 2.0, in.uv.y);
  let t = in.life;
  var a = 0.0;
  // 皇冠：六颗小水珠沿抛物线往外、往上飞，再落下
  for (var k = 0; k < 6; k++) {
    // 每颗水珠飞的高度和远近不一样（黄金分割错开），水花不是左右对称的
    let jit = fract(f32(k) * 0.618 + 0.3);
    let dirx = (f32(k) - 2.5) / 2.5 * (0.7 + 0.5 * jit);
    let c = vec2f(dirx * t * 0.9, (0.3 + 0.5 * fract(jit * 3.7)) * sin(3.14159 * t));
    let d = length((q - c) * vec2f(1.0, 1.6));
    a += smoothstep(0.12, 0.0, d);
  }
  // 中间一柱水：前半段往上冒，后半段落回去
  let jet = smoothstep(0.08, 0.0, abs(q.x)) * step(q.y, 0.7 * sin(3.14159 * min(1.0, t * 1.6)));
  // 落点上一圈扩开的水纹
  let ring = smoothstep(0.06, 0.0, abs(length(vec2f(q.x, q.y * 6.0)) - t)) * step(q.y, 0.08);
  let alpha = clamp(a * 0.9 + jet * 0.8 + ring * 0.6, 0.0, 1.0) * in.a;
  if (alpha < 0.003) { discard; }
  return vec4f(in.col, alpha);
}
