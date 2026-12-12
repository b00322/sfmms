# SecretFlasherManaka（SFM v1.1.3）任务、评分经济、外围系统与核心枚举速查

> 本文档面向 SFM 自定义任务设计与状态判断，涵盖原版任务机制、RP/经验/Rank 经济体系、外围系统（对话、性交互、声音与听觉、相机/UI、时间/时停、存档）边界、关键主数据数值表及精选高频游戏枚举。

---

## 1. 原版任务系统架构

### 1.1 三类任务体系边界

| 体系 | 核心管理类 | 职责与边界 |
|---|---|---|
| 关卡常驻露出任务 | `MissionManager` + `MissionBase` 派生类 | 按关卡挂载一组露出任务（共 7 个常规外出关卡、196 条关卡配置、49 条基础模板、34 个代码实现类）；完成后给一次性 RP 或持续按秒 RP |
| 无人机任务 | `DroneManager` + `DroneMissionBase` 派生类 | 通过无人机控制器接取的限时/寻物/脱衣/手铐/振动器挑战（14 条配置，实际使用 4 个派生类），完成后给予固定奖励 RP 与局内 Buff |
| 随机连环任务 | `RandomMissionManager` + `RandomMissionBase` | 从指定关卡已有的 `MissionBase` 任务池中随机抽取一串任务按顺序依次完成，全部完成后结算额外 `RpBonus`；与无人机任务彼此独立 |

> **任务创作注意**：自定义任务插件（如自定义脚本任务）独立于原版 `MissionManager`，编写自定义目标时不要把原版无人机任务与随机连环任务混为一谈。

### 1.2 关卡任务判定、进度与 RP 计算规则

#### 通用冻结条件
以下任一情况成立时，原版 `MissionBase` **暂停更新进度**（不增长、不结算）：
- 已触发 `GameOver`；
- 玩家位于自宅（`StageType.Apart`）；
- 正在播放演出动画或打开会阻断输入的 UI 面板；
- 玩家当前 Rank 低于该任务要求的解锁等级（`ReleaseRank`）；
- **时间停止（`IsTimeStop`）生效期间**：所有原版任务均按“条件不满足”处理，无法在时停中刷任务进度。

#### 进度条（`Satisfy ∈ [0, 1]`）与被动技能 `ContinueMission`
- **默认累加**：满足条件时按帧推进 `ΔSatisfy = 进度系数 × deltaTime × 强化Buff倍率`（`MissionGauge` 强化以百分比叠加，下限 0）。部分位移/距离类任务使用覆写增量逻辑（`IsOverrideAddSatisfy = true`）。
- **连续模式（被动技能 `ContinueMission`，RP 加成 +40%）**：若任务配置了连续模式系数则改用该系数；且在进度未满 `1.0` 前一旦条件中断，**进度立即清零**。

#### 两种基础结算类型与按秒衰减机制
- **`MissionType.Time`（持续计时类）**：在进度未满 `1.0` 时，每帧持续发放 `RewardRankPoint × deltaTime × 当前RP总倍率`（原版 49 条模板中仅「在露出状态下戴手铐」属于此类型）。
- **`MissionType.Condition`（条件达成类）**：进度首次达到 `1.0` 时播放任务完成音效，一次性发放 `RewardRankPoint × 当前RP总倍率`。
- **达成后按秒持续收益（`IsAfterPerSec = true`）**：
  - 达成后继续维持任务条件，按帧发放 `RpPerSec × deltaTime × 当前RP总倍率`；
  - `RpPerSec = max(0.1, RewardRankPoint × 0.04 × 衰减系数 × 有效RpPerSecScale × 子类倍率)`；
  - 衰减系数初值为 `0.5`，每经过一段有效持续时间（初段 `50` 秒，按 `有效RpPerSecScale × deltaTime` 扣减）下降 `0.05`（降至 `<= 0.01` 后归零），后续每段时长为 `1 / (衰减系数 × 0.04)`；最终单秒收益保底不低于 `0.1`。

#### 眼罩/无人机/视野内显示控制
任务模板自带面板显示过滤标记：
- `IsHideEyeMask`：佩戴眼罩导致视野极差时隐藏；
- `IsHideDroneMission`：无人机任务激活期间隐藏；
- `IsShowInSightVisibleNpc` / `IsShowInSightVisibleRiseStrangenessNpc`：需视野内存在可见 NPC（或异常度正在上升的 NPC）才显示。

### 1.3 关卡任务实现类速查（34 个类）

