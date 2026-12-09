# SFM Mission Studio — AI Agent 开发协作上下文

> **如需生效，请将本文件重命名为 `AGENTS.md`。**  
> **To activate this guide, rename this file to `AGENTS.md`.**  
> **有効化するには、このファイルを `AGENTS.md` にリネームしてください。**
>
> **作用域**：本仓库根目录及其全部子目录。  
> **当前版本**：`v2.2.0`（含 3D 场景提取器 `v0.3.1`、V1 双向 JSON 编辑器、V2 安全 `.code` 编译器、`V1 → V2` 无损升级器、`sfmms` CLI 与无头 3D 预览 `sfmms preview`、脱敏 Agent Skill `docs/skills/sfmms/`）。

## 开发环境与约定

- **运行形态**：Windows x64 桌面端应用（`Electron + Vite + React + TypeScript + Three.js + React Flow + Zustand`）+ `C# .NET 8` 本地场景提取 Sidecar（`tools/extractor`）+ 零依赖 Windows CLI 启动器（`tools/cli-launcher`）。
- **`.NET 8 SDK`**：通过 `scripts/dotnet.mjs`（`npm run build:extractor` / `npm run test:extractor`）调用；若存在本地离线缓存 `.cache/nuget-packages` 与 `.cache/nuget-feed`，脚本会自动优先使用，否则走系统默认 NuGet 源。
- **测试游戏目录**：实机集成测试通过环境变量 `SFM_TEST_GAME_DIR` 指定隔离的测试版游戏目录；**严禁向正式游戏包目录执行写操作**。
- **前端与多语言基线**：界面当前以简体中文为主（任务元数据与文案导出支持 `Sc` / `En` / `Ja` 等多语言，见 `sfmms project i18n`）；依赖由根目录 `npm` workspaces 统一管理。
- **已锁定契约与核心目录（二次开发请保持向后兼容）**：
  - 工程与通信契约：`shared/schema/project.sfmproj.schema.json`、`shared/schema/v2.schema.json`、`shared/schema/sidecar.{health,scan,extract}.schema.json`、`shared/schema/README.md`
  - 游戏常量词典：`shared/dictionaries/{stages,actions,conditions,cosplay,items_and_toys,v2_catalog}.json`
  - 坐标基准与测试夹具：`tests/fixtures/{sample_project.sfmproj.json,sample_v2_project.sfmproj.json,sidecar_health.golden.json,landmark_ground_truth.json}`
  - 内置原版示例工程：`shared/samples/{vanilla_sample.sfmproj.json,vanilla_v2_sample.sfmproj.json}`

## 常用开发命令

- `npm run typecheck`：TypeScript 全量类型检查
- `npm test`：运行桌面端与编译器/CLI 单元测试（Vitest）
- `npm run build`：构建前端、Electron 主进程与 CLI 入口
- `npm run dev`：构建并启动桌面端 GUI
- `npm run build:extractor` / `npm run test:extractor`：构建与测试 C# `.NET 8` 3D 场景提取器
- `npm run build:cli-launcher`：编译 5 KB 零依赖 Windows `sfmms.exe` 启动器
- `npm run sfmms -- <args>`：源码态运行 `sfmms` CLI
- `npm run package`：打包 Windows x64 免安装 ZIP 至 `release/`（可附加 `--rebuild-extractor` 强制重建单文件 `sfm-extractor.exe`）

## 项目核心文档入口

- **系统架构与模块划分**：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **V1 使用手册**：[USER_GUIDE_CN.md](USER_GUIDE_CN.md)
- **V2 使用手册**：[USER_GUIDE_V2_CN.md](USER_GUIDE_V2_CN.md)
- **CLI 与 AI Agent Skill 规范**：[docs/skills/sfmms/SKILL.md](docs/skills/sfmms/SKILL.md) 及同目录 `references/`
- **开源主页说明**：[README.md](README.md) · [README.en.md](README.en.md) · [README.ja.md](README.ja.md)

## 工程约束红线

1. **严禁分发游戏原始资产**：不将任何 `.unity3d`、`.bundle`、提取后的 `.glb` 或游戏本体文件提交到仓库或打入发行包。
2. **严禁硬编码开发者本机路径**：源码、夹具、脚本、Skill 文档与发行包内均不得写入本机绝对路径（如盘符路径或个人用户名目录）。
3. **V2 编译器安全不变量**：生成 `.code` 始终保持纯 Tab 缩进、单行调用、嵌套判空、唯一符号前缀、跨 Stage 跨帧确认落位；修改编译器后必须全量通过 `npm run typecheck` 与 `npm test`。
4. **安全同步隔离边界**：任何向游戏目录同步任务的功能必须限定在专属任务子目录并经过预览确认，绝不触碰其他 Mod、任务或玩家存档。
