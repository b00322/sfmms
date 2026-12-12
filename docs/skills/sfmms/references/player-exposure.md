# 玩家系统：暴露度、服装层级、状态条与生理机制

本手册面向 SecretFlasherManaka（SFM v1.1.3）自定义任务设计，系统说明玩家服装与暴露判定链、NPC 异常度/不适度判定差异、状态条、生理机制（兴奋高潮与排尿）、强化词条及被动技能规则。

---

## 1. 玩家全局状态架构

游戏运行时需区分三类相互独立的状态概念：

1. **全局运行与存档数据（`GameState` / `GameStateData`）**：保存当前关卡（`StageType`）、昼夜（`IsDaytime`）、难度（`DifficultType`：`Casual=0`、`Easy=1`、`Original=2`）、RP、Rank、外套开合状态、已装备 Cosplay/成人玩具、技能开关与生命/精神/兴奋/水分等核心数值。
2. **玩家流程状态（`PlayerState`）**：仅包含 3 个流程态：
   - `Idle (0)`：正常可控游玩状态；
   - `Bareta (1)`：被 NPC 发现后的僵直/反应状态；
   - `BaretaEscape (2)`：被发现后的逃跑状态。
   - 启用被动技能 `Exhibitionism (21)` 或 `Sex (22)` 时，系统会忽略 `Bareta` 状态切换（但同时会进入禁止达成任务模式，详见第 6 节）。
3. **玩家动作状态（`ActionType`）**：数据驱动的动作系统（含站立姿势、坐姿、如厕、手铐操作、玩具开关、自慰与排尿动作等），决定是否可移动、是否强制暴露部位、是否允许高潮、是否自动排尿以及动作自带的不适度与异常度倍率。

---

## 2. 服装层级与暴露部位计算链

### 2.1 暴露部位位掩码（`ExposedBodyParts`）

暴露状态以位掩码表示：

| 数值 | 枚举名 | 含义 | 说明 |
|---:|---|---|---|
| `1` | `None` | 无暴露（全遮挡） | 独立位值，不能用 `0` 替代 |
| `2` | `Front` | 正面暴露 | 胸部/正面生殖器区域 |
| `4` | `Hip` | 臀部/下半身后侧暴露 | 掀后摆或趴下时触发 |
| `8` | `Upper` | 上半身大面积暴露 | 含正面与侧/背面 |
| `16` | `Breast` | 胸部（独立位） | 外套与连帽衫控制器均不会返回此位 |
| `32` | `All` | 全身暴露（全裸） | 独立位值，不等于 `Front \| Hip \| Upper \| Breast` 之和 |

### 2.2 第一层：外套/连帽衫控制器（`ClothesType` 与 `ClothesState`）

原生衣物系统只存在一种主外套槽位（`ClothesType`：`None=-1`、`Coat=0`、`Hoodie=1`），并非可同时叠穿外套与连帽衫的双槽位。

外套开合由 **A 轴（正面/上半身/全脱，`PlayerCurrentClothesAState`）** 与 **B 轴（后摆/臀部，`PlayerCurrentClothesBState`）** 两条独立状态轴共同决定：

- 合并规则：若 A、B 两轴均为 `None (1)`，结果为 `None (1)`；否则结果为 `(partA | partB) & ~None`。
- 未装备任何外套（`ClothesType.None`）时，外套层直接返回 `All (32)`。

| 外套类型 | A 轴状态（`ClothesState`） | A 轴暴露位 | 推进到下一档的解锁条件（`RankReleaseType`） |
|---|---|---|---|
| **外套 (`Coat=0`)** | `CloseA (0)` | `None (1)` | Rank 0（默认可开至 `OpenA1`） |
| | `OpenA1 (1)` | `Front (2)` | **Rank 3**（`ClothesAction2`：开上身） |
| | `OpenA2 (2)` | `Upper (8)` | **Rank 5**（`ClothesAction3`：全脱） |
| | `DropClothes (5)` | `All (32)` | 已全脱（外套无 `OpenA3` 状态） |
| **连帽衫 (`Hoodie=1`)** | `CloseA (0)` | `None (1)` | Rank 0（默认可开至 `OpenA1`） |
| | `OpenA1 (1)` | `Front (2)` | Rank 0（可开至 `OpenA2`） |
| | `OpenA2 (2)` | `Front (2)` | **Rank 3**（`ClothesAction2`：开上身） |
| | `OpenA3 (3)` | `Upper (8)` | **Rank 5**（`ClothesAction3`：全脱） |
| | `DropClothes (5)` | `All (32)` | 已全脱 |
| **通用 B 轴（Coat / Hoodie 相同）** | `CloseB (10)` | `None (1)` | **Rank 1**（`ClothesAction1`：露臀） |
| | `OpenB1 (11)` | `Hip (4)` | 已打开 |