| 实现类 | 判定内容 | 备注 |
|---|---|---|
| `MissionSimpleBodyExpose` | 简单身体部位暴露（Front / Hip / Upper / All） | 基础露出模板 |
| `MissionAreaExpose` | 在指定任务区域内暴露 / 全裸 | 依赖 `MissionAreaManager+Area` |
| `MissionExposeByNearNpc` | 在 NPC 附近暴露 / 全裸 | 近距离暴露 |
| `MissionExposeInSight` | 在 NPC 视野内暴露 | 眼罩下隐藏 |
| `MissionExposeRiseStrangeness` | 露出状态下令 NPC 异常度上升 | 眼罩下隐藏 |
| `MissionCrouchMoveNaked` | **全裸趴行**（全裸且处于趴下姿态移动累积路径长度） | 游戏基础姿态为「站立／趴下」，非“蹲行” |
| `MissionPoseExpose` | 露出状态下摆姿势 | 依赖姿势动作 |
| `MissionSitExpose` | 坐姿暴露 / 全裸 | 依赖椅子坐姿 |
| `MissionLightingExpose` | 灯光照明范围内暴露 / 全裸 | 与路灯/照明检测联动 |
| `MissionMoveFromClothes` / `...InArea` / `...VerticalFromClothes` | 脱下衣物后远离衣物移动 / 区域内远离 / 跨楼层垂直远离 | 依赖掉落衣物位置 |
| `MissionPutClothesAndInArea` | 将衣物放在指定区域并进入目标区域 | 车站前/公寓等 |
| `MissionMallFloorDistByClothes` | 商场跨楼层与衣物保持距离 | 商场专属 |
| `MissionBuyMachineExpose` | 在自动售货机前暴露 / 全裸 | 设施交互 |
| `MissionConbiniRegiExpose` | 在便利店收银台前暴露 | 便利店专属 |
| `MissionExposeIntercom` | 在对讲机/门铃前暴露 / 全裸 | 公寓/住宅区 |
| `MissionUsingWasher` | 使用洗衣机时裸露 | 自助洗衣房 |
| `MissionToiletOpenNaked` | 全裸且厕所隔间门处于开启状态 | 公共厕所 |
| `MissionInElevatorWithNpc` | 与 NPC 同乘电梯时暴露 / 全裸 | 电梯机制 |
| `MissionStopElevatorNaked` | 全裸状态下停靠/操作电梯 | 电梯机制 |
| `MissionElevatorMoveWithOutsideClothes` | 将衣物留在电梯外乘梯（同时检查暴露与电梯运行状态） | 切勿误解为“穿外套乘梯” |
| `MissionEscalatorMove` | 乘扶梯时暴露 / 全裸 | 商场/车站扶梯 |
| `MissionExposeBlindMove` | 佩戴眼罩移动暴露 / 全裸 | 眼罩道具 |
| `MissionExposeHandcuffs` | 露出状态下戴手铐（`Time` 类型） | 唯一 `Time` 类型模板 |
| `MissionExposeHandcuffsByNearNpc` | 戴手铐在 NPC 附近暴露 | 手铐道具 |
| `MissionHandcuffsMoveExpose` | 戴手铐移动暴露 | 手铐道具 |
| `MissionHandcuffsMapExpose` | 铐在地图固定铐点暴露 | 场景铐点 |
| `MissionVibeExposeMove` | 佩戴振动器移动暴露 / 全裸 | 振动器道具 |
| `MissionUsingDildo` | 使用假阳具时暴露 / 全裸 | 假阳具道具 |
| `MissionEcstasyByNearNpc` | 在 NPC 附近绝顶 | `RpPerSecScale = 12.0`（全表最高） |
| `MissionBukkake` | 双性射精/被射相关暴露 | `Futanari` 分类，`RpPerSecScale = 8.0` |
| `MissionPee` | 排尿 | `Pee` 分类 |
| `MissionCountEcstasy` | 绝顶次数判定 | 代码已实现，但原版 49 条模板未引用 |

### 1.4 无人机任务与随机连环任务

- **无人机任务（14 条配置）**：
  - 实际调用 4 个任务类：`DroneMissionMoveClothes`（送/寻衣物，7 条）、`DroneMissionMoveHandCuffKey`（送/寻手铐钥匙，3 条）、`DroneMissionMoveClothesAndHandCuffKey`（同时处理衣物与手铐钥匙，3 条）、`DroneMissionMoveBlindHandcuffKey`（眼罩+手铐寻钥匙，1 条）。另有 `DroneMissionMoveClothesAndVibe` 类存在于代码中但未被任何原版配置引用（带振动器任务改为由配置的 `IsVibe` 与 `IsDropVibeRemocon` 参数开启）。
  - 奖励 RP 范围：`100–800 RP`（最高为随机起点 + 隐藏方向 + 振动器 + 丢遥控器 + 衣物与钥匙全组合，奖励 `800 RP`）。
  - 可配置特性：随机传送玩家起点（`IsPlayerRandomStart`）、罗盘是否显示目标方向（`IsDisplayDirect`）、启动振动器与丢弃遥控器、是否跨外图设置起点/终点（`StartExternalMap` / `GoalExternalMap`）。
  - 启动限制：试衣间试穿中禁止开启；部分任务要求手持空位或持有对应道具。
  - 与 Buff 联动：完成次数与进度对应 `BuffSourceType.DroneMission1..10`。
- **随机连环任务（`RandomMissionManager`）**：
  - 启动时按当前关卡与目标数量从该关卡常驻 `MissionBase` 列表随机洗牌抽样（自动按玩家选项跳过双性 `Futanari` 或排尿 `Pee` 类别任务），逐条完成后触发 `ui_random_complete` 提示与额外 `RandomMission` Buff 加成。

---

## 2. 评分、Rank、经济与进度解锁

### 2.1 三账本结算模型与 GameOver 惩罚

游戏中存在**三个独立账本**，设计经济与失败惩罚时必须区分：
1. **外出暂存收益（`CurrentEarnThisTimeRp`）**：在外部关卡中完成任务、按秒露出收益、无人机任务均先累加到此项，**不会实时转化为持有货币或升级经验**。
2. **持有货币（`CurrentRp`）**：用于在商店、网购、自动售货机、理发、洗衣、强化抽卡中消费。
3. **累计暴露经验（`ExposeExp`）**：决定当前 **Rank 等级** 与所有 **`RankReleaseType` 进度解锁**（判定规则为 `目标Rank所需NeedRp <= ExposeExp`）。

#### 结算流程
- **安全返回自宅**：弹出结算面板（`ResultPanelView`），将本次 `CurrentEarnThisTimeRp` **同时加到 `CurrentRp` 与 `ExposeExp`**，重新计算当前 Rank 与新解锁项，并在结算第一阶段动画结束时**自动存档**。（若开启了“不达成任务模式 / 调试模式”，回家结算时暂存收益与完成记录会被清零。）
- **被发现触发 `GameOver`**：
  - **`DifficultType.Casual`（休闲难度）**：跳过收益没收惩罚。
  - **`DifficultType.Easy` / `Original`（简单 / 原版难度）**：**没收本次外出全部未结算的 `CurrentEarnThisTimeRp`**（清零并计入历史损失统计）。
  - **重要边界**：原版 8 级 `MRankRecord` 的 `LostRpByGameOver` 均为 `0`，且 GameOver 处理流程**不会扣减已入账的 `ExposeExp`**，因此玩家实际上**不会因 GameOver 掉 Rank**。
  - **全难度共通清理**：回收地图掉落物（`DroppedItemManager.Collect`）、中断当前随机任务、重置未结算任务状态（`MissionManager.ResetMission`）、累计失败次数并触发自动存档。

### 2.2 Rank 等级与心跳增益（`MRankRecord`，共 8 级）

