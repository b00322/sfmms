# NPC 感知、警戒、发现与空间遮挡机制

> 本文面向自定义任务与地图场景设计，说明 NPC 的视觉与听觉判定、0–1 异常度累加与衰减公式、8 种 NPC 状态、被发现后的惩罚与 GameOver 结算条件，以及碰撞遮挡与站立/趴下姿态的真实边界。

---

## 1. 感知总览：可见、异常度、发现与 GameOver 是四个独立环节

设计任务和潜行路线时，必须把以下四个环节严格分开，不能互相替代：

1. **视觉可见（`IsPlayerFound`）**：单个 NPC 的视野触发体与射线判定本帧能否看到玩家（二值 `true / false`）。
2. **异常度累积（`Strangeness`，范围 `0.0–1.0`）**：每个 NPC 独立维护 0–1 的异常度条，由暴露度、视线距离/角度系数、不适度、光照、声音、NPC 注意力与难度倍率共同驱动。
3. **发现反应（`FoundStranger`）**：某名 NPC 异常度顶满 `1.0` 且尚未记录过发现时，进入 3 秒惊讶反应并广播发现事件。
4. **玩家表现与失败结算（`PlayerBaretaState` / `GameOver`）**：是否扣生命值、是否触发 GameOver，取决于玩家当前被动技能、剩余生命值、所在场景（公寓豁免）以及时停豁免名单。

---

## 2. NPC 视觉感知与射线遮挡规则

### 2.1 视觉判定完整流程（`PlayerSearcher`）

每名 NPC 每帧更新感知时遵循以下顺序：

1. **空闲节流窗口**：当本帧既未发现玩家也未发现玩家丢下的异物（玩具等）时，NPC 会关闭感知触发子体并进入 **0.5–0.6 秒**（`0.5 + Random(0, 0.1)`）的空闲跳过窗口，到期后重新开启。这是性能优化节流，并非玩家“躲藏”状态。
2. **先异物、后玩家**：未处于节流窗口时，先执行异物检测（`ForForeignUpdate`），再执行玩家检测（`ForPlayerUpdate`）。
3. **玩家视觉的三重硬门禁**：必须**同时满足**以下三个条件，才会发射视线射线，否则本帧直接判定不可见（`IsPlayerFound = false`）：
   - 玩家处于至少一个盒形视野触发体（`Cube`）内；
   - 玩家处于球形视野触发体（`Sphere`）内；
   - 玩家位于 NPC 朝向的**前半球**（`Vector3.Dot(npcForward, playerPos - npcPos) > 0`）。
   - **关键推论**：NPC **严格背对玩家（`dot <= 0`）时，绝对无法通过视觉看到玩家**；只有处于前半球（含侧前方）时才可能被看到。进入触发体只是候选筛选，**不能穿墙发现**。
4. **双目标点射线（均不射头部）**：
   - 射线起点：NPC 眼睛锚点（`eye.position`）。
   - 最大射线距离：**`20.0 m`**（来自全局配置 `MaxFoundDist`）。
   - 触发器过滤：**忽略所有 `IsTrigger = true` 的碰撞体**，只有实体碰撞体（`IsTrigger = false`）才会阻挡视线。
   - **射线 1（条件触发）**：当玩家当前对 NPC 缓存的暴露部位包含 `Front`、`Upper` 或 `All` 任一项时，从 NPC 眼睛射向玩家的胸部/上身判定点（`StrangeSightPoint`）。若首个命中物体属于玩家根物体，立即判 `IsPlayerFound = true` 并结束。
   - **射线 2（必选兜底）**：若射线 1 未触发，或被障碍物挡住未命中玩家，则从 NPC 眼睛射向玩家的骨盆判定点（`Hip`）。首个命中物体属于玩家根物体时判 `IsPlayerFound = true`，否则为 `false`。

### 2.2 眼睛锚点、触发体范围与体型缩放

