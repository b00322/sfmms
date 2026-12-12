<div align="center">

# SFM Mission Studio

**A Desktop 3D Visual Mission Editor, Safe Script Compiler, CLI & Built-in MCP Server for *Secret Flasher Manaka***

[简体中文](README.md) | **English** | [日本語](README.ja.md)

</div>

---

SFM Mission Studio is a local, offline **Windows x64 desktop visual mission authoring tool** (portable, zero external runtime dependencies). It combines a Unity 3D scene extractor and interactive 3D viewport, a multi-track node-graph editor, a bidirectional V1 JSON editor, a safe V2 `.code` compiler, and the `sfmms` CLI with headless 3D snapshot rendering and a built-in offline **MCP Server with a deep verified game mechanics knowledge base**.

> **Multilingual Support**:
> - **Multilingual Desktop GUI**: Native live UI switching across **Simplified Chinese (`简体中文`), English, and Japanese (`日本語`)** directly from the top toolbar (persisted across restarts and auto-detected on first launch).
> - **Multilingual Mission Content**: Supports authoring and exporting localized mission metadata & dialogue (`Sc` / `Tc` / `En` / `Ja` / `Ko`), including `sfmms project i18n export / apply` for structured translation workflows.
> - **Extended Manuals**: The long-form manuals (`USER_GUIDE_CN.md` / `USER_GUIDE_V2_CN.md`) are currently written in Simplified Chinese.

---

## Key Features

### 1. Local 3D Map Walkthrough & Interactive Picking (No Game Assets Redistributed)
- Point the studio to your local game folder to automatically discover all **8 official maps** plus installed **third-party mod maps** (`BepInEx/plugins/**/Maps/*/map.json` + `scene.bundle`, or manually import any `.bundle`).
- Features free-fly navigation, **1.6m human eye-level mode** (for real line-of-sight and cover verification), **collider wireframe overlay**, native POI markers, and a live compass HUD.
- Click directly on floors/geometry to place `sphere`, `cylinder`, or `cuboid` trigger zones, adjust position/size via 3D gizmos, and capture facing angles from the camera—no manual coordinate copying or quaternion math.

![V1 Mode: 3D Picking and Multi-Track Orchestration](docs/showcase/01_v1_3d_picking_and_multitrack.png)

### 2. V1 Mission Mode (`CustomMissions` · Bidirectional JSON)
- First-class **multi-track parallelism** (main progression + parallel stealth/trap tracks) sharing a global `Zone` catalog.
- Visual condition builder, searchable 191-item outfit picker with 17 built-in / custom **one-click outfit presets**, inline edge insertion, multi-select dragging, and node grouping.
- Bidirectional import/export for single-file V1 JSONs and multi-file community packs, real-time static validation, and isolated safe directory sync.

### 3. V2 Mission Mode (`CustomMissions2` · Safe `.code` Compiler)
- **9 intent-driven V2 node types**: zone objectives & timed challenges, **phone SMS chat & multi-choice branches**, **NPC spawning / guiding / actions**, **F-key interactables**, **subtitle queues & fade transitions**, climax edge counters, safe cross-stage warps, quick action cards (5 coat states / cosplay / toys / handcuffs / RP / SFX), and a **raw `.code` escape hatch**.
- Selecting NPC, waypoint, or interactable nodes previews **standing positions, facing arrows, and patrol/guide polylines live in 3D**.
- Automatically compiles safe `meta.json` + `.code` (safe initialization order, pure Tab indentation, nested null checks, isolated armed flags, cross-frame warp settling, quaternion conversion) with live preview and an optional debug-log build flag.

![V2 Mode: Mall NPC Preview and Branching Flow](docs/showcase/02_v2_mall_npc_and_branching.png)

![V2 Mode: Auto-Compiled Safe .code Preview](docs/showcase/03_v2_safe_code_preview.png)

### 4. One-Click Lossless `V1 → V2` Upgrade & Built-in Samples
- Upgrade existing V1 projects into new V2 projects without modifying the original file, preserving zones, groups, custom outfit presets, and texts with a migration report.
- Ships with vanilla-map V1 and V2 starter projects ready to inspect and test in-game.

![V1 to V2 Migration Report](docs/showcase/04_v1_to_v2_upgrade_report.png)

### 5. Built-in Offline MCP Server, Deep Mechanics Knowledge Base & `sfmms` CLI
- **Zero-Dependency `stdio` MCP Server (`sfmms.exe mcp`)**: Works out of the box with Claude Desktop, Cherry Studio, Cursor, Cline, LM Studio, and other MCP clients—even clients without shell access or local filesystem write permissions.
  - **12 High-Cohesion MCP Tools**: Bilingual mechanics search (`sfm_kb_search` / `sfm_kb_read`), cross-dictionary & schema lookup (`sfm_dict_query`), diagnostics & map scanning (`sfm_doctor` / `sfm_map_query`), **native `image/png` 3D viewport snapshots** (`sfm_preview`), **controlled scoped project reads and atomic `patch`/`replace` writes** (`sfm_project_read` / `sfm_project_create` / `sfm_project_write`), validation, inline localization (`sfm_project_i18n`), and two-step confirmed build/sync (`sfm_build_and_sync`).
  - **10 MCP Resources & 4 Built-in Prompts**: Ready-to-use workflows for mission design, debugging/review, localization, and V1-to-V2 upgrades.