| Rank | 升级所需 `ExposeExp` (`NeedRp`) | 心跳驱动系数 (`DokidokiBoostScale`) | 恐惧升级所需 RP (`NeedFearUpRp`) | 恐惧等级偏移 (`FearLevelBias`) | GameOver 扣 RP (`LostRpByGameOver`) |
|---:|---:|---:|---:|---:|---:|
| 0 | 0 | 2.0 | 20 | 0 | 0 |
| 1 | 300 | 1.5 | 50 | 1 | 0 |
| 2 | 800 | 1.2 | 100 | 2 | 0 |
| 3 | 1500 | 1.0 | 150 | 3 | 0 |
| 4 | 3000 | 1.0 | 200 | 4 | 0 |
| 5 | 5000 | 1.0 | 250 | 5 | 0 |
| 6 | 10000 | 1.0 | 300 | 6 | 0 |
| 7 | 20000 | 1.0 | 300 | 6 | 0 |

> **说明**：`DokidokiBoostScale` 作用于心跳汇总驱动值后再裁剪至 `[0, 1]`（前期更容易心跳加速，Rank 3 起稳定为 1.0），不是直接对显示 BPM 数值翻倍。试玩版模式下 `ExposeExp` 存在上限封顶 `190`（无法升至 Rank 1）。

### 2.3 进度解锁条件表（`MRankReleaseRecord`，25 条）

| `RankReleaseType` ID | 枚举名 | 解锁内容 | 所需 Rank |
|---:|---|---|---:|
| -1 | `NoneConditionRelease` | 无条件默认开放 | 0 |
| 0 | `TakeOffUnderwear` | 可脱内衣 | 2 |
| 1 | `ClothesAction1` | 服装动作 1（露臀/下身开合） | 1 |
| 2 | `ClothesAction2` | 服装动作 2（上半身开合） | 3 |
| 3 | `ClothesAction3` | 服装动作 3（全裸/脱衣） | 5 |
| 6 | `ExposeDaytime` | 白天暴露权限（未解锁时白天禁止开衣） | 7 |
| 7 | `AdditionalCustomize` | 追加体型外观定制 | 4 |
| 8 | `ReinforceRank1` | 强化抽卡 1 阶 | 2 |
| 9 | `ReinforceRank2` | 强化抽卡 2 阶 | 4 |
| 10 | `ReinforceRank3` | 强化抽卡 3 阶 | 6 |
| 100 | `AreaReleasePark` | 解锁关卡：公园 | 1 |
| 101 | `AreaReleaseConbini` | 解锁关卡：便利店 | 2 |
| 102 | `AreaReleaseStationFront` | 解锁关卡：车站前 | 3 |
| 103 | `AreaReleaseMansion` | 解锁关卡：公寓 | 3 |
| 104 | `AreaReleaseMall` | 解锁关卡：购物中心 | 4 |
| 105 | `AreaReleaseFashionShop` | 解锁关卡：服装店 | 4 |
| 106 | `Drone` | 解锁无人机系统 | 6 |
| 107 | `Futanari` | 解锁双性化 | 4 |
| 108 | `TimeStop` | 解锁时间停止 | 7 |
| 109 | `BodyPaint` | 解锁身体涂装 | 5 |
| 110 | `Handcuff` | 解锁手铐 | 2 |
| 111 | `Vibe` | 解锁振动器 | 1 |
| 112 | `Dildo` | 解锁假阳具 | 1 |
| 113 | `EyeMask` | 解锁眼罩 | 3 |
| 114 | `PistonGoods` | 解锁机械活塞道具 | 5 |
| 115 | `FacialCustomize` | 解锁面部定制 | 5 |

> **注意**：区域解锁编号（100–105）属于 `RankReleaseType`，切勿与 `StageType` 关卡编号混淆。

### 2.4 经济、商店、强化效果与成就

#### 关卡基础配额与常驻任务数（`MStageRecord` + `MMissionArea`）

| `StageType` | 关卡名 | 场景名 | 昼 NPC 基数 | 夜 NPC 基数 | 随机刷新 | 恐惧惩罚参数 | 原版任务数 | 可选为无人机目标 |
|---:|---|---|---:|---:|---|---:|---:|---|
| 0 | `Apart`（自宅） | `Apartment` | 0 | 0 | 否 | 0 | 0 | 否 |
| 6 | `Convenience`（便利店） | `Konbini` | 4 | 2 | 是 | 2 | 22 | 否 |
| 7 | `FashionShop`（服装店） | `Fashion_shop` | 8 | 4 | 是 | 4 | 23 | 否 |
| 9 | `Laundry`（洗衣房） | `Night_Demo_CoinLaudry` | 0 | 0 | 否 | 2 | 0 | 否 |
| 10 | `Residence`（住宅区） | `Night_Demo 1` | 10 | 5 | 否 | 1 | 31 | 是 |
| 11 | `ShoppingMall`（购物中心） | `Mall` | 80 | 30 | 否 | 5 | 34 | 是 |
| 12 | `StationFront`（车站前） | `StationFront` | 30 | 15 | 否 | 3 | 30 | 是 |
| 13 | `Underpass`（地下通道） | `Underpass` | 0 | 0 | 否 | 1 | 0 | 是 |
| 14 | `Park`（公园） | `MyPark` | 30 | 10 | 是 | 1 | 32 | 是 |
| 15 | `Mansion`（公寓） | `Mansion` | 6 | 3 | 是 | 4 | 24 | 是 |

> **NPC 基数读法**：昼/夜 NPC 数是刷新配置基数，并非场景总人数硬上限；固定点位 NPC 单独计入，且非 `Original` 难度下随机刷新基数会乘 `0.7` 取整。另有 `City`/`Street`/`Suburbs`/`TokyoStreet` 4 个 DEMO/测试场景配置基数均为 0。

#### 核心基础技能与被动开关（`MSkillRecord`，基础类 24 条；另有姿势技能 23 条见枚举）

