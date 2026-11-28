/**
 * 关卡的搭建工具（Stage）：关卡、片区、建筑往这里放东西。
 *
 * - 静态的东西（墙、地面、道具）挂在 staticRoot，关卡最后按格子合并成大网格；会动的挂在 dynRoot。
 * - place 摆一个道具：按 ctx.props 建出来，摆好位置，把它的碰撞盒换算到世界坐标交给物理。
 * - box / slab 是不带做旧的方块（墙、楼板、线条），col 是只有碰撞的盒子。
 * - stack 摆集装箱堆，stairs / catwalk 摆楼梯和走道；这三种站上去是钢板，记在 metalRects 里给脚步声用。
 * - fenceRun 沿一条直线摆铁丝网围栏。
 */
import type { Material, Object3D } from '../three/binds';
import { Group, Mesh, Object3D as Node, Vector3 } from '../three/binds';
import type { GameContext } from '../context';
import { asModule, matsOf, propSpec, type PropOpts } from '../props/runtime';
import { bevelBox, box as boxGeo } from '../props/kit';
import { CONTAINER_SILL } from '../props/structures/containers';

/** 一个碰撞盒（道具局部坐标）。 */
interface LocalBox {
  min: number[];
  max: number[];
  surface?: string;
}

/** 摆放时的开关：dynamic 挂到动态根；noCol 不登记碰撞；colOpts 传给物理（如 playerOnly）。 */
export interface PlaceFlags {
  dynamic?: boolean;
  noCol?: boolean;
  colOpts?: object;
}

/** 方块的选项：bevel 倒角宽；cast / recv 投影、受影（默认都开）；parent 挂到别的节点下。 */
export interface BlockOpts {
  bevel?: number;
  cast?: boolean;
  recv?: boolean;
  parent?: Object3D;
}

/** 集装箱堆里的一层：箱型（20 / 40 / 'hc'）、颜色、选项（flip 掉头、reefer 挂冷藏机组、dx / dz 偏移）。 */
export type StackItem = [string | number, string, PropOpts?];

/** 这些道具没有碰撞（锥桶、油桶小到可以踢开，由别的系统处理）。 */
const NO_COLLIDE = new Set(['traffic_cone', 'jerry_can']);
/** 又薄又贴地的碰撞不登记，人直接跨过去（托盘、地上的板子）：顶不高过 WALK_TOP，自身不厚过 WALK_THICK。 */
const WALK_TOP = 0.2;
const WALK_THICK = 0.16;
/** 位置和层数 → 一个正整数（整数哈希），用作道具的 seed。 */
const hashSeed = (x: number, z: number, level: number): number => {
  let h = Math.imul(Math.round(x * 100), 0x27d4eb2d) ^ Math.imul(Math.round(z * 100), 0x165667b1);
  h = Math.imul(h ^ (h >>> 15) ^ (level + 1), 0x85ebca6b);
  return (((h ^ (h >>> 13)) >>> 0) % 99_991) + 1;
};
const CONTAINER: Record<string, string> = {
  '20': 'container20',
  '40': 'container40',
  hc: 'container40hc',
};
/** 冷藏机组的厚（physics 尺寸表里 reefer_unit 的 x）。 */
const REEFER = propSpec('reefer_unit');

