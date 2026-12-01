# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-github.com%2Fchaxus%2Fcordon-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <b>简体中文</b> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.pt.md">Português</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

**Cordon** 是一款免费的浏览器第一人称射击：不下载贴图、模型或音频——建筑、武器、材质、音效和音乐都在浏览器里生成。

**游玩：** [cordon.chaxus.com](https://cordon.chaxus.com) — 需要支持 WebGPU 的较新 Chrome、Edge、Safari 或 Firefox。可从浏览器菜单安装为 PWA；再次访问由 Service Worker 加载。

## 游戏

封锁线内，机器仍在执行最后一条命令。雨夜港口三条任务按顺序进行，每关出口通向下一关：

| 任务                        | 目标                                         |
| --------------------------- | -------------------------------------------- |
| **货场**（North Spur）      | 拿到闸门门禁卡，长按闸门面板充能             |
| **港务办公**（North Basin） | 关闭三个信标                                 |
| **9 号码头**（集装箱堆场）  | 切断两路供电、摧毁信号桅杆核心，按时逃到船上 |

五把虚构命名、对标常见枪型的武器——AK 系步枪、MP5 系冲锋枪、泵动霰弹枪、Glock 系手枪，以及带瞄准镜的 AWM 系栓动狙击。弹药箱与医疗包在世界中有标记，用交互键拾取。还有每日挑战、挑战模式、八种界面语言与无障碍选项。

### 操作

|                  | 键鼠                            | 手柄                      | 触控                     |
| ---------------- | ------------------------------- | ------------------------- | ------------------------ |
| 移动 / 视角      | `W` `A` `S` `D` / 鼠标          | 摇杆                      | 左拇指 / 右拇指          |
| 开火 / 瞄准      | 左键 / 右键                     | RT / LT                   | `FIRE` / `AIM`           |
| 换弹             | `R`                             | `X`                       | `RLD`                    |
| 使用 / 拾取      | `E`（目标长按，拾取点按）       | `Y`                       | `USE`（进入范围后出现）  |
| 跳跃、冲刺、蹲下 | `Space`、`Shift`、`C` 或 `Ctrl` | A、L3、B                  | `JUMP`                   |
| 武器             | `1`–`5`、滚轮、`Q` 上一把       | 十字键 → 下一把，↓ 上一把 | 点按武器条               |
| 近战、射击模式   | `F` 或 `V`、`B`                 | RB 或 R3、十字键 ←        | 模式按钮（步枪、冲锋枪） |
| 榴弹发射器、EMP  | `G`、`T`                        | LB、十字键 ↑              | —                        |
| 暂停             | `Esc` 或 `P`                    | Start                     | `II`                     |

按键可在设置里重绑。设置还包括画质档（low–ultra，定义在 `core/prelude.ts`）、灵敏度、视野、倒转 Y、辅助瞄准（默认关）、音量、电台语音、语言、地图、突变、全屏与无障碍。手机建议横屏，竖屏也可玩。

## 内容概要

- **渲染器**（`src/engine/gpu`）：基于物理的光照、天空与按楼室内 probe、级联软阴影、湿地平面反射、带雨涟漪的水坑、程序化烘焙材质（高档地面与墙 2048）、HDR 后处理链、MSAA、动态分辨率与自动降档。
- **持枪模型**：圆角程序化武器、木纹与 cerakote、曲率边缘磨损，蒙皮手臂与手套，机位固定灯光，后坐力、呼吸、瞄准晃动与移动惯性。
- **全程序化**：带真实窗户与楼层的建筑、道具、敌人、材质、60+ 合成音效与动态配乐。
- **加载**：Service Worker 预缓存构建产物；程序化结果缓存到下次访问。

## 目录结构

| 路径                            | 内容                                                    |
| ------------------------------- | ------------------------------------------------------- |
| `src/engine/gpu`                | WebGPU 渲染器（WGSL 在 `gpu/wgsl`）；只读 `RenderList`  |
| `src/engine/render`             | 场景 → `RenderList` 提取，自动质量档                    |
| `src/engine/systems`            | 玩法：玩家、武器、敌人、HUD、音频、输入、任务、拾取     |
| `src/engine/world`              | 关卡、建筑、地面、水面                                  |
| `src/engine/props`, `materials` | 程序化道具与烘焙材质                                    |
| `src/i18n`                      | 八种语言                                                |
| `build/`                        | `vite.config.ts` 构建步骤：Service Worker、许可证、分包 |
| `public/`                       | Manifest、图标、`robots.txt`、`sitemap.xml`、`llms.txt` |
| `e2e/`、`scripts/`              | Playwright 测试、跑分                                   |
| `docs/`、`changelogs/`          | 设计与路线；每次改动的过程记录                          |

Coding agent（和人）从 [`AGENTS.md`](AGENTS.md) 开始；[`llms.txt`](public/llms.txt) 给 AI 检索描述游戏。

## 开发

```bash
pnpm install
pnpm dev
```

| 命令             | 作用                                            |
| ---------------- | ----------------------------------------------- |
| `pnpm typecheck` | `tsc --noEmit`                                  |
| `pnpm lint`      | oxlint（`--deny-warnings`）                     |
| `pnpm fmt:check` | oxfmt                                           |
| `pnpm test`      | vitest：shim 对拍、GPU 单测、玩法               |
| `pnpm build`     | typecheck + 生产构建                            |
| `pnpm test:e2e`  | 对 `pnpm preview` 跑 Playwright（需先构建）     |
| `pnpm bench`     | 交替跑分（`scripts/bench.mjs`，需开着的服务器） |
| `pnpm deploy`    | 构建并发布到 Cloudflare Pages                   |

调试 URL 参数：`?q=<low|medium|high|ultra>`、`?level=<railyard|office|berth4>`、`?lang=<locale>`、
`?noaudio=1`、`?dynres=0`、`?seed=<n>`、`?cells=<m>`、`?show=weapon`。控制台：`window.__stats()`、
`window.__G`。

延伸阅读：[性能路线](docs/performance-roadmap.md)、[3A 差距](docs/aaa-gap-analysis.md)、
[技术选型](docs/tech-selection.md)、[架构](docs/architecture.md)、[设计纪要](docs/design-notes.md)。

## 语言

英语、简体中文、日本語、Español、Português、한국어、Deutsch、فارسی——与
[ran.chaxus.com](https://ran.chaxus.com/) 相同的八种。选择写入 `ran-locale`（以及 `.chaxus.com` cookie），与
[chaxus.com](https://chaxus.com) 和 ran 共享。电台语音使用浏览器语音包，缺包时回退英语。

## 许可

MIT — 见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。作者 [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon)。