| ID | 技能名 | 初始/递增 RP | 最大等级 | 解锁 Rank | 被动开关 | RP 倍率影响 (%) | 说明要点 |
|---:|---|---:|---:|---:|---|---:|---|
| 0 | `Mental` | 10 / +20 | 5 | 0 | 否 | 0 | 精神上限 |
| 1 | `Stamina` | 10 / +20 | 3 | 0 | 否 | 0 | 体力上限 |
| 3 | `Flasher` | 10 / 0 | 1 | 3 | 否 | 0 | 露出癖性向选项 |
| 4 | `Raper` | 10 / 0 | 1 | 5 | 否 | 0 | 强迫性向选项 |
| 5 | `ContinueMission` | 500 / 0 | 1 | 7 | 是 | **+40** | 任务中断清零进度，换取高 RP 倍率 |
| 6 | `Slow` | 10 / 0 | 5 | 0 | 否 | 0 | 子弹时间/减速槽 |
| 7 | `NpcDirect` | 100 / 0 | 1 | 0 | 是 | **-10** | 显示 NPC 方向指示器 |
| 8 | `Sneak` | 10 / 0 | 1 | 0 | 否 | 0 | 潜行 |
| 9 | `AutoSlow` | 200 / +20 | 1 | 0 | 是 | **-20** | 自动减速辅助 |
| 10 | `FixFps` | 500 / +20 | 1 | 7 | 是 | **+20** | 锁定第一人称视角 |
| 11 | `MaxAccessoryNum` | 10 / +20 | 3 | 0 | 否 | 0 | 配饰槽上限 |
| 12 | `AutoBaretaSlow` | 100 / +20 | 1 | 0 | 是 | 0 | 被发现时自动减速 |
| 13 | `HideStrangeUi` | 500 / +20 | 1 | 7 | 是 | **+30** | 隐藏 NPC 异常度指示 UI |
| 14 | `NoFastTravel` | 10 / +10 | 1 | 0 | 是 | **+10** | 禁用快速旅行 |
| 15 | `Perspective` | 100 / +20 | 1 | 5 | 是 | 0 | 透视能力 |
| 16 | `MyPace` | 10 / +20 | 1 | 0 | 是 | **-50** | 休闲安全模式（RP 大幅降低） |
| 17 | `TimeStop` | 1000 / +20 | 1 | 7 | 是 | 0 | 时间停止能力 |
| 18 | `CantDash` | 500 / +20 | 1 | 7 | 是 | **+30** | 禁止冲刺 |
| 19 | `DisableHideCostume` | 100 / +20 | 1 | 5 | 是 | **-20** | 禁用服装遮挡隐藏 |
| 20 | `FixTps` | 300 / +20 | 1 | 7 | 是 | **+10** | 锁定第三人称视角 |
| 21 | `Exhibitionism` | 500 / +20 | 1 | 7 | 是 | 0 | 允许在被发现时继续露出/发动时停 |
| 22 | `Sex` | 100 / +20 | 1 | 7 | 是 | 0 | **开启 NPC 追踪性交互的前置开关** |
| 23 | `AutoAddMoisture` | 100 / +20 | 1 | 1 | 是 | 0 | 自动补充水分 |
| 24 | `NoReinforceEffect` | 50 / +20 | 1 | 7 | 是 | 0 | 禁用强化词条效果 |

#### 常用道具与网购属性（`MItemRecord`，不含调试项）

| `ItemType` ID | 道具名 | 价格 (RP) | 可重复使用 | 贵重品 | 可网购 | 可丢弃 |
|---:|---|---:|---|---|---|---|
| 0 | `Water`（水） | 0 | 否 | 否 | 否 | 否 |
| 1 | `Dildo`（假阳具） | 50 | 否 | 否 | 是 | 否 |
| 2 | `InvisiblePotion`（隐身药） | 1000 | 否 | 否 | 是 | 否 |
| 3 | `FutanariPotion`（双性药） | 200 | 是 | 否 | 是 | 否 |
| 4 | `FutanariInversePotion`（双性解除药） | 50 | 是 | 否 | 是 | 否 |
| 5 | `BodyPaint`（身体涂装） | 500 | 否 | 否 | 是 | 否 |
| 6 | `InvisibleInversePotion`（显形药） | 50 | 否 | 否 | 是 | 否 |
| 7 | `InvisiblePotionReusable`（可重复隐身药） | 1000 | 是 | 否 | 是 | 否 |
| 8 | `BodyPaintReusable`（可重复涂装） | 500 | 是 | 否 | 是 | 否 |
| 9 | `BodyPaintWasher`（涂装清洗剂） | 0 | 是 | 否 | 是 | 否 |
| 10000 | `HandcuffKey`（手铐钥匙） | 0 | 否 | 是 | 否 | 是 |
| 10001 | `VibeRemocon`（振动器遥控器） | 0 | 否 | 是 | 否 | 是 |
| 10002 | `DroneController`（无人机控制器） | 300 | 是 | 否 | 是 | 否 |

#### 成人道具与外衣核心参数（`MAdultGoodsRecord` & `MClothesRecord`）
- **成人道具（10 条）**：
  - `EyeMask(2)`：价格 100，不适度 `0.4`（前方 `Forward`），触发眼罩视野雾效；
  - `Handcuff(3)` / `KeyHandcuff(4)` / `TimerHandcuff(5)`：价格 100，不适度 `0.3`（后方 `Back`）；
  - `Vibrator(1)` / `TitRotor(6)` / `KuriRotor(7)`：价格 50，RP 加成 +5%，绝顶增速 `2 / 1 / 1` 秒⁻¹；
  - `PistonFuta(8)` / `PistonAnal(9)` / `PistonPussy(10)`：价格 300，RP 加成 +5%，绝顶增速 `2 / 1 / 2` 秒⁻¹。
- **外衣开合档位差异**：
  - `Coat`（大衣，0 RP）：支持 `CloseA` → `OpenA1` → `OpenA2` → `DropClothes`，以及 B 组 `CloseB` ↔ `OpenB1`（**无 `OpenA3`**）；拾起后默认恢复为 `OpenA2`。
  - `Hoodie`（连帽衫，10 RP）：在 `Coat` 基础上多出 **`OpenA3`** 档位；拾起后默认恢复为 `OpenA3`。

#### 强化词条数值档位（`RReinforceEffect`，15 类 × 3 阶正/负 = 90 条）

