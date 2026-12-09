import type { Project } from './contracts';
import { dictionaries } from './dictionaries';
import type { ExportArtifact } from './mission-backend';
import type { ValidationContext, ValidationIssue, ValidationTarget } from './mission-validator';
import { actionOptions, getOutfitPresets } from './outfit-presets';
import {
  compileV2Project,
  isV2HandcuffDuration,
  v2HandcuffTypes,
  v1ToV2ConditionTokenMap,
  v2CoatStates,
  v2ConditionPrefixes,
  v2ConditionSimpleTokens,
  v2ExposedParts,
  v2Locales,
  v2VibratorModes,
} from './v2-code-backend';
import type { V2ActionItem } from './v2-contracts';
import { getV2Extensions, getV2NodeConfig } from './v2-model';

const labelPattern = /^\s*([A-Za-z_]\w*)\s*:\s*$/;
const quotePattern = /"(?:\\.|[^"\\])*"/g;
const commentPattern = /"(?:\\.|[^"\\])*"|#.*$/g;
const reference = /\b(CreateThread|Create(?:Event)?Listener(?:Local)?|CallFunction|Goto)\s*\(\s*"([^"]+)"/g;
const vocabulary = /原生|检查点|监听|机制|阈值|换图|Goto|判定|枚举|接口|脚本|内部|坐标|半径|百分之|九十九/;
const withoutComments = (line: string) => line.replace(commentPattern, token => token.startsWith('#') ? '' : token);
const withoutStrings = (line: string) => line.replace(quotePattern, token => ' '.repeat(token.length));

function badLocale(value: unknown): boolean {
  return typeof value !== 'string' && (!value || typeof value !== 'object' || Array.isArray(value) ||
    !Object.keys(value).length || Object.entries(value).some(([key, text]) =>
      !v2Locales.some(locale => locale === key) || typeof text !== 'string'));
}

function inspectMeta(value: unknown, path = 'meta.json'): string[] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => {
    const location = path + '.' + key;
    return key === 'title' || key === 'description'
      ? badLocale(child) ? [location + ' 仅接受字符串或 Ja/En/Sc/Tc/Ko 语言对象。'] : []
      : inspectMeta(child, location);
  });
}

