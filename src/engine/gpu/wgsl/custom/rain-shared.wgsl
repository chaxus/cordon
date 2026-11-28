// 雨（world/rain.ts）的雨丝、屋檐滴水、水花共用的部分。
// uBoxMin / uBoxMax：离相机最近的 BOX_SLOTS 个室内范围（没有的槽位 min = max = 0）。uBoxMin.w 是双坡屋顶的檐口高：
// 大于 0 时屋脊沿 x、在 z 方向的正中，高 uBoxMax.y，两侧往 z 的两边落到檐口；等于 0 是平屋顶，高 uBoxMax.y。
// uGround：岸线 x、地面 y、海面 y。uBox：跟着相机的雨滴盒子；uWind：当前的风；uDrift：风累积的水平位移。

const BOX_SLOTS = 4;
const SKY_SLOTS = 8;
/** 最大雨强（uRain = 1）：40 mm/h，暴雨。 */
const MAX_RATE = 40.0;

struct RainOut {
  @builtin(position) clip: vec4f,
  @location(0) col: vec3f,
  @location(1) a: f32,
  @location(2) uv: vec2f,
  @location(3) life: f32,
};
/** 不画的顶点扔到裁剪空间外面。 */
const HIDDEN = vec4f(2.0, 2.0, 2.0, 1.0);

fn hiddenOut() -> RainOut {
  var o: RainOut;
  o.clip = HIDDEN;
  o.col = vec3f(0.0);
  o.a = 0.0;
  o.uv = vec2f(0.0);
  o.life = 0.0;
  return o;
}

/** Dave Hoskins 的 "Hash without Sine"（MIT，shadertoy.com/view/4djSRW）：0–1 的伪随机数。 */
fn rainHash(p: vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}

fn boxOn(i: i32) -> bool { return any(cu.uBoxMax[i].xyz > cu.uBoxMin[i].xyz); }
/** 第 i 个室内范围在 xz 处的屋面高。 */
fn roofY(i: i32, xz: vec2f) -> f32 {
  let lo = cu.uBoxMin[i];
  let hi = cu.uBoxMax[i];
  if (lo.w <= 0.0) { return hi.y; }
  let half = max(0.5 * (hi.z - lo.z), 1e-3);
  return mix(hi.y, lo.w, clamp(abs(xz.y - (lo.z + half)) / half, 0.0, 1.0));
}
/** 室内：在某个室内范围里、屋面以下（四周放宽 0.15 m，往下放宽 1 m 盖住地板，往上放宽 0.3 m 盖住屋面）。 */
fn indoors(p: vec3f) -> bool {
  for (var i = 0; i < BOX_SLOTS; i++) {
    if (boxOn(i) && all(p.xz > cu.uBoxMin[i].xz - 0.15) && all(p.xz < cu.uBoxMax[i].xz + 0.15)
        && p.y > cu.uBoxMin[i].y - 1.0 && p.y < roofY(i, p.xz) + 0.3) {
      return true;
    }
  }
  return false;
}
/** 雨落到的面在 xz 处的高：屋顶（在某栋房子的范围里）、岸线以内的地面、岸线以外的海面。kind：0 地面，1 海面，2 屋顶。 */
fn landing(xz: vec2f) -> vec2f {
  var y = select(cu.uGround.y, cu.uGround.z, xz.x > cu.uGround.x);
  var kind = select(0.0, 1.0, xz.x > cu.uGround.x);
  for (var i = 0; i < BOX_SLOTS; i++) {
    if (boxOn(i) && all(xz > cu.uBoxMin[i].xz) && all(xz < cu.uBoxMax[i].xz)) {
      y = roofY(i, xz);
      kind = 2.0;
    }
  }
  return vec2f(y, kind);
}

