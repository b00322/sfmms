import type { UiLocale } from '../../shared/desktop-api';
import type { ValidationIssue } from '../../shared/mission-validator';

type Message = readonly [source: string, en: string, ja: string];

const messages: readonly Message[] = [
  ["没有启用的轨道，请在大纲中添加或启用一条轨道。","Add or enable a track in the outline.","アウトラインでトラックを追加するか有効にしてください。"],
  ["Zone ID「{0}」重复，请使用唯一 ID。","Zone ID “{0}” is duplicated. Use a unique ID.","ゾーン ID「{0}」が重複しています。一意の ID を指定してください。"],
  ["Zone 没有 Area，请添加至少一个区域。","This zone needs at least one area.","ゾーンにエリアを 1 つ以上追加してください。"],
  ["地图「空」无效，请从地图词典选择。", "Select a map from the dictionary.", "マップ辞書からマップを選択してください。"],
  ["地图「{0}」无效，请从地图词典选择。","Map “{0}” is invalid. Select a map from the dictionary.","マップ「{0}」は無効です。マップ辞書から選択してください。"],
  ["请使用有限坐标和正尺寸，长方体两端点须分开。","Use finite coordinates and positive dimensions. Cuboid endpoints must be distinct.","有限の座標と正の寸法を指定してください。直方体の両端点は異なる位置にしてください。"],
  ["坐标超出地图安全范围，请在 3D 视口核对越界或悬空点位。","Coordinates fall outside the safe map bounds. Check for out-of-bounds or floating points in the 3D viewport.","座標がマップの安全範囲外です。範囲外や空中の地点を 3D ビューで確認してください。"],
  ["轨道文件名重复（忽略大小写），请使用唯一文件名。","Track filenames must be unique regardless of letter case.","トラックのファイル名が重複しています。大文字と小文字を区別せず一意になる名前を指定してください。"],
  ["子条件「{0}」未定义，请在本轨道定义或替换引用。","Subcondition “{0}” is undefined. Define it on this track or replace the reference.","サブ条件「{0}」が未定義です。このトラックで定義するか、参照を変更してください。"],
  ["子条件 ID 为空，请填写本轨道已定义的子条件 ID。","Enter a subcondition ID defined on this track.","このトラックで定義されたサブ条件 ID を入力してください。"],
  ["词典未识别「{0}」，请检查拼写或在游戏中验证扩展条件。","The dictionary does not recognize “{0}”. Check the spelling or verify the extended condition in game.","辞書に「{0}」がありません。綴りを確認するか、拡張条件をゲーム内で確認してください。"],
  ["跳转目标为空或已不存在，请重新选择本轨道中的节点 ID。","The jump target is missing or no longer exists. Select a node ID on this track.","移動先が未設定か、削除されています。このトラックのノード ID を選び直してください。"],
  ["子条件 ID 重复，请为子条件设置唯一 ID。","Subcondition IDs must be unique.","サブ条件には一意の ID を指定してください。"],
  ["节点 ID「{0}」重复，请使用唯一 ID。","Node ID “{0}” is duplicated. Use a unique ID.","ノード ID「{0}」が重複しています。一意の ID を指定してください。"],
  ["节点未绑定有效 Zone，请在检查器中选择 Zone。","This node needs a valid zone. Select a zone in the inspector.","このノードに有効なゾーンがありません。インスペクターで選択してください。"],
  ["前往该区域途中右上角任务栏将无提示文案，建议补充「前往途中提示（圈外显示）」","Add a travel prompt so the upper-right mission panel can guide players to the area.","エリアへの移動中に右上のミッションパネルへ案内を表示できるよう、エリア外の案内文を設定してください。"],
  ["{0} 引用的分类「{1}」不存在，请修正名称或为目标节点设置分类。","{0} references missing category “{1}”. Correct the name or categorize the target node.","{0} が参照する分類「{1}」がありません。名前を直すか、対象ノードに分類を設定してください。"],
  ["物品类型「{0}」或 Zone「{1}」无效，请选择支持物品条件的类型与现有 Zone。","Item type “{0}” or zone “{1}” is invalid. Select a supported item type and an existing zone.","アイテムの種類「{0}」またはゾーン「{1}」が無効です。条件に対応する種類と既存のゾーンを選択してください。"],
  ["词典未识别动作「{0}」，请核对拼写或验证游戏扩展。","Unknown action “{0}”. Check the spelling or verify the game extension.","アクション「{0}」は辞書にありません。綴りやゲーム拡張を確認してください。"],
  ["动作「{0}」不可配置在此钩子，请移至允许的钩子。","Action “{0}” is unavailable in this hook. Move it to a supported hook.","このフックではアクション「{0}」を設定できません。対応するフックに移してください。"],
  ["动作「{0}」的参数「{1}」缺失或无效，请按动作词典修正。","Action “{0}” has a missing or invalid parameter “{1}”. Check the action dictionary.","アクション「{0}」のパラメーター「{1}」が未設定か無効です。アクション辞書を確認してください。"],
  ["{0} 仅接受字符串或 Ja/En/Sc/Tc/Ko 语言对象。","{0} accepts a string or a Ja/En/Sc/Tc/Ko language object.","{0} には文字列または Ja/En/Sc/Tc/Ko の言語オブジェクトを指定してください。"],
  ["meta.json 必须是有效 JSON。","meta.json must contain valid JSON.","meta.json には有効な JSON を記述してください。"],
  ["请只使用 Tab 缩进。","Indent using tabs only.","インデントにはタブのみ使用してください。"],
  ["标签必须顶格。","Labels must start at the first column.","ラベルは行頭から記述してください。"],
  ["重复标签 {0}。","Label {0} is duplicated.","ラベル {0} が重複しています。"],
  ["缩进跳跃或上一行无法开启代码块。","The indentation skips a level or the preceding line cannot open a block.","インデントの階層が飛んでいるか、直前の行でブロックを開始できません。"],
  ["else/elseif 必须与配对的 if 对齐。","Align else/elseif with its matching if.","else/elseif のインデントを対応する if に揃えてください。"],
  ["线程入口首行必须保存 _this。","Save _this on the first line of the thread entry.","スレッドの入口の 1 行目で _this を保存してください。"],
  ["监听回调内禁止创建局部监听器，请跳转到独立的 _arm 标签。","Jump to a separate _arm label to create a local listener from a callback.","コールバックからローカルリスナーを作成する場合は、独立した _arm ラベルへ移動してください。"],
  ["线程或监听器直接入口禁止 return。","A thread or listener entry point cannot use return directly.","スレッドやリスナーの入口では return を直接使用できません。"],
  ["函数参数必须写在同一行。","Keep all function arguments on one line.","関数の引数は同じ行に記述してください。"],
  ["括号未配对。","Unmatched parentheses.","丸括弧が対応していません。"],
  ["空值判断须拆成独立的 if。","Perform the null check in a separate if statement.","null チェックは独立した if 文に分けてください。"],
  ["SetPlayerPosition 必须使用命名参数。","SetPlayerPosition requires named arguments.","SetPlayerPosition には名前付き引数が必要です。"],
  ["SetStage 后须跨帧确认地图再设置位置。","After SetStage, wait across frames for the map to change before setting the position.","SetStage の後、フレームをまたいでマップの切り替えを確認してから位置を設定してください。"],
  ["长期对象必须在 CreateThread 前创建。","Create long-lived objects before CreateThread.","長時間使用するオブジェクトは CreateThread より前に作成してください。"],
  ["NPC 朝向必须使用 Quaternion。","Use a Quaternion for the NPC orientation.","NPC の向きには Quaternion を使用してください。"],
  ["DropItem 禁止使用 Water。","DropItem does not support Water.","DropItem では Water を使用できません。"],
  ["LockHandcuffs 的 handcuffstype 必须为 Handcuff、KeyHandcuff 或 TimerHandcuff。","LockHandcuffs requires Handcuff, KeyHandcuff or TimerHandcuff for handcuffstype.","LockHandcuffs の handcuffstype には Handcuff、KeyHandcuff、TimerHandcuff のいずれかを指定してください。"],
  ["SetCoatState 使用了不支持的外套状态。","SetCoatState uses an unsupported coat state.","SetCoatState に未対応の外套の状態が指定されています。"],
  ["SetVibrator 仅支持 Off/Low/High/Random 或整数 0～3。","SetVibrator accepts Off, Low, High, Random or an integer from 0 to 3.","SetVibrator には Off、Low、High、Random または 0～3 の整数を指定してください。"],
  ["SetVibrator 数值档位须为整数 0～3 或字符串 Off/Low/High/Random，小数会被截断。","SetVibrator accepts integers 0–3 or the strings Off, Low, High and Random. Fractional values are truncated.","SetVibrator には 0～3 の整数か Off、Low、High、Random を指定してください。小数部分は切り捨てられます。"],
  ["{0} 不支持 Check()。","{0} does not support Check().","{0} は Check() に対応していません。"],
  ["{0} 引用了未定义标签 {1}。","{0} references undefined label {1}.","{0} が未定義のラベル {1} を参照しています。"],
  ["_save.{0} 首次使用前须检查 null。","Check _save.{0} for null before its first use.","_save.{0} は初回使用前に null をチェックしてください。"],
  ["请用 AddWaypoint 等 NPC 实例方法安排移动。","Schedule movement with NPC instance methods such as AddWaypoint.","移動には AddWaypoint などの NPC インスタンスメソッドを使用してください。"],
  ["禁止通过脚本函数 _result 返回 Create* 引擎对象（函数返回时 _result 作用域销毁会立刻释放对象），请在 _arm 标签内直接创建。","Create engine objects directly in the _arm label. A Create* object returned through _result is released when the function exits.","エンジンオブジェクトは _arm ラベル内で直接作成してください。Create* オブジェクトを _result で返すと、関数終了時に解放されます。"],
  ["gauge 参数只会传入局部变量。","The gauge argument only receives local variables.","gauge 引数にはローカル変数のみ渡されます。"],
  ["CreateCondition 的方括号未配对。","CreateCondition contains unmatched square brackets.","CreateCondition の角括弧が対応していません。"],
  ["CreateCondition 的圆括号未配对。","CreateCondition contains unmatched parentheses.","CreateCondition の丸括弧が対応していません。"],
  ["CreateCondition 包含无效条件片段「{0}」。","CreateCondition contains an invalid condition fragment: “{0}”.","CreateCondition に無効な条件「{0}」があります。"],
  ["CreateCondition 比较值无效「{0}」。","CreateCondition has an invalid comparison value: “{0}”.","CreateCondition の比較値「{0}」は無効です。"],
  ["CreateCondition 使用了 V1 条件名「{0}」，V2 须改用「{1}」。","CreateCondition uses the V1 condition “{0}”. Use “{1}” in V2.","CreateCondition が V1 の条件名「{0}」を使用しています。V2 では「{1}」を使用してください。"],
  ["CreateCondition 包含 V2 不识别的条件令牌「{0}」。","CreateCondition contains an unknown V2 condition token: “{0}”.","CreateCondition に V2 が認識できない条件トークン「{0}」があります。"],
  ["CreateCondition 前缀条件「{0}」缺少后缀值。","The prefixed condition “{0}” in CreateCondition is missing a suffix.","CreateCondition の接頭辞付き条件「{0}」に接尾辞の値がありません。"],
  ["CreateCondition 包含无效的 Exposed_ 部位「{0}」。","CreateCondition contains an invalid Exposed_ body part: “{0}”.","CreateCondition に無効な Exposed_ の部位「{0}」があります。"],
  ["CreateCondition 任务完成条件「{0}」后缀必须为整数 ID。","The mission completion condition “{0}” in CreateCondition requires an integer ID suffix.","CreateCondition のミッション完了条件「{0}」の接尾辞には整数 ID が必要です。"],
  ["玩家可见文案包含开发术语。","Player-facing text contains development terminology.","プレイヤー向けの文章に開発用語が含まれています。"],
  ["V2 工程设置无效。","V2 project settings are invalid.","V2 プロジェクトの設定が無効です。"],
  ["变量 ID 或名称重复「{0}」。","Duplicate variable ID or name: “{0}”.","変数 ID または変数名「{0}」が重複しています。"],
  ["变量「{0}」的默认值类型无效。","Variable “{0}” has an invalid default value type.","変数「{0}」の既定値の型が無効です。"],
  ["请至少启用一条包含节点的轨道。","Enable at least one track containing a node.","ノードのあるトラックを 1 つ以上有効にしてください。"],
  ["区域 ID 重复。","Area ID is duplicated.","エリア ID が重複しています。"],
  ["区域缺少地图。","This area has no map assigned.","このエリアにマップが設定されていません。"],
  ["区域尺寸无效。","Area dimensions are invalid.","エリアの寸法が無効です。"],
  ["区域可能超出地图边界。","The area may extend beyond the map bounds.","エリアがマップの範囲外に出ている可能性があります。"],
  ["节点 ID 重复。","Node ID is duplicated.","ノード ID が重複しています。"],
  ["请选择节点类型并完成必填设置。","Select a node type and complete the required settings.","ノードの種類を選択し、必須項目を設定してください。"],
  ["目标节点「{0}」不存在或未启用。","Target node “{0}” is missing or disabled.","対象ノード「{0}」は存在しないか無効です。"],
  ["选项 {0} 尚未连接出边。","Option {0} has no outgoing connection.","選択肢 {0} に出力リンクがありません。"],
  ["请为节点选择包含有效区域的 Zone。","Select a zone with a valid area for this node.","このノードに有効なエリアを含むゾーンを選択してください。"],
  ["请选择有效的物品。","Select a valid item.","有効なアイテムを選択してください。"],
  ["请配置放置物品的地图和位置。","Set a map and position for the item.","アイテムを配置するマップと位置を設定してください。"],
  ["请选择要播放的音效。","Select a sound effect to play.","再生する効果音を選択してください。"],
  ["请选择有效的玩家动作。","Select a valid player action.","有効なプレイヤーアクションを選択してください。"],
  ["请选择有效的外套状态。","Select a valid coat state.","有効な外套の状態を選択してください。"],
  ["请改用 TimerHandcuff。","Use TimerHandcuff instead.","TimerHandcuff を使用してください。"],
  ["请选择有效的手铐类型（handcuffstype）。","Select a valid handcuff type (handcuffstype).","有効な手錠の種類 (handcuffstype) を選択してください。"],
  ["手铐 duration 必须为正有限秒数。","The handcuff duration must be a positive, finite number of seconds.","手錠の duration には正の有限秒数を指定してください。"],
  ["SetVibrator 数值档位须在 0～3 之间。","The SetVibrator level must be between 0 and 3.","SetVibrator のレベルは 0～3 の範囲で指定してください。"],
  ["SetVibrator 小数档位将按兼容规则换算为枚举，建议改用 Off/Low/High/Random。","Fractional SetVibrator levels are converted to an enum for compatibility. Prefer Off, Low, High or Random.","互換性のため SetVibrator の小数値は列挙値に変換されます。Off、Low、High、Random を推奨します。"],
  ["换装套装不存在。","The outfit preset does not exist.","衣装プリセットが見つかりません。"],
  ["动作引用的工程变量不存在。","The action references a missing project variable.","アクションが存在しないプロジェクト変数を参照しています。"],
  ["变量赋值与工程变量类型不符。","The assigned value does not match the project variable type.","代入値の型がプロジェクト変数の型と一致しません。"],
  ["持续计时或跨区目标应同时填写圈外与圈内提示。","Timed or multi-area objectives should include prompts for both inside and outside the area.","継続タイマーやエリアをまたぐ目標には、エリア内とエリア外の案内を両方設定してください。"],
  ["返回区域不存在或为空。","The return zone is missing or empty.","戻り先のゾーンが存在しないか、空です。"],
  ["阻塞短信没有回复选项。","The conversation waits for a reply but provides no reply options.","返信待ちの SMS に返信の選択肢がありません。"],
  ["NPC 模板不存在。","The NPC template does not exist.","NPC テンプレートが見つかりません。"],
  ["请配置 NPC 生成点。","Set an NPC spawn point.","NPC の生成地点を設定してください。"],
  ["在 Mod 地图或非原版舞台生成新 NPC 可能受地图插件限制（若未常驻 BaseRouteBuilder 会报错），建议优先在原版地图生成或改用绑定现存 NPC。","Map plugins may restrict NPC spawning on modded maps when BaseRouteBuilder is unavailable. Spawn on an official map or bind an existing NPC.","BaseRouteBuilder が常駐していない Mod マップでは、プラグインによって NPC の生成が制限されることがあります。公式マップで生成するか、既存の NPC に紐付けてください。"],
  ["NPC 路点「{0}」跨地图，前置流程未见对应切图。","NPC waypoint “{0}” is on another map. No matching map change precedes it.","NPC の経由地点「{0}」は別のマップにあります。その前のフローに対応するマップ切り替えがありません。"],
  ["持续趴下步骤不宜使用按 F 互动。","Avoid F-key interaction during a sustained prone step.","伏せ続けるステップでは、F キー操作を避けてください。"],
  ["请为计次步骤填写提示。","Add a prompt for the counting step.","カウントステップに案内文を設定してください。"],
  ["计次步骤没有连出边，达标后将收尾。","The counting step has no outgoing connection. The flow ends when the target is reached.","カウントステップに出力リンクがありません。目標に達するとフローが終了します。"],
  ["自定义代码为空。","Custom code is empty.","カスタムコードが空です。"],
  ["手写 cylinder/cuboid 区域底面无向下容差（player.y < y 即判圈外），建议在 Zone 中配置或手动下沉底面。","Handwritten cylinder and cuboid areas have no tolerance below the base (player.y < y is outside). Configure the area in a zone or lower its base.","手書きの cylinder・cuboid には底面より下の許容範囲がありません（player.y < y は範囲外）。ゾーンで設定するか、底面を下げてください。"],
  ["{0} 的区域 {1} 有多个定义，引用指向首个定义","Area {1} in {0} has multiple definitions. References use the first definition.","{0} のエリア {1} に複数の定義があります。参照には最初の定義が使われます。"],
  ["{0} 的 JSON 格式无效","{0} contains invalid JSON.","{0} の JSON 形式が無効です。"],
  ["请选择至少一个 V1 JSON 文件","Select at least one V1 JSON file.","V1 JSON ファイルを 1 つ以上選択してください。"],
  ["{0} · 第 {1} 行","{0} · Line {1}","{0} · {1} 行目"],
  ["工程设置","Project settings","プロジェクト設定"],
  ["工程变量","Project variables","プロジェクト変数"],
  ["字符串包含 V2 解析器不支持的转义符 \\{0}（仅支持 \\\"、\\\\、\\n、\\r）。","The V2 parser does not support the escape \\\\{0}. Supported escapes: \\\", \\\\, \\n and \\r.","V2 パーサーはエスケープ \\\\{0} に対応していません。使用できるのは \\\"、\\\\、\\n、\\r です。"],
  ["设置与缓存目录必须和游戏目录分开。","The settings and cache folders must be separate from the game folder.","設定とキャッシュのフォルダーはゲームフォルダーから分離してください。"],
  ["提取器响应不符合健康检查契约。","The extractor returned an invalid health response.","抽出ツールが無効なヘルスチェック応答を返しました。"],
  ["扫描响应不符合 Schema 契约。","The scan response does not match its schema.","スキャン応答がスキーマに適合していません。"],
  ["请先扫描游戏目录并选择地图。","Scan the game folder and select a map first.","ゲームフォルダーをスキャンしてからマップを選択してください。"],
  ["缓存目录含符号链接或联接点。","The cache folder contains a symbolic link or a junction.","キャッシュフォルダーにシンボリックリンクまたはジャンクションが含まれています。"],
  ["地图缓存含符号链接。","The map cache contains a symbolic link.","マップキャッシュにシンボリックリンクが含まれています。"],
  ["提取响应不符合 Schema 契约。","The extraction response does not match its schema.","抽出応答がスキーマに適合していません。"],
  ["提取文件超出缓存白名单。","An extracted file is outside the allowed cache paths.","抽出されたファイルが許可されたキャッシュパスの範囲外にあります。"],
  ["未找到目标地图：{0}","Target map unavailable: {0}","対象マップが見つかりません：{0}"],
  ["当前位置下方没有可步行地面。","There is no walkable surface below this position.","この位置の下に歩行可能な地面がありません。"],
  ["ZIP 文件数量超出限制。","The ZIP contains too many files.","ZIP に格納できるファイル数を超えています。"],
  ["ZIP 大小超出限制。","The ZIP exceeds its size limit.","ZIP のサイズ上限を超えています。"],
  ["目标必须是普通目录，不能使用符号链接或联接点：{0}","The destination must be a regular folder: {0}","書き込み先には通常のフォルダーを指定してください：{0}"],
  ["目标必须是普通文件：{0}","The destination must be a regular file: {0}","書き込み先には通常のファイルを指定してください：{0}"],
  ["工程内容不符合 SFM 工程格式。","The project does not match the SFM project format.","プロジェクトの内容が SFM の形式に適合していません。"],
  ["工程的导出子目录名称无效。","The project's export subfolder name is invalid.","プロジェクトの出力先サブフォルダー名が無効です。"],
  ["{0} 文件名无效或重复：{1}","Invalid or duplicate {0} filename: {1}","{0} のファイル名が無効または重複しています：{1}"],
  ["不能导出到游戏目录。请在外部保存，或使用一键同步。","Export outside the game folder, or use Sync to game.","ゲームフォルダー外に出力するか、「ゲームに同期」を使用してください。"],
  ["请先配置有效的游戏目录。","Set a valid game folder first.","先に有効なゲームフォルダーを設定してください。"],
  ["请先修复 V2 体检错误。","Fix the V2 validation errors first.","先に V2 チェックのエラーを修正してください。"],
  ["没有启用的任务轨道可供导出。","Enable at least one mission track to export.","エクスポートするミッショントラックを 1 つ以上有効にしてください。"],
  ["请选择有效的 ZIP 文件名。","Select a valid ZIP filename.","有効な ZIP ファイル名を指定してください。"],
  ["确认目录与同步白名单路径不一致，请重新预览。","The confirmed folder differs from the allowed sync path. Preview the sync again.","確認したフォルダーが許可された同期先と一致しません。同期をプレビューし直してください。"],
  ["请修复体检错误并至少启用一条轨道。","Fix the validation errors and enable at least one track.","チェックのエラーを修正し、トラックを 1 つ以上有効にしてください。"],
  ["请选择 V1 工程。","Select a V1 project.","V1 プロジェクトを選択してください。"],
  ["保留轨道、检查点、连线和画布位置","Preserved tracks, checkpoints, links and canvas positions","トラック、チェックポイント、リンク、キャンバス上の位置を保持"],
  ["保留共享区域、地点标记、编组与换装套装","Preserved shared zones, location markers, groups and outfit presets","共有ゾーン、地点マーカー、グループ、衣装プリセットを保持"],
  ["转换目标提示、条件、计时、进度与支持的动作","Converted objective prompts, conditions, timing, progress and supported actions","目標の案内、条件、タイマー、進捗、対応アクションを変換"],
  ["已自动将 {0} 处 V1 条件名（如 Naked/FrontOpen1）升级为 V2 枚举（CoatDropped/CoatFrontOpen1 等）","Converted {0} V1 condition names (such as Naked and FrontOpen1) to V2 values (such as CoatDropped and CoatFrontOpen1)","V1 の条件名 {0} 件（Naked、FrontOpen1 など）を V2 の列挙値（CoatDropped、CoatFrontOpen1 など）に変換"],
  ["已自动为 {0} 个跨轨道重名节点 ID 消歧并同步更新跳转连线","Resolved {0} duplicate node IDs across tracks and updated their jump links","トラック間の重複ノード ID {0} 件を解消し、ジャンプのリンクを更新"],
  ["将开场改为短信选项分支","Use SMS reply options to branch the opening sequence","オープニングを SMS の返信で分岐させる"],
  ["用切图节点配置跨图安全落位","Use map transition nodes to place the player safely across maps","マップ切り替えノードで移動先に安全に配置する"],
  ["加入角色带路与连续字幕","Add guided NPC routes and queued subtitles","NPC の案内と連続字幕を追加する"],
  ["子条件 {0} 缺失或循环引用，请修复后再发布。","Subcondition {0} is missing or circular. Fix it before publishing.","サブ条件 {0} が見つからないか循環参照しています。公開前に修正してください。"],
  ["{0}第 {1} 项 {2} 跳过禁用物品 Water，请改用受支持物品。","{0}, item {1} ({2}): Water was skipped. Use a supported item.","{0}の項目 {1}（{2}）：Water は対象外です。対応するアイテムを使用してください。"],
  ["{0}第 {1} 项 {2} 仅迁移水平朝向，请复核旋转和显示设置。","{0}, item {1} ({2}): only the heading was migrated. Review rotation and display settings.","{0}の項目 {1}（{2}）：水平の向きのみ移行しました。回転と表示設定を確認してください。"],
  ["{0}第 {1} 项 {2} 按物品类型回收，请复核位置限制。","{0}, item {1} ({2}): collection uses the item type. Review position restrictions.","{0}の項目 {1}（{2}）：アイテムの種類で回収します。位置の制限を確認してください。"],
  ["{0}第 {1} 项 {2} 缺少等价钩子。请添加切图与安全落位节点。","{0}, item {1} ({2}): no equivalent hook. Add a map transition node.","{0}の項目 {1}（{2}）：同等のフックがありません。マップ切り替えノードを追加してください。"],
  ["{0}第 {1} 项 {2} 缺少等价钩子。请在 V2 中重新配置该行为。","{0}, item {1} ({2}): no equivalent hook. Reconfigure the behavior in V2.","{0}の項目 {1}（{2}）：同等のフックがありません。V2 で動作を再設定してください。"],
  ["途中条件的 {0} 已保留，请重新配置对应的 V2 行为。","Preserved travel condition field {0}. Configure the corresponding behavior in V2.","移動条件の {0} を保持しました。対応する動作を V2 で設定し直してください。"],
  ["{0} 已保留，请重新配置对应的 V2 行为。","Preserved {0}. Configure the corresponding behavior in V2.","{0} を保持しました。対応する動作を V2 で設定し直してください。"],
];

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exact = new Map(messages.filter(([source]) => !source.includes('{0}')).map(row => [row[0], row]));
const patterns = messages.filter(([source]) => source.includes('{0}')).map(([source, en, ja]) => ({
  pattern: new RegExp('^' + source.split(/\{\d+\}/).map(escapeRegex).join('([\\s\\S]*?)') + '$'),
  en, ja,
}));

