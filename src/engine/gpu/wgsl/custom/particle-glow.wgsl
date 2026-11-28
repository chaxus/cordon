// 发光的粒子（火花、闪光）的片元部分（systems/particles/layer.ts 的 glow 层，加法混合）。
// 形状取图集的覆盖度，颜色在 CPU 上按黑体温度算好（aTint），这里只乘形状。

@fragment fn fs_main(in: PartOut) -> @location(0) vec4f {
  let k = textureSample(uTex, uTexSamp, in.uv).a * in.tint.a;
  if (k < 0.002) { discard; }
  return vec4f(in.tint.rgb * k, 0.0);
}