| 参数 | 基准值 | 说明与适用范围 |
|---|---|---|
| 站立眼睛锚点 | 局部 `(0, 1.427, 0.111)` m | 初始化时 `y` 会乘以该 NPC 的体型缩放系数（`AvatarSizeScale`），因此不同体型 NPC 的站立眼高会略有差异。 |
| 坐姿眼睛偏移 | 参考值 `(0, 1.05, -0.28)` m / 反向 `(0, 1.05, 0.28)` m | 坐姿（`IsSit`）时按 `AvatarSizeScale` 整体缩放并叠加在 NPC 根位置上；实际眼高随座椅高度与体型变化（实机采样值，跨地图需实机验证）。 |
| 门铃/探头姿势偏移 | 参考值 `(0, 0.05, 0.10)` m | 固定类型 `Pinpon` 时叠加在 NPC 头部骨骼位置上（乘以 `AvatarSizeScale`）。 |
| 视野候选触发体 | 球形世界半径约 **30 m**，盒形基准 1×1×1 经根缩放 30 倍 | 实例化时保持 30 倍缩放作为广域候选区；实际有效发现距离仍受 **20.0 m** 射线上限与前半球门禁约束。 |

### 2.3 视线遮挡层（Layer）规则

NPC 视线射线采用**排除法**（对排除位掩码按位取反后执行射线检测），即**凡不在排除名单内的实体碰撞体（非 Trigger）都会阻挡 NPC 视线**。

- **被排除（不挡 NPC 视线）的层**：
  - `PlayerBlocker`（Layer 14）
  - `Car`（Layer 18）
  - `SpermCollider`（Layer 23）
  - `XRayLevel`（Layer 27）
  - `IgnorePeeParticle`（Layer 28）
  - 以及未定义层名 `"Coat"` 溢出产生的空名位（Layer 31）
- **参与遮挡（会挡 NPC 视线）的常见层**：
  - `Default`（Layer 0）、`Level`（Layer 20）、`NpcSightBlocker`（Layer 16）等，只要物件挂有启用的非 Trigger 碰撞体且位于眼→目标点连线上，即阻挡 NPC 视线。
- **实用遮挡技巧**：
  - **挡人但不挡 NPC 视线**（如透明玻璃墙、空气墙）：将阻挡移动的碰撞体放在 `PlayerBlocker`（Layer 14），同时不给玻璃外观挂默认层实心碰撞体。
  - **挡 NPC 视线但不挡玩家第三人称镜头**：将视线遮挡碰撞体放在 `NpcSightBlocker`（Layer 16）。第三人称相机防穿墙射线排除了 `NpcSightBlocker`，而 NPC 视线射线未排除它，因此镜头可顺畅穿透但 NPC 看不透（使用前建议确认该层与玩家移动碰撞的交互，需实机验证）。

> **设计注意**：渲染透明（如磨砂玻璃、半透帘）与视觉遮挡完全独立。能否挡视线只看碰撞体的 Layer、启用状态、非 Trigger 属性以及几何是否截断眼睛到 `StrangeSightPoint` / `Hip` 的直线。

---

## 3. 异常度数值模型（`0.0–1.0`）

### 3.1 视线距离与方向系数（`CalcSightScale`）

当 NPC 看到玩家时，距离与朝向不会决定“能不能看见”，而是通过 `CalcSightScale`（`0.0–1.0`）剧烈影响异常度**上涨速度**：

- **距离基项**（使用玩家与 NPC 根位置的 3D 距离 `d`，单位米）：
  $$\text{distBase} = \text{clamp01}\left(1 - \frac{d - 4.0}{15.0}\right)$$
  - **4 m 以内不衰减**（`distBase = 1.0`）；**19 m 处衰减至 0**。
  - 注：关卡表中的 `StartSightScaleReduceDist` 字段在当前版本未被视线计算读取，不要用它推算各关卡视距差异。
- **水平方向点积**：取“NPC 头部 → 玩家头部”的**水平投影**单位向量，与 NPC 头部前向水平单位向量做点积并截断至 `[0, 1]`（前半球余弦权重，无硬角度截断）。
- **非待机近身加权（`prox`）**：
  - 当 NPC 处于 `Idle`（状态 0）时，`prox = 0`；
  - 当 NPC 处于**非 `Idle` 状态**（如交互、转身、踉跄等）时：
    $$\text{prox} = \left(\text{clamp01}(1 - 0.5 \cdot d)\right)^2$$
    即 2 m 内会大幅抬高侧向视角系数。
