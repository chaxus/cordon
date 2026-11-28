# 设计纪要

工程上值得长期保留的结论。

## 渲染与性能

- **只走 WebGPU**：画面质量由质量档和自动降档控制，不靠永久砍画质换帧率。
- **测量方法**：同条件、与基线交替跑、取中位数（见 `performance-roadmap.md`）。改 GPU 热路径必须带前后数字。
- **RenderList**：gpu 只吃打包好的绘制数据；场景约定集中在 `render/extract.ts`。
- **静态阴影缓存**、**RenderBundle**、**object storage buffer**、**集装箱 / 路障离散 LOD**：已验证能省 GPU 时间；Compute 全图剔除曾实测回归，未采用。
- **Early-Z**：不透明几何按真实距离分桶近→远排序，高 overdraw 机位有效。

## 玩法极性

- 「按住才算」的判定绝不能写成 `!flag`（会反相）。封印 / 登船 / 近战 / 交互共用同一套极性约定；有 e2e `gameplay regressions` 和单测守着。
- 结算后 AI 必须停火（boarding / end 状态切断攻击源）。

## 关卡与敌人

- 开局在货运站（railyard），再到办公区、码头；文案与厂标走 Cordon 世界观（守卫测试要求 `LINESMAN ARMS · K-LINE`，并禁 `LONGSHORE` / `PAC-9`）。
- 敌人：探照机（spotter）与扑击机（lurcher）分文件；共用感知 / 名额底座在 `systems/enemies/`。改 AI 用 `scripts/ai-eval.mjs` 按种子配对对比。

## 内容方向

- 单图反复玩：压力档、天气、挑战、评级，优先于盲目扩地图。
- 浏览器约束：程序化生成、首包与 GPU 预算优先；见 `content-gap-and-roadmap.md`、`map-expansion-plan.md`。

## 仓库边界

- 本仓库是独立的 Cordon 游戏工程（MIT）。
- UI 依赖只用来自 [chaxus/ran](https://github.com/chaxus/ran) 的 ranui / ranuts / `@alixex/ranview`。
- 线上 Pages 项目与域名是 `cordon` / `cordon.chaxus.com`。
