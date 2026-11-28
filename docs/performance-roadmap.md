# 性能路线：目标 120 FPS

Cordon 是技术探索项目：**画面质量要极致，性能目标 120 FPS**，只面向最新浏览器（WebGPU、最新 Web 平台特性），不考虑兼容性。
120 FPS 意味着一帧 **8.3 ms**（CPU 和 GPU 各自都要在 8.3 ms 内，且两者能并行）；显示器本身要支持 120 Hz，rAF 才会跑到 120。

## 现在的基线

测量条件：开发机 Mac，无头 Chrome，`--disable-gpu-vsync --disable-frame-rate-limit`（不封顶 60），4 个固定机位各数 2 秒 rAF，3 轮取中位数，和线上交替跑。单位 fps。

DPR 1 (1280×720):

| 变体                      | 启动到 Ready | yard | shedW | shedE | quay  |
| ------------------------- | ------------ | ---- | ----- | ----- | ----- |
| 我们，动态分辨率，MSAA 4× | 2.6 s        | 74.1 | 77.4  | 79.8  | 108.8 |
| 我们，固定分辨率，MSAA 4× | 2.4 s        | 54.8 | 67.3  | 67.0  | 84.5  |
| 我们，固定分辨率，无 MSAA | 2.7 s        | 78.2 | 98.2  | 79.5  | 112.7 |
| 线上 WebGL                | 3.2 s        | 62.4 | 76.2  | 61.7  | 101.2 |

DPR 2（1440×900 视口）：

| 变体                      | 启动  | yard | shedW | shedE | quay |
| ------------------------- | ----- | ---- | ----- | ----- | ---- |
| 我们，动态分辨率，MSAA 4× | 2.4 s | 34.2 | 48.3  | 57.2  | 44.8 |
| 我们，固定分辨率，MSAA 4× | 2.3 s | 31.9 | 62.3  | 40.3  | 58.3 |
| 线上 WebGL                | 3.1 s | 37.3 | 50.9  | 45.0  | 72.5 |

读法：

- 离 120 还远：DPR 1 最好的场景约 110，yard 约 55–78；DPR 2 我们只有约 32–62。
- **MSAA 4× 在不封顶时代价明显**：固定分辨率下关掉 MSAA，yard / shedW / shedE / quay 分别快 43% / 46% / 19% / 33%（yard 54.8 → 78.2）。所以下一步的抗锯齿应换成 TAA / 时域超分，而不是继续堆 MSAA。
- 不封顶时数据波动大（DPR 2 下"动态"比"固定"还慢的场景，是噪声和按 60 fps 设计的动态分辨率阈值共同造成的，推断），需要逐 pass 的 GPU 计时才能定位。之前在这台 Mac 上 timestamp query 不可靠（每 pass 约 5 ms、出现负值），现已改用一帧的 GPU 跨度（见阶段 0）。
- 封顶 60 的同条件对比里，DPR 1 全部持平或领先线上，DPR 2 除 shedW（43.4 vs 44.7）外领先（见 docs/design-notes.md）；不封顶的 DPR 2 下 quay 等场景仍落后线上，是下一步要追的。

## 路线

### 前置：渲染数据接口（已完成）

渲染器不再遍历场景图，只读游戏每帧交给它的 `RenderList`（`gpu/render-list.ts`，由 `render/extract.ts` 生成）。后面的 render bundle、单个大缓冲区、Worker / OffscreenCanvas 渲染都建立在这条边界上：渲染器搬家时，游戏代码不用动。

### 阶段 0：先能看清（已完成一部分）