| ID | 词条类型 (`ReinforceEffectType`) | 正向 1/2/3 阶（百分比） | 负向 1/2/3 阶（百分比） |
|---:|---|---|---|
| 0 | `RpBonus`（RP 加成） | +2 / +3 / +5 | -2 / -3 / -5 |
| 1 | `AddBareyasusa`（易暴露度） | +3 / +6 / +10 | -1 / -2 / -3 |
| 2 | `Dokidoki`（心跳增幅） | -3 / -6 / -10 | +3 / +6 / +10 |
| 3 | `Stamina`（体力上限） | +6 / +12 / +20 | -6 / -12 / -20 |
| 4 | `EcstasyGauge`（绝顶槽增速） | +3 / +6 / +10 | -3 / -6 / -10 |
| 5 | `MissionGauge`（任务进度增速） | +1 / +2 / +3 | -1 / -2 / -3 |
| 6 | `SlowGauge`（减速槽消耗） | -3 / -6 / -10 | +3 / +6 / +10 |
| 7 | `SkillCoolTime`（技能冷却） | -3 / -6 / -10 | +3 / +6 / +10 |
| 8 | `GameOverPenaltyRp`（失败扣 RP） | -3 / -6 / -10 | +3 / +6 / +10 |
| 9 | `GameOverPenaltyRank`（失败扣 Rank） | -3 / -6 / -10 | +3 / +6 / +10 |
| 10 | `MentalDecreaseScale`（精神损耗） | -3 / -6 / -10 | +3 / +6 / +10 |
| 11 | `DashSpeed`（冲刺速度） | +1 / +2 / +3 | -1 / -2 / -3 |
| 12 | `StaminaRegenerate`（体力恢复） | +3 / +6 / +10 | -3 / -6 / -10 |
| 13 | `ReduceFootStepSound`（脚步声减噪） | -3 / -6 / -10 | +3 / +6 / +10 |
| 14 | `UnlockSpeed`（开锁速度） | +6 / +12 / +20 | -6 / -12 / -20 |

#### 成就清单（`RAchievement`，11 条，已解析枚举名）

| 成就条件 (`AchievementConditionType`) | 触发目标 | 奖励类型 | 奖励内容 |
|---|---|---|---|
| `CompleteAllMission` | 全任务完成 | `Item` | `InvisiblePotion`（隐身药） |
| `HighScore` | 单次得分 ≥ 1000 / 2000 / 5000 | `Rp` | 1000 / 2000 / 5000 RP |
| `CompleteStageMission` | 住宅区（`Residence`）全任务 | `Costume` | `NekoFril` 套装 |
| `CompleteStageMission` | 公园（`Park`）全任务 | `Costume` | `Bunny` 套装 |
| `CompleteStageMission` | 车站前（`StationFront`）全任务 | `Costume` | `JumpSuit` 套装 |
| `CompleteStageMission` | 便利店（`Convenience`）全任务 | `Costume` | `LatexPonyGirl` 套装 |
| `CompleteStageMission` | 公寓（`Mansion`）全任务 | `Costume` | `LzJailer` 套装 |
| `CompleteStageMission` | 购物中心（`ShoppingMall`）全任务 | `Costume` | `Cow` 套装 |
| `CompleteStageMission` | 服装店（`FashionShop`）全任务 | `Costume` | `WildBeast` 套装 |

---

## 3. 其它系统机制与任务创作边界

### 3.1 对话系统（无原生短信/手机聊天）

- **能力范围**：原版 `MConversation` 体系**仅支持店员购物对话**（`FashionClerk` 服装店店员、`AdultShopClerk` 成人用品店员），节点类型分 `Message`、`Dialog`（按钮选项）、`ConditionalBranch`（仅支持 `HadBasket` / `EnoughRpBasket` / `DontHaveClothesInBasket`）、`EndMessage`，触发事件仅限 `ReturnBasket` 与 `BuyBasket`。
- **关键边界**：**原版游戏没有 SMS 短信、手机聊天或通用剧情对话引擎**。若自定义任务需要剧情播报或模拟手机指令，需依赖 HUD 浮动提示栏（`MessagePanelView`，最多同时显示 5 条，支持 `Caution` / `Log` / `RankUp` / `DroneMissionComplete` 4 种样式）或自定义 Mod UI。

### 3.2 性交互与绝顶系统

- **开启门槛**：`SexManager.IsActiveSex()` 要求两项同时成立：
  1. 系统选项未禁用性内容（`SexDisable == false`）；
  2. 玩家已解锁并开启 Rank 7 被动技能 **`SkillType.Sex (22)`**。
- **NPC 追踪限制**：同一时间全图至多只有 **1 名 NPC** 能进入 `TraceSexPlayer` 状态追踪玩家（由 `SexManager.TryRegisterTrace` 单槽锁定）。
- **体位与退出副作用**：仅支持两种体位（`SexType.StandBack` 背后站立、`SexType.Kijoui` 骑乘位）。**重要 caveat**：结束性交互（`DeActiveSex`）时会直接从场景移除并销毁参与的 NPC 实例，任务脚本切勿在性交互结束后继续引用同一 NPC 句柄。
- **绝顶、机械活塞与双性**：`PlayerEcstasyController` 驱动绝顶槽累积、潮吹与高潮事件广播（手铐高潮冷却期间会暂停累积）；`PistonMachineController` 驱动机械活塞往复；`FutanariController` 控制双性形态显示、排尿粒子挂载与射精判定。

### 3.3 声音传播与 NPC 听觉

音效同时承担**环境表现**与 **NPC AI 听觉输入**两类职责，二者边界必须严格区分：

#### 玩家声音触发 NPC 异常度（`PlayerSoundEvent` → `NpcStrangenessManager.OnPlayerSound`）
- **监听半径与衰减**：固定监听半径 **`2.0 米`**（三维欧氏距离），衰减系数为 `Clamp01((2.0 - dist) × 0.5) × NPC状态通用倍率`。
- **有效发声类型与基础增量**（其它音效如换衣、丢衣、心跳、排尿等**不会**经由此事件增加异常度；振动器持续噪音由独立的距离感知逻辑处理）：

