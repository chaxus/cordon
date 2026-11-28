# 技术选型：TS + WebGPU，还是 Rust / wasm？（2026-11-23）

## 先澄清：这两个不是二选一

浏览器里只有一个现代 GPU 接口：**WebGPU**。Rust 编译到 wasm 的引擎（Bevy、自写 wgpu）在浏览器里最终也是调 WebGPU，WGSL 着色器在各方案之间可以直接搬。
真正的区别是：**CPU 侧的代码（游戏逻辑、网格生成、物理、渲染提交）用什么语言写，以及它多频繁地跨 JS 边界。**

所以实际的选项是：

1. **TS + 原生 WebGPU**（现状）
2. **TS 渲染器 + Rust/wasm 热点模块 + WebGPU compute**
3. **整个引擎用 Rust（Bevy 或自写 wgpu）编成 wasm**
4. **用 JS 引擎的 WebGPU 后端**（Babylon.js、three.js WebGPURenderer/TSL、PlayCanvas）

## 对比

| 维度                       | (1) TS + WebGPU                    | (2) TS + Rust 热点 + compute                          | (3) 全 Rust → wasm                                   | (4) JS 引擎                                                                                                 |
| -------------------------- | ---------------------------------- | ----------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| GPU 端性能                 | 一样（同样的 WGSL、同样的驱动）    | 一样                                                  | 一样                                                 | 一样或更低（通用引擎多余的 pass）                                                                           |
| 每帧渲染提交（CPU）        | 好，前提是批量化                   | 好                                                    | 每个 WebGPU 调用仍要经过 JS 胶水，持平或略差（推断） | three.js WebGPURenderer 多网格场景 CPU 开销有公开问题（20k 网格：WebGL 60 fps vs WebGPU 15 fps，r183 仍在） |
| CPU 密集计算（生成、物理） | JIT 速度，有 GC 停顿               | 最好：SIMD + 多线程，无 GC                            | 同 (2)，但 Bevy 的 web 端基本单线程                  | JS，或引擎自带的 wasm 物理                                                                                  |
| 加载                       | 最小                               | 每个模块 +100 KB–1 MB（估）                           | Bevy 优化后约 13 MB 原始 / 4 MB 压缩（2023 数据）    | 1–2 MB JS                                                                                                   |
| 开发速度                   | 最高（85k 行已在）                 | 中：两种语言、多一步构建                              | 低：全部重写                                         | 中：要和引擎抽象较劲                                                                                        |
| 调试                       | 最好（DevTools、WebGPU Inspector） | wasm 的 DWARF 调试较弱                                | 浏览器里最弱                                         | 好                                                                                                          |
| agent 友好度               | 高：一种语言、反馈快               | 中高：Rust 编译错误能引导 agent，但构建慢、两套工具链 | 中：Bevy API 变化快于模型训练数据                    | three.js 高；TSL / WebGPU 部分较新                                                                          |
| 风险                       | 低                                 | 低到中：边界调用多了就亏                              | 高                                                   | 中：失去控制、性能回退                                                                                      |

## 证据要点

- **JS ↔ wasm 边界成本是真问题。** 多篇 2025–26 的文章复盘同一个案例：Rust/wasm 解析器比 TS 慢 2–4 倍，开销在跨边界的拷贝和序列化（具体数字各文不一，取方向不取数值）。共识：wasm 适合**大块、自包含、少交互**的工作，小调用多就亏。一个 Go 的 WebGPU 绑定发现每次 JS 调用比它承载的 WebGPU 调用贵约 10 倍，最后改成每次 submit 只跨一次。
- **WebGPU 调用本身的开销和语言无关**：原生 Dawn / wgpu 每次操作约 24–71 µs，浏览器还要加进程间通信。Firefox 有过 `writeBuffer` 占一帧 283 ms 里 41.7 ms 的 bug。**调用次数比语言重要得多。**
- **wasm 特性**：SIMD、线程全浏览器可用（线程要 COOP/COEP 头）；Memory64 Chrome 133 / Firefox 134 有，Safari 没有。
- **multi-draw-indirect** 只在 Chrome 的开发者 flag 后面（131 起），没标准化，不能依赖。
- **业界**：Figma 是 C++/Emscripten 渲染器迁到 WebGPU，证明"原生核心 + wasm"能大规模落地，但它的动机是和原生端共享代码。Unity 6.1+ 的 WebGPU 仍是实验性，web 上没有异步 compute 和实时 GI。

## 结论：选 (2)，分阶段

**120 FPS 的本质是把一帧压到 8.3 ms 以内。** 这靠**减少 API 调用、把工作搬到 GPU**，不靠换语言。
用 Bevy 重写会扔掉 85k 行、多 4 MB+ 下载、web 上单线程渲染、API 变动频繁，而 GPU 不会因此变快。