- **最终视线系数**（非线性高次幂）：
  $$\text{SightScale} = \left(\text{clamp01}(\text{dot} + \text{prox})\right)^5 \times (\text{distBase})^3$$
  - 推论：因为有 5 次方与 3 次方，**稍微偏离 NPC 正面或拉开至 10 m 以上，异常度增速会断崖式下降**；而在 4 m 内被正眼盯住时增速极快。

### 3.2 暴露度、不适度、光照与易发现度（`Bareyasusa`）

1. **易发现度（`Bareyasusa`）**：
   - `BaseBareyasusa = clamp(1.0 + Cosplay加成 + 强化效果AddBareyasusa / 100, 0.1, 3.0)`。
   - **光照系数（`lightScale`）**：
     - **白天**：固定为 **`1.0`**。
     - **夜间**：取 `clamp01(max(所处路灯光照之和, 关卡夜间基础光照比例))`。
       - 室内明亮关卡（公寓 `Apartment`、便利店 `Konbini`、服装店 `Fashion_shop`、购物中心 `Mall`）：夜间基础比例 = **`1.0`**（昼夜视线增速相同）；
       - 半明亮室外（车站前 `StationFront`、公寓楼 `Mansion`）：夜间基础比例 = **`0.7`**；
       - 昏暗室外（公园 `MyPark`、住宅区 `Residence`）：夜间基础比例 = **`0.5`**；
       - 无基础光关卡（地下通道 `Underpass` 等）：夜间基础比例 = **`0.0`**（离开路灯区几乎不涨视觉异常度）。
   - `Bareyasusa = lightScale * BaseBareyasusa`。

2. **暴露异常基值（`CalcExposeStrange`）**：
   - 依据 NPC 相对玩家朝向的水平点积划分正面（`dot >= 0.5`，约 ±60°）、背面（`dot <= -0.7`，约 ±45.6°）与后半球（`dot < 0`），结合玩家当前暴露部位采用以下基准值：
     - 露出前阴（`Front`）：`0.7`
     - 露出上身（正面看 `UpperFromFront` / 背面看 `UpperFromBack`）：`0.9` / `0.5`
     - 露出臀部（`Hip`）：`0.4`
     - 全裸（`All`）：`1.0`
   - 动作修正：`StrangerDegree = (expose * actionScale + actionAdd) * Bareyasusa * SightScale`（无动作时 `actionScale = 1.0, actionAdd = 0`）。

3. **不适度上限与增量（`MaxDiscomfort` / `AddDiscomfort`）**：
   - `CalcMaxDiscomfort` **不依赖距离**，仅按 NPC 相对玩家朝向的水平点积分为正面（`dot >= 0.7`，约 ±45.6°）、侧面（`-0.7 < dot < 0.7`）、背面（`dot <= -0.7`）三档，返回对应方向由服装、道具、技能与区域（`StrangeAreaManager`）共同缓存的不适上限。
   - 距离与角度衰减体现在增量上：`AddDiscomfort = MaxDiscomfort * Bareyasusa * SightScale`。
   - **仅靠不适度不会超过 `MaxDiscomfort`**：不适分支每帧增量被限制在 `MaxDiscomfort - 当前异常度` 以内。

4. **隐身状态（`IsActiveInvisible`）**：
   - 隐身激活时，强制将 `StrangerDegree` 与 `AddDiscomfort` 置为 `0`（完全免疫视觉暴露与不适），但**不会清零声音项 `Noisy`**——隐身状态下开振动器、排尿或近距离走动仍可引起 NPC 回头。

### 3.3 NPC 视觉累加、难度倍率、涂装限速与注意力分心

当 `IsPlayerFound == true` 且 NPC 未被脚本锁定跳过异常度更新时：

1. **难度双重倍率（`DifficultType`）**：

| 难度枚举 | 视觉增速倍率 `diffScale` | 视觉速率上限倍率 `diffCapScale` | 无涂装时最高视觉增速 | 满条最短耗时（无涂装） |
|---|---:|---:|---:|---:|
| `Casual` (0) / `Easy` (1) | **`1.5`** | **`0.3`** | `0.9 / s` | 约 1.11 秒 |
| `Original` (2) | **`4.0`** | **`1.0`** | `3.0 / s` | 约 0.33 秒 |