export function validateV2Artifacts(artifacts: readonly ExportArtifact[], nodeSources = new Map<string, { trackId: string; uid: string }>()): ValidationIssue[] {
  const files = artifacts.filter(file => file.fileName.endsWith('.code')).map(file => ({
    ...file, lines: file.content.split(/\r?\n/).map(withoutComments),
  }));
  const issues: ValidationIssue[] = [];
  const labels = new Set<string>();
  const entries = new Map<string, string>();
  const guarded = new Set<string>();
  const objectKinds = new Map<string, string>();
  for (const file of files) {
    file.lines.forEach(line => {
      const label = labelPattern.exec(line);
      if (label) labels.add(label[1]);
      for (const [, fn, target] of line.matchAll(reference)) {
        if (fn.startsWith('Create')) entries.set(target, fn);
      }
      for (const [, field] of withoutStrings(line).matchAll(/_save\.(\w+)\s*==\s*null/g)) guarded.add(field);
      const binding = /\b(\w+)\s*=\s*Create(Area|Zone|InteractArea|ListenerLocal|Listener)\s*\(/.exec(withoutStrings(line));
      if (binding) objectKinds.set(binding[1], binding[2]);
    });
  }

  function report(file: string, line: number, message: string, severity: ValidationIssue['severity'] = 'error', tag?: string) {
    const source = [...nodeSources].find(([id]) => tag?.startsWith(id + '_'))?.[1];
    issues.push({ id: JSON.stringify([file, line, message]), code: 'V2_CODE', severity, message,
      location: line ? file + ' · 第 ' + line + ' 行' : file,
      target: source ? { kind: 'checkpoint', ...source } : { kind: 'project' } });
  }

  for (const file of artifacts.filter(item => item.fileName === 'meta.json')) {
    try {
      for (const message of inspectMeta(JSON.parse(file.content))) report(file.fileName, 0, message);
    } catch {
      report(file.fileName, 0, 'meta.json 必须是有效 JSON。');
    }
  }
  const seen = new Set<string>();
  for (const { fileName, lines } of files) {
    let tag: string | undefined;
    let parentDepth = 0;
    let opens = false;
    let prevStage = -100;
    let threadStarted = false;
    let firstBodyLine = false;
    const conditionals = new Set<number>();
    lines.forEach((line, index) => {
      const code = withoutStrings(line).trim();
      const trimmed = line.trim();
      if (!trimmed) return;
      const problem = (message: string, severity?: ValidationIssue['severity']) => report(fileName, index + 1, message, severity, tag);
      const depth = /^\t*/.exec(line)![0].length;
      if (/^\s* /.test(line)) problem('请只使用 Tab 缩进。');
      const definition = labelPattern.exec(line);
      if (definition) {
        const parent = tag;
        if (depth || /^\s/.test(line)) report(fileName, index + 1, '标签必须顶格。', 'error', parent);
        tag = definition[1];
        if (seen.has(tag)) problem('重复标签 ' + tag + '。');
        seen.add(tag);
        parentDepth = 0;
        opens = true;
        firstBodyLine = true;
        conditionals.clear();
        return;
      }
      if (!depth && tag) tag = undefined;
      if (depth > parentDepth + 1 || (depth > parentDepth && !opens)) problem('缩进跳跃或上一行无法开启代码块。');
      const continuation = /^else(?:if)?\b/.test(code);
      for (const level of conditionals) if (level > depth || (!continuation && level === depth)) conditionals.delete(level);
      if (continuation && !conditionals.has(depth)) problem('else/elseif 必须与配对的 if 对齐。');
      if (/^if\s/.test(code)) conditionals.add(depth);
      if (/^else\b/.test(code)) conditionals.delete(depth);
      parentDepth = depth;
      opens = /^(?:if|elseif|else|while|for|repeat)\b/.test(code);
      const entry = tag ? entries.get(tag) : undefined;
      if (firstBodyLine && entry === 'CreateThread' && !/^\w+\s*=\s*_this$/.test(code)) problem('线程入口首行必须保存 _this。');
      firstBodyLine = false;
      if (entry?.includes('Listener') && /\bCreateListenerLocal\s*\(/.test(code)) problem('监听回调内禁止创建局部监听器，请跳转到独立的 _arm 标签。');
      if ((entry || tag?.endsWith('_arm')) && /^return\b/.test(code)) problem('线程或监听器直接入口禁止 return。');
      if (/\(\s*$/.test(code)) problem('函数参数必须写在同一行。');
      let parentheses = 0;
      for (const char of code) {
        if (char === '(') parentheses++;
        if (char === ')') parentheses--;
        if (parentheses < 0) break;
      }
      if (parentheses) problem('括号未配对。');
      if (/&&|\|\|/.test(code) && /(?:==|!=|\bis|\bnot)\s*null\b/.test(code)) problem('空值判断须拆成独立的 if。');
      if (/\bSetStage\s*\(/.test(code)) prevStage = index;
      const position = /\bSetPlayerPosition\s*\(\s*(.*)/.exec(code);
      if (position) {
        if (!/^(?:\w+\s*=(?!=)|\))/.test(position[1])) problem('SetPlayerPosition 必须使用命名参数。');
        if (index - prevStage <= 3) problem('SetStage 后须跨帧确认地图再设置位置。');
      }
      if (/\bCreateThread\s*\(/.test(code) && !depth) threadStarted = true;
      if (threadStarted && /\bCreate(?:MissionPanel|MessengerChat|Text|Condition|Listener)\s*\(/.test(code)) problem('长期对象必须在 CreateThread 前创建。');
      if (/\bCreateNPC\s*\(/.test(code) && /\brotation\s*=\s*Vector\s*\(/.test(code)) problem('NPC 朝向必须使用 Quaternion。');
      if (/\bDropItem\s*\(\s*(?:itemtype\s*=\s*)?"Water"/.test(line)) problem('DropItem 禁止使用 Water。');
      for (const match of withoutStrings(line).matchAll(/(?<![\w.])LockHandcuffs\s*\(/g)) {
        const args = line.slice(match.index + match[0].length);
        const type = /(?:^|,)\s*handcuffstype\s*=\s*("[^"]*"|[^,)]+)/.exec(args)?.[1].trim();
        if (!v2HandcuffTypes.some(value => type === '"' + value + '"')) {
          problem('LockHandcuffs 的 handcuffstype 必须为 Handcuff、KeyHandcuff 或 TimerHandcuff。');
        }
      }
      const coat = /\bSetCoatState\s*\((.*)/.exec(line);
      if (coat && [...coat[1].matchAll(quotePattern)].some(([value]) => !v2CoatStates.includes(value.slice(1, -1)))) {
        problem('SetCoatState 使用了不支持的外套状态。');
      }
      const vibe = /\bSetVibrator\s*\(\s*([^)\s]+)\s*\)/.exec(line);
      if (vibe) {
        const arg = vibe[1];
        if (arg.startsWith('"') && arg.endsWith('"') && !v2VibratorModes.some(mode => mode === arg.slice(1, -1))) {
          problem('SetVibrator 仅支持 Off/Low/High/Random 或整数 0～3。');
        } else if (/^-?\d*\.\d+$/.test(arg)) {
          problem('SetVibrator 数值档位须为整数 0～3 或字符串 Off/Low/High/Random，小数会被截断。');
        }
      }
      for (const [token] of line.matchAll(quotePattern)) {
        const inner = token.slice(1, -1);
        for (let i = 0; i < inner.length; i++) {
          if (inner[i] === '\\' && i + 1 < inner.length) {
            if (!'"\\nr'.includes(inner[i + 1])) {
              problem('字符串包含 V2 解析器不支持的转义符 \\' + inner[i + 1] + '（仅支持 \\"、\\\\、\\n、\\r）。');
              break;
            }
            i++;
          }
        }
      }
      for (const [, variable] of code.matchAll(/\b(\w+)\.Check\s*\(/g)) {
        if (/^(?:Area|Zone|Listener)/.test(objectKinds.get(variable) ?? '')) problem(variable + ' 不支持 Check()。');
      }
      for (const [, fn, target] of line.matchAll(reference)) if (!labels.has(target)) problem(fn + ' 引用了未定义标签 ' + target + '。');
      for (const [, field] of code.matchAll(/_save\.(\w+)\b/g)) {
        if (!guarded.has(field)) problem('_save.' + field + ' 首次使用前须检查 null。');
      }
      if (/\bMoveNPC\s*\(/.test(code)) problem('请用 AddWaypoint 等 NPC 实例方法安排移动。');
      if (/\b_result\s*=\s*Create(?:Area|Zone|InteractArea|NPC|Condition|Text|MissionPanel|MessengerChat)\s*\(/.test(code)) {
        problem('禁止通过脚本函数 _result 返回 Create* 引擎对象（函数返回时 _result 作用域销毁会立刻释放对象），请在 _arm 标签内直接创建。');
      }
      if (/CreateListenerLocal\s*\(.*\bgauge\s*=/.test(code)) problem('gauge 参数只会传入局部变量。', 'warning');
      const condition = /\bCreateCondition\s*\(\s*"([^"]*)"/.exec(line)?.[1];
      if (condition) {
        if (condition.split('[').length !== condition.split(']').length) problem('CreateCondition 的方括号未配对。');
        if (condition.split('(').length !== condition.split(')').length) problem('CreateCondition 的圆括号未配对。');
        for (const rawSegment of condition.match(/[^[\](),!]+/g) ?? []) {
          const segment = rawSegment.trim();
          if (!segment) continue;
          const cmp = /^([^=!<>]+?)(?:\s*(==|!=|>=|<=|>|<)\s*(.*))?$/.exec(segment);
          if (!cmp) {
            problem('CreateCondition 包含无效条件片段「' + segment + '」。');
            continue;
          }
          const token = cmp[1].trim();
          const op = cmp[2];
          const rhs = cmp[3]?.trim();
          if (op && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(rhs ?? '')) {
            problem('CreateCondition 比较值无效「' + segment + '」。');
          }
          if (v1ToV2ConditionTokenMap[token]) {
            problem('CreateCondition 使用了 V1 条件名「' + token + '」，V2 须改用「' + v1ToV2ConditionTokenMap[token] + '」。');
          } else if (v2ConditionSimpleTokens.some(item => item === token)) {
            continue;
          } else {
            const prefix = v2ConditionPrefixes.find(item => token.startsWith(item));
            if (!prefix) {
              problem('CreateCondition 包含 V2 不识别的条件令牌「' + token + '」。');
            } else {
              const suffix = token.slice(prefix.length);
              if (!suffix) problem('CreateCondition 前缀条件「' + token + '」缺少后缀值。');
              else if (prefix === 'Exposed_' && !v2ExposedParts.some(part => part === suffix)) {
                problem('CreateCondition 包含无效的 Exposed_ 部位「' + suffix + '」。');
              } else if (/^(?:MissionCompleted_|DroneMissionCompleted_|MissionCurrCompleted_)$/.test(prefix) && !/^\d+$/.test(suffix)) {
                problem('CreateCondition 任务完成条件「' + token + '」后缀必须为整数 ID。');
              }
            }
          }
        }
      }
      if (/\.(?:Add|SetText|SetButtons)\s*\(|\bCreateInteractArea\s*\(|\bbuttons\.Insert\s*\(/.test(code) &&
          [...line.matchAll(quotePattern)].some(([value]) => vocabulary.test(value))) {
        problem('玩家可见文案包含开发术语。', 'warning');
      }
    });
  }
  return issues;
}

export function validateV2MissionProject(project: Project, context?: ValidationContext): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const extensions = getV2Extensions(project);
  const report = (target: ValidationTarget, location: string, message: string, severity: ValidationIssue['severity'] = 'error',
    code: ValidationIssue['code'] = 'V2_PROJECT') => {
    issues.push({ id: JSON.stringify([target, message, issues.length]), code, severity, target, location, message });
  };
  if (!extensions) {
    const metaIssues = inspectMeta((project.v2Extensions as Record<string, unknown> | undefined)?.meta);
    for (const message of metaIssues.length ? metaIssues : ['V2 工程设置无效。']) report({ kind: 'project' }, '工程设置', message);
    return issues;
  }
  const tracks = project.tracks.filter(track => track.enabled);
  const variableIDs = new Set<string>();
  const variableNames = new Set<string>();
  for (const variable of extensions.variables) {
    if (variableIDs.has(variable.id) || variableNames.has(variable.name)) {
      report({ kind: 'project' }, '工程变量', '变量 ID 或名称重复「' + variable.name + '」。');
    }
    if (typeof variable.defaultValue !== variable.valueType) {
      report({ kind: 'project' }, '工程变量', '变量「' + variable.name + '」的默认值类型无效。');
    }
    variableIDs.add(variable.id);
    variableNames.add(variable.name);
  }
  const ids = new Set<string>();
  const zones = new Map(project.spatialCatalog.zones.map(zone => [zone.id, zone]));
  const presets = getOutfitPresets(project.outfitPresets ?? []);
  if (!tracks.some(track => track.checkpoints.length)) report({ kind: 'project' }, '工程设置', '请至少启用一条包含节点的轨道。');
  for (const [id, zone] of zones) {
    const target: ValidationTarget = { kind: 'zone', id };
    if (project.spatialCatalog.zones.filter(candidate => candidate.id === id).length > 1) report(target, zone.label || id, '区域 ID 重复。');
    zone.areas.forEach((area, areaIndex) => {
      const pointTarget: ValidationTarget = { ...target, areaIndex };
      const dimensions = area.type === 'stage' ? [] : area.type === 'cuboid' ? [area.w, area.h] :
        area.type === 'cylinder' ? [area.r, area.h] : [area.r];
      if (!area.stage.trim()) report(pointTarget, zone.label || id, '区域缺少地图。');
      if (dimensions.some(value => !Number.isFinite(value) || value <= 0) ||
          (area.type === 'cuboid' && area.x1 === area.x2 && area.y1 === area.y2 && area.z1 === area.z2)) {
        report(pointTarget, zone.label || id, '区域尺寸无效。');
      }
      const bounds = context?.mapBounds?.[area.stage];
      if (bounds && area.type !== 'stage') {
        const points = area.type === 'cuboid' ? [{ x: area.x1, y: area.y1, z: area.z1 }, { x: area.x2, y: area.y2, z: area.z2 }] : [area];
        if (points.some(point => (['x', 'y', 'z'] as const).some(axis => point[axis] < bounds.min[axis] - 20 || point[axis] > bounds.max[axis] + 30))) {
          report({ ...target, areaIndex }, zone.label || id, '区域可能超出地图边界。', 'warning');
        }
      }
    });
  }
  for (const track of tracks) for (const node of track.checkpoints) {
    if (!node.id) continue;
    if (ids.has(node.id)) report({ kind: 'checkpoint', trackId: track.id, uid: node.uid }, node.label || node.uid, '节点 ID 重复。');
    ids.add(node.id);
  }
  for (const track of tracks) {
    let precedingWarp: string | undefined;
    track.checkpoints.forEach((node, index) => {
      const config = getV2NodeConfig(node);
      const target: ValidationTarget = { kind: 'checkpoint', trackId: track.id, uid: node.uid };
      const location = node.label || node.id || node.uid;
      const issue = (message: string, severity?: ValidationIssue['severity'], code?: ValidationIssue['code']) =>
        report(target, location, message, severity, code);
      if (!config) return issue('请选择节点类型并完成必填设置。');
      const next = node.nextCheckpoint;
      const link = (id?: string | null) => {
        if (id && !ids.has(id)) issue('目标节点「' + id + '」不存在或未启用。', 'error', 'DEAD_CHECKPOINT_LINK');
      };
      if (next?.selectorType === 'SpecificId') link(next.id);
      if (next?.selectorType === 'RandomId') next.ids?.forEach(link);
      const outgoing = !next || next.selectorType === 'NextIndex' ? index + 1 < track.checkpoints.length :
        next.selectorType === 'RandomId' ? Boolean(next.ids?.length) : Boolean(next.id);
      const choices = config.nodeType === 'chat' ? config.choices : config.nodeType === 'interact' ? config.options ?? [] : [];
      choices.forEach((choice, choiceIndex) => {
        if (!choice.nextCheckpointId) issue('选项 ' + (choiceIndex + 1) + ' 尚未连接出边。', 'warning');
        link(choice.nextCheckpointId);
      });
      const zone = zones.get(node.zoneId);
      const requireZone = () => {
        if (!zone?.areas.length) issue('请为节点选择包含有效区域的 Zone。', 'error', 'CHECKPOINT_MISSING_ZONE');
      };
      const actions = (...lists: (V2ActionItem[] | undefined)[]) => {
        for (const item of lists.flatMap(list => list ?? [])) {
          const params = item.params ?? {};
          if (item.type === 'dropItem' || item.type === 'collectItem') {
            if (!actionOptions.dropItemType.some(option => option.id === params.item) || params.item === 'Water') {
              issue(params.item === 'Water' ? 'DropItem 禁止使用 Water。' : '请选择有效的物品。');
            }
            if (item.type === 'dropItem' && (typeof params.stage !== 'string' || !params.stage.trim() ||
                ![params.x, params.y, params.z].every(value => typeof value === 'number' && Number.isFinite(value)))) {
              issue('请配置放置物品的地图和位置。');
            }
          }
          if (item.type === 'playSound' && (typeof params.sound !== 'string' || !params.sound.trim())) issue('请选择要播放的音效。');
          if (item.type === 'setPlayerAction' && !actionOptions.playerAction.some(option => option.id === params.action)) {
            issue('请选择有效的玩家动作。');
          }
          if (item.type === 'setCoatState' && !v2CoatStates.includes(String(item.params?.state))) issue('请选择有效的外套状态。');
          if (item.type === 'setHandcuffs' && params.locked) {
            const type = params.handcuffstype ?? params.handcuffType ?? params.type;
            if (type === 'HundcuffTimer') issue('请改用 TimerHandcuff。', 'warning');
            else if (type != null && !v2HandcuffTypes.some(value => value === type)) {
              issue('请选择有效的手铐类型（handcuffstype）。');
            }
            const duration = params.duration ?? params.durationSec;
            if (duration != null && !isV2HandcuffDuration(duration)) issue('手铐 duration 必须为正有限秒数。');
          }
          if (item.type === 'setVibrator') {
            const raw = params.level ?? params.power;
            if (typeof raw === 'string' && !v2VibratorModes.some(mode => mode === raw)) {
              issue('SetVibrator 仅支持 Off/Low/High/Random 或整数 0～3。');
            } else if (typeof raw === 'number') {
              if (!Number.isFinite(raw) || raw < 0 || raw > 3) issue('SetVibrator 数值档位须在 0～3 之间。');
              else if (!Number.isInteger(raw)) issue('SetVibrator 小数档位将按兼容规则换算为枚举，建议改用 Off/Low/High/Random。', 'warning');
            }
          }
          if (item.type === 'equipOutfitPreset' && !presets.some(preset => preset.id === item.presetId)) issue('换装套装不存在。');
          if (item.type === 'setVariable') {
            const variable = extensions.variables.find(candidate => candidate.id === params.variableId);
            if (!variable) issue('动作引用的工程变量不存在。');
            else if (params.value != null && typeof params.value !== variable.valueType) issue('变量赋值与工程变量类型不符。');
          }
        }
      };
      switch (config.nodeType) {
        case 'objective':
          requireZone();
          if ((config.durationSec || (zone?.areas.length ?? 0) > 1) && (!config.travelPrompt?.trim() || !config.arrivalPrompt?.trim())) {
            issue('持续计时或跨区目标应同时填写圈外与圈内提示。', 'warning');
          }
          if (config.violateBehavior === 'returnStart' && config.returnZoneId && !zones.get(config.returnZoneId)?.areas.length) issue('返回区域不存在或为空。');
          actions(config.onMetActions, config.onViolateActions, config.onCompleteActions);
          break;
        case 'chat':
          if (config.blocking && !choices.length) issue('阻塞短信没有回复选项。', 'warning');
          break;
        case 'npc': {
          if (config.templateId && !extensions.npcCatalog.some(template => template.id === config.templateId)) issue('NPC 模板不存在。');
          if (config.operation === 'spawn' && !config.spawnPoint) issue('请配置 NPC 生成点。');
          if (config.operation === 'spawn' && config.spawnPoint) {
            const stageInfo = dictionaries.stages.stages.find(item => item.id === config.spawnPoint?.stage);
            if (!stageInfo || stageInfo.category !== 'official') {
              issue('在 Mod 地图或非原版舞台生成新 NPC 可能受地图插件限制（若未常驻 BaseRouteBuilder 会报错），建议优先在原版地图生成或改用绑定现存 NPC。', 'warning');
            }
          }
          let stage = config.spawnPoint?.stage ?? precedingWarp ?? zone?.areas[0]?.stage;
          for (const waypoint of config.waypoints ?? []) {
            if (stage && waypoint.stage !== stage && precedingWarp !== waypoint.stage) {
              issue('NPC 路点「' + waypoint.label + '」跨地图，前置流程未见对应切图。', 'warning');
            }
            stage = waypoint.stage;
          }
          break;
        }
        case 'interact':
          if (/prone|crouch|squat|趴下|蹲下/i.test(config.requireCondition ?? '')) issue('持续趴下步骤不宜使用按 F 互动。', 'warning');
          actions(config.onInteractActions);
          break;
        case 'orgasmEdge':
          if (config.requireInsideZone) requireZone();
          if (!config.panelPrompt?.trim()) issue('请为计次步骤填写提示。', 'warning');
          if (!outgoing) issue('计次步骤没有连出边，达标后将收尾。', 'warning');
          actions(config.onEachOrgasmActions, config.onCompleteActions);
          break;
        case 'stageWarp': precedingWarp = config.destination.stage; break;
        case 'actionStep': actions(config.actions); break;
        case 'rawCode':
          if (!config.code.trim()) issue('自定义代码为空。', 'warning');
          if (/\bCreateArea\s*\([^)]*\btype\s*=\s*"(?:cylinder|cuboid)"/.test(config.code)) {
            issue('手写 cylinder/cuboid 区域底面无向下容差（player.y < y 即判圈外），建议在 Zone 中配置或手动下沉底面。', 'warning');
          }
          break;
      }
    });
  }
  const { artifacts, nodeSources } = compileV2Project(project);
  return [...issues, ...validateV2Artifacts(artifacts, nodeSources)];
}
