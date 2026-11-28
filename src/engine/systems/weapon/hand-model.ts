/**
 * 第一人称的两只手（战术手套）。
 *
 * 手的局部坐标：原点在手腕，手指朝 −z，手背朝 +y，掌心朝 −y；按右手建（拇指在 −x），左手镜像。
 * 每只手出一个布料几何（掌、指、腕带、袖子）和一个护甲几何（指根圆顶护片、手背板，用橡胶材质）；
 * 扣扳机那只手的食指另出"伸直 / 扣下"两份顶点数相同的几何，create.ts 在两者之间插值。
 * 手套：狼棕色布面，指尖一层深一点的麂皮，指根和手背是黑色模压护甲，每根手指第一节背面一块护垫，
 * 腕口一圈魔术贴腕带和橙色拉环；袖子是深蓝色，腕口一圈针织罗纹。
 */
import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
} from '../../three/binds';
import { merge, paint, type RGB } from './model-kit';

/** 一根手指三个关节的弯曲（弧度，往掌心弯为正）和指根的左右张开。 */
export interface FingerCurl {
  base: number;
  mid: number;
  tip: number;
  spread: number;
}

export interface HandSpec {
  /** 'left' 是右手的镜像。 */
  side: 'right' | 'left';
  /** 食指、中指、无名指、小指；null 表示这根手指另出（扣扳机的食指）。 */
  fingers: readonly (FingerCurl | null)[];
  /** 拇指三节各自的方向（右手的局部坐标，不必归一化）。 */
  thumb: readonly (readonly [number, number, number])[];
  /** 袖子的长度（米，0 = 不画袖子）和方向（右手的局部坐标）。 */
  sleeve: number;
  forearm?: readonly [number, number, number];
}

export interface HandModel {
  fabric: BufferGeometry;
  armor: BufferGeometry;
  /** 扣扳机的食指：[伸直，扣下]，顶点一一对应。 */
  index?: [BufferGeometry, BufferGeometry];
}

/** glove_fabric 的底色（materials/decals.ts，0x343432）换成线性值；顶点色乘在它上面。 */
const FABRIC_BASE = [0x34, 0x34, 0x32].map((c) => srgbToLinear(c / 255));
function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
/** 想要的屏幕颜色（sRGB 十六进制）→ 乘在 glove_fabric 底色上的顶点色。 */
const tint = (hex: number): RGB => {
  const rgb = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => srgbToLinear(c / 255));
  return [rgb[0]! / FABRIC_BASE[0]!, rgb[1]! / FABRIC_BASE[1]!, rgb[2]! / FABRIC_BASE[2]!];
};

/** 手套各部分的颜色：狼棕布面、深一点的麂皮指尖和缝线、黑色护垫、灰黑腕带、橙色拉环、深蓝袖子。 */
const TINT = {
  fabric: tint(0xb9976b),
  suede: tint(0x8c6c4c),
  seam: tint(0x86694b),
  pad: tint(0x3a3a3c),
  strap: tint(0x6e6a64),
  tab: tint(0xf06a1e),
  sleeve: tint(0x283a58),
  cuff: tint(0x1f2a40),
  groove: tint(0x1c1c1d),
  /** 护甲用 rubber 材质，顶点色只微调。 */
  armor: [1, 1, 1.05],
} satisfies Record<string, RGB>;

/**
 * 手的尺寸按人手的比例算：掌长 PALM_LEN（手腕到指根），中指长 MIDDLE_LEN；
 * 各指长度是中指的 REL 倍，三节都按 0.49 / 0.29 / 0.22 分；指根粗 0.98 cm 乘各指的系数，每过一节细 9%。
 * 指根按各指的宽度（2.2 倍半径）从左到右依次排开；前后落在一段半径 6 cm 的弧上（圆心在手掌中段偏拇指一侧），
 * 中指最靠前，往两边退。
 */