2. **人体彩绘涂装限速（`BodyPaintController.State`）**：
   - `NoActiveNoMaterial` (0) / `NoActive` (1)：基础上限 **`3.0 / s`**
   - `Start` (2，刚涂完)：基础上限 **`0.03 / s`**（极大拖慢被发现速度）
   - `FirstReduce` (3)：基础上限 **`0.1 / s`**
   - `SecondReduce` (4)：基础上限 **`0.3 / s`**
   - 实际单帧视觉增量封顶为：`基础上限 * diffCapScale * dt`。

3. **NPC 注意力分心倍率（`commonScale`）**：
   - 默认 `1.0`；睡眠状态（固定态 `SitSleep` 或座椅动作 `Sleep`）采用睡眠缩放 `StrangeAddScaleSleep`。
   - **重要边界**：以下分心低倍率**仅在 `当前异常度 < StrangeLookAt + 0.05` 时生效**（每名 NPC 初始化时随机掷出 `StrangeLookAt ∈ [0.3, 0.5]`）。一旦异常度越过该阈值，NPC 开始专注盯看玩家，分心倍率立即失效并恢复为 `1.0`：
     - **`0.05` 倍**：边走边看手机（`Idle` 且 `isSumahoWalk`，非固定 NPC 生成时有 10% 概率）、坐姿看书（`SitBook` / `ChairActionType.Book`）、坐姿看手机（`SitSumaho` / `ChairActionType.Smartphone`）、特定座椅交互阶段与交互类型（`RouteInteractType` 4 / 6）。
     - **`0.1` 倍**：固定聊天（`FixedType.Talk`）。
     - 注：站立看手机（`FixedType.StandSumaho`）未列入上述低倍率列表。
   - **异物分散注意**：若 NPC 正注视地上的丢弃道具（`NpcForeignObject`）且尚未转而注视玩家（`NpcLookPlayer`），本帧视觉增量再乘 **`0.5`**。

4. **视觉增量合并**：
   - 常规暴露/不适分支：
     $$\Delta_{\text{vis}} = \max\Big(\text{StrangerDegree} \cdot dt \cdot \text{diffScale} \cdot \text{commonScale},\ \text{clamp01}\big(\min(\text{AddDiscomfort} \cdot dt \cdot \text{diffScale} \cdot \text{commonScale},\ \text{MaxDiscomfort} - \text{cur})\big)\Big)$$
   - 门铃 NPC（`Pinpon`）特殊兜底：即使无暴露/不适，看到玩家也会按 `0.1 * dt * diffScale * commonScale` 涨至上限 `0.5`。
   - 最终限速后写入 `[0, 1]`，并将衰减冷却计数重置为 `120`。

### 3.4 听觉、噪声与回头机制（噪声无法直接触发发现）

听觉检测**不要求 `IsPlayerFound == true`**，玩家在 NPC 背后或墙后同样生效（未做墙壁隔音射线检查）：

- **免疫条件**：戴耳机的 NPC（`IsHeadSet == true`）**完全无视所有持续噪声与脚步事件**；处于 `IgnorePlayerNoisyTime > 0` 期间同样忽略噪声。
- **持续噪声（振动器与排尿，`CalcNoisy`）**：
  - 距离衰减：`clamp01((3.0 - dist) / 2.0)`（**1 m 内满值，3 m 处归零**）。
  - 声源强度：振动器低档 **`0.05/s`**、高档 **`0.08/s`**；排尿额外叠加 **`+0.03/s`**。
- **瞬态声响事件（脚步与动作，`OnPlayerSound`）**：
  - 仅在 NPC 未看到玩家、非追随态、未戴耳机且异常度未达 `TurnNoisyLevel` 时处理。
  - 距离衰减：`clamp01((2.0 - dist) * 0.5) * commonScale`（**2 m 处归零**）。
  - 声源基值：
    - 轻脚步 / **趴下移动**（SE 30）：**`0.02`** × 降噪强化系数；
    - 硬鞋/高跟鞋站立行走（SE 31）或奔跑（SE 95）：**`0.05`** × 降噪强化系数；
    - 特定开关/穿脱动作（SE 44）：`0.1`（轻动作标志时 `0.02`）；动作类 SE 1–8：`0.1`。
  - 注：当前版本 NPC 脚本内未将 `SoundCancelAreaScale` 乘入 `OnPlayerSound` 的听觉增量，任务设计请勿假定消音区必然屏蔽 NPC 听觉（需实机验证）。