> **关键设计约束：白天开衣门控**
> 当关卡处于白天（`IsDaytime == true`）时，玩家操作开合外套要求先解锁 **Rank 7**（`RankReleaseType.ExposeDaytime`）。低 Rank 玩家在白天地图无法手动解开外套。

### 2.3 第二层：Cosplay 遮挡合成与任务级暴露判定

系统每隔 **1.0 秒** 扫描玩家当前装备的全部 Cosplay 部件，将各部件的遮挡位（`HiddenBodyPartsByCostumeType`）按位 OR 汇总为 `HiddenBodyPartsByCostume`，并记录所有已装备部件中最高的 `LookHiddenPartMaxStrange`：

| 遮挡位值 | 遮挡部位（`HiddenBodyPartsByCostumeType`） | 作用说明 |
|---:|---|---|
| `1` | `Boobs` | 遮挡胸部 |
| `2` | `Hip` | 遮挡站立时的臀部（**趴下时对 NPC 失效**） |
| `4` | `Genitals` | 遮挡生殖器（若开启扶她模式，必须同时装备带 `IsHideFuta` 标记的部件才生效） |
| `8` | `SideOrBackUpperBody` | 遮挡侧/背面上半身 |
| `16` | `HipCrouch` | 遮挡臀部（**趴下时依然有效**，典型为西装长裤） |

任务系统、精神消耗、冲刺限制等绝大多数逻辑调用第二层综合接口（`GetExposedBodyPartsByClothesAndCostume`），在外套层暴露位的基础上按 Cosplay 遮挡进行扣减：

1. **正面（`Front`）被视为遮挡的唯一条件**：必须**同时**遮挡 `Boobs (1)` **且** `Genitals (4)`（扶她模式还需 `IsHideFutaByCosplay == true`）。只遮其中之一不算遮挡正面。
2. **上半身（`Upper`）扣减**：若正面已完全遮挡（`Boobs && Genitals`），直接移除 `Upper`；否则若仅遮挡 `SideOrBackUpperBody (8)`，则将 `Upper` 降级为 `Front`。
3. **全裸（`All`）拆解**：
   - 若同时满足“正面全遮 + 侧背上身遮挡 + 臀部遮挡（`Hip` 或 `HipCrouch`）”，结果降为 `None (1)`；
   - 若仅遮挡其中部分，则将 `All (32)` 拆解为 `Front | Hip | Upper` 并逐项减去被遮挡的部位。
4. **臀部（`Hip`）扣减**：只要具备 `Hip (2)` 或 `HipCrouch (16)` 任一位，即移除 `Hip`。
5. **混合掩码特性**：部分部位被移除时会并入 `None (1)` 位，因此可能出现 `Front | None` 这类同时含暴露位与 `None` 位的值。判断“完全未暴露”必须校验结果**严格等于 `None (1)`**，而不能只判断包含 `None` 位。

### 2.4 内衣与 Cosplay 部件的真实遮挡与拘束边界

- **原生内衣不形成独立遮挡层**：文胸（`OriginalBra`）、内裤（`OriginalPants`）、比基尼、兔女郎、修女服、辣妹短裙（`SchoolGalSkirt`）等绝大部分 Cosplay 部件（原生近 200 件中约 177 件）的遮挡位为 `0`。只穿这些部件在暴露判定与 NPC 视野风险中**等同于全裸**。
- **真正提供遮挡的部件**：主要是正装/校服类遮体件，例如西装长裤（`SuitLuxePants`、`SuitChicPants`：遮挡 `Genitals | HipCrouch` 且遮扶她）、西装/帽衫裙（`SuitChicSkirt`、`SchoolHoodieSkirt`：仅遮挡 `Hip | Genitals`，不具备 `HipCrouch`）、正装外套/衬衫/开衫/帽衫（遮挡 `SideOrBackUpperBody` 或 `Boobs | SideOrBackUpperBody`）。
- **Cosplay 与拘束部件不限制移动/动作**：原生不存在通过服装名称（如绑带/项圈/乳胶衣等）自动施加行动限制的机制；Cosplay 部件中唯一影响操作体验的是带眼罩效果（`IsEyeMaskEffect`）的部件，会通过视野雾效遮挡画面（且可被被动技能 `NoReinforceEffect` 关闭）。真正的行动/手部拘束仅来自手铐系统与特定动作自身定义。

