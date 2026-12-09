# SFM Mission Studio — 正式技术架构与分阶段开发路线图（v1.0）


---

## 一、已拍板的核心基线

1. **运行形态**：纯 Windows 桌面端软件，不考虑网页版；自带独立提取器可执行文件，玩家端零运行库依赖。
2. **目标游戏与资产事实**：
   - 官方场景位于 `SecretFlasherManaka_Data\data.unity3d`（约 2.4 GB，Unity `2022.3.62f2`，版本基本冻结）；
   - 第三方 Mod 地图遵循 `BepInEx\plugins\**\Maps\<id>\map.json` + `scene.bundle`（Unity `2022.3.62f2c1`），同时支持手动导入任意 `.bundle` 兜底；
   - 工具不自带、不二次分发任何游戏原始美术资产，全部本地按需解析并缓存至 `%LOCALAPPDATA%\SFM_MissionStudio\cache\`。
3. **技术栈选型**：
   - **桌面外壳与前端**：`Electron + Vite + React + TypeScript + Three.js + React Flow + Zustand`
   - **本地资产提取 Sidecar**：`C# .NET 8` 独立命令行进程 `sfm-extractor.exe`（基于 `AssetsTools.NET` / `AssetRipper` 解析核心 + `SharpGLTF`，发布时单文件自包含打包）
