# SFM Mission Studio — Locked Schemas & Coordinate Contract (v1.0.0)

> **锁定文件**：本目录所有 JSON Schema 为跨端（C# `.NET 8` Sidecar ↔ TypeScript Core/Desktop）唯一权威契约。Codex CLI 严禁擅自修改；如需变更，须由 Antigravity 评审并同步更新两端测试。

## 1. Schema 文件清单

- `project.sfmproj.schema.json`：统一中间工程模型（Core IR），支持多轨道 V1、共享 `SpatialCatalog`、扩展字段无损透传（`extensions`）及 M5 V2 预留扩展槽（`v2` / `v2Extensions`）。
- `v2.schema.json`：M5 V2 工程扩展（`V2ProjectExtensions`）与 9 类 V2 节点配置（`V2NodeConfig`：`objective` / `chat` / `npc` / `interact` / `subtitle` / `orgasmEdge` / `stageWarp` / `actionStep` / `rawCode`）的严格锁定契约；仅在 `meta.mode === "v2"` 时生效，对所有 V1 工程 100% 向后兼容。
- `sidecar.health.schema.json`：`sfm-extractor health` JSON stdout 响应契约。
- `sidecar.scan.schema.json`：`sfm-extractor scan --game-dir <path>` JSON stdout 响应契约。
- `sidecar.extract.schema.json`：`sfm-extractor extract --game-dir <path> --map <id|bundlePath> --out <cacheDir>` JSON stdout 响应及缓存目录内 `meta.json` 契约。

## 2. Unity 左手系 ↔ glTF/Three.js 右手系 换算铁律（`axisConversion = "negateX"`）

C# 提取器写 `.glb` 与 Three.js 前端读写坐标必须严格遵守同一双向映射（单测误差红线 `< 1e-5`）：

- **位置 / 顶点**：
  - `gltf.x = -unity.x`，`gltf.y = unity.y`，`gltf.z = unity.z`
  - 逆变换：`unity.x = -gltf.x`，`unity.y = gltf.y`，`unity.z = gltf.z`
- **法线**：
  - `gltf.nx = -unity.nx`，`gltf.ny = unity.ny`，`gltf.nz = unity.nz`
- **三角形绕序**：
  - 反射矩阵 $S = \operatorname{diag}(-1, 1, 1)$ 行列式为 $-1$，导出网格与碰撞体时必须翻转三角形索引 `(i0, i1, i2) -> (i0, i2, i1)`。
- **四元数（Quaternion）**：
  - $R_{\text{glTF}} = S \cdot R_{\text{Unity}} \cdot S$
  - `gltf = (unity.qx, -unity.qy, -unity.qz, unity.qw)`
  - 逆变换：`unity = (gltf.qx, -gltf.qy, -gltf.qz, gltf.qw)`
- **水平朝向角（Yaw，度）**：
  - Unity 中绕 `+Y` 顺时针为正（面向 `+Z` 时 `yaw = 0`，面向 `+X` 时 `yaw = +90°`）。
  - 在 `negateX` 后的 glTF/Three.js 中，Unity 前向向量 $(\sin\theta, 0, \cos\theta)$ 映射为 $(-\sin\theta, 0, \cos\theta)$，对应 Three.js 绕 `+Y` 逆时针旋转角 `ry_three = -yaw_unity`。
- **元数据与 `bounds`**：
  - `meta.json` 中的 `bounds`、`defaultCamera`、`entryPos` 与 `loaderOffset` **一律使用游戏运行时 Unity 世界坐标**，避免前后端二次猜测是否已翻转。

## 3. 第三方 Mod 地图扫描规则（M1 强制遵循）

- 仅将 `BepInEx\plugins\**\Maps\<folder>\map.json` 视为候选 Mod 地图配置；
- 必须同时满足：JSON 含非空字符串 `id` 与 `stageType`，且同目录存在 `sceneBundle`（默认 `scene.bundle`）指定的文件；
- 忽略非标准辅助文件（例如 `SFM_Library\map.json` 等位于 `Maps\` 外且无 `id`/`sceneBundle` 的内部元数据文件）；
- 若存在重复 `id`，保留有效 `scene.bundle` 路径并写入 `warnings`。