const PALM_LEN = 0.095;
const MIDDLE_LEN = 0.098;
const REL = [0.92, 1, 0.94, 0.74];
const SPLIT = [0.49, 0.29, 0.22];
const BASE_R = [0.97, 1, 0.95, 0.85].map((k) => 0.0098 * k);
const BASE_X = (() => {
  const widths = BASE_R.map((r) => 2.2 * r),
    xs: number[] = [];
  let at = -widths.reduce((a, b) => a + b, 0) / 2;
  for (const w of widths) {
    xs.push(at + w / 2 + 0.001);
    at += w;
  }
  return xs;
})();
const FINGERS = REL.map((rel, i) => ({
  x: BASE_X[i]!,
  z: -0.04 - Math.sqrt(0.06 ** 2 - (BASE_X[i]! + 0.006) ** 2),
  lens: SPLIT.map((f) => MIDDLE_LEN * rel * f),
  r: [0, 1, 2].map((j) => BASE_R[i]! * (1 - 0.09 * j)),
}));
/** 拇指：根部在掌心一侧、掌宽 0.3 处，三节是中指长的 0.43 / 0.32 / 0.27，粗细是中指根的 1.25 / 1.15 / 1.05 倍。 */
const THUMB = {
  base: [-0.3 * 0.082, -0.011, -0.2 * PALM_LEN] as const,
  lens: [0.43, 0.32, 0.27].map((f) => MIDDLE_LEN * f),
  r: [1.25, 1.15, 1.05].map((k) => 0.0098 * k),
};

// ---------------------------------------------------------------------------------------------
// 几何

/**
 * 一节指骨：两头是半球的锥形胶囊，沿 dir 长 len，粗细从 r0 到 r1。
 * 截面略扁（左右 1.08、前后 0.9），扁的方向朝 up（手背那一侧）。
 */
const phalanx = (p0: Vector3, dir: Vector3, up: Vector3, len: number, r0: number, r1: number) => {
  const prof: Vector2[] = [],
    cap = 4;
  for (let k = 0; k <= cap; k += 1) {
    const a = -Math.PI / 2 + (k / cap) * (Math.PI / 2);
    prof.push(new Vector2(Math.max(0, r0 * Math.cos(a)), r0 * Math.sin(a)));
  }
  for (let k = 0; k <= cap; k += 1) {
    const a = (k / cap) * (Math.PI / 2);
    prof.push(new Vector2(Math.max(0, r1 * Math.cos(a)), len + r1 * Math.sin(a)));
  }
  const geo = new LatheGeometry(prof, 12);
  geo.scale(1.08, 1, 0.9);
  const side = dir.clone().cross(up).normalize(),
    back = side.clone().cross(dir).normalize();
  return geo.applyMatrix4(new Matrix4().makeBasis(side, dir, back).setPosition(p0));
};

/** 椭球：中心、三个半径，按 (side, dir, up) 摆放（不给就是坐标轴方向）。 */
const ellipsoid = (
  c: Vector3,
  rx: number,
  ry: number,
  rz: number,
  basis?: [Vector3, Vector3, Vector3],
  seg: readonly [number, number] = [12, 8],
) => {
  const geo = new SphereGeometry(1, seg[0], seg[1]).scale(rx, ry, rz);
  return basis
    ? geo.applyMatrix4(new Matrix4().makeBasis(...basis).setPosition(c))
    : geo.translate(c.x, c.y, c.z);
};