---

## 3. NPC 暴露异常度与不适度判定差异

NPC 评估玩家风险时不直接复用任务级暴露接口，而是执行独立的暴露异常度（`CalcExposeStrange`）、不适度上限（`CalcCacheMaxDiscomfort`）与噪声（`CalcNoisy`）计算，存在多项与任务判定不同的重要规则：

### 3.1 暴露异常度（`CalcExposeStrange`）的四大特殊规则

1. **三源合并**：合并“外套层暴露位”、“当前动作强制暴露位（`MActionRecord.ExposedBodyParts`）”以及“趴下强制露臀（`IsCrouch == true` 时强制并入 `Hip` 位）”。因此即使穿着闭拢外套，做出自带暴露位的姿势或趴下也会触发暴露判定。
2. **趴下清除裙子遮挡**：当 `IsCrouch == true` 时，系统会**强行清除遮挡掩码中的 `Hip (2)` 位**，仅保留 `HipCrouch (16)`。结果：**穿裙子趴下时，任务级暴露接口可能仍判为遮挡臀部，但 NPC 从后方看会直接判定露臀暴露！**
3. **水平朝向与体型扩角**：
   - 标准角度判定（基于水平面点积 `dot(playerForward, dirToNpc)`）：
     - 正面（`isFromFront`）：`dot >= 0.5`（前方约 ±60° 扇区）；
     - 背面（`isFromBack`）：`dot <= -0.7`（后方约 ±45.6° 扇区）；
     - 后半区（`isBehind`，用于 `All` 状态）：`dot < 0`。
   - **大胸与扶她扩角**：当玩家大胸自定义值 `>= 30` 或开启扶她模式时，正面暴露（`Front`）的可见角度阈值会随尺寸线性放宽，最高放宽至 `dot >= 0.0`（从正侧面 ±90° 即可看见胸部或扶她轮廓）。
4. **排尿无视一切遮挡**：只要处于排尿态（`IsPeeing == true`），无论朝向、外套或 Cosplay 遮挡如何，暴露异常度直接额外叠加 **`+0.03`**。

### 3.2 不适度上限（`CalcCacheMaxDiscomfort`）全部来源

当 NPC 看到“异常但不至于直接算裸露”的行为、或看到被服装遮住的暴露部位时，异常度会朝不适度上限累积。系统在以下 11 类来源中取最大值（部分区分前/侧/后方向）：

| 来源 | 条件 | 不适度基线 | 生效方向 |
|---|---|---:|---|
| 当前动作 | `MActionRecord.Discomfort` | 按动作配置 | 全向 |
| 成人玩具 | 已装备玩具的 `Discomfort` | 按玩具配置（如眼罩 0.4、手铐 0.3） | 按 `DiscomfortDirect` |
| Cosplay 部件 | 已装备部件的 `Discomfort`（开启 Skill 24 `NoReinforceEffect` 时跳过） | 按部件配置 | 按 `DiscomfortDirect` |
| **赤脚** | 未装备鞋类 | **`>= 0.25`** | 全向 |
| **服装遮挡部位** | 暴露部位被 Cosplay 挡住时 | **`>= MaxLookHiddenPartMaxStrange`** | 全向 |
| **趴下姿态** | `IsCrouch == true` | **`>= 0.40`** | 全向 |
| **忍耐振动器** | 处于忍耐振动动作中 | **`>= 0.35`** | 全向 |
| **高潮动作中** | `IsEcstasyMotion == true` | **`>= 0.40`** | 全向 |
| **逆行扶梯** | 移动方向与扶梯推进方向相反 | **`>= 0.35`** | 全向 |
| 异常区域 | 处于地图特定异常区域内 | 按区域配置 | 全向 |
| **高紧张面色** | `Dokidoki >= 0.5` | **`>= 0.25`** | **仅正面（Front）** |

### 3.3 噪声源（`CalcNoisy`）

噪声按玩家与 NPC 距离线性衰减（超出全局监听距离后归零），噪声强度由以下两项叠加：

