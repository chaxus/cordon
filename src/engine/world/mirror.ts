/**
 * 水平面的平面反射（码头地面的积水、海面）。
 *
 * 每帧主画面之前（render.addPrePass），把相机按反射面翻到面下面，用斜近裁剪面（Lengyel 2005）切掉面以下的东西，
 * 把世界画进一张贴图；材质按 uReflMatrix 把世界坐标投到这张图上取倒影。贴图和 uReflMatrix 总是一起更新，
 * 隔帧复用时取的是上次那台反射相机看到的样子，倒影的位置差的只是这几帧里视差的变化。
 * 渲染器一帧最多画两个反射（gpu/scene-draw.ts 的 MAX_REFLECTIONS），每个反射占一个槽位（slot）。
 * 不画的时候：画质关了反射、相机在室内或在面以下、这个面不在画面里。
 */
import {
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  PerspectiveCamera,
  Plane,
  RGBAFormat,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from '../three/binds';
import type { Camera, Object3D, Texture } from 'three';
import type { CanvasRenderer } from '../context';
import type { RainBox } from './rain';

/** 材质里取倒影要的 uniform（gpu/water-specs.ts 的 apron、sea 规格）。 */
export interface MirrorUniforms {
  uReflOn: { value: number };
  uReflLod: { value: number };
  uReflMatrix: { value: Matrix4 };
  uRefl: { value: Texture | null };
}
interface MirrorHost {
  quality?: { planar?: number };
  level?: { interiorBoxes?: ReadonlyArray<RainBox> };
  render?: {
    resolution?: { x: number; y: number };
    renderWorld: (camera: PerspectiveCamera, target: WebGLRenderTarget, slot?: number) => void;
  };
}
export interface MirrorOptions {
  name: string;
  /** 渲染器的反射槽位（0 到 MAX_REFLECTIONS − 1），每个反射一个。 */
  slot: number;
  /** 反射面的高（世界 y）。 */
  planeY: number;
  /** 反射图是主画面的几分之一大（再乘画质的 planar）。 */
  scale: number;
  /** 反射面铺在哪里（世界 xz）：不在画面里就不画。 */
  area: { x0: number; x1: number; z0: number; z1: number };
  /** 画反射时藏起来的东西（反射面自己、贴着面的东西）。 */
  hide: Object3D[];
  /**
   * 只画哪些东西：传了就把场景（scene）里包围球不满足 keep 的网格藏起来再画（实例化网格的包围球只是一个实例的，不筛）。
   * 海面用它只画水边和水那边的东西（陆地深处的东西翻到水面下以后还在陆地底下，海面上映不到）。
   */
  only?: {
    scene: { traverseVisible: (fn: (o: Object3D) => void) => void };
    keep: (center: Vector3, radius: number) => boolean;
  };
  /** 相机朝向没怎么变时隔几帧才重画一次（1：每帧画）；转身时立刻重画，免得旧图盖不住新看到的那一块。 */
  every?: number;
}

/** 面以下多少开始切：比面低一点，船壳、岸壁贴着水面的那一截还在倒影里，倒影和实物接得上。 */
const CLIP_BELOW = 0.03;
/**
 * 相机几乎没动时最多复用几帧：两帧，走动的人和车在倒影里最多晚两帧（约 33 ms）。
 * 码头地面和海面两个反射都看得到的机位，这样帧率才和只有一个反射时持平（见 docs/design-notes.md）。
 */
const REUSE_FRAMES = 2;
/** 相机几乎没动：位置差不到 4 cm、朝向差不到约 0.1°。 */
const STILL = { move: 0.04, turn: 0.002 };
/** 转身多少就算"转了"（弧度，约 1°），隔帧复用的反射要立刻重画。 */
const TURNED = 0.017;
/** 反射图宽高按 32 像素对齐（rgba16float 一行 256 字节，和 WebGPU 拷贝的行对齐一致），最小 128。 */
const ALIGN = 32;
/** 反射图 mip 的基准高度（像素），见 sizeTarget。 */
const REFL_LOD_BASE = 256;
/** 世界坐标 → 反射图 uv（GL 约定：裁剪空间 −1..1 → 0..1）。 */
const TO_UV = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/** 点投到 viewProj（列主序）下是否在画面里（留一点边）。 */
const onScreen = (m: ArrayLike<number>, x: number, y: number, z: number) => {
  const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
  if (w <= 0.01) return false;
  const cx = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w,
    cy = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w;
  return Math.abs(cx) < 1.1 && Math.abs(cy) < 1.1;
};

const inArea = (a: MirrorOptions['area'], x: number, z: number) =>
  x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1;

/** 画面中心和四个角的视线打到反射面上的点在不在 area 里（相机在水面上往下看时，面上的采样点可能全在画面外）。 */
const raysHit = (inv: ArrayLike<number>, eye: Vector3, opts: MirrorOptions) => {
  for (const [nx, ny] of [
    [0, 0],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    // 远裁剪面上的点：viewProj 的逆乘 (nx, ny, 1, 1)
    const w = inv[3]! * nx + inv[7]! * ny + inv[11]! + inv[15]!,
      px = (inv[0]! * nx + inv[4]! * ny + inv[8]! + inv[12]!) / w,
      py = (inv[1]! * nx + inv[5]! * ny + inv[9]! + inv[13]!) / w,
      pz = (inv[2]! * nx + inv[6]! * ny + inv[10]! + inv[14]!) / w,
      t = (opts.planeY - eye.y) / (py - eye.y);
    if (t > 0 && t <= 1 && inArea(opts.area, eye.x + (px - eye.x) * t, eye.z + (pz - eye.z) * t))
      return true;
  }
  return false;
};

/** 反射面在不在画面里：面上 7×7 个点、面上离相机最近的那一点、画面中心和四角的视线，有一个打中就算。 */
const areaVisible = (
  camera: Camera,
  eye: Vector3,
  opts: MirrorOptions,
  vp: Matrix4,
  inv: Matrix4,
) => {
  vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const m = vp.elements,
    { x0, x1, z0, z1 } = opts.area,
    y = opts.planeY;
  if (onScreen(m, Math.min(x1, Math.max(x0, eye.x)), y, Math.min(z1, Math.max(z0, eye.z))))
    return true;
  for (let i = 0; i <= 6; i += 1)
    for (let j = 0; j <= 6; j += 1)
      if (onScreen(m, x0 + ((x1 - x0) * i) / 6, y, z0 + ((z1 - z0) * j) / 6)) return true;
  return raysHit(inv.copy(vp).invert().elements, eye, opts);
};

/** 相机在不在哪个室内范围里。 */
const indoors = (boxes: ReadonlyArray<RainBox>, p: Vector3) =>
  boxes.some(({ min, max }) => {
    if (!min || !max) return false;
    const inY = p.y > (min.y ?? -Infinity) && p.y < (max.y ?? Infinity);
    return inY && p.x > min.x && p.x < max.x && p.z > min.z && p.z < max.z;
  });

/** 矩阵三个轴里最大的缩放（包围球半径要乘它）。 */
const maxScale = (e: ArrayLike<number>) =>
  Math.sqrt(
    Math.max(
      e[0]! ** 2 + e[1]! ** 2 + e[2]! ** 2,
      e[4]! ** 2 + e[5]! ** 2 + e[6]! ** 2,
      e[8]! ** 2 + e[9]! ** 2 + e[10]! ** 2,
    ),
  );

/**
 * 斜近裁剪面（Lengyel, "Oblique View Frustum Depth Projection and Clipping", 2005）：把投影矩阵的近平面换成
 * plane（相机空间，(n, d)），面以下的东西不进反射图。proj 是 GL 约定的列主序矩阵，原地改；inv 是借来的临时矩阵。
 */
const obliqueNear = (proj: Matrix4, plane: Vector4, inv: Matrix4) => {
  const e = proj.elements,
    m = inv.copy(proj).invert().elements,
    sx = Math.sign(plane.x),
    sy = Math.sign(plane.y),
    // 裁剪空间里离面最远的那个角 (±1, ±1, 1, 1) 换回相机空间，和面的点积
    qx = m[0]! * sx + m[4]! * sy + m[8]! + m[12]!,
    qy = m[1]! * sx + m[5]! * sy + m[9]! + m[13]!,
    qz = m[2]! * sx + m[6]! * sy + m[10]! + m[14]!,
    qw = m[3]! * sx + m[7]! * sy + m[11]! + m[15]!,
    k = 2 / (plane.x * qx + plane.y * qy + plane.z * qz + plane.w * qw);
  e[2] = plane.x * k - e[3]!;
  e[6] = plane.y * k - e[7]!;
  e[10] = plane.z * k - e[11]!;
  e[14] = plane.w * k - e[15]!;
};

/** 建一个反射。pass 交给 render.addPrePass；enabled 关掉就不画（材质退回环境反射）。 */
export const createMirror = (ctx: MirrorHost, uniforms: MirrorUniforms, opts: MirrorOptions) => {
  const camera = new PerspectiveCamera(),
    target = new WebGLRenderTarget(16, 16, {
      type: HalfFloatType,
      format: RGBAFormat,
      colorSpace: LinearSRGBColorSpace,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    }),
    tmp = {
      eye: new Vector3(),
      fwd: new Vector3(),
      up: new Vector3(),
      center: new Vector3(),
      size: new Vector2(),
      vp: new Matrix4(),
      inv: new Matrix4(),
      last: new Matrix4(),
      plane: new Plane(),
      clip: new Vector4(),
      normal: new Vector3(0, 1, 0),
    },
    hidden: Object3D[] = [],
    was: boolean[] = [];
  target.texture.name = opts.name;
  camera.matrixAutoUpdate = true;
  let age = 0;
  const state = { target, camera, enabled: true, active: false, pass };

  const off = () => {
    uniforms.uReflOn.value = 0;
    state.active = false;
  };
  /** 相机比上次画反射时动了多少：0 几乎没动，1 平移或小转，2 转身。 */
  const motion = (world: Matrix4) => {
    const a = world.elements,
      b = tmp.last.elements;
    // 朝前方向（矩阵第三列）的夹角
    const turn = Math.acos(Math.min(1, a[8]! * b[8]! + a[9]! * b[9]! + a[10]! * b[10]!));
    if (turn > TURNED) return 2;
    for (let i = 0; i < 16; i += 1)
      if (Math.abs(a[i]! - b[i]!) >= (i >= 12 ? STILL.move : STILL.turn)) return 1;
    return 0;
  };
  const sizeTarget = (renderer: CanvasRenderer, quality: number) => {
    const res = ctx.render?.resolution,
      size = res && res.x > 8 ? res : renderer.getDrawingBufferSize(tmp.size),
      fit = (v: number) => Math.max(128, Math.round((v * quality * opts.scale) / ALIGN) * ALIGN),
      w = fit(size.x),
      h = fit(size.y);
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    // 材质按粗糙度往上加的 mip 级数以 256 像素高为基准：反射图一个像素对着的视角是视场 / h，
    // 加上 log2(h / 256) 以后，同样的粗糙度在任何分辨率、任何反射图大小下糊成同样大的视角
    uniforms.uReflLod.value = Math.log2(h / REFL_LOD_BASE);
  };
  /** 相机按反射面翻下去：位置、朝前、朝上三个都翻 y。 */
  const mirrorCamera = (from: PerspectiveCamera) => {
    const { eye, fwd, up, plane, clip } = tmp,
      y = opts.planeY;
    fwd.set(0, 0, -1).transformDirection(from.matrixWorld);
    up.set(0, 1, 0).transformDirection(from.matrixWorld);
    camera.position.set(eye.x, 2 * y - eye.y, eye.z);
    camera.up.set(up.x, -up.y, up.z);
    camera.lookAt(camera.position.x + fwd.x, camera.position.y - fwd.y, camera.position.z + fwd.z);
    camera.near = from.near;
    camera.far = from.far;
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.projectionMatrix.copy(from.projectionMatrix);
    plane.set(tmp.normal, -(y - CLIP_BELOW)).applyMatrix4(camera.matrixWorldInverse);
    obliqueNear(
      camera.projectionMatrix,
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant),
      tmp.inv,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    uniforms.uReflMatrix.value
      .multiplyMatrices(TO_UV, camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
  };
  /** 这一次要藏起来的东西：hide 加上 only 筛掉的网格。 */
  const collectHidden = () => {
    hidden.length = 0;
    hidden.push(...opts.hide);
    const only = opts.only;
    only?.scene.traverseVisible((o) => {
      const mesh = o as Object3D & {
        isMesh?: boolean;
        isInstancedMesh?: boolean;
        geometry?: { boundingSphere?: { center: Vector3; radius: number } | null };
      };
      const sphere = mesh.isMesh && !mesh.isInstancedMesh ? mesh.geometry?.boundingSphere : null;
      if (!sphere) return;
      tmp.center.copy(sphere.center).applyMatrix4(o.matrixWorld);
      if (!only.keep(tmp.center, sphere.radius * maxScale(o.matrixWorld.elements))) hidden.push(o);
    });
  };
  const draw = () => {
    collectHidden();
    hidden.forEach((o, i) => {
      was[i] = o.visible;
      o.visible = false;
    });
    try {
      ctx.render?.renderWorld(camera, target, opts.slot);
    } finally {
      hidden.forEach((o, i) => {
        o.visible = was[i] ?? false;
      });
    }
  };

  function pass(renderer: CanvasRenderer, _sun: unknown, view: Camera): void {
    const quality = ctx.quality?.planar ?? 0,
      from = view as PerspectiveCamera;
    tmp.eye.setFromMatrixPosition(from.matrixWorld);
    if (
      !state.enabled ||
      quality <= 0 ||
      tmp.eye.y < opts.planeY + 0.03 ||
      indoors(ctx.level?.interiorBoxes ?? [], tmp.eye) ||
      !areaVisible(from, tmp.eye, opts, tmp.vp, tmp.inv)
    )
      return off();
    const moved = motion(from.matrixWorld),
      reuse =
        moved === 0
          ? Math.max(REUSE_FRAMES, (opts.every ?? 1) - 1)
          : moved === 1
            ? (opts.every ?? 1) - 1
            : 0;
    if (state.active && age < reuse) {
      age += 1;
      uniforms.uReflOn.value = 1;
      return;
    }
    age = 0;
    tmp.last.copy(from.matrixWorld);
    sizeTarget(renderer, quality);
    mirrorCamera(from);
    draw();
    uniforms.uRefl.value = target.texture;
    uniforms.uReflOn.value = 1;
    state.active = true;
  }
  return state;
};
