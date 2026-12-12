<div align="center">

# SFM Mission Studio

**『Secret Flasher Manaka』向け デスクトップ 3D ビジュアルミッションエディタ・安全スクリプトコンパイラ・CLI＆内蔵 MCP サーバー**

[简体中文](README.md) | [English](README.en.md) | **日本語**

</div>

---

SFM Mission Studio は、完全ローカル・オフラインで動作する **Windows x64 デスクトップ向けビジュアルミッション制作ツール**（インストール不要・外部ランタイム不要）です。Unity シーンの 3D 抽出・ウォークスルー座標取得ビューポート、マルチトラックのノードフローエディタ、V1 JSON 双方向エディタ、V2 `.code` 安全コンパイラに加え、ヘッドレス 3D プレビュー出力と**検証済みゲーム仕様ナレッジベース内蔵のオフライン MCP サーバー**を `sfmms` に統合しています。

> **多言語対応について**：
> - **エディタ GUI の 3 言語対応**：デスクトップ GUI は上部ツールバーから **簡体字中国語（简体中文）・English・日本語** を再起動なしで即時切り替えできます（設定は自動保存され、初回起動時はシステム言語を自動判別します）。
> - **ミッション本文の多言語対応**：ミッションのメタデータおよびテキストの多言語制作・出力（`Sc` / `Tc` / `En` / `Ja` / `Ko`）に対応しており、`sfmms project i18n export / apply` による翻訳テーブルの一括書き出し・反映ワークフローを利用できます。
> - **詳細マニュアル**：長文ユーザーマニュアル（`USER_GUIDE_CN.md` / `USER_GUIDE_V2_CN.md`）は現在、簡体字中国語版のみとなっています。

---

## 主な機能

### 1. ローカル 3D マップ探索と直感的な座標取得（ゲーム原資産は再配布しません）
- ローカルのゲームフォルダを指定するだけで、**公式 8 マップすべて**と導入済みの**サードパーティ Mod マップ**（`BepInEx/plugins/**/Maps/*/map.json` + `scene.bundle`、任意の `.bundle` 手動インポートも可）を自動検出・表示します。
- フリーフライト移動、**1.6m 人間目線モード**（カウンターや柱などの遮蔽確認）、**Collider 当たり判定ワイヤーフレーム表示**、ネイティブ POI マーカー、リアルタイムコンパスを搭載しています。
- 床やオブジェクトをクリックするだけで球体（`sphere`）・円柱（`cylinder`）・直方体（`cuboid`）のトリガーゾーンを作成し、3D ギズモで位置・サイズを調整可能。向きも現在の 3D カメラからワンクリック取得でき、手作業の座標メモやクォータニオン計算は不要です。

![V1 モード：3D 座標取得とマルチトラック編成](docs/showcase/01_v1_3d_picking_and_multitrack.png)

### 2. V1 ミッションモード（`CustomMissions`・JSON 双方向編集）
- **マルチトラック並列進行**（メイン進行＋ステルス／トラップ等の並行トラック）と、グローバル共有 `Zone` ライブラリを標準サポート。
- ビジュアル条件ビルダー、191 種の衣装検索＋17 種のプリセット／カスタム**ワンクリック着替え**、エッジ途中へのノード挿入、複数選択ドラッグとグルーピングに対応。
- 既存の単一 V1 JSON や複数ファイル構成のコミュニティパックの双方向インポート・静的チェック・安全な隔離ディレクトリ同期を備えています。

### 3. V2 ミッションモード（`CustomMissions2`・安全な `.code` 自動コンパイル）
- **9 種類のストーリー意図別 V2 ノード**を搭載：ゾーン目標／継続タイマー、**スマホ SMS と複数分岐**、**NPC 生成・誘導・演出**、**F キーインタラクト**、**字幕キューとフェード演出**、絶頂立ち上がりカウント、安全なマップ跨ぎワープ、クイックアクション（コート 5 状態／着替え／玩具／手錠／RP／SE）、さらに上級者向けの**カスタム `.code` 直接記述ノード**。
- NPC・ウェイポイント・インタラクトノードを選択すると、**3D ビューポート上に立ち位置・向き矢印・誘導ルートをリアルタイム表示**します。
- 安全な初期化順序、純粋な Tab インデント、ネストされた null チェック、ループ防止フラグ、マップ移動後のフレーム跨ぎ着地確認、クォータニオン変換を自動生成し、生成コードのリアルタイムプレビューやデバッグログ出力スイッチも備えています。

