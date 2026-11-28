/**
 * 粒子、碎块、弹着点共用的取样：区间里取数、圆锥里取方向。
 */
type Vec = { x: number; y: number; z: number };

export const TAU = 2 * Math.PI;

/** a 到 b 之间均匀取一个数。 */
export const between = (rand: () => number, a: number, b: number) => a + (b - a) * rand();

/** a 到 b 之间按对数均匀取一个数（大多靠近小的那头；a、b 都要大于 0）。 */
export const logBetween = (rand: () => number, a: number, b: number) => a * (b / a) ** rand();

/**
 * 绕 axis（单位向量）、半顶角 half（弧度）的圆锥里均匀（按立体角）取一个方向，写进 out 并返回它。
 */
export const coneDir = <T extends Vec>(axis: Vec, half: number, rand: () => number, out: T): T => {
  const cosT = 1 - rand() * (1 - Math.cos(half)),
    sinT = Math.sqrt(1 - cosT * cosT),
    phi = rand() * TAU,
    // 和 axis 垂直的两个方向 u、w：先拿一个不和 axis 平行的方向叉一下
    [ax, ay, az] = Math.abs(axis.y) < 0.9 ? [0, 1, 0] : [1, 0, 0],
    ux0 = ay * axis.z - az * axis.y,
    uy0 = az * axis.x - ax * axis.z,
    uz0 = ax * axis.y - ay * axis.x,
    ul = Math.hypot(ux0, uy0, uz0),
    ux = ux0 / ul,
    uy = uy0 / ul,
    uz = uz0 / ul,
    wx = axis.y * uz - axis.z * uy,
    wy = axis.z * ux - axis.x * uz,
    wz = axis.x * uy - axis.y * ux,
    a = sinT * Math.cos(phi),
    b = sinT * Math.sin(phi);
  out.x = axis.x * cosT + ux * a + wx * b;
  out.y = axis.y * cosT + uy * a + wy * b;
  out.z = axis.z * cosT + uz * a + wz * b;
  return out;
};
