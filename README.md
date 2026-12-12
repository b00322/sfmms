<div align="center">

# SFM Mission Studio

**面向《Secret Flasher Manaka》的桌面端 3D 可视化任务编辑器、安全脚本编译器、CLI 与内置 MCP Server**

**简体中文** | [English](README.en.md) | [日本語](README.ja.md)

</div>

---

SFM Mission Studio 是一款纯本地运行的 **Windows x64 桌面端可视化任务创作工具**（支持免安装开箱即用、零外部运行库依赖）。它内置 Unity 场景 3D 提取与漫游采点视口、多轨道流程图编排器、V1 JSON 双向编辑器、V2 `.code` 可视化安全编译器，以及面向自动化与 AI 客户端的 `sfmms` 命令行、3D 无头预览与原生离线 **MCP Server（内置深度游戏机制知识库）**。

> **多语言支持**：
> - **编辑器界面三语切换**：桌面端 GUI 原生支持 **简体中文 / English / 日本語** 实时无缝切换（顶部工具栏一键切换并自动持久化保存，首次启动自动匹配系统语言）；
> - **任务内容多语言**：内置支持多语言任务元数据与文案制作（`Sc` 简体中文 / `Tc` 繁体中文 / `En` 英文 / `Ja` 日文 / `Ko` 韩文），并提供 `sfmms project i18n export / apply` 一键导出与回填翻译表工作流；
> - **详细使用手册**：当前长版图文手册（`USER_GUIDE_CN.md` / `USER_GUIDE_V2_CN.md`）为简体中文。

---

## 核心特性

### 1. 本地直读 3D 地图漫游与交互式采点（不分发游戏原资产）
- 指向本地游戏目录即可自动扫描并加载全部 **8 张官方地图** 及已安装的 **第三方 Mod 地图**（`BepInEx/plugins/**/Maps/*/map.json` + `scene.bundle`，亦支持手动导入 `.bundle`）。
- 内置自由飞行、**1.6m 人眼高度模式**（实地验证柜台/柱子/墙体遮挡）、**Collider 空气墙线框**、原生互动点 POI 对齐与顶部实时罗盘。
- 直接点击地面创建球体（`sphere`）/ 圆柱（`cylinder`）/ 长方体（`cuboid`）触发区域，3D 拖拽微调位置与尺寸，支持一键采用当前 3D 镜头朝向，全程零手抄坐标、零手算四元数。

![V1 模式：3D 采点与多轨道编排](docs/showcase/01_v1_3d_picking_and_multitrack.png)

### 2. V1 任务模式（`CustomMissions` · 双向 JSON 编辑）
- 支持**多轨道并行**（主线 + 隐形陷阱/伴生监视轨道）与全局共享 `Zone` 资产库。
- 提供可视化条件拼装器、191 件服装中文检索与内置 17 套 / 自定义**一键换装预设**、连线插入节点、框选编组与拖拽重排。
- 支持双向导入社区已有 V1 单文件 JSON 或多文件整合包，内置静态体检与一键安全隔离同步。

### 3. V2 任务模式（`CustomMissions2` · `.code` 可视化安全编译）
- 内置 **9 类剧情意图节点**：区域目标 / 持续计时、**手机短信与多选项分支**、**NPC 生成 / 带路 / 演出**、**按 F 互动点**、**字幕队列与黑屏转场**、高潮上升沿计次、跨地图安全落位、快捷动作组（外套 5 状态 / 换装 / 玩具 / 手铐 / RP / 音效）与高阶**自定义 `.code` 逃生舱**。
- 选中 NPC / 路点 / 互动节点时，在 **3D 视口实时预览站位、朝向箭头与带路折线**。
- 编译器自动兜底安全初始化顺序、纯 Tab 缩进、嵌套判空、防死循环独立武装标签、跨地图跨帧确认落位与四元数换算，并支持实时预览生成的 `.code` 与“调试日志构建开关”。

![V2 模式：商城 NPC 预览与剧情分支](docs/showcase/02_v2_mall_npc_and_branching.png)

![V2 模式：安全脚本自动编译预览](docs/showcase/03_v2_safe_code_preview.png)

### 4. `V1 → V2` 一键无损升级与开箱示例
- 已有 V1 工程可一键另存升级为 V2 工程（绝不覆盖原文件），完整继承 Zone、编组、自定义套装与文案并生成迁移建议报告。
- 内置纯原版地图的 V1 / V2 官方示例工程，打开即可同步进测试游戏体验。

![V1 一键无损升级 V2 报告](docs/showcase/04_v1_to_v2_upgrade_report.png)

### 5. 内置离线 MCP Server、深度游戏机制知识库与 `sfmms` CLI
- **原生零依赖 `stdio` MCP Server（`sfmms.exe mcp`）**：无需安装 Node.js 或 .NET，直接适配 Claude Desktop、Cherry Studio、Cursor、Cline、LM Studio 等通用 AI 客户端（即便客户端没有本地终端或硬盘写权限也能独立完成任务创作）。
  - **12 个高内聚 MCP Tools**：涵盖双语知识库检索引擎（`sfm_kb_search` / `sfm_kb_read`）、跨词典/Schema 联查（`sfm_dict_query`）、环境与地图扫描（`sfm_doctor` / `sfm_map_query`）、**3D 预览原生回传 `image/png` 内容块**（`sfm_preview`）、**受控工程分片读取与 `patch`/`replace` 原子写入**（`sfm_project_read` / `sfm_project_create` / `sfm_project_write`）、静态体检、内联多语言翻译表（`sfm_project_i18n`）及两步确认编译同步（`sfm_build_and_sync`）。
  - **10 个 MCP Resources & 4 个预设 Prompts**：内置开箱即用的任务策划、体检排错、多语言本地化与 V1 升级引导模板。