/** 掌心的放样：一串超椭圆截面（中心 cx、cy，半宽 a，半厚 b），两端封口。 */
const loft = (
  sections: readonly { z: number; cx: number; cy: number; a: number; b: number }[],
  n = 2.1,
  seg = 28,
) => {
  const pos: number[] = [],
    idx: number[] = [];
  for (const s of sections) {
    for (let k = 0; k < seg; k += 1) {
      const t = (k / seg) * Math.PI * 2,
        c = Math.cos(t),
        si = Math.sin(t);
      pos.push(
        s.cx + s.a * Math.sign(c) * Math.abs(c) ** (2 / n),
        s.cy + s.b * Math.sign(si) * Math.abs(si) ** (2 / n),
        s.z,
      );
    }
  }
  for (let i = 0; i < sections.length - 1; i += 1) {
    for (let k = 0; k < seg; k += 1) {
      const a = i * seg + k,
        b = i * seg + ((k + 1) % seg),
        c = a + seg,
        d = b + seg;
      idx.push(a, c, b, b, c, d);
    }
  }
  // 两端封口：各加一个中心点
  for (const [i, flip] of [
    [0, false],
    [sections.length - 1, true],
  ] as const) {
    const s = sections[i]!,
      center = pos.length / 3;
    pos.push(s.cx, s.cy, s.z);
    for (let k = 0; k < seg; k += 1) {
      const a = i * seg + k,
        b = i * seg + ((k + 1) % seg);
      if (flip) {
        idx.push(center, b, a);
      } else {
        idx.push(center, a, b);
      }
    }
  }
  return indexed(pos, idx);
};

/** 一条贴在手腕外面的弧形带子：沿超椭圆从角度 t0 到 t1，z 从 z0 到 z1，厚 thick。 */
const band = (
  z0: number,
  z1: number,
  cx: number,
  cy: number,
  a: number,
  b: number,
  thick: number,
  t0: number,
  t1: number,
  n = 2.4,
  seg = 18,
) => {
  const ring = (grow: number, z: number) => {
    const pts: number[] = [];
    for (let k = 0; k <= seg; k += 1) {
      const t = t0 + ((t1 - t0) * k) / seg,
        c = Math.cos(t),
        si = Math.sin(t);
      pts.push(
        cx + (a + grow) * Math.sign(c) * Math.abs(c) ** (2 / n),
        cy + (b + grow) * Math.sign(si) * Math.abs(si) ** (2 / n),
        z,
      );
    }
    return pts;
  };
  const rings = [ring(0, z0), ring(thick, z0), ring(thick, z1), ring(0, z1)],
    pos = rings.flat(),
    idx: number[] = [],
    w = seg + 1;
  for (let r = 0; r < 4; r += 1) {
    const r2 = (r + 1) % 4;
    for (let k = 0; k < seg; k += 1) {
      const a = r * w + k,
        b = r * w + k + 1,
        c = r2 * w + k,
        d = r2 * w + k + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  return indexed(pos, idx);
};

/** 位置数组加三角形索引，算好法线。 */
const indexed = (pos: number[], idx: number[]): BufferGeometry => {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};

/**
 * 贴在手背上的一块模压护板：外形 outline（x、z），厚 thick，边缘一圈软倒角；
 * 挤出段的底面在 y0（倒角再往下多出 0.45·thick），往两侧按手背的弧度往下弯（离中线 x 处下沉 curve·x²）。
 */
const backPlate = (
  outline: readonly (readonly [number, number])[],
  y0: number,
  thick: number,
  curve: number,
) => {
  const shape = new Shape(outline.map(([x, z]) => new Vector2(x, z)));
  const geo = new ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: true,
    bevelThickness: thick * 0.45,
    bevelSize: thick * 0.45,
    bevelSegments: 2,
    curveSegments: 4,
  }).rotateX(Math.PI / 2);
  const pos = geo.getAttribute('position')!;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    // 转过来以后挤出方向朝 −y：整块往上抬一个厚度，底面落在 y0
    pos.setY(i, pos.getY(i) + y0 + thick - curve * x * x);
  }
  geo.computeVertexNormals();
  return geo;
};

// ---------------------------------------------------------------------------------------------
// 手指

interface Segment {
  p0: Vector3;
  dir: Vector3;
  up: Vector3;
  len: number;
  r0: number;
  r1: number;
}