- **核心硬上限——声音只能引发回头，不能直接判发现**：
  - 每名 NPC 初始化时会随机生成回头阈值 **`TurnNoisyLevel ∈ [0.4, 0.7]`**。
  - 所有持续噪声与脚步声的异常度增量都被硬截断至 **`TurnNoisyLevel - 当前异常度`**。
  - 当噪声把异常度推至 `>= TurnNoisyLevel` 且 NPC 尚未看到玩家时，NPC 切入 **`TurnAround`（状态 2）** 转身朝向声源——**必须回头后通过视觉射线看到玩家，异常度才会继续涨满至 `1.0`**。
  - 特殊触发：体液命中 NPC 皮肤（`IsJustHitSpermOnSkin`）也会直接把异常度推至 `TurnNoisyLevel` 并立即切入 `TurnAround`。

### 3.5 异常度冷却与衰减

- 每次异常度增加时，冷却计数器重置为 **`120` 次更新**。
- 当 NPC 处于 **`Stagger`（状态 4，被撞踉跄）** 或 **`TurnAround`（状态 2，回头查看）** 时，冷却计数器**暂停递减**；其余状态下每帧减 1，直至 `< 0` 后开始衰减。
- **每名 NPC 衰减速度随机**：初始化时从 **`[0.1, 0.4] / 秒`** 随机抽取（覆写默认值 `0.2 / s`），因此从满值归零需要 **2.5 秒至 10 秒**，任务时间节奏设计切忌按固定 5 秒卡死。

---

## 4. NPC 8 种状态与“被发现”后的完整结算链

### 4.1 NPC 状态枚举（`NpcStateModel.State`）

| 枚举值 | 状态名 | 行为要点与警戒相关规则 |
|---:|---|---|
| 0 | `Idle` | 常规巡逻/待机；`CalcSightScale` 无 2 m 近身方向加权。 |
| 1 | `FoundStranger` | 发现玩家（3 秒惊讶反应）；期间非坐姿以 200°/s 转向玩家；退出时异常度清零，但 `IsAlreadyFoundStranger` 保持 `true`（本轮不再二次触发发现）。 |
| 2 | `TurnAround` | 听到声音/被异物或体液吸引后回头；期间暂停异常度衰减冷却。 |
| 3 | `FadeOut` | 离开视野/回收淡出。 |
| 4 | `Stagger` | 与玩家碰撞踉跄；期间暂停异常度衰减冷却。 |
| 5 | `Interact` | 与场景设施交互（椅子、便利店、电梯、试衣间、洗衣房、厕所等）。 |
| 6 | `WaitToken` | 排队等待设施交互令牌。 |
| 7 | `TraceSexPlayer` | 追随并侵犯玩家（需被动技能 `Sex` 激活且满足额外前置条件）。 |

### 4.2 从异常度满 1.0 到 GameOver 的精确判定链

```text
NPC 异常度 >= 1.0 且 !IsAlreadyFoundStranger
  └─> NPC 切入 FoundStranger，锁定 IsAlreadyFoundStranger = true，播放惊讶动画
        ├─ [动画事件 OnAnimBaretaSound] 播放惊讶音效 + 延迟 0.6 秒广播 FoundStrangerEvent
        │     └─> PlayerController.OnFoundStrangerEvent(foundNpc)：
        │           ├─ 若激活被动技能 Exhibitionism(21) 或 Sex(22) ──> 直接返回（无 Bareta、不扣血、不 GameOver）
        │           ├─ 若 foundNpc 在时停满警戒豁免名单内 ──────────> 直接返回（豁免）
        │           ├─ 若已处于 PlayerBaretaState ───────────────────> 不重复触发
        │           ├─ 若激活被动技能 AutoBaretaSlow(12) ────────────> 等待慢动作结束（最长 10 秒）后再执行下步
        │           └─ 切入 PlayerBaretaState（强制看向发现者），并延迟 0.8 秒扣 1 点 PlayerLife
        │                 └─> GameStateChecker 每帧轮询：
        │                       ├─ 若 (PlayerLife <= 0 || PlayerMental <= 0) 且 当前场景 != Apartment(0)
        │                       │     ──> 置 IsGameOver = true，广播 GameOverEvent ──> GameOverController 失败结算
        │                       └─ 若未 GameOver（例如剩余 PlayerLife > 0 或在公寓内）
        │                             ──> PlayerBaretaState 停留 2.0 秒后自动恢复 Idle
        │
        └─ [NPC 自身 3.0 秒计时结束]
              ├─ 同时满足：非固定 NPC、非坐姿、AvatarType == NewMale(1)、非受限交互、
              │  当前未在性事件、技能 Sex(22) 激活、且无其他追随者
              │     ──> 切入 TraceSexPlayer(7) 追击玩家
              └─ 否则 ──> 若发现前在 Interact 则返回 Interact，否则返回 Idle（同时自身异常度归零）
```