![V2 モード：ショッピングモール NPC プレビューと分岐フロー](docs/showcase/02_v2_mall_npc_and_branching.png)

![V2 モード：自動生成された安全な .code プレビュー](docs/showcase/03_v2_safe_code_preview.png)

### 4. `V1 → V2` ワンクリック無損失アップグレード＆内蔵サンプル
- 既存の V1 プロジェクトを元ファイルを上書きせずに新しい V2 プロジェクトへアップグレードし、Zone・グループ・カスタム衣装・テキストを引き継いだうえで移行レポートを出力します。
- バニラマップ用の V1 / V2 サンプルプロジェクトを同梱しており、すぐにゲーム内で試遊できます。

![V1 から V2 への無損失アップグレードレポート](docs/showcase/04_v1_to_v2_upgrade_report.png)

### 5. 内蔵オフライン MCP サーバー・検証済みゲーム仕様ナレッジベース・`sfmms` CLI
- **外部依存ゼロの `stdio` MCP サーバー（`sfmms.exe mcp`）**：Node.js や .NET 不要で Claude Desktop・Cherry Studio・Cursor・Cline・LM Studio などの汎用 AI クライアントにそのまま接続でき、シェル実行権限やローカル書込権限を持たないチャットクライアントからも安全にミッション制作を行えます。
  - **12 個の高凝集 MCP ツール**：日英中キーワード対応の仕様検索（`sfm_kb_search` / `sfm_kb_read`）、辞書・スキーマ横断検索（`sfm_dict_query`）、環境診断・マップスキャン（`sfm_doctor` / `sfm_map_query`）、**ネイティブ `image/png` ブロックによる 3D プレビュー画像返却**（`sfm_preview`）、**安全なプロジェクト部分読込と `patch`/`replace` 原子書込**（`sfm_project_read` / `sfm_project_create` / `sfm_project_write`）、静的検証、インライン多言語翻訳反映（`sfm_project_i18n`）、確認付きビルド・隔離同期（`sfm_build_and_sync`）を実装。
  - **10 個の MCP Resources＆4 個の組み込み Prompts**：新規ミッション設計・検証修正・多言語化・V1→V2 移行の定型ワークフローを標準搭載。
- **検証済みゲーム仕様ナレッジベース（全 8 編・153 KB）**：NPC 視界／警戒／騒音上限とゲームオーバー遷移、露出／コート階層／絶頂・排尿、全 10 種の大人のおもちゃ・3 種の手錠と `CanUseHand` 制限一覧、全 8 マップの昼夜 NPC 湧き・試着室／トイレ施錠仕様、スコア／列挙値、V2 実践レシピを網羅。二言語トークン化＋同義語展開＋BM25 ランキングにより Top-1 本文の即時返却と複数セクション一括取得に対応（CLI の `sfmms kb search / read` でも共用）。
- **`sfmms` CLI・ヘッドレス 3D 撮影**：軽量 `sfmms.exe`（`--json` 出力、`sfmms preview` による GPU / SwiftShader 自動切替撮影・GUI 同時起動対応）と AI Agent Skill（[docs/skills/sfmms/SKILL.md](docs/skills/sfmms/SKILL.md)）を同梱。

---

## クイックスタート

### 一般ユーザー・ミッション制作者向け（推奨）
1. **GitHub Releases** から最新の `SFM-Mission-Studio-v*-win-x64.zip` をダウンロードします。
2. 任意のフォルダに展開し、**`SFM Mission Studio.exe`** をダブルクリックして起動します（Node.js や .NET の導入は不要です）。
3. 初回起動後、左サイドバーからローカルのゲームフォルダを指定してスキャンすれば、すぐに 3D 空間で制作を開始できます。
4. **ローカル MCP クライアントへの接続（Claude Desktop / Cherry Studio / Cursor 等）**：展開フォルダで下記コマンドを実行し、出力された `mcpServers` JSON をクライアント設定に貼り付けるだけで接続できます。
   ```powershell
   .\sfmms.exe mcp --print-config
   ```