- 已有：`pnpm bench`（`scripts/bench.mjs`：固定机位、交替、中位数、`--uncapped`、`--dpr`、多个 `--variant`），`__stats()` 里的 `cpuMs`（提取 / 准备 / 编码 / 取画布贴图 / 提交）、`perf.cpuMs`（游戏模拟 / 渲染）、`commands`、`allDraws`、`pipelineChanges`、`writeBuffers`。
- **结论：瓶颈在 GPU，不在 CPU。** 锁帧 60 时一帧 CPU 合计约 1.6–1.8 ms（模拟 0.3–0.5、提取 0.4–0.6、准备 0.3、编码 0.3–0.6），离 8.3 ms 很远；不锁帧时这些阶段的耗时会被 GPU 背压拉长到 5–50 ms（等在取画布贴图或编码调用里）。每帧约 1,400–1,900 条命令、50–60 次管线切换、约 45 次 `writeBuffer`，都不是问题。
- 所以**阶段 2（GPU）先于阶段 1（CPU 提交）**：先做 TAA / TAAU 替换 MSAA、分辨率与后处理成本、阴影缓存；阶段 1 等 GPU 降下来、CPU 重新成为瓶颈时再做。
- 一帧的 GPU 时间可以测了（`gpu/gpu-timer.ts`，`__stats().gpuMs`，`pnpm bench` 打印 `gpu p50 / p95 ms` 和各轮的最小–最大值）。以前"timestamp 不可靠（每 pass 约 5 ms、出现负值）"的原因是 Apple GPU 上相邻 pass 重叠执行，逐 pass 不可加；一帧第一个 pass 开始到最后一个结束的跨度是可信的（跳过 world、shadow 后按预期变小）。各轮之间 GPU p50 的波动约 ±0.3–0.8 ms，不封顶 fps 是成倍。逐 pass 的开销仍用 `?skip=` 加 GPU 跨度测。
- 动态分辨率按显示器刷新间隔（最高按 120 Hz）和 GPU 时间判断（`gpu/dyn-res.ts`），见 docs/design-notes.md。
- 逐 pass 开销：`?skip=` 跳过指定 pass（渲染器：`shadow`、`reflection`、`sky`、`world`、`viewmodel`；后处理：pass 名或实例 id，如 `ao`、`vol`、`down,up,streak`、`motion`），运行时用 `__G.render.gpu.setSkip([...])` 切换。测法用**成对交替**：同一页面里"全开 / 跳过"每 2.5 s 切一次，比相邻两段的 GPU 跨度（`gpuMs.span.p50`），等机器安静（1 分钟负载连续 2 分钟 < 6）再测。
  - 实测结果（1280 × 720、DPR 1、MSAA 4×，docs/design-notes.md）：一帧 GPU 7.4–8.2 ms；跳过整个场景省 2.6–5.6 ms，跳过整个后处理省约 1.4 ms，全部跳过省下的约等于整帧（GPU 几乎不空等）。单项里能分辨的：场景几何约 2.3 ms、枪和手约 1.1 ms、看得到海时平面反射约 2.6 ms；其余单项都在 1 ms 以内、分不出来。Apple GPU 上 pass 重叠执行，单独跳过一个 pass 测不全它的开销，各单项加起来小于整组。
  - 用不封顶 fps 测的旧结果（场景几何约 8.5 ms、后处理合计约 7–8 ms、阴影约 2.9 ms、反射约 2.3 ms）作废：后处理实测只有约 1.4 ms。
  - 反射有两个（码头地面、海面，`world/mirror.ts`），`?skip=reflection` 两个一起跳过；海面那个只画水边和水那边的东西、四成分辨率、三帧一画（docs/design-notes.md）。

> **决定**：GPU 侧优化（TAA / TAAU、阶段 1–2 的其余项）在这台机器上收益有限、还可能影响画质，暂停。
> 先做阶段 3（加载与"下次更快"：Service Worker 缓存、程序化结果缓存、空闲时间执行不卡帧）。TAA 的经验见 docs/design-notes.md。

### 阶段 1：CPU 提交（M，已完成前半段）