function localize(message: string, locale: Exclude<UiLocale, 'zh-CN'>) {
  const entry = exact.get(message);
  if (entry) return entry[locale === 'en' ? 1 : 2];
  for (const row of patterns) {
    const match = row.pattern.exec(message);
    if (match) return row[locale].replace(/\{(\d+)\}/g, (_, index: string) => match[Number(index) + 1]);
  }
  return message;
}

function conditionSyntax(message: string, locale: Exclude<UiLocale, 'zh-CN'>) {
  const match = /^(.*)（位置 (\d+)），请检查括号与分隔符。$/.exec(message);
  if (!match) return localize(message, locale);
  const [, reason, position] = match;
  const missing = /^括号不匹配，缺少 (.*)$/.exec(reason);
  if (locale === 'en') {
    const detail = missing ? 'Missing ' + missing[1] : reason === '此处需要条件' ? 'Expected a condition'
      : reason === '存在多余的括号、逗号或条件' ? 'Unexpected parenthesis, comma or condition' : 'Invalid condition';
    return detail + ' at position ' + position + '. Check parentheses and separators.';
  }
  const detail = missing ? missing[1] + ' がありません' : reason === '此处需要条件' ? '条件が必要です'
    : reason === '存在多余的括号、逗号或条件' ? '余分な括弧、コンマ、または条件があります' : '条件が無効です';
  return '位置 ' + position + '：' + detail + '。括弧と区切り文字を確認してください。';
}

