/**
 * 河岸关卡的远景（LevelDef.base 'riverbank'）：代替港口天际线，四周是内陆的工业区。
 * - 地：一大片平地盖住远处的海，东边留一条约 60 m 宽的河，对岸是一道矮堤；
 * - 远处一圈低矮的厂房和仓库，几栋高些的楼亮着零星的窗，几根烟囱顶上闪红灯，西边一排输电塔。
 * 全部是简单的方块和圆柱，靠雾和暮色变成剪影。
 */
import type { Material } from '../three/binds';
import { Group, Mesh, MeshStandardMaterial, PlaneGeometry } from '../three/binds';
import type { GameContext } from '../context';
import { createRng, makeBoxGeometry, makeTubeGeometry } from '../core/prelude';
import { PropBuilder } from '../props/kit';
import type { Lamps } from './lamps';
import type { LevelTerrainDef } from './levels/types';

/** 对岸离西岸（关卡的 quayX）多远：河宽。 */
const RIVER_WIDTH = 62;
/** 干地面盖层离关卡地面的高度：再低远处会和湿地面抢深度（深度缓冲 24 位）而闪烁。 */
const COVER_Y = 0.05;
/** 远景离场地中心的距离范围（m），近了会挡住场地里的视线，远了被雾吞掉。 */
const RING_MIN = 170;
const RING_MAX = 470;

const flatGround = (
  material: Material,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y: number,
): Mesh => {
  const geo = new PlaneGeometry(x1 - x0, z1 - z0, 1, 1)
    .rotateX(-Math.PI / 2)
    .translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  const mesh = new Mesh(geo, material);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
};