export const createStage = (ctx: GameContext) => {
  const staticRoot = new Group(),
    dynRoot = new Group(),
    metalRects: [number, number, number, number][] = [],
    updaters: ((dt: number) => void)[] = [],
    placed: { name: string; x: number; y: number; z: number; yaw: number }[] = [],
    // 关卡里随机的东西跟着这一局的种子走（同一个种子摆出来一样）
    rand: () => number = ctx.rng?.fork ? ctx.rng.fork() : Math.random,
    mats = matsOf(ctx);
  staticRoot.name = 'level-static';
  dynRoot.name = 'level-dynamic';

  const M = (name: string, extra?: object): Material =>
      extra ? mats.get(name, extra) : mats.get(name),
    // 室内用的材质：不受天光、雨水影响
    MI = (name: string, extra?: object): Material => mats.get(name, { interior: true, ...extra }),
    matOf = (m: Material | string) => (typeof m === 'string' ? M(m) : m);

  const addBox = (min: number[] | Vector3, max: number[] | Vector3, opts: object) => {
    const fn = asModule(ctx.physics)['addBox'];
    if (typeof fn === 'function') {
      (fn as (a: unknown, b: unknown, o: object) => void)(min, max, opts);
    }
  };

  /** 方块：中心在 (x, y, z)，尺寸 sx × sy × sz。 */
  const box = (
    mat: Material | string,
    sx: number,
    sy: number,
    sz: number,
    x: number,
    y: number,
    z: number,
    opts: BlockOpts = {},
  ): Mesh => {
    // 不分段：这些方块不做顶点做旧，只要 uv 按米铺
    const geo = opts.bevel ? bevelBox(sx, sy, sz, opts.bevel) : boxGeo(sx, sy, sz, Infinity),
      mesh = new Mesh(geo, matOf(mat));
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = opts.recv !== false;
    mesh.position.set(x, y, z);
    (opts.parent ?? staticRoot).add(mesh);
    return mesh;
  };

  /** 方块：两个对角 (x0, y0, z0)、(x1, y1, z1)，先后顺序不限。 */
  const slab = (
    mat: Material | string,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    opts: BlockOpts = {},
  ): Mesh =>
    box(
      mat,
      Math.abs(x1 - x0),
      Math.abs(y1 - y0),
      Math.abs(z1 - z0),
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      (z0 + z1) / 2,
      opts,
    );

  /** 只有碰撞的盒子：两个对角，surface 是脚步声和弹孔用的表面。 */
  const col = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    surface = 'concrete',
    opts: object = {},
  ): void => {
    addBox(
      [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
      [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
      { surface, ...opts },
    );
  };

  /**
   * 道具的碰撞盒换到世界坐标。物理只有轴对齐的盒子，所以斜着摆的长盒子沿长边切成近似正方的几段，
   * 每段取转过之后的外包盒再按斜的程度收窄（45° 收 30%）：比外包盒贴身，段与段之间不留缝。
   */
  const v = new Vector3(),
    corner = new Vector3();
  const collide = (obj: Object3D, yaw: number, flags: PlaceFlags) => {
    const boxes = (obj.userData['colliders'] ?? []) as LocalBox[],
      c = Math.abs(Math.cos(yaw)),
      s = Math.abs(Math.sin(yaw)),
      square = Math.min(c, s) < 0.02;
    for (const b of boxes) {
      const lo = new Vector3(b.min[0], b.min[1], b.min[2]),
        hi = new Vector3(b.max[0], b.max[1], b.max[2]),
        opts = { surface: b.surface ?? 'metal', ...flags.colOpts };
      // 在世界里的高低（只有绕 y 转，摆的高度加上去）
      const bottom = obj.position.y + lo.y,
        top = obj.position.y + hi.y;
      if (top <= WALK_TOP && top - bottom <= WALK_THICK) {
        continue;
      }
      if (square) {
        const min = new Vector3(Infinity, bottom, Infinity),
          max = new Vector3(-Infinity, top, -Infinity);
        for (const x of [lo.x, hi.x]) {
          for (const z of [lo.z, hi.z]) {
            corner.set(x, 0, z).applyMatrix4(obj.matrixWorld);
            min.x = Math.min(min.x, corner.x);
            min.z = Math.min(min.z, corner.z);
            max.x = Math.max(max.x, corner.x);
            max.z = Math.max(max.z, corner.z);
          }
        }
        addBox(min, max, opts);
        continue;
      }
      const sx = hi.x - lo.x,
        sz = hi.z - lo.z,
        longX = sx >= sz,
        short = Math.max(0.2, Math.min(sx, sz)),
        n = Math.min(12, Math.max(1, Math.ceil(Math.max(sx, sz) / short))),
        piece = (longX ? sx : sz) / n,
        // 一段转过 yaw 之后的外包半宽；斜得越厉害收得越多（45° 时收 30%，正好盖住这一段的大部分）
        a = (longX ? piece : sx) / 2,
        d = (longX ? sz : piece) / 2,
        shrink = 1 - (0.3 * Math.min(c, s)) / Math.max(c, s),
        hx = (a * c + d * s) * shrink,
        hz = (a * s + d * c) * shrink;
      for (let k = 0; k < n; k += 1) {
        const t = (k + 0.5) / n;
        v.set(
          longX ? lo.x + sx * t : (lo.x + hi.x) / 2,
          0,
          longX ? (lo.z + hi.z) / 2 : lo.z + sz * t,
        ).applyMatrix4(obj.matrixWorld);
        addBox(new Vector3(v.x - hx, bottom, v.z - hz), new Vector3(v.x + hx, top, v.z + hz), opts);
      }
    }
  };

  /** 摆一个道具：在 (x, y, z)，绕 y 转 yaw。返回建好的对象。 */
  const place = (
    name: string,
    x: number,
    z: number,
    yaw = 0,
    opts: PropOpts = {},
    y = 0,
    flags: PlaceFlags = {},
  ): Object3D => {
    const build = ctx.props?.['build'],
      made =
        typeof build === 'function'
          ? (build as (n: string, o: PropOpts) => unknown)(name, opts)
          : null,
      obj = made instanceof Node ? made : new Group();
    obj.position.set(x, y, z);
    obj.rotation.y = yaw;
    (flags.dynamic ? dynRoot : staticRoot).add(obj);
    obj.updateMatrixWorld(true);
    if (!flags.noCol && !NO_COLLIDE.has(name)) {
      collide(obj, yaw, flags);
    }
    if (typeof obj.userData['update'] === 'function') {
      // 每帧现取：道具可能在运行中换掉自己的 update
      updaters.push((dt) => (obj.userData['update'] as ((dt: number) => void) | undefined)?.(dt));
    }
    placed.push({ name, x, y, z, yaw });
    return obj;
  };

  /** 道具占的地面记成钢板（按它的尺寸和朝向）。 */
  const markMetal = (obj: Object3D, x: number, z: number, yaw: number) => {
    const size = (obj.userData['size'] ?? [1, 1, 1]) as number[],
      c = Math.abs(Math.cos(yaw)),
      s = Math.abs(Math.sin(yaw)),
      hx = ((size[0] ?? 1) * c + (size[2] ?? 1) * s) / 2,
      hz = ((size[0] ?? 1) * s + (size[2] ?? 1) * c) / 2;
    metalRects.push([x - hx, z - hz, x + hx, z + hz]);
  };

  const stairs = (x: number, z: number, yaw = 0, y = 0, opts: PropOpts = {}) => {
    const obj = place('stairs_metal', x, z, yaw, opts, y);
    markMetal(obj, x, z, yaw);
    return obj;
  };

  /** 走道平台：rails 是 [左，右] 两侧要不要栏杆。 */
  const catwalk = (
    x: number,
    z: number,
    yaw = 0,
    y = 0,
    opts: PropOpts = {},
    rails: boolean[] = [true, true],
  ) => {
    const [l, r] = rails,
      mode = l && r ? 'both' : l ? 'left' : r ? 'right' : 'none',
      obj = place('catwalk', x, z, yaw, { ...opts, rails: mode }, y);
    markMetal(obj, x, z, yaw);
    return obj;
  };

  /**
   * 集装箱堆：从下往上一层层摞，每层随手放歪一点（jitter 是歪的程度，0 摆正）。
   * 箱子的变体（seed）和新旧（wear）按位置和层数算，不随这一局的随机数走：同一个堆，每局都是同一批箱子。
   * 冷藏箱（reefer）在 −x 一头挂冷藏机组，机组背面贴着箱子的前端墙、底边和箱底的侧梁顶齐平。
   */
  const stack = (x: number, z: number, items: StackItem[], yaw = 0, jitter = 1) => {
    const objs: Object3D[] = [];
    let y = 0;
    items.forEach(([size, color, opts = {}], level) => {
      const kind = CONTAINER[String(size)] ?? 'container20',
        [L, H] = propSpec(kind),
        off = (k: number) => (level ? (rand() * 2 - 1) * k * jitter : 0),
        cx = x + (opts.dx ?? 0) + off(0.06),
        cz = z + (opts.dz ?? 0) + off(0.04),
        // 落地的一层也没法摆得绝对正：转角各层都抖，往上抖得更多
        turn = yaw + (rand() * 2 - 1) * (level ? 0.02 : 0.012) * jitter + (opts.flip ? Math.PI : 0),
        obj = place(
          kind,
          cx,
          cz,
          turn,
          {
            color,
            seed: hashSeed(x, z, level),
            wear: opts.wear ?? 0.15 + ((hashSeed(z, x, level) % 1000) / 1000) * 0.75,
            doors: opts.doors ?? 0,
          },
          y,
        );
      markMetal(obj, cx, cz, yaw);
      if (opts.reefer) {
        const back = -(L / 2 + REEFER[0] / 2);
        place(
          'reefer_unit',
          cx + back * Math.cos(turn),
          cz - back * Math.sin(turn),
          turn,
          { seed: hashSeed(x, z, level) + 1 },
          y + CONTAINER_SILL,
        );
      }
      objs.push(obj);
      y += H;
    });
    return { top: y, objs };
  };

  /** 已经立了围栏柱（或门柱）的地方，按 10 cm 取整：两段围栏相接、围栏接门柱时不重复立柱。 */
  const posts = new Set<string>(),
    postKey = (x: number, z: number) => `${Math.round(x * 10)},${Math.round(z * 10)}`,
    notePost = (x: number, z: number) => void posts.add(postKey(x, z));

  /**
   * 铁丝网围栏：从 (x0, z0) 到 (x1, z1) 等分成几格 fence_panel（每格最多拉长 15%，最少压到 0.7 倍），
   * 每个分界处一根立柱，已经有柱子的地方不再立。碰撞是一道薄墙，外加一道只挡玩家的高墙（不让翻过去）。
   */
  const fenceRun = (x0: number, z0: number, x1: number, z1: number, seed: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0),
      [panelL, panelH] = propSpec('fence_panel'),
      n = Math.max(1, Math.ceil(len / (panelL * 1.15))),
      // 格子的局部 +x 顺着围栏走：左边那根柱子在起点一侧
      yaw = Math.atan2(-(z1 - z0), x1 - x0),
      at = (t: number): [number, number] => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t],
      free = (t: number) => !posts.has(postKey(...at(t)));
    for (let k = 0; k < n; k += 1) {
      const [cx, cz] = at((k + 0.5) / n),
        left = free(k / n),
        right = k === n - 1 && free(1),
        // 只要右边那根：把这一格掉个头，左边就到了终点一侧
        flip = right && !left,
        mode = left && right ? 'both' : left || right ? 'left' : 'none',
        panel = place(
          'fence_panel',
          cx,
          cz,
          yaw + (flip ? Math.PI : 0),
          { seed: seed * 13 + k * 5 + 1, posts: mode },
          0,
          { noCol: true },
        );
      panel.scale.x = Math.max(0.7, len / n / panelL);
      if (left) notePost(...at(k / n));
      if (right) notePost(...at(1));
    }
    // 斜着的围栏按 1.5 m 一段登记碰撞
    const parts = Math.abs(x1 - x0) < 0.01 || Math.abs(z1 - z0) < 0.01 ? 1 : Math.ceil(len / 1.5);
    for (let k = 0; k < parts; k += 1) {
      const [ax, az] = at(k / parts),
        [bx, bz] = at((k + 1) / parts);
      col(
        Math.min(ax, bx) - 0.04,
        0,
        Math.min(az, bz) - 0.04,
        Math.max(ax, bx) + 0.04,
        panelH,
        Math.max(az, bz) + 0.04,
        'metal',
      );
      col(
        Math.min(ax, bx) - 0.25,
        0,
        Math.min(az, bz) - 0.25,
        Math.max(ax, bx) + 0.25,
        6,
        Math.max(az, bz) + 0.25,
        'metal',
        { playerOnly: true },
      );
    }
  };

  const isMetal = (x: number, z: number): boolean =>
    metalRects.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);

  return {
    ctx,
    staticRoot,
    dynRoot,
    metalRects,
    updaters,
    placed,
    rand,
    M,
    MI,
    box,
    slab,
    col,
    place,
    stairs,
    catwalk,
    stack,
    fenceRun,
    notePost,
    isMetal,
  };
};

/** 关卡的搭建工具。 */
export type Stage = ReturnType<typeof createStage>;