- **已完成（docs/design-notes.md）**：
  - 固化成对 Pass 测速脚本到 `scripts/pass-costs.mjs`（`pnpm bench:passes`）；
  - 主视角静态不透明世界几何使用 **GPURenderBundle** 录制缓存与命中重放（`gpu/scene-draw.ts`，资源/环境/采样数变更自动失效）；
  - 不透明世界与阴影 pass 按 `renderOrder → 管线 → 材质 → 几何` 排序，并在编码器层去重冗余的 `setPipeline` / `setBindGroup` / `setVertexBuffer` / `setIndexBuffer`；热路径（`planesOf`、`writeNormalMatrix`、对象打包、分桶）零临时分配；
  - 实测（DPR 1、`?dynres=0`、3 轮交替中位数）：命令数下降 18%–68%（yard 2,618 → 827），管线切换下降 40%–80%（yard 88 → 18）。
- **已完成（docs/design-notes.md）**：
  - `objectBuffer` 从 `UNIFORM + hasDynamicOffset` 升级为单一大 `read-only-storage`（`array<Obj>`）缓冲，主场景 `static` / `skinned` 与 `GPURenderBundle` 每 pass 仅绑定 1 次 group 1，通过 `firstInstance = p.slot` 传槽位索引；`instanced` 与自定义材质复用同一缓冲的动态偏移视图；
  - 实测（DPR 1、`?dynres=0`、3 轮交替中位数）：`yard` / `shedW` / `stacks` 命令数再降 18.5%–46.3%，GPU p50 持平无回归，为阶段 2 Compute 剔除 + `drawIndexedIndirect` 扫清缓冲架构前置条件。
- **已完成（docs/design-notes.md）**：
  - 修复 `scene-draw.ts` 中 `setSampleCount(1)` 帧尾重置误清 4× MSAA `worldBundle` 的 bug，让 `GPURenderBundle` 真正跨帧命中；
  - `render/extract.ts` 热路径零分配优化（复用每材质 `Surface` / `textures` / `customData`、`writeUvTransformRows` 原地写、复用遍历集合）；
  - 实测（DPR 1、`?dynres=0`、3 轮交替中位数）：`yard` / `shedW` / `shedE` / `quay` GPU p50 再降 1.2–1.9 ms 至 **6.0–7.5 ms**（p95 降 3.0–3.6 ms 至 **8.0–8.4 ms**）。
- **已完成（2026-11-28，changelogs/2026-11-28-audit-and-optimizations.md）**：
  - `scene-draw.ts` 改为先给静态不透明世界项连续分配 `slot`（避免动态特效/敌人增减导致静态项 `slot` 右移误清 `worldBundle`）、按帧缓存 `computeStaticShadowSig`、`writeNormalMatrix` 单位矩阵快路径；
  - 平面反射预处理改用轻量 `collectVisibleOwners()`（替代额外 1–2 次完整 `extractScene()`）；
  - `core/geometry-merge.ts` + `props/kit.ts` + `core/prelude.ts` 保留索引几何（取消 `.toNonIndexed()` 3–6× 顶点膨胀），静态合并区块与远景设置 `matrixAutoUpdate = false`，港口/河岸远景按方位/象限分批以支持视锥剔除；
  - 粒子模拟/渲染、刚体残骸（脏标记跳过静止重传）、系船缆、`Skeleton.update()`、`physics.lineOfSight`（首次命中早退零分配）、敌人开火去重射线、HUD 登船倒计时无 reflow 更新；
  - （注：以上在无硬件 GPU 的云端 Linux VM 完成验证，真机 `pnpm bench` 帧率数字待实机补测）。
- **待做**：
  - 游戏模拟搬进 **Worker**；渲染用 **OffscreenCanvas** 放到另一个 Worker，主线程只处理输入。

### 阶段 2：GPU（M–L）

- **TAA / TAAU** 替换 MSAA 4× + FXAA：内部分辨率降到约 0.67–0.75，用时域超分补回清晰度。这是到 120 最大的一步。雨丝和粒子要 reactive mask 防拖影。
  - 在 Apple M3 上试过，**未采用**：收益不稳定（TBDR 上 MSAA 本来就便宜），0.75 / 0.85 倍超分明显变糊。经验和代码见 docs/design-notes.md；在桌面独立显卡上值得重测。