/** Marshall–Palmer 分布 N(D) = N0 e^(−Λ D) 的斜率 Λ = 4.1 R^−0.21（mm⁻¹，R 是雨强 mm/h）。 */
fn mpSlope(r: f32) -> f32 { return 4.1 * pow(r, -0.21); }
/**
 * 雨滴直径（mm），限在 0.5–5 mm。实例只有每立方米不到一颗（真实的雨约上千颗），所以按看得见的程度抽：
 * 亮度跟截面积 D² 走，抽样分布取 D² N(D)（最大雨强的 Marshall–Palmer 分布乘 D²，即形状 3 的 Gamma 分布，
 * 三个独立的指数分布相加）。每颗雨滴的直径（也就是下落速度）固定，雨量变化时不会跳。
 */
fn dropDiameter(s: vec4f) -> f32 {
  let u = vec3f(rainHash(s.xyz * 91.7 + 1.3), rainHash(s.zxy * 57.1 + 4.9), rainHash(s.yzx * 33.3 + 8.1));
  let e = -log(1.0 - 0.999 * u);
  return clamp(0.5 + (e.x + e.y + e.z) / mpSlope(MAX_RATE), 0.5, 5.0);
}
/**
 * 当前雨强（uRain 0–1 对应 1–40 mm/h）下留下这颗雨滴的概率：两个分布之比 e^(−(Λ_R − Λ_max)(D − 0.5))，
 * 画出来的就是当前雨强的分布（小雨里大雨滴少）；再乘一个观感系数 uRain^0.6：细雨在镜头里几乎是一层雾，能看清的雨丝少。
 */
fn rainKeep(d: f32) -> f32 {
  let r = 1.0 + (MAX_RATE - 1.0) * cu.uRain;
  return pow(cu.uRain, 0.6) * exp(-(mpSlope(r) - mpSlope(MAX_RATE)) * (d - 0.5));
}
/** 雨滴的收尾速度（m/s）：Atlas 等人（1973）拟合的 9.65 − 10.3 e^(−0.6 D)。 */
fn terminalSpeed(d: f32) -> f32 { return max(1.0, 9.65 - 10.3 * exp(-0.6 * d)); }

/** 一颗空中的雨滴：位置、速度、直径（mm）、当前雨强下要不要画。 */
struct Drop { p: vec3f, vel: vec3f, dia: f32, keep: bool };
/**
 * 种子 s 的雨滴现在在哪：在跟着相机的盒子里循环下落。水平方向走的是风累积的位移（uDrift，rain.ts 每帧积分），
 * 阵风变化时不会跳。雨丝和水花用同一份种子，水花就是这颗雨滴落地的那一下。
 */
fn dropAt(s: vec4f, cam: vec3f) -> Drop {
  var d: Drop;
  d.dia = dropDiameter(s);
  let fall = terminalSpeed(d.dia);
  d.vel = vec3f(cu.uWind.x, -fall, cu.uWind.z);
  let q = s.xyz * cu.uBox + vec3f(cu.uDrift.x, -fall * cu.uTime, cu.uDrift.y);
  d.p = cam + (fract((q - cam) / cu.uBox + 0.5) - 0.5) * cu.uBox;
  d.keep = rainHash(s.xyz * 17.0 + 3.1) < rainKeep(d.dia);
  return d;
}

/**
 * 水滴的颜色：环境光 + 太阳的前向散射 + 闪电（uFlash，打雷那一下整片雨发白）。view 是相机到水滴的方向。
 * 前向散射用 Henyey–Greenstein 相函数，g 0.87：毫米级水滴几何光学的不对称因子（Hansen & Travis 1974）。
 */
fn rainLight(view: vec3f) -> vec3f {
  let g = 0.87;
  let k = 1.0 + g * g - 2.0 * g * dot(view, cu.uSunDir);
  return cu.uAmb + cu.uSunCol * (1.0 - g * g) / (12.566 * k * sqrt(k)) + vec3f(cu.uFlash);
}
/** 和 dir、toP 都垂直的单位向量（朝相机的细长四边形往两边展开的方向）；两者平行时随便取一个水平方向。 */
fn sideOf(dir: vec3f, toP: vec3f) -> vec3f {
  let c = cross(dir, toP);
  return select(vec3f(1.0, 0.0, 0.0), c / sqrt(max(dot(c, c), 1e-12)), dot(c, c) > 1e-10);
}