| 阶段      | 内容                                                                                                                                                                                                                                                                           | 语言           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| 0         | 先测量：每 pass GPU 时间、CPU 帧时间拆分、每帧 draw / setBindGroup / writeBuffer 次数                                                                                                                                                                                          | TS             |
| 1         | WebGPU 层优化：静态几何用 render bundle、每帧一次 `writeBuffer` 的大 storage buffer、按管线 → 材质排序、compute 视锥 + Hi-Z 遮挡剔除写 indirect 参数、蒙皮和粒子进 compute、模拟在 Worker / OffscreenCanvas                                                                    | TS + WGSL      |
| 2         | 第 0 阶段证明是热点的 CPU 工作才搬进 Rust/wasm：加载时的程序化网格 / 贴图生成、物理（如 rapier）、寻路。SIMD + 线程，边界粗粒度（SharedArrayBuffer 共享顶点和变换数组，每帧或每个任务只跨一次，不传 JSON）。每帧、数据并行的工作（噪声、剔除、粒子）放 WGSL compute，不放 wasm | Rust（小模块） |
| 3（可选） | 只有想要同一份代码出原生桌面版时，才考虑渲染器整体迁 Rust（Figma 式）。这是产品决定，不是性能手段                                                                                                                                                                              | —              |

对 agent：TS 保持主语言；Rust 只做边界清楚的小模块，各自带测试和基准，agent 一次只改一个模块。

## 面向未来生态：押标准，把易变的部分做成可替换的

长期看，最好的选型不是押一种语言或一个引擎，而是**押在会长期存在的标准上，把会变的部分隔在清楚的边界后面**。

会长期存在的：

| 层           | 押什么                         | 为什么                                                                                                                                  |
| ------------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| GPU 接口     | WebGPU                         | W3C 标准，主流浏览器都已支持；它的实现 Dawn（Chrome）和 wgpu（Firefox、Deno、Bevy）也都能在原生程序里跑，按 WebGPU 写，网页和原生都能用 |
| 着色器       | WGSL                           | 网页和原生通用，有 naga、tint 校验和翻译；不管上层换成什么，WGSL 基本原样带走，是最好迁移的资产                                         |
| 资源格式     | glTF、KTX2（以后可能 OpenUSD） | 业界通用，任何引擎都能读                                                                                                                |
| CPU 计算目标 | wasm                           | SIMD、线程已普及；Memory64、JSPI、组件模型在陆续落地（Safari 部分滞后）                                                                 |

WebGPU 后续要加的 bindless、multi-draw-indirect、可能的 mesh shader 都是在同一套接口上扩展，现在写的代码不会作废（具体发布时间不确定）。

会变的：引擎（Bevy 未到 1.0，几乎每个版本都有破坏性改动；three.js 的 WebGPU / TSL 也还新）和语言。AI agent 会让"换语言重写"越来越便宜，语言绑定的风险在变小，**模块之间的边界和数据格式**反而更重要。

所以按层选、按层换：

| 层                       | 选型                                           | 说明                                                                         |
| ------------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------- |
| ① 着色器与 GPU 资源      | WGSL 单独成文件，带校验测试                    | 一次写好，到哪都能用                                                         |
| ② 渲染器                 | 现在 TS + WebGPU；要出原生版时换 Rust + wgpu   | 两边接口语义几乎一样，WGSL 直接搬                                            |
| ③ 渲染数据接口           | 扁平的渲染列表和缓冲区（`gpu/render-list.ts`） | 渲染器只读"这一帧要画什么"，不读游戏对象树；Bevy 的 extract 阶段也是这个思路 |
| ④ 模拟、物理、程序化生成 | 先 TS；测出是热点的改成 Rust/wasm 小模块       | 数组化数据、共享内存，每帧只跨一次边界                                       |
| ⑤ 玩法、UI、加载调度     | TS                                             | 迭代快，浏览器工具和 agent 支持最好                                          |

各层可以独立替换，谁也不绑死谁。例如 [Tachyon Sprint](https://satyam-fp.github.io/race/v2/) 用 Bevy 0.20 + wgpu + rapier 编成 wasm（实测：wasm 解压后 42 MB、传输 6.15 MB，单线程，不支持手机），它是把 ①②④ 交给引擎代管、⑤ 用 JS 写 UI，本质上也是分层，只是中间几层归引擎。

对 Cordon 的顺序：③ 渲染数据接口（已完成：`render-list-interface`、`gpu-spec-tags`、`frame-input-data`、`render-list-ids` 前期接口整理，渲染器每帧只收数据和资源 id）→ ① WGSL 独立成文件并加校验（已完成，见 docs/design-notes.md）→ 按性能路线测量和优化 → 测出的 CPU 热点改成 Rust/wasm → 真想要原生版或 Bevy 稳定到 1.0 时，再评估把 ② 整体换成 Rust，其他层不动。

## 来源

- https://arxiv.org/html/2604.02344v1
- https://pkg.go.dev/github.com/go-gfx/webgpu
- https://bugzilla.mozilla.org/show_bug.cgi?id=1968102
- https://web.dev/blog/webgpu-supported-major-browsers
- https://spidermonkey.dev/blog/2025/01/15/is-memory64-actually-worth-using.html
- https://developer.chrome.com/blog/new-in-webgpu-131
- https://bevy.org/news/bevy-webgpu/
- https://bevy-cheatbook.github.io/platforms/wasm/size-opt.html
- https://discourse.threejs.org/t/webgpurenderer-2x-slower-cpu-and-5-10x-slower-first-frame-than-webglrenderer-on-many-mesh-scenes-r183-same-on-both-backends/91904
- https://www.figma.com/blog/figma-rendering-powered-by-webgpu/
- https://docs.unity3d.com/Manual/WebGPU-limitations.html
- https://developer.mozilla.org/en-US/docs/Web/API/GPURenderBundle