| 触发音效 (`SeType`) | 基础异常度增量 | 是否受 `ReduceFootStepSound` 减噪影响 |
|---|---:|---|
| `FootStepHeel` / `FootStepHeelJog` / `FootStepHeelCrouch` / `FootStepSneaker` / `FootStepSneakerJog` | `0.05` | 是（乘 `max(0, 1 + 强化总值 × 0.01)`） |
| `Barefoot`（赤脚） | `0.02` | 是（同上；比穿鞋安静 60%） |
| `Kuchu`（水声/粘液声）、`Shiofuki`（潮吹声） | `0.10` | 否 |
| `Piston`（机械活塞） | `0.02`（小声模式）/ `0.10`（常规） | 否 |

- **听觉截断与完全免疫条件**：
  - **异常度上限截断**：单次声音增量受 `TurnNoisyLevel - 当前异常度` 限制，**声音本身不会把 NPC 异常度推超 `TurnNoisyLevel`**（即声音可诱发 NPC 警觉/回头，不能绕过视觉直接判暴露）。
  - **完全忽略声音的 NPC 状态**：佩戴耳机（`IsHeadSet`）、处于 `TraceSexPlayer`、隐藏的门铃 NPC、处于 `IgnorePlayerNoisyTime > 0` 冷却、已直接目击玩家（`PlayerSearcher.IsPlayerFound`）、或已进入 `GameOver`。

#### 音量/消音区域的真实作用
- `SoundVolumeAreaController` 调控指定 `AudioSource` 音量平滑过渡；
- `SoundCancelAreaController` 仅按距离衰减写入 `NpcStateModel.SoundCancelAreaScale`，且该值**仅作用于 NPC 自身扬声器音量**（听玩家耳中的 NPC 声音变轻），**绝不阻断或削弱 NPC 的 AI 听觉**。任务与地图设计切勿指望用消音区制造“静音潜行区”。

### 3.4 相机、视野雾效与 UI 面板

- **视角模式**：第一人称（`FPCameraController`）与第三人称（`TPCameraController`，含防穿墙距离回拉）可切换；开启被动技能 `FixFps`（+20% RP）或 `FixTps`（+10% RP）会锁定对应视角。
- **眼罩视野压缩**：`VisibilityFogController` 在佩戴眼罩时动态收缩摄像机远裁剪面并启用强近距雾效；开启 `HideStrangeUi` 被动技能（+30% RP）会隐藏 NPC 异常度 UI。
- **UI 面板管理**：运行时面板路由与栈式开关由 **`InGameUiManager`**（`Open` / `PushBasePanel` / `PopBasePanel`）和 `BasePanelView` 统一管理（`UiPanelManager` 为空壳预留类，实际未使用）。
- **实时提示与导航组件**：`MessagePanelView`（最多 5 条浮动提示）、`CompassView`（目标方向罗盘，无人机/掉落物可注册指向）、`NpcDirectionPanelView`（NPC 方位指示，需被动技能 `NpcDirect`）、`HeartRatePanelView`、`LifePanelView`、`VibeStatePanelView`。

### 3.5 时间、昼夜、时间停止与存档边界

- **昼夜与天气边界**：原版**没有天气系统，也没有连续时钟/多时间段枚举**；昼夜仅为布尔状态 `IsDaytime`（白天/夜晚），在自宅床铺（`SleepSelectPanelView`：`Morning` / `Night`）手动切换。未解锁 `RankReleaseType.ExposeDaytime`（Rank 7）前，**白天禁止执行服装开合/露出操作**（提示 `log_cant_expose_by_daytime`）。
- **时间缩放 vs 时间停止**：
  - `TimeScaleManager` 控制全局暂停（`OpenPause`、`OpenTutorial`）及减速技能（`SlowAssistManager`）对 `Time.timeScale` 与 `fixedDeltaTime` 的缩放；
  - **时间停止（`TimeStop`，Rank 7 技能）** 通过 `SwitchTimeStop` 动作事件翻转 `IsTimeStop` 并广播 `TimeStopEvent`，定向冻结：NPC、车辆、自动门、便利店系统、电梯、扶梯、喷泉粒子、门铃门、洗衣机、时停关联音效，**同时冻结所有原版任务进度**。若场上已存在发现玩家的 NPC，除非开启 `Exhibitionism (21)` 或 `Sex (22)` 被动，否则禁止发动时停。
- **存档体系（Easy Save 3）**：
  - 6 种槽位类型（`SaveDataType`）：`Interrupt`（中断档）、`AutoSave`（自动档，最多 **3 档**）、`HomeSave`（自宅档）、`ManualSlot`（手动档，最多 **20 档**）、`System`（全局设置/统计）、`NewGame`。
  - **自动存档节点**：安全回家结算完毕与 GameOver 均会自动存盘；自定义任务若需在外出中途持久化自定义进度，应明确区分原版自动档与自定义任务状态。
- **`[运行时未静态覆盖]` 边界**：具体 Unity 场景中的光照烘焙、导航网格连通性、Collider 层掩码装配、预制体触发盒尺寸及 Animator 状态机过渡时长需结合实机或场景资产核实。

---

## 4. 任务创作高频游戏枚举速查

> 已剔除纯 UI 布局、内部渲染与局部动画层噪声枚举，保留任务策划与状态判定真正高频使用的核心枚举。

### 4.1 关卡、区域与难度

#### `StageType`（关卡类型，16 项）
| 值 | 名称 | 说明 | 值 | 名称 | 说明 |
|---:|---|---|---:|---|---|
| 0 | `Apart` | 自宅 | 8 | `BarberShop` | 理发店 |
| 1 | `TokyoStreet` | 东京街（测试） | 9 | `Laundry` | 自助洗衣房 |
| 2 | `None` | 无 | 10 | `Residence` | 住宅区 |
| 3 | `Suburbs` | 住宅街（测试） | 11 | `ShoppingMall` | 购物中心 |
| 4 | `Street` | 大街（测试） | 12 | `StationFront` | 车站前 |
| 5 | `City` | 站前（测试） | 13 | `Underpass` | 地下通道 |
| 6 | `Convenience` | 便利店 | 14 | `Park` | 公园 |
| 7 | `FashionShop` | 服装店 | 15 | `Mansion` | 公寓 |