/** 一根手指从指根起的三节：每过一个关节，方向和手背朝向一起往掌心转 curl 的角度。 */
const fingerChain = (
  base: Vector3,
  lens: readonly number[],
  radii: readonly number[],
  curl: FingerCurl,
): Segment[] => {
  const up = new Vector3(0, 1, 0),
    dir = new Vector3(0, 0, -1).applyAxisAngle(up, curl.spread),
    segs: Segment[] = [],
    p = base.clone();
  [curl.base, curl.mid, curl.tip].forEach((angle, j) => {
    const side = dir.clone().cross(up).normalize();
    dir.applyAxisAngle(side, -angle);
    up.applyAxisAngle(side, -angle);
    const len = lens[j]!,
      r0 = radii[j]!,
      r1 = j < 2 ? radii[j + 1]! : radii[j]! * 0.92;
    segs.push({ p0: p.clone(), dir: dir.clone(), up: up.clone(), len, r0, r1 });
    p.addScaledVector(dir, len);
  });
  return segs;
};

/** 一根手指的几何：三节胶囊，指尖一节是麂皮色，第一节背面一块黑色护垫，第二节背面一道缝线。 */
const fingerGeometry = (segs: Segment[]): BufferGeometry => {
  const parts: BufferGeometry[] = [];
  segs.forEach((s, j) => {
    parts.push(
      paint(
        phalanx(s.p0, s.dir, s.up, s.len, s.r0, s.r1),
        j === 2 ? TINT.suede : TINT.fabric,
        0.12,
      ),
    );
    const side = s.dir.clone().cross(s.up).normalize(),
      basis: [Vector3, Vector3, Vector3] = [side, s.dir, s.up];
    if (j === 0) {
      const c = s.p0
        .clone()
        .addScaledVector(s.dir, s.len * 0.55)
        .addScaledVector(s.up, s.r0 * 0.78);
      parts.push(
        paint(ellipsoid(c, s.r0 * 0.88, s.len * 0.33, s.r0 * 0.36, basis, [10, 6]), TINT.pad, 0.05),
      );
    }
    if (j === 1) {
      const c = s.p0
        .clone()
        .addScaledVector(s.dir, s.len * 0.5)
        .addScaledVector(s.up, s.r0 * 0.86);
      parts.push(
        paint(ellipsoid(c, s.r0 * 0.12, s.len * 0.42, s.r0 * 0.14, basis, [5, 3]), TINT.seam, 0),
      );
    }
    // 两侧的缝线：顺着指节，略凸出布面
    for (const sx of [-1, 1]) {
      const c = s.p0
        .clone()
        .addScaledVector(s.dir, s.len * 0.5)
        .addScaledVector(side, sx * s.r0 * 1.03);
      parts.push(
        paint(ellipsoid(c, s.r0 * 0.07, s.len * 0.46, s.r0 * 0.1, basis, [5, 3]), TINT.seam, 0),
      );
    }
    // 关节处一圈布料的褶：比指节粗一点的扁环
    if (j > 0) {
      const ring = new SphereGeometry(1, 12, 4).scale(s.r0 * 1.1, s.r0 * 0.22, s.r0 * 0.98);
      parts.push(
        paint(
          ring.applyMatrix4(new Matrix4().makeBasis(side, s.dir, s.up).setPosition(s.p0)),
          TINT.seam,
          0.05,
        ),
      );
    }
  });
  return merge(parts);
};

const segmentsAlong = (
  base: readonly number[],
  dirs: readonly (readonly number[])[],
  lens: readonly number[],
  radii: readonly number[],
) => {
  const p = new Vector3(base[0], base[1], base[2]),
    segs: Segment[] = [];
  dirs.forEach((d, j) => {
    const dir = new Vector3(d[0], d[1], d[2]).normalize(),
      // 拇指指甲大致朝 −x 和 +y 之间
      up = new Vector3(-0.6, 0.8, 0)
        .addScaledVector(dir, -dir.dot(new Vector3(-0.6, 0.8, 0)))
        .normalize(),
      len = lens[j]!,
      r0 = radii[j]!,
      r1 = j < 2 ? radii[j + 1]! : radii[j]! * 0.92;
    segs.push({ p0: p.clone(), dir, up, len, r0, r1 });
    p.addScaledVector(dir, len);
  });
  return segs;
};

