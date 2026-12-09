# V2 工程与编排手册

## 从模板开始

在发行包目录使用 `sfmms.exe`，PowerShell 中调用 `.\sfmms.exe`。

```powershell
.\sfmms.exe project new --mode v2 --template vanilla --name "夜间邀约" --out "./邀约.sfmproj.json" --json
.\sfmms.exe schema project --json
.\sfmms.exe schema v2 --json
.\sfmms.exe dict list --json
.\sfmms.exe project inspect "./邀约.sfmproj.json" --zones --tracks --json
```

`vanilla` 提供完整的双地图实例。需要最小起点时，换成 `--template blank`，保留模板生成的顶层结构和默认字段。

| 工程层级 | 字段及引用 |
| --- | --- |
| 顶层 | `schemaVersion: "1.0.0"`，`meta.mode: "v2"`。导出任务子目录在 `meta.exportConfig.targetSubdir`。 |
| 场景、区域和服饰 | `worldRegistry.maps`、`spatialCatalog.zones`、`spatialCatalog.landmarks`、`outfitPresets`。区域含 `id` 和 `areas`，可供各轨道复用。 |
| 轨道 | `tracks[]` 的 `id`、`fileName`、`title`、`enabled` 与 `checkpoints`。 |
| 流程节点 | `tracks[].checkpoints[]` 的 `uid`、`id`、`label`、`zoneId`、`position2d`、`nextCheckpoint` 和 `v2`。意图类型在 `v2.nodeType`。 |
| V2 定义 | `v2Extensions` 的 `v2SchemaVersion: "2.0.0"`、`prefix`、`meta`、`npcCatalog`、`variables`、`compilerOptions`。 |
| 本地化 | `v2Extensions.meta.title`、`description` 支持 `Sc`、`Tc`、`Ja`、`En`、`Ko`。同层还有 `defaultActive` 和 `settings`。 |

区域由节点外层的 `zoneId` 引用。带朝向的 V2 点位使用 `stage`、`x`、`y`、`z`、`yaw`，可附 `sourceZoneId` 和 `sourceAreaIndex` 记录采点来源。
同轨显式跳转使用 `nextCheckpoint: {"selectorType":"SpecificId","id":"meet"}`，其中 `meet` 是目标节点的 `id`。缺省或 `null` 按轨道顺序继续。

## 六种编排范式

### 1. 短信多选与合流

- `chat` 设置 `contactName`、`blocking: true` 和 `panelPrompt`，让玩家打开手机回复。
- `messages[]` 填 `id`、`sender`、`text`、`delaySec`。委托方消息可用 `sender: "npc"`。
- `choices[]` 填 `id`、`buttonText`、`replyText`、`nextCheckpointId`。一条路线可先走准备步骤，另一条直达会合。
- 两条路线跳转到同一会合节点。无分支的背景通知可用非阻塞短信，避免给玩家造成等待回复的预期。

### 2. 同伴生成、带路、演出与退场

- 在 `v2Extensions.npcCatalog` 建模板，填写 `id`、`name`、`avatarType`、`body`、`face`、`hair`、`size` 和 `skipStrangeness: true`。外观范围查 `dict v2-npcs`。
- `npc` 用 `operation: "spawn"`、`npcVar`、`templateId`、`spawnPoint`、`spawnDelaySec`。后续节点在同轨复用 `npcVar`。
- 生成时可用 `waypoints` 立即带路，也可另设 `operation: "move"`。各路点有 `id` 和点位字段，可加 `compensationOffsetM`、`waitSec`、`actionOnArrive`。
- NPC 提前停下时，从小幅 `compensationOffsetM` 起测。它沿来路方向把移动目标前移，到达判定仍以原路点和 `arrivalRadiusM` 为准。
- 用 `waitForPlayer`、`followDistanceM`、`arrivalRadiusM`、`stopAtEnd` 控制跟随和停步。检查墙角与扶梯处能否抵达。
- `operation: "action"` 的 `actionName` 可用 `HandOver`。持续动作应接配套恢复动作，例如 `ConbiniCrouch` 接 `ConbiniStand`。
- 用 `operation: "despawn"` 安排退场并测试场景清理。实机检查所有分支均先生成后使用 NPC。

### 3. 按 F 单确认或多选互动

- `interact` 用 `point`、`radius`、`promptText` 指定互动位置和近处提示，用 `travelPrompt` 说明途中方位。
- 单确认使用 `options: []`，按 F 后按普通后继推进。多选使用 `options[]` 的 `id`、`label`、`nextCheckpointId`。
- 共通效果放在 `onInteractActions`，选项专有效果放到各自下游的 `actionStep`。用 `requireCondition` 补充资格条件。
- 实测站在光圈内且手部可用。确认趴下、拘束或演出结束后能再次操作。

### 4. 区域目标、双提示与违例

