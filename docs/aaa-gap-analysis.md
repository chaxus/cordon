# 和 3A 射击游戏的差距

> 这篇比的是画面和技术。内容与玩法的差距见 [content-gap-and-roadmap.md](content-gap-and-roadmap.md)。

Cordon 是雨夜集装箱港口的第一人称射击。现在有：PBR（GGX + 天空 IBL + 室内探针）、2 级 CSM + PCSS（硬件 PCF）、湿地面与海面平面反射、屏幕空间接触阴影（SSCS）、静态区块级离散 LOD、程序化烘焙 albedo / ORM、雨丝 / 溅水 / 粒子 / 海面 / 海鸥着色器、后处理（SSAO、体积光、局部曝光、bloom、AgX、颗粒、FXAA）、MSAA 4×、动态分辨率、视锥剔除、基础 HRTF 空间音频。
没有：GI、TAA / 超分、froxel 体积雾、非平面 Hi-Z SSR、GPU 驱动渲染（MDI Count）、动画混合、音频射线遮挡与混响区。

## 3A 现在怎么做（2023–2026）

- **全局光照**：三条路。
  - 预计算探针 GI：CoD 用体积探针存辐照度 + 反射探针（[Activision 研究](https://research.activision.com/)、[SIGGRAPH 2024](https://advances.realtimerendering.com/s2024/index.html)）。
  - 实时探针：ARC Raiders（UE 5.3）**去掉了** Lumen、Nanite、VSM，改用 RTXGI（DDGI 式探针），帧率因此很好（[报道](https://tech4gamers.com/arc-raiders-unreal-engine-5-optimization/)）。Stalker 2 用软件 Lumen + Nanite，常跌破 60 fps（[PC Gamer](https://pcgamer.com/hardware/stalker-2-heart-of-chornobyl-performance-analysis-everyone-gets-ray-tracing-but-the-entry-fee-is-high)）。
  - 路径追踪：RE Requiem / Pragmata 用 ReSTIR GI + SER + DLSS 光线重建，只限 RTX，回退到探针 GI（[GDC 2026](https://docswell.com/s/CAPCOM_RandD/5DM2NL-gdc2026-implementing-real-time-path-tracing-in-re-engine)）。
- **反射**：光追是高端可选项。Battlefield 6 为了性能**首发不带光追**，靠 SSR + 探针（[PC Gamer](https://www.pcgamer.com/hardware/we-wanted-to-focus-on-performance-battlefield-6-developer-explains-why-ea-is-skipping-ray-tracing-at-launch)）。
- **抗锯齿**：普遍是 TAA 或时域超分（DLSS / FSR / XeSS / TSR）。MSAA 基本退场。
- **阴影**：CSM + 屏幕空间接触阴影；UE5 游戏用虚拟阴影图。
- **几何**：GPU 驱动剔除、meshlet。Alan Wake 2 用 mesh shader 做逐 meshlet 遮挡剔除；UE 用 Nanite / HLOD。
- **体积与雨**：froxel 雾 + 光照注入（Wronski 2014）。雨：湿度项（albedo 变暗、粗糙度降低）、按高度的水洼、动画涟漪法线、俯视的"雨遮挡深度图"让遮蔽处保持干燥（[Wronski](https://bartwronski.com/2014/05/09/digital-dragons-2014-slides/)、[Tatarchuk](https://advances.realtimerendering.com/s2006/Tatarchuk-Rain.pdf)）。
- **动画**：motion matching（[GDC](https://www.gdcvault.com/play/1022985/Motion-Matching-and-The-Road)）、IK、程序化后坐和晃动层。
- **音频**：遮挡 / 阻挡射线、混响区、HRTF。
- **帧率**：主机 60 fps，带 120 Hz 模式。

## 浏览器 WebGPU 能做到什么

- 限制：**没有硬件光追**（只能 compute BVH / SDF 软件追踪）；没有 mesh shader；multi-draw-indirect 仍是实验 flag；bindless 还在提案；timestamp 量化到 100 µs。
- 可用：subgroups（Chrome 134）、shader-f16（Chrome 120）、单个 `drawIndexedIndirect`。
- 已有实现可参考：three.js 的 `TRAANode` / `TAAUNode`（TAA 和 TAA 超分，要求关 MSAA）、`SSRNode`；[nanite-webgpu](https://github.com/Scthe/nanite-webgpu)（meshlet + Hi-Z）；[PlayCanvas indirect](https://developer.playcanvas.com/user-manual/graphics/advanced-rendering/indirect-drawing/)；[Speedball GI](https://cdn.jsdelivr.net/npm/speedball-gi@0.6.6/README.md)（WebGPU DDGI）；[three.js 体积光示例](https://threejs.org/examples/webgpu_volume_lighting)。

## 差距清单（按对本作的性价比排序）

| #   | 项目           | 3A 做法                      | Web 可行版本                                                                                             | 画面收益                       | GPU 成本         | 工作量                               |
| --- | -------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------ | ---------------- | ------------------------------------ |
| 1   | 雨天表面做完整 | 湿度、水洼、涟漪、雨遮挡     | 涟漪法线图集或 compute 涟漪；按高度 / 顶点色的水洼遮罩；俯视低分辨率雨遮挡深度图（遮蔽处干燥，也挡雨丝） | 对本关卡极高                   | 低               | S–M                                  |
| 2   | 体积雾 / 光柱  | froxel + 光照注入 + 时域滤波 | compute froxel 网格（约 160×90×64）采样 CSM；钠灯和探照灯的光柱；雨的散射                                | 雨夜里极高                     | 中（估 1–2 ms）  | M                                    |
| 3   | TAA / 时域超分 | TAA、DLSS/FSR/TSR            | 抖动投影 + 运动矢量（含蒙皮和枪）+ 方差裁剪；替换 MSAA 4× + FXAA；配合动态分辨率做超分                   | 高：湿地高光稳定、雨丝不闪     | 通常低于 MSAA 4× | M（雨和粒子要 reactive mask 防拖影） |
| 4   | 平面之外的 SSR | SSR + 探针                   | Hi-Z SSR 给集装箱、非平面水洼，未命中回退探针；主地面保留平面反射                                        | 中高                           | 中               | M                                    |
| 5   | 漫反射 GI      | 探针 / DDGI / Lumen          | 关卡是静态的：离线烘探针网格最便宜；有动态光再做 DDGI-lite                                               | 中高（吊机下、箱子间的反弹光） | 烘焙≈0           | 烘焙 S–M；DDGI L                     |
| 6   | 接触阴影       | 屏幕空间                     | 沿深度朝太阳和主光短步进                                                                                 | 中（道具和枪更"落地"）         | 低               | S                                    |
| 7   | 聚簇光照       | 聚簇 / 分块前向              | compute 分配光源到簇，支持大量灯和枪口闪光                                                               | 中                             | 低中             | M                                    |
| 8   | GPU 驱动剔除   | meshlet、Hi-Z                | compute 视锥 + Hi-Z 写 indirect 参数，逐个 `drawIndexedIndirect`                                         | 画面低；CPU 和帧稳定性高       | 低               | M–L                                  |
| 9   | 武器手感       | 程序化后坐、晃动、IK         | 弹簧后坐、晃动、步伐、惯性；双骨 IK 手                                                                   | 手感高                         | 可忽略           | S                                    |
| 10  | 音频           | 遮挡、混响、HRTF             | Web Audio HRTF `PannerNode` + 射线遮挡驱动低通和增益、卷积混响区、雨落在不同表面的分层                   | 沉浸感高                       | 仅 CPU           | S–M                                  |
| 11  | LOD / HLOD     | Nanite / HLOD                | meshoptimizer 简化出离散 LOD（集装箱、吊机）                                                             | 低中                           | 省 GPU           | M                                    |

建议顺序：1 → 3 → 2 → 6 → 9 / 10 → 5（烘焙）→ 4 → 7 → 8。
注：GPU 成本是估计，没在 Cordon 上测过；TAA 下雨丝和粒子需要 reactive / 透明遮罩（行业常规做法，推断）。
