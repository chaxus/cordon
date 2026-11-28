import { describe, expect, it } from 'vitest';
import {
  BREAK,
  hurtDecay,
  scoreFireSpot,
  scoreHideSpot,
  shouldBreakOff,
  type SpotView,
} from './lurcher-tactics';

const at = (x: number, z: number) => ({ x, y: 0, z });
const sees = (standing: boolean, low: boolean) => (): SpotView => ({ standing, low });
const base = {
  self: at(0, -10),
  player: at(0, 0),
  // yaw = π：玩家朝 +z 看
  playerYaw: Math.PI,
  allies: [],
  bias: 0,
  noise: 0,
};

describe('scoreFireSpot', () => {
  it('半身掩体比空地好，空地比看不见玩家的点好', () => {
    const spot = at(10, 0),
      peek = scoreFireSpot({ ...base, spot, view: sees(true, false) }, Infinity),
      open = scoreFireSpot({ ...base, spot, view: sees(true, true) }, Infinity),
      blind = scoreFireSpot({ ...base, spot, view: sees(false, false) }, Infinity);
    expect(peek).toBeLessThan(open);
    expect(open).toBeLessThan(blind);
  });

  it('避开玩家正对的方向：同样远的两个点，挑侧面的', () => {
    const view = sees(true, true),
      self = at(0, 0.001),
      front = scoreFireSpot({ ...base, self, spot: at(0, 12), view }, Infinity),
      side = scoreFireSpot({ ...base, self, spot: at(12, 0), view }, Infinity);
    expect(side).toBeLessThan(front);
  });

  it('和同伴拉开角度：同伴在东边，西边的点更好', () => {
    const view = sees(true, true),
      self = at(0, -12),
      allies = [at(12, 0)],
      east = scoreFireSpot({ ...base, self, allies, spot: at(12, 1), view }, Infinity),
      west = scoreFireSpot({ ...base, self, allies, spot: at(-12, 1), view }, Infinity);
    expect(west).toBeLessThan(east);
  });

  it('前面几项已经比 best 差，就不再看视线', () => {
    let looked = 0;
    const view = () => {
      looked += 1;
      return { standing: true, low: false };
    };
    expect(scoreFireSpot({ ...base, spot: at(10, 0), view }, 1)).toBe(Infinity);
    expect(looked).toBe(0);
  });
});

describe('躲开', () => {
  it('伤害够了才躲，一枪不够，两枪够', () => {
    expect(shouldBreakOff(26, 140, 'aim', 0)).toBe(false);
    expect(shouldBreakOff(52, 140, 'aim', 0)).toBe(true);
  });

  it('预警亮了、点射中、扑咬中都不躲，冷却没过也不躲', () => {
    for (const phase of ['tele', 'burst', 'wind', 'lunge', 'recover', 'hide']) {
      expect(shouldBreakOff(100, 140, phase, 0)).toBe(false);
    }
    expect(shouldBreakOff(100, 140, 'move', 0.5)).toBe(false);
  });

  it('挨的伤害随时间消退', () => {
    expect(hurtDecay(52, BREAK.window * 2)).toBeLessThan(52 * 0.2);
  });

  it('躲的地方要挡住视线、不能太远、不能离玩家太近', () => {
    const input = { self: at(0, -10), player: at(0, 0), noise: 0 };
    expect(scoreHideSpot({ ...input, spot: at(3, -12), view: sees(true, true) }, Infinity)).toBe(
      Infinity,
    );
    expect(
      scoreHideSpot({ ...input, spot: at(3, -12), view: sees(false, false) }, Infinity),
    ).toBeLessThan(Infinity);
    expect(scoreHideSpot({ ...input, spot: at(0, 10), view: sees(false, false) }, Infinity)).toBe(
      Infinity,
    );
    expect(scoreHideSpot({ ...input, spot: at(0, -2), view: sees(false, false) }, Infinity)).toBe(
      Infinity,
    );
  });
});