- `objective` 通过外层 `zoneId` 绑定区域。用 `travelPrompt` 引导到地标，用 `arrivalPrompt` 说明圈内动作，`failPrompt` 说明如何恢复。
- `travelCondition` 可约束途中条件，`condition` 用于圈内目标。以 `durationSec`、`showGauge` 和 `rp` 配置计时、进度和奖励。
- `violateBehavior` 可为 `pause`、`reset`、`returnStart`，分别用于暂停累计、清零、清零并要求回到返回区域。返回区域用 `returnZoneId` 指定。
- 在 `onMetActions`、`onViolateActions`、`onCompleteActions` 安排对应反馈。用一次过早离开检验恢复流程。

### 5. 高潮上升沿与振动节奏

- 用 `actionStep.actions` 设置道具，`setVibrator` 可填 `params: {"level":"Low"}`，也支持 `Off`、`High`、`Random`。
- `orgasmEdge` 用 `targetCount`、`panelPrompt`、`showGauge` 配置监听。需要在区域内完成时用 `requireInsideZone: true` 并绑定 `zoneId`。
- 每次上升沿可用 `onEachOrgasmActions` 和 `rpPerOrgasm` 反馈，最后用 `onCompleteActions` 停机并接后续流程。
- 进场后留出操作与撤离时间。验证持续中的同一次演出只计一次，以及离圈、失败或重进时的状态。

### 6. 跨图切昼夜与黑屏字幕

- `subtitle` 的 `lines[]` 使用 `id`、`speaker`、`text`、`delaySec`、`durationSec`，可加 `color`。需等字幕结束时用 `waitForCompletion: true`。
- `subtitle.lines[].delaySec` 是上一句播放结束后的相对等待秒数。队列按填写顺序播放（FIFO），首句从开始处理队列时计时。若首句在第 0 秒出现并显示 3 秒，第二句想在第 4 秒出现，正确写法是第二句 `delaySec: 1`。误写为 `delaySec: 4` 会空等 4 秒，第二句在第 7 秒出现。
- 字幕的 `blackscreen` 可配置 `enabled`、`fadeInSec`、`durationSec`、`fadeOutSec`、`color`。与传送黑屏分配时序，实测文字完整显示。
- `stageWarp` 填 `destination` 点位、`daytime`（`true` 白天、`false` 夜晚）、`useBlackscreen`、`lockDurationSec`、`panelPrompt`。
- 编译器跨帧确认地图后写入坐标及朝向。实机核对地面、楼层、面向和天气光照下的出口辨识度，再启用目的地的互动。

## 快捷动作与并行状态

- 上述流程覆盖八种意图，余下一种 `rawCode` 用于必要的原生脚本，字段有 `code`、`autoContinue`、`notes`。
- 动作条目用 `id`、`type`、`params`，`equipOutfitPreset` 引用条目自己的 `presetId`。独立演出可用 `actionStep.delayAfterSec` 留出节奏。
- `setCoatState.params.state` 可用 `CloseA`、`OpenA1`、`OpenA2`、`CloseB`、`OpenB1`。衣物状态与条件令牌见 [游戏机制](game-mechanics.md)。
- `playSound.params.sound` 可优先从 `UiDecide`、`UICompleteMission`、`OpenDoor`、`UiCancel`、`AttachHandcuffs` 选用，音量写在 `params.volume`。
- 用 `dict v2-nodes`、`dict v2-npcs`、`dict v2-sfx`、`dict actions` 查询当前版本实际值，保持大小写。
- 多轨道可并行组织主线和独立提示，共享区域。优先由单一轨道控制同一 NPC、字幕与传送，避免抢占。分支连线留在本轨。
- `v2Extensions.variables[]` 通过 `scope: "session"` 记录本轮临时状态。存档里要保留的阶段选择或领奖标记用 `scope: "save"`。
- 变量定义含 `id`、`name`、`scope`、`valueType`、`defaultValue`。动作 `setVariable` 用 `params.variableId` 和 `params.value`，存档变量由编译器加前缀生成 `_save.<prefix>_<name>`。
- 把玩家可选参数定义在 `v2Extensions.meta.settings`，用 `_settings` 读取设置。剧情进度放在变量中，发布后保持设置名、存档前缀及变量名稳定。

### 18 种快捷动作参数速查

每条动作带 `id` 和 `type`。表中的示例均为 `params` 内的 JSON，`presetId` 所在层级单独标明。标为必填的字段是完成该动作所需的输入。