- compute **视锥 + Hi-Z 遮挡剔除**写 `drawIndexedIndirect` 参数（multi-draw-indirect 还没标准化，按材质桶循环）。
  - 在 Apple GPU 上实测过 Compute 视锥剔除 + 全图 `drawIndexedIndirect`（`instanceCount = 0`），**暂不采用**：无 `multiDrawIndirectCount` 时视锥外物体的状态切换 + Compute→Indirect barrier 反而使 GPU p50 慢 0.5–4.0 ms（见 docs/design-notes.md）；待 WebGPU 标准化 MDI Count 或场景静态项规模大幅增长后重测。
- **已完成（docs/design-notes.md）**：静态区块级离散 **LOD**（关门集装箱 55 m 外切换 12 三角形简盒并省略毫米级细节件，集成进 24 m 分块合并保持 draw call 不变；32 区块三角形 77,144 → 30,040，−61.1%）。5 机位 GPU p50 全线下降（`stacks` 10.7 → **8.8 ms**，−17.8%，p95 15.8 → **12.5 ms**；`yard` 8.2 → **7.3 ms**）。后续吊机等道具可复用同一 `lod1Geometry` / `lod1Omit` 接口扩展。
- **已完成（docs/design-notes.md）**：按 adapter 能力启用 `shader-f16` 半精度后处理（`down` / `up` / `streak` / `blur` / `vol` 色彩与权重累加走 `f16`，坐标与深度保持 `f32`，不支持设备自动回退 `f32`），零画质损失，4/5 机位 GPU p50 降 0.1–0.9 ms。
- **已完成（docs/design-notes.md）**：阴影静态投影体缓存（`staticShadowMap` + `copyTextureToTexture` + `depthLoadOp: 'load'` 仅叠加动态投影体，按 LVP 与静态变换哈希自动失效）。DPR 1 / `?dynres=0` / 3 轮交替中位数：5 机位 GPU p50 降 1.6–4.5 ms（−12%–32%），`yard` / `quay` 命令数再降约 70%。
- **已完成（docs/design-notes.md）**：PBR 片元着色器零损热路径优化（uniform 门控 `sunShadow` 跳过 viewmodel / unlit / 不接阴影物体、单路 `envSample`、复用 `normalTex` 采样长度、预计算 Vogel 盘常量表、点光距离/背面 early-out、单次 `dfgApprox` 复用）。DPR 1 / MSAA 4× / `?dynres=0` 下全部 5 机位 GPU p50 进入 **6.7–7.4 ms**（达到 120 FPS 的 8.3 ms 预算，`stacks` 从 10.9 → 7.0 ms，−36%）。
- **已完成（docs/design-notes.md）**：不透明几何改用包围球中心（修复 24 m 合并区块平移为 0 的距离计算）并按 16 m 粗深度桶近→远排序（Early-Z，兼顾 `worldBundle` 稳定命中）。`stacks` GPU p50 10.5 → **9.6 ms**（−8.6%）、p95 14.2 → **11.9 ms**（−16.2%）。
- **已完成（changelogs/2026-11-28-audit-and-optimizations.md）**：
  - 天空穹顶移到不透明几何之后、半透明之前并以 `depthCompare: 'less-equal'` 吃满 Early-Z；地平线以下跳过云层采样；
  - 阴影过滤改用硬件 2×2 双线性 `textureSampleCompareLevel`（近级 12 tap / 远级 8 tap Vogel）；`sunShadowEval()` 移至 alpha `discard` 之后并按背光门控；三平面采样按轴权重 > 0.005 跳过；
  - 局部曝光 `localLum` 从 9×9（81 tap，`rgba16float`）改为可分离 9+9（18 tap，`r16float`）；AO 靶降为 `rg8unorm`；体积光循环外提正交阴影矩阵并接入质量档 `volSteps`；`composite` 接入全部室内盒防室内湿地 SSR 渗漏并在开启平面反射时跳过重复全屏地面 SSR；`post.ts` 参数脏检测跳过冗余 `writeBuffer`，静止相机跳过 `motion`，关闭 bloom 时跳过 `up` / `streak`；
  - 整帧阴影 + 双反射 + mip 生成 + 主世界 + 视图模型 + 后处理合并为 **1 次 `queue.submit()`**；无动态阴影且静态缓存命中时跳过 16 MB `copyTextureToTexture`；去掉 MSAA 颜色附件未用的 `TEXTURE_BINDING` 标志；质量档参数（`msaa` / `volSteps` / `motionBlur` / `bloom` / `planar`）完整接通 GPU（真机 `pnpm bench` 待补测）。

