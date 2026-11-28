# 架构（当前）

目标：维护清晰、方便 agent 接手。路径相对 `src/engine/`。

## 模块与依赖方向

| 目录                                                 | 职责                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| `gpu/`                                               | WebGPU 渲染器、WGSL、烘焙、后处理。只读 `RenderList`，不导入游戏代码            |
| `math/` + `three/`                                   | three r180 语义的场景与数学 shim；`three` 别名指向它（对拍测用 `three-oracle`） |
| `core/`                                              | 事件、RNG、质量档、`run-variations` 等跨层数据                                  |
| `render/`                                            | `createRender`：场景图 → `RenderList` → gpu；资源 id 与打包                     |
| `materials/` `physics/` `props/` `world/` `systems/` | 材质、物理、道具、关卡、玩法                                                    |

硬规则（见 `AGENTS.md`）：

- `gpu/` 不读场景对象，不导入 `world` / `props` / `systems`（守卫测试锁定）
- 自定义材质用 `material.userData.gpuSpec`，由 `render/extract.ts` 读取
- `world/`、`props/` 不导入 `systems/`（守卫测试锁定）
- 无 WebGL 回退；运行时不依赖 three

## 已收敛的结构债

- 材质选择靠名字 / uniform 嗅探 → `gpuSpec` 标记
- 后处理双轨 GLSL + WGSL → 只留 WGSL
- 无用 WebGL 桩（`WebGLRenderer` / `PMREMGenerator` / `ShaderChunk`）已删；`WebGLRenderTarget` 仍作反射贴图句柄
- `GameContext.renderer` 为结构类型 `CanvasRenderer`；`readDefined` 在 `core/prelude`
- `materials/` 2D 工具在 `materials/stencil.ts`，不依赖 `render/showcase`
- world ↔ systems 环依赖已断（`run-variations` 在 `core/`）
- `gpu/ → world/` 与 `props/ → systems/` 反向依赖已断（`seabird-spec`、`geometry-merge` 下沉到 `core/`），`systems/input` 与 `systems/audio` 解耦

## 仍值得拆的大文件

| 区域                                  | 方向                                         |
| ------------------------------------- | -------------------------------------------- |
| `props/` / `level-kit`                | 按物体 / 区域拆，名字对准物体而不是材质      |
| `systems/game.ts`、`hud/`、`audio.ts` | 按领域切薄                                   |
| `GameContext` 全可选服务定位器        | 分成必需服务与后绑定模块，减少 `readDefined` |
| 调试 `window.__*`                     | 收到 `debug.ts`，仅 DEV 挂载                 |

## 测试

- 强：shim 对拍；玩法意图 / 手感 / 关卡 / 按键；层级守卫；部分 e2e（含 `?shadercheck=1`）
- 弱：巨型 builder 的确定性快照、截图金样、AI 回归仍靠评测台脚本

顺序：先加安全网（测试 / 截图），再动结构拆分。细节见 `performance-roadmap.md`、`design-notes.md`。
