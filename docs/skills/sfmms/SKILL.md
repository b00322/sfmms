---
name: sfmms
description: 使用 SFM Mission Studio 的本地 CLI 与 MCP 查询知识库、词典与地图、创作和检查 V1/V2 工程、迁移和翻译文案、编译预览及同步到隔离测试包。
---

# SFM Mission Studio 命令行

在 Windows 发行包目录运行 `.\sfmms.exe`。源码仓完成 `npm run build` 后，可用 `npm run -s sfmms --` 或 `node apps/desktop/dist-cli/sfmms.cjs`。含空格的路径请加引号。不带 `-s` 的 npm 命令会输出 npm 横幅，不能直接对整段 stdout 执行 `JSON.parse`。

全局选项为 `--json`、`--game-dir <目录>`（覆盖本次调用的游戏目录）、`--help` / `-h`、`--version` / `-v`。工具在本地离线运行。

使用 `--json` 时，stdout 是一行 UTF-8 JSON。成功信封为 `{ok:true,command,message,data}`，失败信封为 `{ok:false,command,code,error,data?}`。同时读取退出码。

| 退出码 | 含义 |
| --- | --- |
| 0 | 成功 |
| 1 | 参数、文件、IO 或提取器错误 |
| 2 | 需要确认，`code=CONFIRM_REQUIRED`，`data` 包含预览或变更摘要 |
| 3 | Schema 或静态体检未通过，`--strict` 下警告也会拦截 |

## 命令和参数

表内省略调用前缀及全局选项。尖括号为必填值，方括号为可选项。

| 能力域 | 命令 | 参数 |
| --- | --- | --- |
| 自检 | `doctor` | 无。检查版本、设置、目录、Sidecar 和词典统计 |
| 词典与契约 | `dict` | `<list\|主题> [--search <关键词>] [--limit <非负整数>]` |
| 词典与契约 | `schema` | `<project\|v2>` |
| 知识库 | `kb list` | 列出 8 篇文档 |
| 知识库 | `kb search` | `<查询> [--doc <文档 ID>] [--limit <数量>] [--top <正文数>]`。默认内联第 1 条正文，正文预算 3500 字符 |
| 知识库 | `kb read` | `<文档 ID 或一个以上小节 ID> [--outline]`。小节 ID 形如 `npc-perception#s10` |
| MCP | `mcp` | `[--print-config]`。默认启动 stdio 服务 |
| 工程 | `project new` | `--mode <v1\|v2> --name <名称> --out <工程> [--template <blank\|vanilla>] [--subdir <任务子目录>] [--overwrite --yes]`。默认模板为 blank |
| 工程 | `project inspect` | `<工程> [--zones] [--tracks]` |
| 工程 | `project validate` | `<工程> [--strict]` |
| 工程 | `project format` | `<工程> [--yes]`。有格式差异时预览返回 2，确认后原子写回 |
| 工程 | `project migrate` | `<V1 工程> --out <新 V2 工程>`。保留原文件并返回迁移报告 |
| 工程 | `project i18n export` | `<工程> --out <文本表.json> [--locales Sc,En,Ja]` |
| 工程 | `project i18n apply` | `<工程> --in <文本表.json> [--out <新工程>] [--yes]`。省略输出路径时确认后写回源工程 |
| V1 导入 | `import v1` | `<一个任务目录或一个以上 JSON 文件> --out <新工程> [--name <名称>]` |
| 编译 | `build` | `<工程>` 加三选一 `--out <目录>`、`--zip <文件.zip>`、`--preview`，另可加 `--debug-log`、`--single-file`、`--include-disabled` |
| 同步 | `sync` | `<工程> [--debug-log] [--yes]`。省略 `--yes` 时仅预览 |
| 地图 | `map scan` | 无。返回原版和 Mod 地图扫描数据 |
| 地图 | `map extract` | `--map <地图 ID 或 bundle 路径> [--out <缓存目录>]` |
| 地图 | `map landmarks` | `[--map <地图 ID>]` |
| 3D 预览 | `preview` | `<工程> (--zone <id[,id2...]> \| --all-zones)` 或 `--map <ID 或 bundle> (--pos <x,y,z> \| --shots <JSON>)`，均需 `--out <目录>` |