4. **核心功能标配**：
   - **3D 视口标配**：自由漫游、`sphere/cylinder` 实时触发体与射线采点、**1.6m 人眼高度模式**（遮挡复核）、**Collider 空气墙线框开关**、节点空间路线预览；
   - **多轨道 V1 工程一等公民**：单工程内支持多条并行轨道（如主线剧情 + 多个伴生隐形陷阱/传送层），共享全局 `Zones` 资产库，导出为多文件 JSON 整合包，支持完整双向导入；
   - **安全导出与同步边界**：支持导出到任意文件夹、打包工坊 ZIP，以及一键同步到游戏 `CustomMissions\<工程专属子目录>\`（严格隔离，绝不修改或删除玩家其他任务与存档）；
   - **面向 V2 解耦**：工程中间模型（Core IR）与导出后端分离，二期平滑接入 `V2CodeBackend` 与 `V1 → V2` 一键升级，不动前端画布与 3D 采点内核。

---

## 二、四层系统架构与目录规划

### 2.1 系统分层

```text
┌──────────────────────────────────────────────────────────────────────┐
│  L1 桌面外壳与工作台（apps/desktop · Electron + React + TS）          │
│  ┌──────────────────────────────┐  ┌──────────────────────────────┐  │
│  │  3D 空间采点视口 (Three.js)  │◄►│  任务逻辑画布 (React Flow)   │  │
│  │  自由漫游 / 1.6m 人眼视角    │  │  多轨道流程 / 条件拼装 / 表单 │  │
│  │  射线采点 / 触发圈 / 碰撞线框│  │  一键换装预设 / 实时体检告警  │  │
│  └──────────────┬───────────────┘  └──────────────┬───────────────┘  │
├─────────────────┼─────────────────────────────────┼──────────────────┤
│  L2 统一中间工程模型（Core IR · project.sfmproj.json）                │
│     • ProjectMeta（模式 v1/v2、版本、名称、导出配置）                 │
│     • WorldRegistry（官方图 + 扫描到的第三方 map.json 引用）          │
│     • SpatialCatalog（全局共享 Zones 池、地标收藏、朝向）             │
│     • FlowGraphs（多轨道 tracks[]：checkpoints / 连线 / 动作 / 条件） │
│     • GameDictionary（shared/dictionaries 外置常量与套装预设 JSON）   │
├─────────────────┴───────────────────┬────────────────────────────────┤
│  L3 可插拔任务后端（IMissionBackend）│  L4 资产提取 Sidecar           │
│  • V1JsonBackend（首期：双向读写）   │  • tools/extractor (C# .NET 8) │
│  • V2CodeBackend（二期：安全编译）   │  • scan / extract / health CLI │
│  • V1ToV2Migrator（二期：工程升级）  │  • 缓存 scene.glb + colliders  │
└─────────────────────────────────────┴────────────────────────────────┘
```

### 2.2 规划仓库目录结构（待 M0 正式开工时初始化）

```text
SFM_MissionStudio/
├── README.md
├── LICENSE
├── docs/
│   ├── ARCHITECTURE.md
│   ├── showcase/
│   └── skills/sfmms/
├── apps\
│   └── desktop\                # Electron + Vite + React + Three.js + React Flow
├── tools\
│   └── extractor\              # C# .NET 8 Sidecar (sfm-extractor.exe)
├── shared\
│   ├── schema\                 # Core IR Schema & Sidecar JSON 通信契约
│   └── dictionaries\           # 游戏常量词典（Stage / Cosplay 套装 / Toy / Action / Condition）
└── tests\
    └── fixtures\               # 坐标校准点集 & 脱敏测试样例
```

### 2.3 Sidecar CLI 通信协议（JSON stdout）

- `sfm-extractor scan --game-dir <path>`：列出全部官方场景 + 递归扫描 `BepInEx\plugins\**\Maps\*\map.json`，返回 `id / displayName / stageType / sourceType / entryPos / thumbnailPath / contentHash`。
- `sfm-extractor extract --game-dir <path> --map <id|bundlePath> --out <cacheDir>`：按需提取单张场景，输出 `scene.glb`（激活链路 + LOD0 + Terrain 网格化 + 主色/主贴图材质）、`colliders.glb`（独立碰撞体层）与 `meta.json`（包围盒、默认入口机位、左右手坐标系与加载器偏移校准信息）。
- `sfm-extractor health`：返回提取器版本、支持的 Unity 版本及环境自检结果。

---

## 三、分阶段实施路线与小任务拆解

> 原则：**高风险技术攻坚前置（M1 先独立攻克资产提取与坐标精度）**，每个大阶段都以可运行、可直观验收的里程碑收口。

### 大阶段 M0 · 环境准备、契约定义与游戏词典校准
- **T0.1 开发环境与仓库初始化**：本机安装 `.NET 8 SDK` 并核验 `dotnet` / `node` / `npm`；初始化上述 monorepo 目录结构与基础构建脚本。
- **T0.2 核心数据结构定稿**：定义 `project.sfmproj.json`（Core IR，含多轨道 `tracks[]`、共享 `SpatialCatalog`、V2 预留扩展槽）以及 Sidecar JSON 通信协议。
- **T0.3 V1 完整 Schema 与常量词典校准**：核对 `SFM_custom_mission.dll` 与现存 324 个 V1 样本，补全并校对 `shared/dictionaries/`（全部 Stage、11+ 动作类型、Condition 语法标签、Cosplay 部件与常用一键套装预设、AdultToy、Area 类型与选择器枚举）。
- **验收标准**：`dotnet build` 与 Electron 空壳 `npm run dev` 均可正常启动；Core IR Schema 与 V1 词典 JSON 定稿。

### 大阶段 M1 · 核心攻坚：Unity 资产提取器（`sfm-extractor.exe`）
- **T1.1 地图自动发现（`scan`）**：实现读取 `data.unity3d` 官方场景目录，以及递归扫描 `BepInEx\plugins\**\Maps\*\map.json` 自动识别第三方 Mod 地图（含 `stageType` 与入口坐标）。
- **T1.2 静态场景提取（`scene.glb`）**：提取激活链路 `Transform`、`MeshFilter`/`MeshRenderer`（`LODGroup` 仅保留 `LOD0`），抓取材质主色 + 主贴图（`_MainTex`/`_BaseMap`）及透明/双面标记，转为标准 glTF PBR 材质。
- **T1.3 地形与碰撞体提取**：支持 Unity `Terrain` 高度图转三角网格（覆盖 Park 等室外图）；将 `BoxCollider`/`MeshCollider` 等碰撞体单独导出为 `colliders.glb`。
- **T1.4 增量缓存与手动 `.bundle` 兜底**：按源文件 Hash/修改时间管理 `%LOCALAPPDATA%\SFM_MissionStudio\cache\`，避免重复解析 2.4 GB 大包；支持传入任意自定义 `.bundle` 路径提取。
- **T1.5 坐标系与加载器偏移红线校准**：验证 Unity（左手系）↔ glTF/Three.js（右手系）坐标与朝向换算，核实 `SfmPoC` / `SFM_StageLoader` 是否存在根偏移；用仓库已实机确认的原生图（至少 1 室内 ShoppingMall + 1 室外含地形 Park）＋ 图书馆（`library`）＋ 居酒屋（`izakaya`）地标坐标叠加验证。
- **验收标准**：命令行独立跑通上述 4 张代表地图提取，输出有效 `scene.glb` + `colliders.glb` + `meta.json`，已知实机地标点落位误差控制在厘米级以内。

### 大阶段 M2 · Electron 桌面外壳与 3D 漫游采点视口
- **T2.1 桌面端框架与 Sidecar 桥接**：搭建 Electron 主/渲染进程架构、三栏可切换布局（分屏 / 全屏 3D / 全屏流程图）、首次引导设置游戏目录与缓存管理、异步调用 `sfm-extractor.exe` 并展示进度条。
- **T2.2 3D 场景渲染与自由漫游**：Three.js 加载 `scene.glb`，配置柔和清晰的全局半球光 + 方向光（避免室内暗区发黑）；实现 WASD + 右键自由飞、滚轮调移速、按 `entryPos` 自动定位入口、一键开关 `colliders.glb` 半透明空气墙线框。
- **T2.3 1.6m 人眼高度模式**：实现一键落地吸附最近可行走地面并锁定相机在地面 `+1.6m` 步行巡视，用于真实复核掩体、柱子、柜台与门框遮挡。
- **T2.4 交互式 3D 采点与空间 Gizmo**：点击地面/物体射线换算为精准游戏 `(x, y, z)` 创建或移动 Zone；实时渲染 `sphere` / `cylinder` 半透明触发体并支持拖拽手柄调半径/高度；显示朝向箭头与前后节点空间连线。
- **验收标准**：打开桌面端指定本地游戏目录 → 自动列出全部官方图与已装 Mod 图 → 点开任意图秒进 3D 视口 → 可流畅自由飞、切 1.6m 人眼高度、开关空气墙线框、点击地板创建并拖拽调整触发圈，读出坐标与游戏一致。

### 大阶段 M3 · 多轨道 V1 任务编排与双视口双向联动
- **T3.1 工程大纲与共享 Zone 资产库**：左侧栏管理多条并行轨道（增删、重命名、显隐）与全局共享 `Zones` 列表（支持单 Zone 内管理多个 `Area`、`outlinehidden` / `compasshidden` 快捷开关）。
- **T3.2 节点流程图画布（React Flow）**：实现 Checkpoint 节点卡片、拖拽连线自动维护 `NextIndex` / `SpecificId` / `RandomId` 跳转关系、基础自动排版与搜索定位。
- **T3.3 右侧属性检视器（Inspector）**：
  - `condition` / `travelcondition` 可视化条件拼装器（基于外置词典下拉勾选，支持 `subconditions` 复用）；
  - `onmetcondition` / `onviolatecondition` / `oncomplete` 动作序列编辑器，内置**一键换装套装预设**；
  - 节点基础字段（文案、失败提示、持续秒数、RP 奖励、隐藏面板/进度条开关）。
- **T3.4 3D 视口 ↔ 流程图实时双向联动**：在流程图选中节点 → 3D 视口平滑飞到对应 Zone 并高亮前后路线；在 3D 视口挪动 Zone 或调半径 → 所有引用该 Zone 的轨道与节点即时同步。
- **验收标准**：全程零手写 JSON，在工具内独立完成一个包含 2 条以上并行轨道、共享 Zone、套装换装与条件分支的工程，并支持保存/重开 `.sfmproj.json` 无损还原。

### 大阶段 M4 · V1 双向导入导出、实时体检与 v1.0 发布闭环
- **T4.1 `V1JsonBackend` 导出与一键同步**：支持导出为标准单/多文件 V1 JSON、打包工坊标准 ZIP，以及**一键同步到游戏 `CustomMissions\<工程专属目录>\`**（带二次确认与严格目录白名单隔离，不触碰其他 Mod 与存档）。
- **T4.2 `V1JsonBackend` 双向导入器**：支持导入单个社区 V1 JSON 或多文件整合文件夹，自动识别合并去重同名 `zones` 并还原为多轨道流程图。
- **T4.3 实时静态体检系统（Validator）**：顶部状态灯 + 底部问题清单（点击直达对应节点/Zone），自动检测死链 ID、无效 Zone 引用、空坐标、非法常量关键字、明显越界/悬空点位、重复 ID 等。
- **T4.4 实机回归与打包发布**：导入 2～3 个社区真实 V1 任务（含多文件整合包）验证回环无损；用工具纯可视化制作 1 个包含原生图与第三方 Mod 地图的 V1 测试任务进游戏实机跑通；配置 Electron + 单文件 `sfm-extractor.exe` 打包发布 **v1.0**。
- **验收标准**：产出玩家解压即用的桌面端 **v1.0**，完整跑通“打开游戏目录 → 3D 采点 → 连线编排 → 体检通过 → 一键同步进游戏可玩”全链路。

### 大阶段 M5 · V2 安全编译模式扩展（v2.0 演进期，M4 稳定后启动）
- **T5.1 扩展 Core IR 的 V2 节点集**：新增手机短信对话与选项分支、NPC 生成与带路（自动欧拉角转 `Quaternion`）、字幕队列演出、持续计时挑战、高潮上升沿监听、自定义 `.code` 逃生舱节点。
- **T5.2 `V2CodeBackend` 安全编译器与体检**：单向生成符合 `V2_CODE_WRITING_STANDARD` 的 `.code` 与 `meta.json`（自动加唯一前缀、安全初始化顺序、嵌套 null 判断、独立武装标签、跨 Stage 跨帧锁位、单行调用与 Tab 缩进），并内嵌等价于 `check_v2_code.py` 的实时静态检查与“调试日志构建开关”。
- **T5.3 `V1 → V2` 一键工程升级器**：将已有 V1 多轨道工程无损升级为 V2 工程骨架，让 V1 创作者零学习成本跨入 V2。