5. 詳細マニュアル（簡体字中国語）：[USER_GUIDE_CN.md](USER_GUIDE_CN.md)（V1） · [USER_GUIDE_V2_CN.md](USER_GUIDE_V2_CN.md)（V2）

### 開発者向け（ソースからのビルド）

#### 動作環境
- Windows 10 / 11 (x64)
- **Node.js** 20+（`npm` 同梱）
- **.NET 8 SDK**（`tools/extractor` の C# 3D 抽出器ビルド用）
- Windows 標準の `.NET Framework 4.x csc.exe`（軽量 `sfmms.exe` ランチャーのコンパイル用）

#### ビルド・テスト・パッケージング
```powershell
# 1. 依存関係のインストール
npm install

# 2. C# 3D シーン抽出器 Sidecar のビルド
npm run build:extractor

# 3. 型チェックとユニットテストの実行
npm run typecheck
npm test
npm run test:extractor

# 4. ビルドしてデスクトップアプリを起動
npm run dev

# 5. ソースから CLI を実行
npm run -s sfmms -- --help

# 6. Windows x64 ポータブル ZIP を release/ にパッケージング
npm run package
# 自己完結型 sfm-extractor.exe も再ビルドする場合：
# node scripts/package.mjs --rebuild-extractor
```

---

## リポジトリ構成

```text
SFM_MissionStudio/
├── apps/desktop/            # Electron メイン/レンダラ、React/TS UI、Three.js ビューポート、React Flow、V1/V2 コンパイラ、sfmms CLI＆MCP サーバー
├── tools/
│   ├── extractor/           # C# .NET 8 Unity シーン抽出 Sidecar（data.unity3d / scene.bundle -> glTF）
│   └── cli-launcher/        # 軽量・依存ゼロの Windows sfmms.exe ランチャー
├── shared/
│   ├── dictionaries/        # マップ、アクション、条件、191 衣装・プリセット、玩具、V2 ノード辞書
│   ├── samples/             # 内蔵バニラ V1 / V2 サンプルプロジェクト
│   └── schema/              # Core IR (.sfmproj.json)・V2 拡張・Sidecar IPC の JSON Schema
├── tests/fixtures/          # 座標検証用ランドマークおよび匿名化テストフィクスチャ
├── scripts/                 # ビルド・抽出器連携・CLI ランチャー生成・パッケージングスクリプト
├── docs/
│   ├── ARCHITECTURE.md      # 4 層システムアーキテクチャ設計概要
│   ├── showcase/            # 画面プレビュー画像
│   └── skills/sfmms/        # AI Agent 向け CLI Skill と検証済みゲーム仕様・制作ナレッジベース（全 8 編）
├── USER_GUIDE_CN.md         # V1 ユーザーマニュアル（簡体字中国語）
├── USER_GUIDE_V2_CN.md      # V2 ユーザーマニュアル（簡体字中国語）
├── PrisonBreak.md           # AI Coding Agent 向け開発ガイド（有効化する場合は AGENTS.md にリネームしてください）
└── LICENSE                  # MIT ライセンス
```

---

## 免責事項・アセットについて

- 本ツールはコミュニティによる非公式オープンソース制作ツールです。**ゲーム本体の実行ファイル・3D モデル・テクスチャ・音声アセットは一切同梱・再配布しません。** 3D 表示はユーザー自身のローカル環境にあるゲームファイルからオンデマンドで読み取り、`%LOCALAPPDATA%\SFM_MissionStudio\cache\` にキャッシュされます。
- 「ワンクリック同期」を使用する際は、必ず**隔離されたテスト用ゲームフォルダ**を指定し、上書きプレビューを確認したうえで実行してください。

## ライセンス

[MIT License](LICENSE) の下で公開されています。