工程路径以 `.sfmproj.json` 结尾。词典主题包括 `stages`、`actions`、`v1-scripts`、`conditions`、`cosplay`、`presets`、`items`、`v2-nodes`、`v2-npcs`、`v2-sfx`。回填文本表时保留稳定 `key` 与只读 `context`，编辑 `value`。

- `build --out/--zip --json` 的 `data.files` 是 `string[]`。`build --preview --json` 的 `data.files` 是 `{fileName, content, bytes}[]`，包含生成源码。
- `sync --json` 预览返回 `data.preview`，其中 `files` 是 `{fileName, willOverwrite, bytes}[]`，同级包含 `targetDir`、`untouchedSiblings` 和 `validationSummary`。确认成功后这些字段直接位于 `data`。
- `--debug-log` 临时开启 V2 调试日志。`--single-file` 在 V2 禁用拆分，V1 则要求恰好一条启用轨道。`--include-disabled` 仅在本次编译包含禁用轨道。这些选项均保留源工程。

## 六步创作流程

1. 运行 `doctor --json`，确认版本、配置、提取器和有效游戏路径。
2. 使用 `dict`、`schema`、`map scan`、`map landmarks` 与 `project inspect --zones --tracks` 核对枚举、结构和坐标。
3. 新建任务确定方向后，先给创作者一份精简的逐幕玩法与选点确认单。每幕对齐选点方式、`stageWarp` 或徒步进场、核心暴露与姿态规则及道具控制权、路线中继与节奏、角色人设与文案尺度。获得确认后创建工程。已有工程按要求编辑，或通过 `project i18n export/apply` 修改文案。旧任务可先导入 V1，再迁移到新 V2 文件。
4. 反复执行 `project validate --strict --json`，修复报告中的错误与警告。
5. 执行 `build --preview --json`，审阅目标子目录、文件和生成内容。需要外部交付时可导出目录或 ZIP。
6. 用 `sync --json` 预览并向用户展示目标、覆盖清单和保留的兄弟目录。获得明确同意后，加 `--yes` 同步至隔离测试包，再到游戏内验证。

`map landmarks` 仅提供通用参考点。实际路线可按以下三种方式确定。

1. 创作者在 Studio GUI 的 3D 视口用 1.6 米人眼视角和空气墙线框走查，建立 Zone 骨架后交给 CLI 编排。
2. 先用参考地标搭可玩原型，创作者在 Studio 3D 拖动精调点位，再由 CLI 校验并预览同步。
3. 创作者直接提供地图 ID、楼层、Unity 坐标、朝向及通行约束，CLI 按给定点位编排。

## 3D 预览出图

GUI 采点后，用工程模式批量查看 Zone 周边、掩体和路线。Agent 自选点前，用地图模式从不同方向检查通行空间、楼层与遮挡。

```powershell
.\sfmms.exe preview mission.sfmproj.json --all-zones --views both --colliders --out previews --json
.\sfmms.exe preview --map Park --pos 68.07,50.05,37.49 --eye-height --yaw 0 --pitch=-6 --out previews --json
.\sfmms.exe preview --map Park --shots shots.json --backend swiftshader --out previews --json
```

工程模式可用 `--zone id1,id2` 选取区域，`--views` 支持 `eye4`、`overview` 和默认的 `both`。地图模式支持 Unity 坐标及罗盘朝向，或用 `--look-at x,y,z` 指定观察目标。每个批量文件对应一张地图，接受机位数组或 `{"shots":[...]}`。机位包含 `pos`（含 `x`、`y`、`z`），可填写 `name`、`yaw`、`pitch` 或 `lookAt`，以及 `eyeHeight`、`fov` 和叠加层覆盖项。

