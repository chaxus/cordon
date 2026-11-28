/**
 * 九号码头（Pier 9）：最后一关。
 *
 * 任务：切断两路电源（库棚里一路、集装箱堆场里一路）→ 北端作业区的信号桅杆护板打开，
 * 打掉三颗核心（探照灯扫到人就叫探照机）→ 桅杆倒下，限时撤到 2 号梯的接应艇。
 * 库棚在 world/berth4-shed*.ts，堆场、围栏和码头前沿在 berth4-yard.ts；库棚电源（−2/−19.5）、撤离点（29/20）要和这里对齐。
 */

import {
  BERTH4_NORTH_COVER,
  BERTH4_NORTH_SPAWNS,
  BERTH4_NORTH_STACKS,
  BERTH4_NORTH_ZONE,
} from './berth4-north';
import {
  BERTH4_WEST_COVER,
  BERTH4_WEST_ROAD,
  BERTH4_WEST_SPAWNS,
  BERTH4_WEST_ZONE,
} from './berth4-west';
import {
  BERTH4_NORTH_WORKS,
  BERTH4_WORKS_COVER,
  BERTH4_WORKS_SPAWNS,
  BERTH4_WORKS_ZONE,
} from './berth4-works';
import { BERTH4_YARD, BERTH4_YARD_COVER, BERTH4_YARD_SPAWNS, YARD_VANTAGE } from './berth4-yard';
import type { LevelDef } from './types';

const HALF_PI = Math.PI / 2;
const FLOOR = 0.03;

export const BERTH4_LEVEL: LevelDef = {
  id: 'berth4',
  title: 'North Basin · Pier 9',
  base: 'berth4',
  terrain: {
    min: [-100, -30],
    max: [40, 142],
    quayX: 30,
    groundY: 0,
    seaY: -1.6,
    nav: { min: [-100, -32], max: [31, 142] },
  },
  playerStart: { pos: [-32, 0, 6], yaw: -HALF_PI },
  relays: [
    {
      id: 'feed_a',
      zone: 'shed',
      pos: [-2, FLOOR, -19.5],
      yaw: HALF_PI * 0.9,
      seed: 2,
      prop: 'power_feed',
    },
    { id: 'feed_b', zone: 'stacks', pos: [2, 0, 58], yaw: 0.35, seed: 1, prop: 'power_feed' },
  ],
  // 桅杆在北端作业区仓库东边的空地上，正面的核心朝南（玩家从堆场北围栏的口子进来）
  mast: { at: [13, 105], yaw: Math.PI, coreHp: 300, escapeSeconds: 80 },
  extraction: { pos: [29, 0, 20], radius: 2.5 },
  enemySpawns: [
    // 库棚里面（外面的在 berth4-yard.ts）
    { type: 'ground', zone: 'shed', pos: [-12.4, 0, -24.8] },
    { type: 'ground', zone: 'shed', pos: [9.6, 0, -25.3] },
    { type: 'ground', zone: 'shed', pos: [-13.4, 0, -19.6] },
    { type: 'ground', zone: 'shed', pos: [4.6, 0, -13.8] },
    { type: 'air', zone: 'shed', pos: [-8, 5.4, -20.5] },
    { type: 'air', zone: 'shed', pos: [5, 5.2, -18] },
    { type: 'air', zone: 'shed', pos: [-20, 10.5, -20] },
    { type: 'air', zone: 'shed', pos: [14.5, 10, -22] },
    { type: 'air', zone: 'shed', pos: [-2, 12.5, -12] },
    ...BERTH4_YARD_SPAWNS,
    ...BERTH4_NORTH_SPAWNS,
    ...BERTH4_WEST_SPAWNS,
    ...BERTH4_WORKS_SPAWNS,
  ],
  zones: [
    { name: 'gate', min: [-40, -30], max: [-24, 30] },
    { name: 'yard', min: [-24, -10], max: [16, 30] },
    { name: 'shed', min: [-24, -30], max: [16, -10] },
    { name: 'quay', min: [16, -30], max: [40, 30] },
    BERTH4_NORTH_ZONE,
    BERTH4_WEST_ZONE,
    BERTH4_WORKS_ZONE,
  ],
  // 开场镜头：西门进来沿主车道走，在十字路口朝北门那边看一眼，转进库棚，出东门，沿码头前沿到撤离点
  cinematicPath: [
    { pos: [-35, 1.6, 5], look: [-14, 2.6, 5.5] },
    { pos: [-22, 1.4, 4.6], look: [-4.5, 2.4, 10] },
    { pos: [-7.6, 2, 6.8], look: [-4.5, 2.2, 22] },
    { pos: [-3.6, 2.3, 1], look: [-3.5, 2.6, -11] },
    { pos: [-3.8, 1.9, -8.4], look: [-2.4, 2.8, -19.5] },
    { pos: [-3.2, 2.2, -15], look: [-2, 2.2, -20.5] },
    { pos: [4.2, 2.6, -19.6], look: [12, 3.2, -19.5] },
    { pos: [15, 2, -19.5], look: [23, 3.5, -8] },
    // 出东门后从吊机陆侧那条腿的台车北头绕过去（world/quay-crane-kit.ts 的 CRANE、CRANE_SITES）
    { pos: [17.2, 2.2, -11.2], look: [24, 2.4, -6] },
    { pos: [20.4, 1.9, -9.4], look: [22, 1.6, 2] },
    // 从开门的那只 20 尺箱西边过（它和起重机的腿之间），再拐到撤离点
    { pos: [20, 1.8, 1.5], look: [24, 1.4, 12] },
    { pos: [20.1, 1.8, 14], look: [28, 1, 19] },
    { pos: [24.2, 1.8, 15.5], look: [29.6, 0.4, 20] },
    { pos: [27.6, 1.9, 17.2], look: [31.5, -0.8, 21] },
  ],
  // 图大，比默认多放一些
  pickups: { ammo: 6, med: 4 },
  coverPoints: [
    // 库棚里面
    [2.9, 0, -17],
    [4.2, 0, -15.3],
    [6.9, 0, -20.6],
    [-7.6, 0, -17.4],
    [-8.3, 0, -14.3],
    [9.6, 0, -21.9],
    [-13.2, 0, -14.4],
    [-11.6, 0, -18.6],
    [0, 0, -25.8],
    [-12.4, 0, -25.8],
    ...BERTH4_YARD_COVER,
    ...BERTH4_NORTH_COVER,
    ...BERTH4_WEST_COVER,
    ...BERTH4_WORKS_COVER,
  ],
  districts: [BERTH4_YARD, BERTH4_NORTH_STACKS, BERTH4_WEST_ROAD, BERTH4_NORTH_WORKS],
  vantage: YARD_VANTAGE,
  mission: {
    introSeconds: 3.5,
    retryIntroSeconds: 1.3,
    interactRange: 2.2,
    interactFacing: 0.45,
    cutSeconds: 2.4,
    spawnFar: 18,
    boardSeconds: 4.2,
    boardMinAlive: 3,
    titleSpeed: 1.15,
    titleFov: 50,
  },
};