- **振动器运行**：Low 档与 High 档各自对应全局配置的振动噪声值（Off 为 0）；
- **排尿声**：只要 `IsPeeing == true`，直接额外叠加 **`+0.03`** 噪声值。

---

## 4. 状态条系统：体力、精神与心跳

### 4.1 体力与冲刺（`StaminaManager`）

- **体力上限公式**：
  $$\text{MaxStamina} = \max\Big(0,\; \text{BaseStamina}(\text{SkillLv}) \times \big(1 + \frac{\text{Stamina100}}{100}\big) + \Delta_{\text{diff}}\Big)$$
  其中 `Original` 难度下 $\Delta_{\text{diff}} = 0$，**`Easy` / `Casual` 难度下额外 `+0.5`**。
- **回复机制**：停止消耗并等待技能对应的 `RegenerationCoolTime` 结束后，按以下速率回复：
  $$\text{RegenPerSec} = \text{SkillRegenRate} \times \text{MaxStamina} \times \big(1 + \frac{\text{StaminaRegenerate100}}{100}\big) \times K_{\text{diff}}$$
  其中难度回复系数 $K_{\text{diff}}$：`Original` 难度为 **`1.25`**，`Easy` / `Casual` 难度为 **`1.75`**。
- **冲刺限制**：冲刺时每秒扣减体力，归零后无法继续冲刺；此外高潮动作（`IsEcstasyMotion`）、非空动作状态以及特定技能（`CantDash` 仅在暴露态生效）会阻止冲刺。

### 4.2 精神力（`MentalManager`）

- **精神上限**：仅由技能 `SkillType.Mental (0)` 的等级决定，**不受强化效果词条加成**。
- **自然消耗条件**：同时满足以下全部条件时，每秒扣除 `1.0 × drainScale` 点精神：
  1. 不在家中（`CurrentStageType != Home`）；
  2. 不处于 `Bareta` 状态且未处于睡眠过渡；
  3. 处于暴露状态（第二层暴露结果 `!= ExposedBodyParts.None`）。
- **消耗倍率（`drainScale`）**：
  - 默认 `drainScale = max(0.5, 1.0 + MentalDecreaseScale100 / 100)`（强化词条最多将精神消耗减半至 **0.5x**）；
  - 启用被动技能 `MyPace (16)` 时 **`drainScale = 0`**（完全不掉精神，但 RP 倍率 `-50%`）。
- **低精神警告与 Game Over**：
  - 精神比例 `<= 5%`（`0.05`）时，精神条红闪、弹出警告并播放提示音；
  - **在户外（`StageType != Home`），精神值或生命值降为 `<= 0` 会直接触发 Game Over（`GameOverEvent`）！**
  - 被 NPC 发现时也会延迟 `0.8 秒` 触发精神扣除（`ReduceByFound`）。

### 4.3 紧张度（`Dokidoki`）与心跳（`PlayerHeartBeat`）

- **心跳目标范围**：**95–152 bpm**，目标值公式为 `95 + 57 * Dokidoki`，当前心率向目标平滑追近（上升追近系数 `0.2`，下降追近系数 `0.1`）。在家中（`StageType.Home`）时目标心率固定为 `95 bpm`。
- **`Dokidoki`（0.0–1.0）组成来源**：
  1. 当前暴露部位（基于第二层接口）的基础紧张值；
  2. 当前动作自带紧张值；
  3. 装备手铐：`+0.1`；
  4. 排尿中：`+0.1`；
  5. 振动器运行：Low `+0.1`，High / Random `+0.2`；
  6. 活塞运行：Low `+0.1`，Middle `+0.15`，High / Random `+0.2`；
  7. 仅在有暴露部位时生效的环境项：光照/白天加成 + 最近 NPC 距离加成（**4 m 内线性提升，贴身最高 `+0.4`**）；
  8. 汇总后乘以当前 Rank 的 `DokidokiBoostScale`（Rank 0 = `2.0` → Rank 1 = `1.5` → Rank 2 = `1.2` → Rank 3+ = `1.0`），并钳制在 `[0.0, 1.0]`。
- **连锁影响**：`Dokidoki` 不仅驱动心率与视觉特效，还会在 `>= 0.5` 时使正面不适度基线抬升至 `0.25`，并以 `1.0 + Dokidoki * 0.5` 加速兴奋度累积。

---

## 5. 生理机制：兴奋高潮与体内水分/排尿

