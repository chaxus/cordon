/**
 * 红点瞄具的镜片：贴在镜身窗口里的一片玻璃，着色器画分划、镀膜反光和雨天镜片上的水珠
 * （gpu/wgsl/custom/reflex.wgsl）。
 */
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
} from '../../three/binds';
import { skyPalette } from '../../core/prelude';
import { RIFLE } from './rifle-model';

/** 镜片在镜身里的深度（往前的距离 u）：镜身从 0.006 到 0.036，镜片放在中间偏前，前后都露出一点内壁。 */
const LENS_U = 0.024;

/**
 * LED 的亮度（HDR 线性值）。后处理的泛光从 1.0 开始起作用，分划线细、只占几个像素，
 * 要比阈值高一个数量级才在白天的天空前面清楚、带一圈光晕：取 10。
 */
const GLOW = 10;

/**
 * 镜片网格：窗口是凸多边形，从中心点扇形三角化；uv 按窗口的外接框归一（0..1，v 朝上）。
 * 轮廓放大 0.5%，压住镜身窗口的边，免得边上漏缝。
 */
export function buildReflexLens(rain: { value: number }): Mesh {
  const pts = RIFLE.window.map(([x, y]) => [x * 1.005, RIFLE.sightY + (y - RIFLE.sightY) * 1.005]);
  const xs = pts.map(([x]) => x!),
    ys = pts.map(([, y]) => y!),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    cx = xs.reduce((a, b) => a + b, 0) / xs.length,
    cy = ys.reduce((a, b) => a + b, 0) / ys.length,
    z = -LENS_U;
  const pos: number[] = [],
    uv: number[] = [],
    nrm: number[] = [];
  const put = (x: number, y: number): void => {
    pos.push(x, y, z);
    uv.push((x - minX) / (maxX - minX), (y - minY) / (maxY - minY));
    nrm.push(0, 0, 1);
  };
  for (let i = 0; i < pts.length; i += 1) {
    const [ax, ay] = pts[i]!,
      [bx, by] = pts[(i + 1) % pts.length]!;
    put(cx, cy);
    put(ax!, ay!);
    put(bx!, by!);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  const mat = new ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uGlow: { value: GLOW },
      uRain: rain,
      uAspect: { value: (maxX - minX) / (maxY - minY) },
      uZen: { value: skyPalette.zenith.clone() },
      uHor: { value: skyPalette.horizonAway.clone() },
    },
  });
  // 渲染器按这个标记选自定义 WGSL（render/extract.ts、gpu/custom-specs.ts）
  mat.userData['gpuSpec'] = 'reflex';
  const mesh = new Mesh(geo, mat);
  // 画在枪身和刻字之后、枪口焰之前
  mesh.renderOrder = 6;
  mesh.frustumCulled = false;
  return mesh;
}