#### `MissionAreaManager+Area`（任务区域，8 项）
`0=None`、`1=ResidenceCrossing`（住宅区路口）、`2=MansionEntrance`（公寓入口）、`3=MansionTopFloor`（公寓顶层）、`4=ConbiniRegiCounter`（便利店收银台）、`5=ParkCentral`（公园中央）、`6=ParkMaze`（公园迷宫）、`7=Bridge`（桥）

#### `DifficultType`（游戏难度，3 项）
`0=Casual`（休闲，GameOver 不扣未结算 RP）、`1=Easy`（简单）、`2=Original`（原版）

#### `SleepSelectPanelView+UntilType`（自宅切换昼夜目标，2 项）
`0=Morning`（白天）、`1=Night`（夜晚）

### 4.2 玩家状态、服装、暴露部位与性向

#### `PlayerStateModel+PlayerState`（玩家主状态，3 项）
`0=Idle`（常规）、`1=Bareta`（被发现）、`2=BaretaEscape`（被发现逃跑中）

#### `PlayerStateModel+SexualityType`（玩家性向，3 项）
`0=Normal`、`1=Flasher`（露出癖）、`2=Raper`（强迫）

#### `ClothesType`（外衣类型，3 项）
`-1=None`（裸）、`0=Coat`（大衣）、`1=Hoodie`（连帽衫）

#### `PlayerStateModel+ClothesState`（外衣开合状态，8 项）
`-1=None`、`0=CloseA`（全闭）、`1=OpenA1`（开前）、`2=OpenA2`（开上身）、`3=OpenA3`（连帽衫全露上身）、`5=DropClothes`（脱衣掉落）、`10=CloseB`（B 组闭合）、`11=OpenB1`（B 组露臀）

#### `ExposedBodyParts`（暴露部位位掩码，6 项）
| 值 | 名称 | 说明 |
|---:|---|---|
| 1 | `None` | 未暴露 |
| 2 | `Front` | 前部（下身前侧） |
| 4 | `Hip` | 臀部 |
| 8 | `Upper` | 上半身 |
| 16 | `Breast` | 胸部 |
| 32 | `All` | 全裸 |

#### `PlayerStateModel+HadObjectType`（手持物，3 项）
`-1=None`、`0=Basket`（购物篮）、`1=HoldInHandClothes`（手拿衣物）

#### `DroppedItemManager+DropItemType`（地图掉落物类型，10 项）
`-1=None`、`0=Coat`、`1=Hoodie`、`2=Basket`、`3=Pants`、`4=Bra`、`5=HandcuffKey`、`6=VibeRemocon`、`10000=DildoFloor`、`10100=DildoWall`

### 4.3 道具、成人玩具、涂装与交互

#### `MAdultGoodsType`（成人道具，11 项）
`0=AnalPlug`（肛塞）、`1=Vibrator`（振动器）、`2=EyeMask`（眼罩）、`3=Handcuff`（普通手铐）、`4=KeyHandcuff`（钥匙手铐）、`5=TimerHandcuff`（定时手铐）、`6=TitRotor`（乳头跳蛋）、`7=KuriRotor`（阴蒂跳蛋）、`8=PistonFuta`（双性活塞）、`9=PistonAnal`（后庭活塞）、`10=PistonPussy`（前穴活塞）

#### `VibrationModeType`（振动器档位，4 项）
`0=Off`、`1=Low`、`2=High`、`3=Random`

#### `BodyPaintType`（身体涂装，10 项）
`0=Inmon`、`1=Rakugaki`、`2=TattooDark`、`3=TattooFlower1`、`4=TattooFlower2`、`5=TattooLotus`、`6=TattooSatanism`、`7=TattooSlave`、`8=BodyOil`、`9=RubberSuit`

#### `SexType`（性交互体位，3 项）
`-1=None`、`0=StandBack`（背后站立）、`1=Kijoui`（骑乘位）

#### `InteractType`（场景设施交互类型，26 项）
| 值 | 名称 | 说明 | 值 | 名称 | 说明 |
|---:|---|---|---:|---|---|
| 0 | `None` | 无 | 13 | `Bed` | 床（切换昼夜） |
| 1 | `BuyClothes` | 购衣 | 14 | `PC` | 自宅电脑 |
| 2 | `OpenCurtain` | 拉试衣间帘 | 15 | `HandcuffKey` | 拾手铐钥匙 |
| 3 | `OpenBasketMenu` | 购物篮菜单 | 16 | `VibeRemocon` | 拾振动器遥控器 |
| 4 | `DroppedClothes` | 拾掉落衣物 | 17 | `SitChair` | 坐椅子 |
| 5 | `TalkFashionClerk` | 与服装店员对话 | 18 | `ElevatorCallButton` | 电梯呼叫按钮 |
| 6 | `BuyAdultGoods` | 买成人道具 | 19 | `UseDildo` | 使用放置的假阳具 |
| 7 | `TalkAdultGoodsClerk` | 与成人店员对话 | 20 | `OpenDoor` | 开/关门 |
| 8 | `BarberMenu` | 理发菜单 | 21 | `Toilet` | 厕所隔间 |
| 9 | `WasherMachine` | 洗衣机 | 22 | `Pinpon` | 按门铃 |
| 10 | `UseBuyMachine` | 自动售货机 | 23 | `ConbiniPutGoodsRegi` | 便利店结账放货 |
| 11 | `Closet` | 衣柜 | 24 | `ConbiniTakeGoods` | 便利店拿商品 |
| 12 | `Underwear` | 内衣交互 | 25 | `SexNpc` | 与追踪 NPC 性交互 |

### 4.4 动作与姿势技能