兴奋系统与水分/排尿系统由完全独立的控制器驱动，两者不存在“暴露或高潮自动增加尿意”的耦合。

### 5.1 兴奋度（`PlayerEcstasy`）与高潮（Climax）

- **数值范围**：`0.0–1.0`，满 `1.0` 时触发高潮。
- **每秒增速公式**（存在任一正向刺激时）：
  $$\text{Rate} = \Big[(1 + 0.1 \times \text{MotionSpeedIdx}) \times \text{ActionAdd} + \text{VibRate} \times K_{\text{vib}} + 0.15 \times \text{PistonAdd}\Big] \times (1 + 0.5 \times \text{Dokidoki}) \times \max\Big(0, 1 + \frac{\text{EcstasyGauge100}}{100}\Big)$$
  - 振动器系数 $K_{\text{vib}}$：Off = `0`，Low = `0.5`，High = `1.0`。
  - 动作速度档位（`MotionSpeedScaleIndex`）每提高 1 档，动作本身的兴奋增速额外 `+10%`。
- **无刺激衰减公式**：当本帧无正向刺激时，按距上次受刺激经过的秒数 $t = \text{clamp}(\Delta t_{\text{idle}}, 0, 10)$ 二次方加速衰减：
  $$\text{DecayPerSec} = -0.0005 \times t^2$$
  即静置 1 秒几乎不掉（`-0.0005/s`），静置满 10 秒后达到最大衰减速率 `-0.05/s`。
- **0.99 钳制（阻止高潮触发）条件**：满足以下任一条件时，`PlayerEcstasy` 最高停在 **`0.99`**，不会进入高潮（`SexManager` 强制高潮除外）：
  1. 当前动作不允许进入高潮（`MActionRecord.CanTransEcstasy == false`）；
  2. 屏幕处于黑屏淡入/淡出状态；
  3. 玩家流程状态不是 `Idle`（如已被发现进入 `Bareta`）；
  4. **手铐操作保护期**：上次高潮后 **5.0 秒** 内，且玩家正在执行以下 3 个特定手铐动作之一：`AttachHandcuffs (10019)`、`PutHandcuffsOnMap (10020)`、`UnlockHandcuffsAtMap (10022)`（期间该冷却计时器停在最低 `0.1s` 不归零，确保动作不被连环高潮打断）。注意：戴着手铐正常移动或站立时**不会**触发此保护，仍可连续高潮。
- **高潮触发与持续后果**：
  - 进入高潮瞬间：`IsEcstasyMotion = true`、高潮计数 `+1`、广播任务计数事件（触发计数类高潮任务进度）、重置 5.0 秒手铐动作保护计时器。
  - 高潮期间硬性限制：**禁止冲刺、禁止场景交互、禁止用手（`CanUseHand` 失败）、禁止开合衣物**，且全向不适度基线直接升至 **`>= 0.40`**；同时获得 `EcstasyMotion` RP 加成。
  - **结束与 0.3 秒余韵**：高潮持续时长取决于具体高潮动画剪辑及播速，动画结束事件触发后延迟 `0.1 秒` 清除 `IsEcstasyMotion` 并归零 `PlayerEcstasy`（若当前动作标记 `IsEcstasyToIdle == true`，会强制打断动作切回 `ActionType.None`）。结束后存在 **`0.3 秒` 余韵（`EcstasyRemainAftermathTime`）**，余韵倒计时结束前依然禁止开合衣物。

### 5.2 体内水分/尿意（`PlayerMoisture`）与排尿（`IsPeeing`）

- **核心选项开关（高危任务坑点）**：
  - 若玩家在设置中开启 **`PeeDisable`**，水分管理器会**每帧强行将 `PlayerMoisture` 清零**，排尿与失禁完全不可触发。
  - 若开启 **`EkitaiDisable`**，仅隐藏排尿粒子特效，不影响水分、排尿状态机与声音/异常度判定。
- **水分转入机制**：
  - 饮水后增加待吸收水分 `PlayerAddMoisture`（按全局饮水增量配置），每帧按全局转化速度匀速转入 `PlayerMoisture`（上限 `1.0`）。
  - 开启被动技能 **`AutoAddMoisture (23)`** 后，只要当前未在排尿，待吸收水分每帧自动补满至转化速度基准，实现尿意持续自动上涨。