export const levelInlandBackdrop = function levelInlandBackdrop(
  ctx: GameContext,
  lamps: Lamps,
  terrain: Pick<LevelTerrainDef, 'min' | 'max' | 'quayX'>,
): Group {
  // 西岸到岸线路缘为止（关卡共用的岸线在 quayX 往里 0.65 m 内），对岸隔一条河
  const NEAR_BANK_X = terrain.quayX - 0.7,
    FAR_BANK_X = terrain.quayX + RIVER_WIDTH,
    [mapMinX, mapMinZ] = terrain.min,
    [, mapMaxZ] = terrain.max;
  const root = new Group();
  root.name = 'inland';
  // 远处的地面：在关卡地面（y 0）之下一点，近处被关卡地面盖住；海面在 seaY（-1.6），被它盖住
  const groundMat = new MeshStandardMaterial({ color: 0x4b4f54, roughness: 0.95, metalness: 0 });
  groundMat.name = 'inland_ground';
  root.add(
    flatGround(groundMat, -900, NEAR_BANK_X, -900, 900, -0.03),
    flatGround(groundMat, FAR_BANK_X, 900, -900, 900, 0.6),
  );
  // 码头地面（world/apron.ts）在雨里整片湿、反光，河岸关卡场地外面从场地里看像水面。
  // 场地（LevelDef.terrain）四周盖一层干的平地，只留场地本身和东边的河
  root.add(
    flatGround(groundMat, -170, mapMinX, -170, 170, COVER_Y),
    flatGround(groundMat, mapMinX, NEAR_BANK_X, -170, mapMinZ, COVER_Y),
    flatGround(groundMat, mapMinX, NEAR_BANK_X, mapMaxZ, 170, COVER_Y),
  );
  const bank = new Mesh(
    makeBoxGeometry(2, 2.4, 1800).translate(FAR_BANK_X - 1, -0.6, 0),
    groundMat,
  );
  bank.matrixAutoUpdate = false;
  root.add(bank);

  // 远处只看得到剪影：按 4 个象限分批合并，避免 360° 整圈合在一个包围球里无法视锥剔除
  const buckets = [
      new PropBuilder(ctx, 51_707),
      new PropBuilder(ctx, 51_709),
      new PropBuilder(ctx, 51_711),
      new PropBuilder(ctx, 51_713),
    ],
    bucketAt = (x: number, z: number): PropBuilder =>
      buckets[(x >= 0 ? 1 : 0) | (z >= 0 ? 2 : 0)]!,
    flat = { ground: 0, streaks: 0, grain: 0, blotch: 0.15 },
    rand = createRng(51_707),
    between = (lo: number, hi: number): number => lo + (hi - lo) * rand(),
    inRiver = (x: number, halfSpan: number): boolean =>
      x + halfSpan > NEAR_BANK_X - 6 && x - halfSpan < FAR_BANK_X + 6,
    warmWindow = [1.9, 1.25, 0.6],
    coolWindow = [0.7, 0.95, 1.3];

  // 厂房和仓库：带建筑剪影细节（高楼退台核心筒+天线+航空红灯+窗灯带；厂房采光天窗+屋顶设备+装卸暖灯），避免白模方块感
  let placed = 0;
  for (let tries = 0; placed < 64 && tries < 400; tries += 1) {
    const angle = rand() * Math.PI * 2,
      dist = between(RING_MIN, RING_MAX),
      x = Math.cos(angle) * dist,
      z = Math.sin(angle) * dist,
      tall = rand() < 0.22,
      width = tall ? between(14, 26) : between(24, 60),
      depth = tall ? between(14, 24) : between(16, 38),
      height = tall ? between(24, 48) : between(6.5, 15),
      yaw = rand() < 0.75 ? 0 : between(-0.35, 0.35);
    if (inRiver(x, Math.max(width, depth) / 2)) {
      continue;
    }
    placed += 1;
    const b = bucketAt(x, z);
    // 压低远景反照率，在暮色逆光雾里呈沉稳深蓝灰剪影而非灰白占位体
    const shade = between(0.26, 0.44),
      trimShade = shade * 0.78,
      base = x > FAR_BANK_X ? 0.6 : 0;
    const placePart = (
      mat: string,
      w: number,
      h: number,
      d: number,
      lx: number,
      ly: number,
      lz: number,
      col: [number, number, number],
    ) => {
      const g = makeBoxGeometry(w, h, d).translate(lx, ly, lz);
      if (yaw !== 0) g.rotateY(yaw);
      b.add(mat, g.translate(x, base, z), col, flat);
    };
    // 主体
    placePart('concrete_dirty', width, height, depth, 0, height / 2, 0, [
      shade * 0.88,
      shade * 0.94,
      shade * 1.04,
    ]);
    // 屋顶女儿墙压边（打破纯立方体上缘）
    placePart('steel_dark', width + 0.6, 0.9, depth + 0.6, 0, height + 0.45, 0, [
      trimShade,
      trimShade * 1.02,
      trimShade * 1.08,
    ]);

    if (tall) {
      // 高楼顶部退台核心筒 + 机房 + 天线桅杆
      const cw = width * between(0.45, 0.68),
        cd = depth * between(0.45, 0.68),
        ch = between(3.5, 8.5);
      placePart('steel_dark', cw, ch, cd, between(-2, 2), height + ch / 2, between(-2, 2), [
        trimShade * 0.95,
        trimShade,
        trimShade * 1.08,
      ]);
      if (rand() < 0.65) {
        const mastH = between(6, 13);
        const mg = makeTubeGeometry(0.14, 0.32, mastH, 6, false).translate(
          x,
          base + height + ch + mastH / 2,
          z,
        );
        b.add('steel_dark', mg, [0.28, 0.3, 0.34], flat);
        // 航空障碍红灯
        lamps.add(
          makeBoxGeometry(0.65, 0.65, 0.65).translate(x, base + height + ch + mastH + 0.3, z),
          [3.6, 0.25, 0.16],
          1.9,
          placed * 0.37,
          0.3,
        );
      }
      // 高楼亮窗（横向分带 + 更高对比，让远景高楼有真实城市/港区夜景层次）
      const facing = Math.atan2(-z, -x),
        nx = Math.cos(facing),
        nz = Math.sin(facing),
        faceX = Math.abs(nx) > Math.abs(nz),
        span = faceX ? depth : width,
        offset = (faceX ? width : depth) / 2 + 0.12;
      for (let row = 3.2; row < height - 2.2; row += 3.0) {
        const floorLit = rand() < 0.42;
        for (let col = -span / 2 + 2.2; col < span / 2 - 1.8; col += 2.5) {
          if (rand() > (floorLit ? 0.55 : 0.12)) {
            continue;
          }
          const wx = faceX ? x + Math.sign(nx) * offset : x + col,
            wz = faceX ? z + col : z + Math.sign(nz) * offset;
          lamps.add(
            makeBoxGeometry(faceX ? 0.14 : 1.55, 1.05, faceX ? 1.55 : 0.14).translate(
              wx,
              base + row,
              wz,
            ),
            rand() < 0.78 ? [2.4, 1.55, 0.72] : [0.85, 1.15, 1.65],
            0,
          );
        }
      }
    } else {
      // 矮厂房：屋顶纵向采光天窗（clerestory monitor）+ 设备箱 + 偶尔一排厂房高窗灯带
      const monW = width * between(0.65, 0.85),
        monD = depth * between(0.24, 0.38),
        monH = between(1.8, 3.4);
      placePart('steel_dark', monW, monH, monD, 0, height + monH / 2, 0, [
        trimShade * 0.9,
        trimShade * 0.95,
        trimShade * 1.05,
      ]);
      if (rand() < 0.55) {
        placePart(
          'steel_dark',
          between(3.5, 7.5),
          between(1.8, 3.4),
          between(3.5, 6.5),
          between(-width * 0.28, width * 0.28),
          height + 1.4,
          between(-depth * 0.25, depth * 0.25),
          [trimShade, trimShade, trimShade * 1.06],
        );
      }
      if (rand() < 0.45) {
        const facing = Math.atan2(-z, -x),
          nx = Math.cos(facing),
          nz = Math.sin(facing),
          faceX = Math.abs(nx) > Math.abs(nz),
          span = faceX ? depth : width,
          offset = (faceX ? width : depth) / 2 + 0.12;
        for (let col = -span / 2 + 4; col < span / 2 - 3; col += 5.5) {
          if (rand() > 0.5) continue;
          const wx = faceX ? x + Math.sign(nx) * offset : x + col,
            wz = faceX ? z + col : z + Math.sign(nz) * offset;
          lamps.add(
            makeBoxGeometry(faceX ? 0.14 : 2.6, 0.9, faceX ? 2.6 : 0.14).translate(
              wx,
              base + height - 2.2,
              wz,
            ),
            rand() < 0.7 ? warmWindow : coolWindow,
            0,
          );
        }
      }
    }
  }

  // 烟囱：顶上一盏慢闪的红灯
  for (let i = 0; i < 4; i += 1) {
    const angle = between(-0.6, 0.6) + (i % 2 ? Math.PI : Math.PI * 0.5),
      dist = between(260, 420),
      x = Math.cos(angle) * dist,
      z = Math.sin(angle) * dist,
      height = between(48, 82),
      radius = between(2.2, 3.6);
    if (inRiver(x, radius)) {
      continue;
    }
    bucketAt(x, z).add(
      'concrete_dirty',
      makeTubeGeometry(radius * 0.7, radius, height, 14, false).translate(x, height / 2, z),
      [0.55, 0.5, 0.48],
      flat,
    );
    lamps.add(
      makeBoxGeometry(0.8, 0.8, 0.8).translate(x, height + 0.6, z),
      [4, 0.25, 0.15],
      1.8,
      i * 0.45,
      0.35,
    );
  }

  // 西边一排输电塔：上细下粗的塔身加一根横担
  for (let z = -420; z <= 420; z += 140) {
    const x = -240 + between(-8, 8),
      height = 34;
    const tb = bucketAt(x, z);
    tb.add(
      'steel_dark',
      makeTubeGeometry(0.6, 2.6, height, 4, false).translate(x, height / 2, z),
      [0.5, 0.5, 0.52],
      flat,
    );
    tb.add(
      'steel_dark',
      makeBoxGeometry(1, 0.8, 16).translate(x, height - 4, z),
      [0.5, 0.5, 0.52],
      flat,
    );
    tb.add(
      'steel_dark',
      makeBoxGeometry(1, 0.6, 11).translate(x, height - 9, z),
      [0.5, 0.5, 0.52],
      flat,
    );
  }

  for (const b of buckets) {
    const quadrant = b.build([0, 0, 0], []);
    quadrant.traverse((o) => {
      o.castShadow = false;
      o.receiveShadow = false;
      if ((o as Mesh).isMesh) {
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      }
    });
    root.add(quadrant);
  }
  return root;
};