#### `ActionType`（核心玩家动作分组速查，共 116 项）
- **特殊/机制动作（-1..8）**：`-1=None`、`2=Pinpon`（按门铃）、`3=ConbiniTakeGoods`、`4=CrouchCry`、`5=EatMedicine`、`6=SadHandcuffAtMap`、`7=SwitchTimeStop`（发动/解除时停）、`8=SwitchPistonMachine`
- **穿脱/物品/设施动作（10000..10029）**：`10000=PickingCoat`、`10001=Pick`、`10002=Drop`、`10003=ChangeClothes`、`10004=DroppingClothes`、`10006/10007=Insert/ExtractAnalPlug`、`10009/10010=Into/TakeFromWasher`、`10011=UseBuyMachine`、`10012=DrinkWater`、`10013=PeeNormal`、`10014/10015=TakeOff/OnPants`、`10016/10017=TakeOff/OnBra`、`10019=AttachHandcuffs`、`10020=PutHandcuffsOnMap`、`10021/10022=Handcuffs/UnlockHandcuffsAtMap`、`10023=AttachEyeMask`、`10024=SwitchVibrator`、`10025=PickUpItem`、`10026/10027=SitDown/StandUp`、`10028/10029=PutDildoFloor/Wall`
- **假阳具使用动作（10030..10106）**：地板/墙面 × 前穴/后庭/口交 × 1–5 速及待机/高潮变体；`10100=PickDildo`、`10101=SitDildo`、`10102..10105=SitDildoPut/Pick/MoveAnal/MovePussy`、`10106=PickDildoWall`
- **可购姿势动作（50000..50022，与 `SkillType` 10000..10022 一一对应）**：
  `50000=GanimataWalk`、`50001=AhegaoDoublePiece`、`50002=HipShake`、`50003=GanimataHip`、`50004=KaikyakuFella`、`50005=Dogeza`、`50006=DogTintin`、`50007=IBalance`、`50008=WakimiseCrouch`、`50009=MituasiOnani`、`50010=Tebura`、`50011=PeeKaikyaku`、`50012=PeeDog`、`50013=ChikubiRotate`、`50014=OnaniYotuashi`、`50015=OnaniNeGanimata`、`50016=OnaniNormal`、`50017=NeKataashiage`、`50018=OnaniArmKuri`、`50019=OnaniSikoru`、`50020=GanimataKoshiHeko`、`50021=Haigure`、`50022=PeeStand`
- **姿势结束与性交互动作**：`60000=DogezaUpHead`、`60001=PoseEnd`、`100000=SexStandBack`、`100001=SexKijoui`

### 4.5 NPC 状态、外观与设施互动

#### `NpcStateModel+State`（NPC 主状态，8 项）
`0=Idle`（常规巡逻/待机）、`1=FoundStranger`（发现异常/暴露）、`2=TurnAround`（闻声/异样回头）、`3=FadeOut`（离场淡出）、`4=Stagger`（踉跄）、`5=Interact`（使用设施）、`6=WaitToken`（等待设施槽位）、`7=TraceSexPlayer`（追踪玩家进入性交互）

#### `NpcStateModel+FixedType`（固定点位 NPC 类型，11 项）
`0=None`、`1=Car`、`2=Talk`、`3=SitWork`、`4=SitTalk`、`5=SitSleep`、`6=SitBook`、`7=SitSumaho`、`8=StandSumaho`、`9=Pinpon`、`10=Conbini`

#### `NpcAvatarComponent+AvatarType`（NPC 性别/年龄外观，6 项）
`0=NewFemale`、`1=NewMale`、`2=NewOji`（大叔）、`3=NewOba`（大婶）、`4=PreviousFemale`、`5=PreviousMale`

#### `RouteInteractType`（NPC 路点设施交互，15 项）
`0=None`、`1=BuyMachine`、`2=Escalator`、`3=Chair`、`4=StandSmartphone`、`5=ConbiniShinadashi`（补货）、`6=ConbiniRegiScan`（收银）、`7=Elevator`、`8=MansionPostReceive`（取信）、`9=ConbiniProductPick`、`10=ConbiniRegiCustomer`、`11=LookBoard`、`12=Toilet`、`13=FashionShopRoomWait`、`14=CoinLaundry`

#### 场景关键设施状态（`ElevatorState` / `WasherMachineController+State`）
- **电梯状态**：`0=StopDoorClose`、`1=StopDoorOpen`、`2=DoorOpening`、`3=DoorClosing`、`4=Moving`
- **洗衣机状态**：`0=Idle`、`1=Washing`、`2=FinishWash`

### 4.6 任务分类、Buff 来源与存档类型

#### `MissionType`（7 项）与 `MissionCategoryType`（7 项）
- **`MissionType`**：`0=Time`、`1=Condition`、`2=Continue`、`3=All`、`4=Count`、`5=Drone`、`6=Random`
- **`MissionCategoryType`**：`0=Basic`、`1=Yuru`、`2=Map`、`3=Drone`、`4=Area`、`5=Futanari`、`6=Pee`

#### `BuffSourceType`（关键 RP/状态 Buff 来源分组，共 70 项）
- **穿着与暴露**：`3=Underwear`、`4=AdultGoods`、`5=Cosplay`、`6=Bra`、`7=Pants`、`10=ExposeParts`、`12=ClothesDistance`、`54=BodyPaint`
- **环境与NPC**：`8=Daytime`、`9=NearNpc`、`11=Light`、`50=Bareyasusa`、`51=BadVisible`、`56=InNpcSight`
- **任务与挑战**：`13..22=DroneMission1..10`、`23..31=FearLevel0..8`、`36=StageRpBonus`、`49=RandomMission`、`57..63=ContinuousAchieveBonus[Residence/Park/Convenience/StationFront/Mansion/ShoppingMall/FashionShop]`
- **道具与行为**：`37=Pee`、`38..42=Washer1..5Minutes`、`44=Invisible`、`45..47=TimerHandcuff1/3/5Minutes`、`52=NormalHandcuff`、`53=NormalHandcuffAtMap`、`68=EcstasyMotion`
- **被动技能与难度**：`1=PassiveContinueMission`、`2=FixFps`、`32=HideStrangeUi`、`33=NpcDirect`、`34=ContinueMission`、`35=NoFastTravel`、`43=MyPace`、`48=SkillCantDash`、`55=AutoSlow`、`64=DifficultyEasy`、`65=DifficultyCasual`、`66=DisableHideCostume`、`67=FixTps`

#### `SaveRapper+SaveDataType`（6 项）与 `MessagePanelView+MessageType`（4 项）
- **存档类型**：`0=Interrupt`、`1=AutoSave`、`2=HomeSave`、`3=ManualSlot`、`4=System`、`5=NewGame`
- **HUD 提示样式**：`0=Caution`、`1=Log`、`2=RankUp`、`3=DroneMissionComplete`
