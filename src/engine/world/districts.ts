/**
 * 按 LevelDef 的片区数据摆放零件（world/levels/types.ts 的 DistrictPiece），用的是 props 的摆放工具。
 * 返回片区里建筑的室内范围，由 world/level.ts 并进 interiorBoxes。
 */

import type { Stage } from './stage';
import { PointLight } from '../three/binds';
import { buildBuilding, type InteriorBox } from './building';
import type { LevelDistrictDef } from './levels/types';

export const buildDistrict = (kit: Stage, district: LevelDistrictDef): InteriorBox[] => {
  const interiors: InteriorBox[] = [];
  for (const piece of district.pieces) {
    const [x, z] = piece.kind === 'fence' || piece.kind === 'line' ? piece.from : piece.at;
    switch (piece.kind) {
      case 'place':
        if (piece.post) kit.notePost(x, z);
        kit.place(piece.name, x, z, piece.yaw ?? 0, { ...piece.opts }, piece.y ?? 0);
        break;
      case 'stack':
        kit.stack(
          x,
          z,
          piece.items.map(([size, color, opts]) => [size, color, { ...opts }]),
          piece.yaw ?? 0,
          piece.jitter ?? 1,
        );
        break;
      case 'stairs':
        kit.stairs(x, z, piece.yaw ?? 0, piece.y ?? 0, { seed: piece.seed ?? 0 });
        break;
      case 'catwalk':
        kit.catwalk(x, z, piece.yaw ?? 0, piece.y ?? 0, { seed: piece.seed ?? 0 });
        break;
      case 'fence':
        kit.fenceRun(x, z, piece.to[0], piece.to[1], piece.seed);
        break;
      case 'light': {
        // 颜色、衰减同 Berth 4 库棚的顶灯
        const light = new PointLight(16_761_994, piece.intensity ?? 34, piece.distance ?? 13, 2);
        light.position.set(x, piece.y, z);
        light.castShadow = false;
        kit.dynRoot.add(light);
        break;
      }
      case 'line': {
        const mat = kit.M(piece.color === 'yellow' ? 'paint_yellow' : 'paint_white'),
          [x1, z1] = piece.to,
          alongX = Math.abs(x1 - x) >= Math.abs(z1 - z),
          start = alongX ? Math.min(x, x1) : Math.min(z, z1),
          end = alongX ? Math.max(x, x1) : Math.max(z, z1),
          dash = piece.dash !== undefined && piece.dash > 0 ? piece.dash : end - start,
          step = dash * 2,
          half = piece.width / 2;
        for (let a = start; a < end - 0.01; a += step) {
          const b = Math.min(end, a + dash);
          // 略高于地面，避免和地面闪烁；比任何能挡脚的高度都低得多
          if (alongX) kit.slab(mat, a, 0.004, z - half, b, 0.012, z + half);
          else kit.slab(mat, x - half, 0.004, a, x + half, 0.012, b);
        }
        break;
      }
      case 'post':
        kit.box(kit.M('steel_galv'), 0.1, piece.height, 0.1, x, piece.height / 2, z, {
          bevel: 0.01,
        });
        break;
      case 'building':
        interiors.push(buildBuilding(kit, piece));
        break;
    }
  }
  return interiors;
};
