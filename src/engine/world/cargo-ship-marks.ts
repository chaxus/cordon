/**
 * 货轮船壳上的标记：船头两舷的船名，艏、舯、艉的吃水标尺（右舷，靠码头那一侧看得到），舯部的载重线标志，
 * 球鼻艏标志、艏侧推标志，拖轮顶推位置。
 */
import { box, pose, ring, type PropBuilder } from '../props/kit';
import { onHull, shellPoint } from './cargo-ship-hull';
import { CLEAN, KEEL, NAME, PAINTED_TEXT, deckAt } from './cargo-ship-kit';

/** 竖起来、朝 +z 的圆环（贴到船壳上再按 ry 转）。 */
const hoop = (r: number, t: number) => pose(ring(r, t, 24, 4), { r: [Math.PI / 2, 0, 0] });

const paintMark = (b: PropBuilder, geo: Parameters<PropBuilder['add']>[1]) =>
  b.add('paint_white', geo, [1, 1, 1], CLEAN);

/** 船头的船名：艏楼那段船壳上（艏楼从 u 106 起，字宽约 8 m，整段都落在艏楼上）。 */
const NAME_AT = { u: 112, y: 8.3 };

/**
 * 贴在船壳 (u, y) 处、s 舷的贴花：返回摆放和按船壳弯曲的起伏（贴花自己的 x 沿船长，z 是离切平面的距离），
 * 字的两头跟着船头收进去的船壳，不会悬空。
 */
const onHullFold = (u: number, y: number, s: number, off: number) => {
  const { p, ry } = onHull(u, y, s, 0),
    n = [Math.sin(ry), Math.cos(ry)] as const,
    along = -Math.sin(ry);
  return {
    at: { p, r: [0, ry, 0] as const },
    fold: {
      // 每 0.25 m 一个折点就够贴住船壳（默认每 2 cm 一列，一行字几百列）
      breaks: (lo: number, hi: number) =>
        Array.from({ length: Math.ceil((hi - lo) / 0.25) + 1 }, (_, i) =>
          Math.min(hi, lo + i * 0.25),
        ),
      z: (x: number) => {
        const q = shellPoint(u + x * along, y, s);
        return (q[0] - p[0]) * n[0] + (q[2] - p[2]) * n[1] + off;
      },
    },
  };
};

/** 一处吃水标尺：每 0.2 m 一道刻线，整米处写数字（偶数米），从吃水线写到 8 m。 */
const draftScale = (b: PropBuilder, u: number, s: number) => {
  for (let d = 3; d <= 8.001; d += 0.2) {
    const { p, ry } = onHull(u, KEEL + d, s);
    paintMark(
      b,
      pose(box(Math.round(d * 5) % 5 === 0 ? 0.32 : 0.2, 0.05, 0.01, Infinity), {
        p,
        r: [0, ry, 0],
      }),
    );
  }
  for (const d of [4, 6, 8]) {
    const { p, ry } = onHull(u + 0.35, KEEL + d + 0.05, s);
    b.label(`${d}M`, 0.22, { p, r: [0, ry, 0] }, PAINTED_TEXT);
  }
};

/** 载重线标志：一个圆圈穿一道横线，右边一组季节载重线，上面一道甲板线。 */
const loadLine = (b: PropBuilder, u: number, s: number) => {
  const summer = KEEL + 6;
  const { p, ry } = onHull(u, summer, s);
  paintMark(b, pose(hoop(0.15, 0.012), { p, r: [0, ry, 0] }));
  paintMark(b, pose(box(0.45, 0.025, 0.01, Infinity), { p, r: [0, ry, 0] }));
  for (const [dy, w] of [
    [0.15, 0.23],
    [0.075, 0.23],
    [0, 0.23],
    [-0.075, 0.23],
    [-0.15, 0.23],
  ] as const) {
    const q = onHull(u + 0.55, summer + dy, s);
    paintMark(b, pose(box(w, 0.025, 0.01, Infinity), { p: q.p, r: [0, q.ry, 0] }));
  }
  const v = onHull(u + 0.42, summer, s);
  paintMark(b, pose(box(0.025, 0.35, 0.01, Infinity), { p: v.p, r: [0, v.ry, 0] }));
  const deck = onHull(u, deckAt(u) - 0.1, s);
  paintMark(b, pose(box(0.3, 0.025, 0.01, Infinity), { p: deck.p, r: [0, deck.ry, 0] }));
};

/** 圆圈标志（球鼻艏：圈下一根竖线；艏侧推：圈里一个叉）。 */
const circleMark = (b: PropBuilder, u: number, y: number, s: number, cross: boolean) => {
  const { p, ry } = onHull(u, y, s);
  paintMark(b, pose(hoop(0.45, 0.04), { p, r: [0, ry, 0] }));
  if (cross)
    for (const k of [-1, 1])
      paintMark(b, pose(box(0.75, 0.07, 0.01, Infinity), { p, r: [0, ry, (k * Math.PI) / 4] }));
  else {
    const q = onHull(u, y - 0.85, s);
    paintMark(b, pose(box(0.07, 0.8, 0.01, Infinity), { p: q.p, r: [0, q.ry, 0] }));
  }
};

/** 拖轮顶推位：两道竖线中间写 TUG。 */
const tugMark = (b: PropBuilder, u: number, s: number) => {
  const y = 4.2,
    { p, ry } = onHull(u, y, s);
  b.label('TUG', 0.45, { p, r: [0, ry, 0] }, PAINTED_TEXT);
  for (const du of [-1.1, 1.1]) {
    const q = onHull(u + du, y, s);
    paintMark(b, pose(box(0.12, 2.4, 0.01, Infinity), { p: q.p, r: [0, q.ry, 0] }));
  }
};

/** 船壳上的标记。 */
export const buildMarks = (b: PropBuilder) => {
  for (const s of [-1, 1]) {
    const { at, fold } = onHullFold(NAME_AT.u, NAME_AT.y, s, 0.05);
    b.label(NAME.ship, 1.0, at, { ...PAINTED_TEXT, distress: 0.15 }, fold);
  }
  draftScale(b, 114, -1);
  draftScale(b, 60, -1);
  draftScale(b, 19, -1);
  loadLine(b, 60.8, -1);
  circleMark(b, 115.2, 2.6, -1, false);
  circleMark(b, 110.5, 2.4, -1, true);
  tugMark(b, 33, -1);
  tugMark(b, 90, -1);
};