- **排尿触发的 3 条路径**：
  1. **满尿强制失禁**：`PlayerMoisture >= 1.0` 时**无条件立即开始排尿**（不检查当前动作、手铐或衣物状态）；
  2. **排尿动作自动触发**：`PlayerMoisture > 0` 且当前动作允许排尿（`MActionRecord.CanStartPee == true`，共 4 个动作如蹲尿/站尿/如厕坐姿等），自动开始排尿；
  3. **手动按键触发**：按下排尿键且 `PlayerMoisture > 0` 即开始排尿；若 `PlayerMoisture <= 0`，弹出提示 `log_no_pee`。
- **排尿过程与消耗**：
  - 开始排尿时设定总时长为全局配置的 `PeeMotionSecond`，清空全部待吸收水分（`PlayerAddMoisture = 0`），按 `PlayerMoisture / PeeMotionSecond` 的恒定速率将当前水分线性排空至 `0`（因此无论起尿时尿意多少，单次排尿总时长固定，并非移动减速）。
  - 剩余时间 `<= 0.5 秒` 时停止粒子发射，归零时结束 `IsPeeing`；排尿同时播放排尿音效并伴随地面水渍（具体全局参数值取决于游戏内置通用配置）。
- **排尿的暴露与 NPC 风险**：
  - 暴露异常度无视遮挡与朝向 **`+0.03`**；
  - 噪声强度额外 **`+0.03`**（按距离衰减）；
  - 紧张度 `Dokidoki` **`+0.1`**，同时提供 `BuffSourceType.Pee` RP 加成。

---

## 6. 强化词条（`ReinforceEffect`）与被动技能作用范围

### 6.1 强化词条系统与硬上下限

强化词条附着在已装备的**成人玩具**与**Cosplay 部件**上，所有数值以百分比整数累加（15 类词条，每类 6 档正负值）：

| 枚举 ID | 词条类型（`ReinforceEffectType`） | 单条数值范围（%） | 汇总硬上下限 |
|---:|---|---|---|
| `0` | `RpBonus`（RP 倍率加成） | `-5 ~ +5` | **上限 `+30%`** |
| `1` | `AddBareyasusa`（暴露容易度） | `-3 ~ +10` | — |
| `2` | `Dokidoki`（紧张度） | `-10 ~ +10` | — |
| `3` | `Stamina`（体力上限） | `-20 ~ +20` | 总上限下限 `0` |
| `4` | `EcstasyGauge`（兴奋增速） | `-10 ~ +10` | 倍率下限 `0` |
| `5` | `MissionGauge`（任务进度增速） | `-3 ~ +3` | — |
| `6` | `SlowGauge`（慢动作条） | `-10 ~ +10` | — |
| `7` | `SkillCoolTime`（技能冷却） | `-10 ~ +10` | — |
| `8` | `GameOverPenaltyRp`（失败扣 RP） | `-10 ~ +10` | — |
| `9` | `GameOverPenaltyRank`（失败扣 Rank） | `-10 ~ +10` | — |
| `10` | `MentalDecreaseScale`（精神消耗速率，**非上限**） | `-10 ~ +10` | 最终倍率**下限 `0.5x`** |
| `11` | `DashSpeed`（冲刺速度） | `-3 ~ +3` | **下限 `-99%`** |
| `12` | `StaminaRegenerate`（体力回复速度） | `-10 ~ +10` | **下限 `-100%`** |
| `13` | `ReduceFootStepSound`（脚步声衰减） | `-10 ~ +10` | **下限 `-100%`** |
| `14` | `UnlockSpeed`（解锁速度） | `-20 ~ +20` | **下限 `-80%`** |

### 6.2 任务设计高相关被动技能核对表