### 4.3 容易误解的失败与豁免边界

1. **GameOver 的真正条件**：不是“被发现就立刻 GameOver”，而是 **`GameStateChecker` 检测到 `PlayerLife <= 0` 或 `PlayerMental <= 0` 且当前不在公寓（`StageType.Apartment = 0`）**。默认 `PlayerLife = PlayerMaxLife = 1`，所以未开免死技能时被发现后约 `0.6s + 0.8s = 1.4s`（外加惊讶动画到音效事件的帧时间）会触发 GameOver。
2. **精神力归零同样直接触发 GameOver**：在非公寓场景中，即使从未被任何 NPC 看到，只要 `PlayerMental <= 0` 也会直接触发 GameOver 结算。
3. **公寓绝对安全**：在 `StageType.Apartment`（值 `0`）内，`GameStateChecker` 不会触发 GameOver。
4. **免死技能与追随条件**：
   - `SkillType.Exhibitionism`（ID `21`）与 `SkillType.Sex`（ID `22`）均可完全豁免被发现时的 `PlayerBaretaState`、生命扣除与 GameOver；
   - 只有 `SkillType.Sex`（ID `22`）允许男性普通巡逻 NPC（`AvatarType == NewMale`、非固定、非坐姿）在 3 秒后转为 `TraceSexPlayer` 追击，且全场同时最多一名追随 NPC。
5. **失败结算内容（`GameOverController`）**：触发 `GameOverEvent` 后会重置当前进行中的任务（`MissionManager.ResetMission`）、回收掉落衣物/道具（`DroppedItemManager.Collect`）、将 `PlayerLife` 重置为 `1`、执行存档（`SaveManager.Save`），并通过第三人称镜头（带半径 `0.025 m` 的防穿墙检测）播放沮丧与逃跑演出（`PlayerBaretaEscapeState`）并弹出失败面板。
6. **关于报警 / 通缉与警察 NPC**：NPC 数据中虽有 `IsPolice` 标志（部分男性外观生成时会置 `true`），但在当前版本原生逻辑中没有任何警戒、报警或通缉系统读取该字段。任务设计不可假设“被发现会招来警察增援”。

---

## 5. 玩家姿态（站立 / 趴下）与空间通行、遮挡参数

游戏基础姿态只有**站立**（`IsCrouch = false`）与**趴下**（`IsCrouch = true`），不存在第三种独立“蹲伏”动作。

### 5.1 站立与趴下的真实差异

| 维度 | 站立（`IsCrouch = false`） | 趴下（`IsCrouch = true`） | 说明与验证状态 |
|---|---|---|---|
| 移动速度 | 走 `1.1` / 忍耐走 `0.63` / 跑 `2.4` m/s | `0.6` m/s | 机制确认（全局配置）。 |
| 主碰撞体（CC 与根胶囊） | 高 `1.6 m`、半径 `0.2 m`、中心 `y = 0.8 m` | **完全不变**（仍高 `1.6 m`、半径 `0.2 m`） | 实机探针确认（单体型）；原生无趴下碰撞体缩高逻辑，**0.60 m 低矮洞口在原生环境下无法钻过**。 |
| 头部注视碰撞体（`HeadCheckCollider`） | 相对根高约 `1.269 m` | 相对根高约 `0.411 m` | 随头部骨骼移动；仅用于目光对视射线识别（`LookAtController`），**不是低处起身顶头检查**。 |
| NPC 视线射线目标点 | 射向站立高度的 `StrangeSightPoint` 与 `Hip` | 目标骨骼点随趴下大幅贴近地面 | 低矮实心掩体（如书桌挡板、柜台）可截断 NPC 视线射线，从而实现“趴下藏在掩体后”（精确掩体安全高度需实机验证）。 |
| 脚步声噪声 | 硬鞋/高跟走或跑触发 SE 31/95（基值 `0.05`） | 强制降级为轻脚步 SE 30（基值 `0.02`） | 机制确认；趴下移动可降低 60% 脚步警戒贡献。 |