// ---------------------------------------------------------------------------------------------
// 整只手

const PALM = [
  { z: 0.006, cx: -0.002, cy: -0.002, a: 0.029, b: 0.018 },
  { z: -0.018, cx: -0.003, cy: -0.002, a: 0.034, b: 0.0205 },
  { z: -0.05, cx: -0.001, cy: -0.002, a: 0.039, b: 0.0215 },
  { z: -0.078, cx: 0, cy: -0.001, a: 0.041, b: 0.019 },
  { z: -0.094, cx: 0, cy: 0, a: 0.0395, b: 0.014 },
  { z: -0.101, cx: 0, cy: 0.001, a: 0.033, b: 0.0085 },
] as const;

/** 镜像成左手：x 取反，三角形绕向反过来。 */
const mirrorX = (geo: BufferGeometry): BufferGeometry => {
  const pos = geo.getAttribute('position')!,
    nrm = geo.getAttribute('normal'),
    col = geo.getAttribute('color'),
    uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 1) {
    pos.setX(i, -pos.getX(i));
    nrm?.setX(i, -nrm.getX(i));
  }
  const idx = geo.index;
  if (idx) {
    const arr = idx.array as Uint16Array | Uint32Array;
    for (let t = 0; t + 2 < idx.count; t += 3) {
      const a = arr[t + 1]!;
      arr[t + 1] = arr[t + 2]!;
      arr[t + 2] = a;
    }
  } else {
    // 非索引几何：每个三角形交换后两个顶点
    for (const attr of [pos, nrm, col, uv]) {
      if (!attr) {
        continue;
      }
      for (let t = 0; t + 2 < attr.count; t += 3) {
        for (let c = 0; c < attr.itemSize; c += 1) {
          const a = attr.array[(t + 1) * attr.itemSize + c]!;
          (attr.array as Float32Array)[(t + 1) * attr.itemSize + c] =
            attr.array[(t + 2) * attr.itemSize + c]!;
          (attr.array as Float32Array)[(t + 2) * attr.itemSize + c] = a;
        }
      }
    }
  }
  geo.computeBoundingSphere();
  return geo;
};

