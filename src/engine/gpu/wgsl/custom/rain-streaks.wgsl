// 雨丝（world/rain.ts）。
// 每个实例一颗雨滴（rain-shared.wgsl 的 dropAt），画成一条朝相机的细长四边形：
// 长 = 下落速度 × 曝光时间（动态模糊拉出来的那一道），宽按水滴直径。

/** 相机的曝光时间（s）：雨丝的长度是这段时间里雨滴落下的距离。 */
const EXPOSURE = 1.0 / 30.0;

fn skylit(p: vec3f) -> bool {
  for (var i = 0; i < SKY_SLOTS; i++) {
    let s = cu.uSky[i];
    if (abs(p.x - s.x) < s.z && abs(p.z - s.y) < s.w) { return true; }
  }
  return false;
}

@vertex fn vs_main(v: VIn, @location(4) aSeed: vec4f) -> RainOut {
  let cam = frame.camPos.xyz;
  let d = dropAt(aSeed, cam);
  let toP = d.p - cam;
  let dist = length(toP);
  // 盒子的水平半宽：再远就出盒子了，雨丝在这之前淡完
  let reach = dist / (0.5 * cu.uBox.x);
  // 远处的雨丝只有一两个像素、又已经在变淡：提前丢掉一部分省顶点（farDrop），从半宽的 55% 起丢，到边上丢七成
  let farDrop = smoothstep(0.55, 1.0, reach) * 0.7;
  if (!d.keep || (indoors(d.p) && !skylit(d.p)) || d.p.y < landing(d.p.xz).x
      || rainHash(aSeed.yzx * 29.0 + 7.7) < farDrop) {
    return hiddenOut();
  }
  var o: RainOut;
  o.uv = v.pos.xy;
  o.life = 0.0;
  let dir = normalize(d.vel);
  let side = sideOf(dir, toP);
  let len = length(d.vel) * EXPOSURE;
  // 画出来的宽：水滴直径的 1.5 倍再加 3 mm（折射和反光让它看起来比本身粗），再远也不小于 0.8 像素，变宽的那部分按比例变淡
  let pix = 2.0 / max(1.0, frame.screen.y * frame.screen.x);
  let wTrue = d.dia * 0.0015 + 0.003;
  let w = max(wTrue, dist * pix * 0.8);
  let wp = d.p + dir * (len * (v.pos.y - 0.5)) + side * (w * v.pos.x);
  // 离相机不到 1.5 m 的雨丝在画面上又粗又糊，淡掉；盒子半宽的 70% 起淡出
  let near = smoothstep(0.3, 1.5, dist);
  let edge = 1.0 - smoothstep(0.7, 1.0, reach);
  o.a = (wTrue / w) * near * edge;
  o.col = rainLight(toP / max(dist, 1e-3));
  o.clip = frame.viewProj * vec4f(wp, 1.0);
  return o;
}

@fragment fn fs_main(in: RainOut) -> @location(0) vec4f {
  let across = 1.0 - (2.0 * in.uv.x) * (2.0 * in.uv.x);
  let along = sqrt(max(0.0, sin(3.14159 * in.uv.y)));
  return vec4f(in.col, in.a * across * along);
}