`--backend auto|gpu|swiftshader` 默认 `auto`，先尝试硬件 GPU，再按需回退到软件 WebGL。通过 `data.shots` 获取 PNG 路径、Unity 机位与贴地结果。可用 `--size 1280x720`、`--fov 66` 调整画面，或加 `--colliders`、`--boundaries`、`--pois`、`--landmarks`、`--no-hud` 控制叠加层。

## 六条红线

1. Agent 每次调用必带 `--json`，按结构化数据和退出码决策。
2. 严禁手改导出的 V2 `.code`。在工程里改节点或 `rawCode`，再重新编译。
3. 严禁在展示 `sync` 预览清单并获得明确同意前加 `--yes`。
4. 同步时使用隔离测试包，严禁修改正式游戏包。
5. 新建任务必须在写入 `.sfmproj.json` 前获得逐幕玩法与选点确认。仅当创作者明确要求跳过细节确认并先出原型时，可直接创建。
6. 严格区分“静态体检通过”与“游戏实机验证通过”。后者必须有实际运行结果。

## V2 编译与实机

- 非原版或 Mod 地图使用 `npc.spawn` 会产生非阻塞警告。依场景实际 NPC 支持情况在测试包验证，`--strict` 会按警告拦截。
- 可视化节点的 `cylinder` / `cuboid` 检测底面自动向下补偿 0.5 米，可见轮廓仍用原始高度。`rawCode` 手写区域没有自动补偿，须结合脚底和碰撞面高度验证。
- `rawCode` 禁止用 `_result = Create*` 返回游戏对象。函数返回时对象可能被清理，应在调用方作用域直接构造并使用。
- V1→V2 自动映射六项外套条件：`Naked → CoatDropped`、`FrontClosed → CoatFrontClosed`、`FrontOpen1 → CoatFrontOpen1`、`FrontOpen2 → CoatFrontOpen2`、`BackClosed → CoatBackClosed`、`BackOpen → CoatBackOpen`。
- 顺序节点的 `nextCheckpoint` 缺省或为 `null` 时按轨道顺序前进。实机检查分支、区域触发与完成路径时，可用 `--debug-log` 帮助定位。

## 按需查阅游戏与创作参考（`references/`）

| 当前需求 | 阅读 |
| --- | --- |
| 熟悉游戏玩法、外套、姿态、NPC 警戒、手部限制或玩具机制 | [游戏机制](references/game-mechanics.md) |
| 策划选题、选择地图、安排节奏或打磨沉浸文案 | [地图与任务设计](references/stages-and-design.md) |
| 编排 V2 节点组合、多分支剧情或组织工程字段 | [V2 编排手册](references/v2-cookbook.md) |

## MCP 与深度知识库

运行 `sfmms mcp --print-config` 生成客户端的 `mcpServers` 配置。客户端直接启动 `sfmms mcp` 并通过 stdio 通信。可选 `--game-dir <目录>`，也可在支持的工具调用中提供 `gameDir`。用 `sfm_kb_search` 找小节，用 `sfm_kb_read` 的 `sectionIds` 一次读取多个小节。用 `sfm_project_write` 的 `dryRun` 检查工程差异和体检结果。使用 `sfm_build_and_sync` 时先请求 `sync_preview`，确认清单后再传 `sync_apply` 和 `confirm: true`。视觉客户端可以直接读取 `sfm_preview` 返回的 PNG 图像块。

- [NPC 感知与警戒](references/npc-perception.md)
- [玩家状态与服装暴露](references/player-exposure.md)
- [动作、道具与手部限制](references/actions-toys.md)
- [地图、巡逻与世界设施](references/world-patrol.md)
- [任务、评分与外围系统](references/missions-systems.md)
- [游戏机制入门](references/game-mechanics.md)
- [地图与任务设计](references/stages-and-design.md)
- [V2 工程与编排](references/v2-cookbook.md)