/** 建一只手。indexPoses 给了就另出扣扳机食指的伸直 / 扣下两份。 */
export function buildHand(
  spec: HandSpec,
  indexPoses?: readonly [FingerCurl, FingerCurl],
): HandModel {
  const fabric: BufferGeometry[] = [],
    armor: BufferGeometry[] = [];
  // 掌：放样的掌身，拇指根和小指根两块肌肉的隆起
  fabric.push(paint(loft(PALM), TINT.fabric, 0.12));
  fabric.push(
    paint(ellipsoid(new Vector3(-0.026, -0.012, -0.032), 0.015, 0.014, 0.03), TINT.fabric, 0.12),
  );
  fabric.push(
    paint(ellipsoid(new Vector3(0.026, -0.013, -0.03), 0.012, 0.012, 0.03), TINT.fabric, 0.12),
  );
  // 四根手指
  spec.fingers.forEach((curl, i) => {
    if (!curl) {
      return;
    }
    const f = FINGERS[i]!;
    fabric.push(fingerGeometry(fingerChain(new Vector3(f.x, 0.001, f.z), f.lens, f.r, curl)));
  });
  // 拇指
  fabric.push(fingerGeometry(segmentsAlong(THUMB.base, spec.thumb, THUMB.lens, THUMB.r)));
  // 手背：指根一排圆顶护片、中间一条连接的硬条、手背一块带三道通气缝的护板
  FINGERS.forEach((f, i) => {
    const s = i === 3 ? 0.85 : 1;
    armor.push(
      paint(
        ellipsoid(new Vector3(f.x, 0.0118, f.z + 0.007), 0.0094 * s, 0.0039 * s, 0.0112 * s),
        TINT.armor,
        0.04,
      ),
    );
  });
  armor.push(
    paint(ellipsoid(new Vector3(-0.001, 0.0128, -0.085), 0.041, 0.0052, 0.0125), TINT.armor, 0.04),
  );
  // 手背一块六角形的模压护板，中间一纵一横两道槽把它分成四块
  armor.push(
    paint(
      backPlate(
        [
          [-0.02, -0.024],
          [0.02, -0.024],
          [0.028, -0.038],
          [0.026, -0.066],
          [0.012, -0.074],
          [-0.012, -0.074],
          [-0.026, -0.066],
          [-0.028, -0.038],
        ],
        0.0168,
        0.0032,
        5.2,
      ),
      TINT.armor,
      0.04,
    ),
  );
  // 护板上一纵一横两道槽：贴着护板顶面，横槽按护板的弧度分段往两侧下沉
  const plateTop = (x: number): number => 0.0168 + 0.0032 + 0.0014 - 5.2 * x * x + 0.0002;
  fabric.push(
    paint(ellipsoid(new Vector3(0, plateTop(0), -0.049), 0.0011, 0.0006, 0.022), TINT.groove, 0),
  );
  for (let k = -4; k <= 4; k += 1) {
    const x = k * 0.0055;
    fabric.push(
      paint(ellipsoid(new Vector3(x, plateTop(x), -0.049), 0.0032, 0.0006, 0.0011), TINT.groove, 0),
    );
  }
  // 腕口：一圈魔术贴腕带（盖住手背到小指一侧），小指一侧伸出一个橙色拉环
  fabric.push(
    paint(
      band(0.0, 0.016, -0.002, -0.002, 0.0315, 0.019, 0.0028, -0.45, Math.PI + 0.45),
      TINT.strap,
      0.05,
    ),
  );
  fabric.push(
    paint(
      new CylinderGeometry(0.0034, 0.0034, 0.012, 10)
        .rotateX(Math.PI / 2)
        .translate(0.036, 0.004, 0.008),
      TINT.tab,
      0.05,
    ),
  );
  // 袖子：深蓝色布筒，腕口一圈针织罗纹
  if (spec.sleeve > 0) {
    const f = new Vector3(...(spec.forearm ?? [0, 0, 1])).normalize(),
      side = new Vector3(0, 1, 0).cross(f).normalize(),
      back = side.clone().cross(f).normalize(),
      origin = new Vector3(-0.002, -0.002, 0.012),
      L = spec.sleeve,
      prof: Vector2[] = [new Vector2(0.0001, -0.004)];
    for (let k = 0; k <= 10; k += 1) {
      const t = k / 10;
      prof.push(new Vector2(0.036 + 0.006 * t + 0.0018 * Math.sin(t * 19), L * t));
    }
    prof.push(new Vector2(0.0001, L + 0.004));
    const tube = new LatheGeometry(prof, 22);
    fabric.push(
      paint(
        tube.applyMatrix4(new Matrix4().makeBasis(side, f, back).setPosition(origin)),
        TINT.sleeve,
        0.15,
      ),
    );
    const knit: Vector2[] = [];
    for (let k = 0; k <= 12; k += 1) {
      knit.push(new Vector2(0.0355 + 0.0011 * (k % 2), -0.004 + (0.02 * k) / 12));
    }
    fabric.push(
      paint(
        new LatheGeometry(knit, 20).applyMatrix4(
          new Matrix4().makeBasis(side, f, back).setPosition(origin),
        ),
        TINT.cuff,
        0.1,
      ),
    );
  }
  const model: HandModel = { fabric: merge(fabric), armor: merge(armor) };
  if (indexPoses) {
    const f = FINGERS[0]!,
      base = new Vector3(f.x, 0.001, f.z);
    model.index = [
      fingerGeometry(fingerChain(base, f.lens, f.r, indexPoses[0])),
      fingerGeometry(fingerChain(base, f.lens, f.r, indexPoses[1])),
    ];
  }
  if (spec.side === 'left') {
    mirrorX(model.fabric);
    mirrorX(model.armor);
    model.index?.forEach(mirrorX);
  }
  return model;
}