export function localizeIssue(issue: Pick<ValidationIssue, 'message'> & Partial<Pick<ValidationIssue, 'code'>> | string, locale: UiLocale) {
  const message = typeof issue === 'string' ? issue : issue.message;
  if (locale === 'zh-CN') return message;
  if (typeof issue !== 'string' && issue.code === 'CONDITION_SYNTAX_ERROR') return conditionSyntax(message, locale);
  const remote = /^Error invoking remote method '[^']+': (?:Error: )?([\s\S]+)$/.exec(message);
  const detail = remote?.[1] ?? message;
  const translated = localize(detail, locale);
  return translated === detail ? message : translated;
}

const locationParts: Readonly<Record<string, readonly [string, string]>> = {
  '区域': ['Area', 'エリア'], '子条件': ['Subcondition', 'サブ条件'],
  '节点条件': ['Node condition', 'ノード条件'], '途经条件': ['Travel condition', '移動条件'],
  '完成后跳转': ['Jump on completion', '完了後にジャンプ'], '跳转': ['Jump', 'ジャンプ'],
  '物品条件': ['Item condition', 'アイテム条件'],
};

export function localizeIssueLocation(location: string, locale: UiLocale) {
  if (locale === 'zh-CN') return location;
  const formatted = localizeIssue(location, locale);
  if (formatted !== location) return formatted;
  return location.replace(/( \/ )(区域|子条件|节点条件|途经条件|完成后跳转|跳转|物品条件)(?= |$)/g,
    (_, separator: string, label: string) => separator + locationParts[label][locale === 'en' ? 0 : 1]);
}