- **内置 153 KB 深度核验游戏机制知识库（8 篇专题）**：涵盖 NPC 感知/视线/噪音封顶与失败链路、玩家暴露/外套层级/高潮与排尿、10 件成人玩具/3 种手铐与 `CanUseHand` 手部阻断清单、8 张关卡昼夜 NPC 刷新与更衣室/厕所上锁规则、评分/外围系统/实用枚举及 V2 编排手册。内置双语分词 + 跨语种领域同义词 + BM25 加权索引，默认内联返回 Top-1 正文并支持批量读取多个小节（CLI 亦共用 `sfmms kb search / read`）。
- **`sfmms` 命令行与 3D 无头预览**：发行包自带轻量级 `sfmms.exe`，支持 `--json` 结构化输出、`sfmms preview` 无头 3D 截图（GPU 与 SwiftShader 自动回退、可与 GUI 并发运行），以及独立 Agent Skill [docs/skills/sfmms/SKILL.md](docs/skills/sfmms/SKILL.md)。

---

## 快速开始

### 普通用户 / 任务创作者（推荐）
1. 前往本仓库 **Releases** 页面下载最新的 `SFM-Mission-Studio-v*-win-x64.zip`。
2. 完整解压到任意目录，双击 **`SFM Mission Studio.exe`** 即可启动（免安装、无需额外配置 Node.js 或 .NET）。
3. 首次启动后，在左侧栏指定本地游戏目录并点击扫描，即可进入 3D 场景采点与编排任务。
4. **一键接入本地 MCP 客户端（Claude Desktop / Cherry Studio / Cursor 等）**：在解压目录终端运行以下命令，直接复制生成的 `mcpServers` JSON 粘贴到客户端 MCP 配置即可（自动填好当前目录路径与转义）：
   ```powershell
   .\sfmms.exe mcp --print-config
   ```
5. 详细操作请参阅：
   - V1 完整中文手册：[USER_GUIDE_CN.md](USER_GUIDE_CN.md)
   - V2 完整中文手册：[USER_GUIDE_V2_CN.md](USER_GUIDE_V2_CN.md)

### 开发者（从源码构建）

#### 环境要求
- Windows 10 / 11 (x64)
- **Node.js** 20+（含 `npm`）
- **.NET 8 SDK**（用于编译 C# 3D 场景提取器 `tools/extractor`）
- Windows 自带 `.NET Framework 4.x csc.exe`（用于编译轻量级 `sfmms.exe` 启动器）

#### 安装与运行
```powershell
# 1. 安装前端与 Electron 依赖
npm install

# 2. 编译 C# 3D 场景提取器 Sidecar
npm run build:extractor

# 3. 类型检查与单元测试
npm run typecheck
npm test
npm run test:extractor

# 4. 构建并启动桌面端 GUI
npm run dev

# 5. 运行本地 CLI（开发态）
npm run -s sfmms -- --help

# 6. 打包 Windows x64 免安装发行包至 release/
npm run package
# 若需同步重新编译单文件自包含提取器，可附加 --rebuild-extractor：
# node scripts/package.mjs --rebuild-extractor
```

---

## 仓库目录结构

```text
SFM_MissionStudio/
├── apps/desktop/            # Electron 主进程、React/TS 工作台、Three.js 3D 视口、React Flow 画布、V1/V2 编译器、sfmms CLI 与 MCP Server
├── tools/
│   ├── extractor/           # C# .NET 8 场景提取器 Sidecar（解析 data.unity3d / scene.bundle 输出 glTF）
│   └── cli-launcher/        # 零依赖轻量级 Windows sfmms.exe 启动器源码
├── shared/
│   ├── dictionaries/        # 游戏地图、动作、条件、191 件服装/预设、道具与 V2 节点词典
│   ├── samples/             # 内置纯原版 V1 / V2 示例工程
│   └── schema/              # Core IR (.sfmproj.json)、V2 扩展与 Sidecar JSON Schema
├── tests/fixtures/          # 坐标校准地标与脱敏单元测试夹具
├── scripts/                 # 统一构建、提取器桥接、CLI 启动器编译与打包脚本
├── docs/
│   ├── ARCHITECTURE.md      # 四层系统架构与模块设计说明
│   ├── showcase/            # 界面预览截图
│   └── skills/sfmms/        # 面向 AI Agent 的 CLI Skill 与 8 篇内置深度游戏机制/创作知识库
├── USER_GUIDE_CN.md         # V1 完整中文使用手册
├── USER_GUIDE_V2_CN.md      # V2 完整中文使用手册
├── PrisonBreak.md           # AI Coding Agent 开发协作说明（如需生效，请重命名为 AGENTS.md）
└── LICENSE                  # MIT 开源协议
```

---

## 免责与资源声明

- 本工具为社区第三方开源制作工具，**不包含也不二次分发任何游戏原始程序、模型、贴图或音频资产**；所有 3D 场景均在用户本地按需读取自有游戏文件并缓存于 `%LOCALAPPDATA%\SFM_MissionStudio\cache\`。
- 使用“一键同步”功能时，强烈建议先配置**隔离的测试版游戏目录**，并核对覆盖预览清单后再确认写入。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