| Skill ID | 技能枚举 | 实际机制与生效范围 | RP 加成 |
|---:|---|---|---:|
| `0` | `Mental` | 提升精神力上限（唯一改变精神上限的来源） | `0%` |
| `1` | `Stamina` | 提升体力上限、回复速度与回复冷却 | `0%` |
| `2` | `CoatLevel` | 遗留未启用枚举（外套开合实际走 Rank 解锁） | — |
| `3` / `4` | `Flasher` / `Raper` | 在家中电脑解锁对应性格选项 | `0%` |
| `5` | `ContinueMission` | 启用连续任务挑战模式 | `+40%` |
| `6` / `8` | `Slow` / `Sneak` | 主动慢动作 / 主动潜行消脚步声（随等级提升持续与冷却） | `0%` |
| `7` | `NpcDirect` | 显示周围 NPC 方向指示 | `-10%` |
| `9` / `12` | `AutoSlow` / `AutoBaretaSlow` | 自动慢动作 / 被发现时自动触发慢动作 | `-20%` / `0%` |
| `10` | `FixFps` | **固定第一人称视角**（非固定帧率） | `+20%` |
| `20` | `FixTps` | **固定第三人称视角** | `+10%` |
| `13` | `HideStrangeUi` | 隐藏异常度 UI 指示 | `+30%` |
| `14` | `NoFastTravel` | 禁用快速旅行 | `+10%` |
| `16` | `MyPace` | **完全停止自然精神消耗**（`drainScale = 0`） | `-50%` |
| `17` | `TimeStop` | 时间停止技能（Rank 7 解锁） | `0%` |
| `18` | `CantDash` | **仅在处于暴露状态时禁止冲刺**；全遮挡时仍可冲刺 | `+30%` |
| `19` | `DisableHideCostume` | **解除“远离掉落外套超过 1m 禁穿遮挡型 Cosplay”的限制** | `-20%` |
| `21` | `Exhibitionism` | 免疫正常 `Bareta` 失败流程，但**强制进入禁止达成任务模式** | `0%` |
| `22` | `Sex` | 免疫正常 `Bareta` 流程并触发 NPC 追随侵犯，但**强制进入禁止达成任务模式** | `0%` |
| `23` | `AutoAddMoisture` | 非排尿期间持续自动补水，驱动尿意上升 | `0%` |
| `24` | `NoReinforceEffect` | 清空所有强化词条，**同时关闭 Cosplay 的异常度、不适度与眼罩雾效**（保留 Cosplay 基础 RP 加成） | `0%` |

---

## 7. 自定义任务设计避坑指南

1. **区分“任务暴露”与“NPC 看到的暴露”**：
   - 若任务要求玩家穿裙子趴下隐蔽，任务侧暴露判定可能认为臀部仍被裙子遮挡，但 NPC 视线判定会清除 `Hip` 遮挡，导致玩家意外暴露。需要趴下隐蔽时应提示玩家使用裤装（含 `HipCrouch`）或改用闭拢外套。
2. **不要假定内衣等于半露档**：
   - 原生内衣与绝大多数 Cosplay 遮挡位为 `0`，只穿内衣在暴露任务与 NPC 警戒公式中都按全裸算；设计“低暴露风险潜行”任务时，应依赖外套开合档位（`OpenA1`/`OpenB1`）或正装遮体件。
3. **白天地图与低 Rank 的外套死锁**：
   - 白天地图要求 Rank 7 才能开合外套；连帽衫有 `OpenA1`、`OpenA2` 两个均为 `Front` 的前开档位，而外套只有 `OpenA1` 一档。设计分阶段开衣任务时应优先按 `ExposedBodyParts` 判定而非硬编码特定 `ClothesState`（如 `OpenA3` 在外套上不存在）。
4. **排尿类任务必须兼容选项与隐性风险**：
   - 开启 `PeeDisable` 选项的玩家永远无法累积水分；设计排尿任务需说明前提或提供替代路径。
   - 排尿同时制造暴露异常度（`+0.03`，无视遮挡）与噪声（`+0.03`），在密集 NPC 室内空间即使完全躲在隔间外背对 NPC 也可能因声音与附加异常度被发觉。
5. **高潮硬控与手铐联动**：
   - 高潮期间全向不适度直冲 `0.40` 且锁死交互/用手/开衣，结束后还有 `0.3s` 禁开衣余韵；若任务同时启用振动器/活塞与限时交互，需留足躲避余量。
6. **精神耗尽与禁止达成任务模式**：
   - 长时间户外裸露会耗干精神并直接触发 Game Over；高时长暴露任务需考虑玩家精神上限或设计中途遮蔽点。
   - 玩家启用 `Exhibitionism`、`Sex` 或可重复使用的隐身/人体彩绘道具时会触发 `NoAchieveMissionMode`，所有常规任务判定将被系统冻结。
7. **隐性不适度翻车点**：
   - 赤脚（`>=0.25`）、趴下（`>=0.40`）、逆行扶梯（`>=0.35`）、高紧张面对 NPC（`Dokidoki>=0.5` 时正面 `>=0.25`）即使在完全闭拢外套下也会持续抬升 NPC 不适度，设计商场扶梯或脱鞋潜行桥段时必须计入风险预算。