### 阶段 3：加载与"下次更快"（S–M）

> **进展（这一阶段先到这里）**：Service Worker 预缓存加 `_headers`，第二次进入网络 0 KB、断网可玩；地面高度图和法线图缓存进 IndexedDB（`core/bake-cache.ts`）。第二次进入到 Ready 从 1.83 s 降到 1.07 s。进入游戏后的前 10 s 没有主线程长任务。
> **补充（changelogs/2026-11-28-audit-and-optimizations.md）**：移除未使用的 Tailwind v4、裁剪非拉丁字体子集与变量字体合并（`.woff2` 24 → 8）、收紧 SW `PRECACHE` 为入口静态导入闭包（82 → 14 文件，入口 JS 94 → 62 kB）；启动期并行 `loadBakeCache()` 与渲染模块加载，修复多图切换误删缓存并在启动后清空内存副本；`baker` 三张贴图 mip 链合并为单次 `queue.submit()` 并缓存 mip bind group。
> 剩下约 0.4 s 是道具生成：产出的是带材质、碰撞体、文字贴图的对象树，持久化要做整棵树的序列化和还原，改动大、收益有限，决定暂不做。室内探针（约 0.1 s，GPU）挪到游戏中执行反而会造成卡顿，也不做。见 docs/design-notes.md。

- **Service Worker + PWA**：预缓存带哈希的静态资源（cache-first），离线可玩，可安装。
- **程序化结果缓存**：约 177 万三角形的网格和 161 张程序化贴图（迁移开始时对旧版场景的统计）现在每次启动都重新生成。把结果按"生成代码版本 + 参数"的哈希存进 **OPFS / IndexedDB**，下次直接读。
- **管线预编译**：`createRenderPipelineAsync` 在启动时并行编译，不在首帧卡顿。
  - 测过，**暂不做**：锁 60 时第一次爆炸新建 8 条管线也不掉帧；不封顶时的尖峰在没有新管线的第二、三次爆炸里一样大，不是编译造成的。见 docs/design-notes.md。
- **按需加载和空闲加载**：首屏只生成玩家附近的区域；其余区域、音色合成（`fx-synth`）、远处 LOD 用 `scheduler.postTask({ priority: 'background' })` / `requestIdleCallback` / `scheduler.yield()` 在空闲时间分片生成，进游戏后继续补。
- 如果阶段 0 证明生成是热点，再把网格和贴图生成搬进 Rust/wasm（SIMD + 线程）或 WGSL compute（见 `tech-selection.md`）。

### 阶段 4：画面上限（与 `aaa-gap-analysis.md` 一致）

雨天表面（湿度、水洼、涟漪、雨遮挡）→ froxel 体积雾 → 接触阴影 → 烘焙探针 GI → SSR → 聚簇光照。每加一项都要在阶段 0 的面板里看得到成本，并保持 120 FPS 预算。

## 原则

- 每个性能改动带前后跑分（同条件、交替、中位数）。
- 不靠降画质换帧率：画质旋钮只由质量档和自动降档控制。
- 先测再改：没有数据证明是热点的东西不优化。