| `type` | 字段、类型与默认行为 | 示例 | 编译输出 |
| --- | --- | --- | --- |
| `setCoatState` | `state: string` 必填，使用上述外套枚举。 | `{"state":"OpenA1"}` | `SetCoatState("OpenA1")` |
| `equipOutfitPreset` | 条目顶层 `presetId: string` 必填，`params` 可省略。 | `{"id":"outfit","type":"equipOutfitPreset","presetId":"scene_outfit"}`（完整条目） | 展开为部件列表与 `EquipCosplay(actionItems)`。套装启用先卸装时先调用 `UnequipAllCosplay()`。 |
| `equipCosplay` | `parts: string[]`，有效部件列表。缺省或为空时不输出。 | `{"parts":["m_cosplay_bunny_ear"]}` | 建立部件列表后调用 `EquipCosplay(actionItems)`。 |
| `unequipCosplay` | `parts: string[]`，有效部件列表。缺省或为空时不输出。 | `{"parts":["m_cosplay_bunny_ear"]}` | 建立部件列表后调用 `UnequipCosplay(actionItems)`。 |
| `unequipAllCosplay` | 无。 | `{}` | `UnequipAllCosplay()` |
| `equipAdultToy` | `toys: string[]`，使用 `dict items` 的玩具脚本 ID。缺省或为空时不输出。 | `{"toys":["Vibrator"]}` | 建立玩具列表后调用 `EquipAdultToy(actionItems)`。 |
| `unequipAdultToy` | `toys: string[]`，使用 `dict items` 的玩具脚本 ID。缺省或为空时不输出。 | `{"toys":["Vibrator"]}` | 建立玩具列表后调用 `UnequipAdultToy(actionItems)`。 |
| `setVibrator` | `level: string / integer` 可省略，兼容 `power`。支持 `Off / Low / High / Random` 或整数 0～3，默认 `Off`。 | `{"level":"Low"}` | `SetVibrator("Low")` |
| `setHandcuffs` | `locked: boolean` 默认 `false`。锁定时 `handcuffstype: string` 默认 `Handcuff`，也可选 `KeyHandcuff` 或 `TimerHandcuff`。`attachtoobject: boolean` 默认 `false`，仅为 `true` 时传入。`duration: number` 可省略，仅定时铐传入，单位为正有限秒。 | `{"locked":true,"handcuffstype":"TimerHandcuff","attachtoobject":true,"duration":20}` | `LockHandcuffs(handcuffstype="TimerHandcuff", attachtoobject=true, duration=20)`。解除时为 `UnlockHandcuffs()`。 |
| `addRp` | `amount: number` 可省略，编译缺省 0。 | `{"amount":50}` | `AddCurrentRP(50)` |
| `playSound` | `sound: string` 必填。`volume: number` 可省略，默认 1。 | `{"sound":"UiDecide","volume":0.5}` | `PlaySoundEffect("UiDecide", volume=0.5)` |
| `setPlayerAction` | `action: string` 必填，使用 `dict actions` 所示玩家动作 ID。 | `{"action":"Pinpon"}` | `SetAction("Pinpon")` |
| `setCanGameOver` | `enabled: boolean` 默认 `false`。 | `{"enabled":true}` | `CanGameOver(true)` |
| `setSkipStrangeness` | `enabled: boolean` 默认 `false`。 | `{"enabled":true}` | 遍历当前 NPC，检查对象存在且存活后调用 `currentNpc.SkipStrangeness(true)`。 |
| `setStageDaytime` | `daytime: boolean` 默认 `false`（夜晚）。 | `{"daytime":true}` | `SetStage(daytime=true)` |
| `setVariable` | `variableId: string` 必填。`value: boolean / number / string` 与变量定义同类型，可省略并使用变量的 `defaultValue`。 | `{"variableId":"paid","value":true}` | 若为名为 `paid` 的会话变量，输出 `paid = true`。存档变量输出 `_save.<prefix>_<name> = true`。 |
| `dropItem` | `item: string`、`stage: string` 和有限数值 `x / y / z` 必填。`yaw: number` 可省略，默认 0°。禁止 `Water` 与仅用于物品条件的 `DildoAny`。 | `{"item":"Coat","stage":"Park","x":70,"y":50,"z":82}` | `DropItem(itemtype="Coat", stage="Park", x=70, y=50, z=82, rx=0, ry=0, rz=0, rw=1)` |
| `collectItem` | `item: string` 必填，使用可放置的物品 ID，排除 `Water` 与 `DildoAny`。 | `{"item":"Coat"}` | `CollectItem(itemtype="Coat")` |

已有手铐工程也可读入 `handcuffType` 或 `type`、`attachToObject`、`durationSec`。旧拼写 `HundcuffTimer` 会触发体检警告，编译时转成 `TimerHandcuff`。新工程使用表中的字段和值。

## 验证速查

1. 跑 `project validate --strict --json` 和 `build --preview --json`，核对每个分支目标、NPC 生命周期、生成文件与调试日志配置。
2. 确认区域在正确楼层。可视化 `cylinder` / `cuboid` 检测底面自动下补 0.5 米，轮廓仍用原高度。手写区域要自行确认脚底与碰撞面。
3. 在 `rawCode` 中在使用对象的作用域构造对象，避免通过 `_result = Create*` 返回可能被清理的游戏对象。修改源工程后重新编译。
4. 实机逐条走分支和失败路径，检查无残留拘束、异常放行、重复奖励、卡住的动作或 NPC。必要时用 `--debug-log` 定位。