- **Built-in 153 KB Verified Game Mechanics Knowledge Base (8 Guides)**: Covers NPC sightlines/alertness/noise caps & GameOver chain, player exposure/coat layers/climax & urination, all 10 adult toys / 3 handcuff variants & `CanUseHand` restrictions, all 8 official stages / day-night spawning & changing-room/toilet lock rules, scoring/enums, and the V2 cookbook. Powered by bilingual tokenization + cross-lingual domain synonyms + BM25 ranking with top-1 inline content and batch section reads (also exposed via `sfmms kb search / read`).
- **`sfmms` CLI & Headless 3D Snapshots**: Portable `sfmms.exe` with `--json` output, `sfmms preview` headless 3D rendering (automatic GPU / SwiftShader fallback, GUI-concurrent), and a self-contained Agent skill at [docs/skills/sfmms/SKILL.md](docs/skills/sfmms/SKILL.md).

---

## Quick Start

### For Mission Creators (Recommended)
1. Download the latest `SFM-Mission-Studio-v*-win-x64.zip` from **GitHub Releases**.
2. Extract the archive and double-click **`SFM Mission Studio.exe`** (no Node.js or .NET installation required).
3. Select your local game directory in the left sidebar and scan maps to start building in 3D.
4. **Connect to any local MCP client (Claude Desktop, Cherry Studio, Cursor, etc.)**: Run the command below in your extracted release folder and paste the generated `mcpServers` JSON directly into your client config:
   ```powershell
   .\sfmms.exe mcp --print-config
   ```
5. Full manuals (Simplified Chinese): [USER_GUIDE_CN.md](USER_GUIDE_CN.md) (V1) · [USER_GUIDE_V2_CN.md](USER_GUIDE_V2_CN.md) (V2).

### For Developers (Build from Source)

#### Prerequisites
- Windows 10 / 11 (x64)
- **Node.js** 20+ (with `npm`)
- **.NET 8 SDK** (for building the C# 3D scene extractor under `tools/extractor`)
- Built-in Windows `.NET Framework 4.x csc.exe` (for compiling the tiny `sfmms.exe` launcher)

#### Build, Test & Package
```powershell
# 1. Install dependencies
npm install

# 2. Build the C# 3D scene extractor sidecar
npm run build:extractor

# 3. Typecheck and run tests
npm run typecheck
npm test
npm run test:extractor

# 4. Build and launch the desktop app
npm run dev

# 5. Run the CLI from source
npm run -s sfmms -- --help

# 6. Package a self-contained Windows x64 portable ZIP into release/
npm run package
# Pass --rebuild-extractor to also publish a fresh self-contained sfm-extractor.exe:
# node scripts/package.mjs --rebuild-extractor
```

---

## Repository Layout

```text
SFM_MissionStudio/
├── apps/desktop/            # Electron main/renderer, React/TS UI, Three.js viewport, React Flow canvas, V1/V2 compilers, sfmms CLI & MCP server
├── tools/
│   ├── extractor/           # C# .NET 8 Unity scene extractor sidecar (data.unity3d / scene.bundle -> glTF)
│   └── cli-launcher/        # Lightweight zero-dependency Windows sfmms.exe launcher
├── shared/
│   ├── dictionaries/        # Game stages, actions, conditions, 191 cosplay items/presets, toys & V2 catalog
│   ├── samples/             # Built-in vanilla V1 & V2 sample projects
│   └── schema/              # JSON Schemas for Core IR (.sfmproj.json), V2 extensions & sidecar IPC
├── tests/fixtures/          # Landmark ground-truth coordinates & sanitized test fixtures
├── scripts/                 # Build, extractor bridge, CLI launcher & release packaging scripts
├── docs/
│   ├── ARCHITECTURE.md      # 4-layer architecture overview
│   ├── showcase/            # UI showcase screenshots
│   └── skills/sfmms/        # AI Agent CLI skill & 8 verified game mechanics / authoring knowledge guides
├── USER_GUIDE_CN.md         # V1 user manual (Simplified Chinese)
├── USER_GUIDE_V2_CN.md      # V2 user manual (Simplified Chinese)
├── PrisonBreak.md           # AI Coding Agent workspace guide (rename to AGENTS.md to activate)
└── LICENSE                  # MIT License
```

---

## Disclaimer & Assets Notice

- This is an unofficial community authoring tool. **No copyrighted game executables, models, textures, or audio assets are included or redistributed.** All 3D views are extracted locally on demand from the user's own game installation and cached under `%LOCALAPPDATA%\SFM_MissionStudio\cache\`.
- When using one-click sync, always point to an **isolated test copy** of your game and review the overwrite preview before confirming.

## License

Licensed under the [MIT License](LICENSE).
