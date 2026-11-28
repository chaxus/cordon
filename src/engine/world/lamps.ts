/**
 * 远景里的灯（吊机、货轮、天际线、接应艇上的航行灯和障碍灯）：都并成一个网格，一个材质，
 * 亮暗在着色器里按时间算（gpu/wgsl/custom/lamps.wgsl）。
 */
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial } from '../three/binds';

/** 一盏灯的闪法：周期（秒，0 = 常亮）、相位（0..1，错开同周期的灯）、每个周期里亮着的比例。 */
interface Blink {
  period: number;
  phase: number;
  lit: number;
}

type Part = { pos: ArrayLike<number>; color: ArrayLike<number>; blink: Blink };

/** 把加过的灯拼成一份几何：位置照抄，每个顶点写上灯的颜色和闪法。 */
const packLamps = (parts: readonly Part[]) => {
  const total = parts.reduce((n, p) => n + p.pos.length, 0),
    pos = new Float32Array(total),
    col = new Float32Array(total),
    lamp = new Float32Array(total);
  let at = 0;
  for (const { pos: src, color, blink } of parts) {
    pos.set(src, at);
    const [r, g, b] = [color[0] ?? 0, color[1] ?? 0, color[2] ?? 0];
    for (let i = at; i < at + src.length; i += 3) {
      col[i] = r;
      col[i + 1] = g;
      col[i + 2] = b;
      lamp[i] = blink.period;
      lamp[i + 1] = blink.phase;
      lamp[i + 2] = blink.lit;
    }
    at += src.length;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setAttribute('aLamp', new BufferAttribute(lamp, 3));
  return geo;
};

/**
 * 新建一个灯批次。add 收几何（任意形状，常用小八面体）、颜色（线性 RGB，可以大于 1）和闪法；build 合成一个网格。
 * uTime 可以和别的批次共用（同一个时钟）。
 */
export const createLamps = (uTime: { value: number } = { value: 0 }) => {
  const mat = new MeshBasicMaterial({ vertexColors: true, fog: false }),
    parts: Part[] = [];
  // 渲染器按这个标记选 WGSL、按名字读 uniform（render/extract.ts、gpu/custom-specs.ts）
  mat.userData['gpuSpec'] = 'lamps';
  mat.userData['shaderUniforms'] = { uTime };
  return {
    uTime,
    /** 加一盏灯；period 0 常亮。参数顺序：几何、颜色、周期、相位、亮着的比例。 */
    add(
      geom: BufferGeometry | null | undefined,
      color: ArrayLike<number>,
      period = 0,
      phase = 0,
      lit = 0.5,
    ): void {
      const flat = geom?.index ? geom.toNonIndexed() : geom,
        pos = flat?.getAttribute('position');
      if (pos) parts.push({ pos: pos.array, color, blink: { period, phase, lit } });
    },
    /** 把加过的灯合成一个网格（没有灯时返回 null），之后可以接着加下一批。 */
    build(): Mesh | null {
      if (!parts.length) return null;
      const geo = packLamps(parts.splice(0));
      const mesh = new Mesh(geo, mat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    },
  };
};

export type Lamps = ReturnType<typeof createLamps>;