/**
 * 两只手的姿势是解出来的（scripts 不入库，做法见 docs/design-notes.md）：
 * 在步枪的握把 / 前握把 / 下机匣 / 扳机护圈几何上，按网格搜每根手指三个关节的弯曲，
 * 让各节指腹到表面的距离等于手指半径、不穿进去，角度尽量小。前臂方向是手腕指向肘的方向（肘在手腕后下方、靠外）。
 */

/** 握握把的右手：中指、无名指、小指绕过握把；食指另出（TRIGGER_INDEX）；一截短袖子盖住手腕的断面。 */
export const TRIGGER_HAND: HandSpec = {
  side: 'right',
  fingers: [
    null,
    { base: 1.35, mid: 1.35, tip: 0.6, spread: 0 },
    { base: 1.2, mid: 1.35, tip: 0.6, spread: -0.04 },
    { base: 0.8, mid: 1.1, tip: 0.3, spread: -0.12 },
  ],
  thumb: [
    [-0.55, -0.45, -0.7],
    [-0.2, -0.65, -0.73],
    [0.15, -0.6, -0.79],
  ],
  forearm: [0.78, 0.516, 0.355],
  sleeve: 0.06,
};

/** 扣扳机的食指：伸直时贴着下机匣右侧，扣下时第一节压在扳机前缘。 */
export const TRIGGER_INDEX: readonly [FingerCurl, FingerCurl] = [
  { base: 0.12, mid: 0, tip: 0, spread: 0.03 },
  { base: 0.14, mid: 1.82, tip: 0.86, spread: 0 },
];

/** 握前握把的左手（按右手写，镜像）：四指紧包前握把上部，拇指贴靠护木左上侧向前（Thumb-Break 战术握持）。 */
export const SUPPORT_HAND: HandSpec = {
  side: 'left',
  fingers: [
    { base: 0.78, mid: 1.28, tip: 0.62, spread: 0.03 },
    { base: 0.96, mid: 1.38, tip: 0.65, spread: 0 },
    { base: 0.92, mid: 1.3, tip: 0.6, spread: -0.03 },
    { base: 0.72, mid: 0.95, tip: 0.52, spread: -0.07 },
  ],
  thumb: [
    [-0.36, -0.44, -0.82],
    [-0.08, -0.36, -0.93],
    [0.08, -0.24, -0.96],
  ],
  forearm: [0.87, 0.109, 0.481],
  sleeve: 0.12,
};

/** 换弹抓握弹匣的左手（Beer-Can Grip，按右手写、镜像）：四指平行包紧矩形弹匣前脊与右侧面，拇指贴压弹匣左侧壁。 */
export const SUPPORT_MAG_HAND: HandSpec = {
  side: 'left',
  fingers: [
    { base: 0.46, mid: 1.42, tip: 0.82, spread: 0.02 },
    { base: 0.48, mid: 1.44, tip: 0.84, spread: 0 },
    { base: 0.48, mid: 1.42, tip: 0.82, spread: -0.02 },
    { base: 0.44, mid: 1.34, tip: 0.76, spread: -0.05 },
  ],
  thumb: [
    [-0.24, -0.46, -0.85],
    [-0.06, -0.52, -0.85],
    [0.08, -0.54, -0.84],
  ],
  forearm: [0.87, 0.109, 0.481],
  sleeve: 0.12,
};
