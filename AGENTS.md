# AGENTS.md

Cordon 是一个**技术探索项目**：浏览器里的第一人称射击，手写 WebGPU 渲染器，运行时不依赖 three。
目标：画面质量极致、120 FPS、只面向最新浏览器。线上入口目前是 [cordon.chaxus.com](https://cordon.chaxus.com)。

先读：`changelogs/`（过程，按日期）→ `docs/`（评估和路线）→ 要改的模块的 README / 文档（渲染器看 `src/engine/render/WEBGPU.md`）。

## 目录

```
src/engine/
  gpu/          WebGPU 渲染器、烘焙、后处理；只读 RenderList（render-list.ts），不得导入游戏代码
  gpu/wgsl/     全部 WGSL 源码（按 bake / post / scene / sky / custom / water / util 分目录，?raw 导入；shader-sources.ts 列出拼好的每个着色器）
  render/       createRender：持有场景容器与相机，每帧提取 RenderList 交给 gpu（质量档、雷闪、反射 pre-pass）；extract.ts 把场景图变成 RenderList，resources.ts 给几何体 / 贴图 / 身份分配 id、打包新内容
  math/ three/  three 兼容的 shim（场景图和数学）；`three` 别名指向它，语义以 three r180 为准
  core/         事件、RNG、通用工具、质量档（prelude.ts）
  world/ props/ materials/ physics/ systems/   关卡、道具、材质、物理、玩法（fx、音频、HUD、武器、敌人）
src/shell/ src/i18n/   启动外壳（语言切换、样式注入）与中英文文案
changelogs/     过程记录，`YYYY-MM-DD-摘要.md`
docs/           架构评估、性能路线、3A 差距、技术选型、设计纪要
```

## 规则

- 着色器写在 `gpu/wgsl/*.wgsl`，不要再在 TS 里写 WGSL 字符串；改了着色器跑 `pnpm test:e2e`，其中 `?shadercheck=1` 那条会用浏览器的编译器把所有着色器编译一遍。新增着色器要加进 `gpu/shader-sources.ts`。
- 层级：`gpu/` 只读 `RenderList`（`gpu/render-list.ts`）这份数据，不读场景图、材质、几何体和贴图对象（它们以资源 id 和打包好的内容交过来），不导入 world / props / systems；游戏的场景约定（图层、材质类型和名字、userData 参数）只写在 `render/extract.ts`。要用自定义 WGSL 的材质，在创建处写 `material.userData.gpuSpec = '<规格名>'`（规格在 `gpu/custom-specs.ts` / `water-specs.ts`；预警锥是 `'telegraph'`，用渲染器内置的着色），不要靠名字识别。`world/` 不导入 `systems/`（只能 systems 依赖 world，守卫测试检查）；两边都要用的数据放 `core/`（如 `core/run-variations.ts`）。
- shim 的数学必须和真 three 一致：改 `math/` 要加对拍测试（`three-oracle` 是 three@0.180.0 的 devDependency，只用于测试）。
- 不要靠降画质换帧率；画质只由质量档和自动降档控制。
- 不加 WebGL 回退，不把 three 加回运行时依赖。
- 性能改动带前后跑分：同条件、和基线交替跑、取中位数（方法见 `docs/performance-roadmap.md`）。
- 一件事做完，在 `changelogs/` 加一篇（格式见 `changelogs/README.md`）；改了行为就同步更新对应文档。

## 命令

| 命令             | 作用                                                                                |
| ---------------- | ----------------------------------------------------------------------------------- |
| `pnpm dev`       | Vite 开发服务器                                                                     |
| `pnpm typecheck` | `tsc --noEmit`                                                                      |
| `pnpm test`      | vitest（shim 对拍、gpu 单测、玩法单测）                                             |
| `pnpm build`     | typecheck + 生产构建                                                                |
| `pnpm test:e2e`  | Playwright，跑在 `pnpm preview` 上，需先构建                                        |
| `pnpm bench`     | 交替跑分（`scripts/bench.mjs`，需开着的服务器；`--uncapped`、`--dpr`、`--variant`） |
| `pnpm fmt`       | oxfmt；纯格式化单独提交                                                             |

调试：`?noaudio=1` 静音，`?dynres=0` 关动态分辨率，`?q=<档位>` 指定质量档，`?cells=<米>` 改静态场景分块合并的大小（0 = 不分块，默认 24，见 `world/level.ts`）；`window.__stats()` 读帧统计，`window.__G` 是游戏上下文。

## 提交

- 提交信息 `feat: / fix: / perf: / chore: / refactor: / docs:` + 描述；只 stage 目标文件。
- 主分支只通过 PR 合并。
