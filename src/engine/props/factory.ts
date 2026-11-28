/**
 * 道具工厂（ctx.props）：按名字建道具，名字没有建模就按 physics 尺寸表给一个占位方块。
 * 还有道具展示页（?showcase=props）的摆法。
 */
import { log } from '../core/log';
import type { GameContext } from '../context';
import { Group, Mesh, Object3D } from '../three/binds';
import { propSizes, physicsXg } from '../physics';
import { asModule, matsOf, propRowExists, propSpec, type PropOpts } from './runtime';
import { box, collider } from './kit';

/** 引擎注册表里道具模块的位置（registry.ts 往里填 create / showcase）。 */
export const propsModule = {};

export const createProps = (ctx: GameContext) => ({
  names: (): string[] => Object.keys(propSizes),
  build(name: string, opts: PropOpts = {}): Object3D {
    const make = asModule(physicsXg)[name];
    if (typeof make === 'function') {
      try {
        const made = (make as (c: GameContext, o: PropOpts) => unknown)(ctx, opts);
        if (made instanceof Object3D) {
          made.userData['prop'] = name;
          return made;
        }
      } catch (error: unknown) {
        log.error(`[props] building ${name} failed; using its size box instead`, error);
      }
    }
    if (!propRowExists(name)) {
      log.warn(`[props] ${name} is not in the size table`);
    }
    // 占位：尺寸表里的外形，底面在地上
    const [w, h, d, mat, surface] = propSpec(name),
      group = new Group(),
      mesh = new Mesh(box(w, h, d, Infinity).translate(0, h / 2, 0), matsOf(ctx).get(mat));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData['size'] = [w, h, d];
    group.userData['colliders'] = [collider([-w / 2, 0, -d / 2], [w / 2, h, d / 2], surface)];
    group.userData['prop'] = name;
    return group;
  },
});

/**
 * 道具展示页：所有道具（或 ?names= 列出的）按行排开，一行最长 30 m，道具之间 1.25 m、行之间 2 m；
 * 返回相机的位置和看向：站在最后一排后面、稍高处，看向整片的中心。集装箱的门半开，能看到箱里。
 */
export const showcaseProps = (ctx: GameContext) => {
  const names = ctx.params?.['names']?.split(',') ?? Object.keys(propSizes),
    ROW = 30,
    GAP = 1.25,
    ROW_GAP = 2,
    props = ctx.props as unknown as { build(name: string, opts: PropOpts): Object3D } | undefined;
  let x = 0,
    z = 0,
    depth = 0,
    widest = 0;
  for (const name of names) {
    const obj = props?.build(name, { seed: 11, doors: name.startsWith('container') ? 0.5 : 0 });
    if (!obj) {
      continue;
    }
    const size = (obj.userData['size'] as number[] | undefined) ?? propSpec(name),
      w = size[0] ?? 1,
      d = size[2] ?? 1;
    if (x > 0 && x + w > ROW) {
      x = 0;
      z += depth + ROW_GAP;
      depth = 0;
    }
    obj.position.set(x + w / 2, 0, z);
    ctx.scene?.add(obj);
    x += w + GAP;
    depth = Math.max(depth, d);
    widest = Math.max(widest, x - GAP);
  }
  const cx = widest / 2,
    cz = (z + depth) / 2;
  return { cam: [cx, 3.5, z + depth + 8], target: [cx, 0.8, cz] };
};
