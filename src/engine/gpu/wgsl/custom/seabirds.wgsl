// 海鸥（world/seabirds.ts）：位置、朝向、扇翅都在顶点着色器里算，网格只存一只鸟的局部形状
// （x 朝前、y 朝上、z 沿翼展），每只鸟的航线参数放在 aPath、aFlight 里。
// aPath = (航线中心 xyz，半径)；aFlight = (角速度 rad/s，正负是绕的方向；相位；扇翅频率 rad/s；侧倾 rad)。
// 航线是一个压扁的椭圆，绕一圈上下起伏两次；往上爬时扇翅，往下滑时收成 M 形滑翔（内翼上扬、外翼下垂）。

// ROOT、ELBOW（翼根、肘离身子中线多远）和 PATH（航线 x、y、z 方向的摆幅比例）由 world/seabirds.ts 的 SEABIRD_WGSL 拼在前面。

fn flightPos(path: vec4f, a: f32) -> vec3f {
  let r = path.w;
  return path.xyz + vec3f(cos(a) * r * PATH.x, sin(2.0 * a) * r * PATH.y, sin(a) * r * PATH.z);
}

@vertex fn vs_main(v: VIn, @location(4) aPath: vec4f, @location(5) aFlight: vec4f) -> @builtin(position) vec4f {
  let t = cu.uTime;
  let a = aFlight.y + t * aFlight.x;
  let p = flightPos(aPath, a);
  // 速度方向：对航线求导（乘角速度的正负，让顺时针绕的鸟也朝前飞）
  let r = aPath.w;
  let vel = vec3f(-sin(a) * r * PATH.x, cos(2.0 * a) * 2.0 * r * PATH.y, cos(a) * r * PATH.z) * sign(aFlight.x);
  let fw = normalize(vel);
  let side0 = normalize(cross(fw, vec3f(0.0, 1.0, 0.0)));
  let up0 = cross(side0, fw);
  // 侧倾：绕前进方向转，朝圈里倒。side0 在逆时针绕（角速度为正）时指向圈里，顺时针时指向圈外
  let bank = -aFlight.w * sign(aFlight.x);
  let side = side0 * cos(bank) + up0 * sin(bank);
  let up = up0 * cos(bank) - side0 * sin(bank);
  // 爬升时扇翅，滑翔时收成 M 形
  let climb = smoothstep(-0.02, 0.12, fw.y);
  let flap = sin(t * aFlight.z + aFlight.y * 5.0) * 0.55 * climb;
  let inner = mix(0.14, 0.05, climb) + flap;
  let outer = inner + mix(-0.32, 0.0, climb) + flap * 0.6;
  // 只有翼根以外的部分跟着扇，身子和尾巴不动
  let s = max(abs(v.pos.z) - ROOT, 0.0);
  let sIn = min(s, ELBOW - ROOT);
  let sOut = max(s - (ELBOW - ROOT), 0.0);
  let lift = sIn * sin(inner) + sOut * sin(outer);
  let reach = (min(abs(v.pos.z), ROOT) + sIn * cos(inner) + sOut * cos(outer)) * sign(v.pos.z);
  let world = p + fw * v.pos.x + side * reach + up * (v.pos.y + lift);
  return frame.viewProj * (obj.model * vec4f(world, 1.0));
}

@fragment fn fs_main() -> @location(0) vec4f { return obj.color; }