### 5.2 NPC 物理与寻路通行参考尺寸

| 参数 | 数值 | 任务与地图设计含义 |
|---|---:|---|
| NPC 物理胶囊 | 半径 `0.10 m`，高 `1.60 m` | NPC 实体占位宽度约 `0.20 m`。 |
| NPC 寻路代理（`NavMeshAgent`） | 半径 `0.15 m`，高 `2.00 m` | 仅代表运行时代理参数，实际可达区域以 NavMesh 烘焙结果为准；通行区域掩码为 `7`（仅走 Area 0–2）。 |
| 跨层移动 | `AutoTraverseOffMeshLink = false` | 电梯/扶梯由专用交互脚本控制，不依赖自动 OffMeshLink。 |
| NPC 头顶防踩挡板 | 位于 `y = 1.847 m`，厚 `0.071 m` | 防止玩家站到 NPC 头顶。 |
| 玩家步高与坡度（实机采样） | `stepOffset = 0.2 m`，`slopeLimit = 45°` | 实机单体型采样值，自定义台阶高度建议留出余量并实机验证。 |

---

## 6. 自定义任务设计高频避坑清单

1. **不要设计“原生钻低矮暗道”任务目标**：原生趴下不缩小 `CharacterController`（保持 `1.6 m` 高），除非地图加载插件显式开启并验证了碰撞体缩高与低处起身保护，否则低矮通道（如 `0.6 m`）会导致任务卡死。
2. **用实心掩体做潜行时，务必区分“挡视线”和“挡人”**：
   - 只靠外观半透明/实体无法推断遮挡，必须确认掩体具备非 `PlayerBlocker` 层的非 Trigger 碰撞体；
   - 趴下藏在低矮掩体后能否避开 `StrangeSightPoint` 与 `Hip` 两条射线，在不同楼层夹层俯视角度下**必须实机验证**。
3. **不要指望噪音直接判任务失败**：振动器（3 m 内）、排尿（3 m 内）或脚步声（2 m 内）最多把 NPC 异常度涨到 `TurnNoisyLevel`（`0.4–0.7`）并令其回头；如果玩家躲在 NPC 回头后仍被墙体遮挡的位置，不会触发发现。
4. **注意 19 m 衰减与 20 m 视距上限**：超过 `19 m` 时 `CalcSightScale` 已归零（视觉增速为 `0`），超过 `20 m` 时射线本身不再命中。高空挑空或长走廊布局中，将关键暴露点放在 `4–12 m` 且面向 NPC 前半球才有明显紧张感。
5. **警惕“高难度 vs 低难度”的 3.3 倍速度落差**：`Original` 难度下无涂装视觉增速上限是 `3.0 / s`（正面贴脸约 0.33 秒即暴露），而 `Casual / Easy` 被上限锁在 `0.9 / s`（至少 1.11 秒）；如果任务要求“在 NPC 视野边缘坚持 N 秒”，务必按不同难度和是否使用 BodyPaint 分别评估（需实机验证）。
6. **警惕 NPC 警戒冷却的随机性**：单名 NPC 的异常度归零时间在 `2.5–10 秒` 之间随机分布（外加约 120 帧冷却，且回头/踉跄期间暂停冷却），不要围绕“精准 5 秒消警”设计强时序机制。
7. **被同一名 NPC 发现只能触发一次**：NPC 退出 `FoundStranger` 后异常度归零，但 `IsAlreadyFoundStranger` 永久保持 `true`；在开启 `Exhibitionism` / `Sex` 免死技能的自定义任务中，已被发现过的 NPC 不会再次触发 `FoundStrangerEvent`。
8. **区分昼夜与场景光照基准**：便利店、服装店、购物中心夜间光照基线仍为 `1.0`，改夜间并不能降低暴露风险；只有公园、住宅区（`0.5`）或地下通道（`0.0`）的夜间阴影区才会显著降低视觉增速。
