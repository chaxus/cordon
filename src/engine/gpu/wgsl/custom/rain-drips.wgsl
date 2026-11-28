// 屋檐滴水（world/rain.ts）。
// 每个实例一处滴水点，挂在离相机最近的几栋房子之一的檐口上：平屋顶四条边都滴，按边长均分取点；
// 双坡屋顶只在两道檐口（z 的两边）滴。uDrip[i]：x 是滴水点离墙面多远（天沟外沿），y 是滴水点的高。
// 攒够了水从静止开始自由落体，落到地面或海面，再攒下一滴。

@vertex fn vs_main(v: VIn, @location(4) aSeed: vec4f) -> RainOut {
  let i = i32(min(f32(BOX_SLOTS - 1), floor(aSeed.x * f32(BOX_SLOTS))));
  if (!boxOn(i)) { return hiddenOut(); }
  let lo = cu.uBoxMin[i];
  let hi = cu.uBoxMax[i];
  let off = cu.uDrip[i].x;
  let top = cu.uDrip[i].y;
  let w = hi.x - lo.x;
  let dz = select(hi.z - lo.z, 0.0, lo.w > 0.0);
  let t = aSeed.y * 2.0 * (w + dz);
  var e: vec2f;
  if (t < w) { e = vec2f(lo.x + t, lo.z - off); }
  else if (t < 2.0 * w) { e = vec2f(lo.x + t - w, hi.z + off); }
  else if (t < 2.0 * w + dz) { e = vec2f(lo.x - off, lo.z + t - 2.0 * w); }
  else { e = vec2f(hi.x + off, lo.z + t - 2.0 * w - dz); }
  let fall = sqrt(2.0 * max(0.1, top - landing(e).x) / 9.81);
  // 一滴攒水的时间 0.4–2 s，雨越大攒得越快
  let period = fall + (0.4 + 1.6 * aSeed.z) * (1.5 - cu.uRain);
  let tt = fract(cu.uTime / period + aSeed.w) * period;
  if (tt > fall || rainHash(aSeed.xyz * 41.0) > 0.3 + 0.7 * cu.uRain) { return hiddenOut(); }
  let p = vec3f(e.x, top - 4.905 * tt * tt, e.y);
  let vel = vec3f(0.0, -9.81 * tt - 0.5, 0.0);
  let cam = frame.camPos.xyz;
  let toP = p - cam;
  let dist = length(toP);
  let reach = dist / (0.5 * cu.uBox.x);
  var o: RainOut;
  o.uv = v.pos.xy;
  o.life = 0.0;
  // 檐口的水滴约 4 mm，画法同雨丝
  let pix = 2.0 / max(1.0, frame.screen.y * frame.screen.x);
  let wTrue = 0.007;
  let wd = max(wTrue, dist * pix * 0.8);
  let wp = p + normalize(vel) * (length(vel) / 30.0 * (v.pos.y - 0.5)) + sideOf(vec3f(0.0, -1.0, 0.0), toP) * (wd * v.pos.x);
  o.a = (wTrue / wd) * smoothstep(0.3, 1.5, dist) * (1.0 - smoothstep(0.7, 1.0, reach));
  o.col = rainLight(toP / max(dist, 1e-3));
  o.clip = frame.viewProj * vec4f(wp, 1.0);
  return o;
}

@fragment fn fs_main(in: RainOut) -> @location(0) vec4f {
  let across = 1.0 - (2.0 * in.uv.x) * (2.0 * in.uv.x);
  let along = sqrt(max(0.0, sin(3.14159 * in.uv.y)));
  return vec4f(in.col, in.a * across * along);
}
