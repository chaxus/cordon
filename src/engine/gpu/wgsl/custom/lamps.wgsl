// 灯批次（world/lamps.ts）：顶点色 × 亮度。aLamp = (周期 s，相位 0..1，亮着的时间占周期的比例)，周期 ≤ 0 常亮。
// 闪法按 LED 信标：点亮几乎是瞬间的（约 10 ms 到全亮），熄灭后按指数余辉衰减（约 80 ms 降到一成），灭着时留 4% 的底光。
struct LampOut { @builtin(position) clip: vec4f, @location(0) col: vec3f, @location(1) level: f32 };

fn lampLevel(lamp: vec3f, t: f32) -> f32 {
  if (lamp.x <= 0.0) { return 1.0; }
  let into = fract(t / lamp.x + lamp.y) * lamp.x;
  let lit = lamp.z * lamp.x;
  if (into < lit) { return max(0.04, 1.0 - exp(-into * 300.0)); }
  return max(0.04, exp(-(into - lit) * 28.0));
}

@vertex fn vs_main(v: VIn, @location(4) aLamp: vec3f) -> LampOut {
  var o: LampOut;
  o.clip = frame.viewProj * (obj.model * vec4f(v.pos, 1.0));
  o.col = v.col;
  o.level = lampLevel(aLamp, cu.uTime);
  return o;
}

@fragment fn fs_main(in: LampOut) -> @location(0) vec4f {
  return vec4f(obj.color.rgb * in.col * in.level, obj.color.a);
}
