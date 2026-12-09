import { parseConditionExpression, type ConditionAst } from './condition-ast';
import type { AreaDef, Project, Vec3 } from './contracts';
import { dictionaries as d } from './dictionaries';
import { actionOptions } from './outfit-presets';
import { validateV2MissionProject } from './v2-validator';

export type ValidationTarget = { kind: 'project' } | { kind: 'track'; id: string } |
  { kind: 'checkpoint'; trackId: string; uid: string } | { kind: 'zone'; id: string; areaIndex?: number };

const warningCodes = ['EMPTY_TRACKS', 'ZONE_NO_AREAS', 'AREA_OUT_OF_BOUNDS', 'CONDITION_UNKNOWN_TOKEN',
  'ACTION_UNKNOWN_TYPE', 'CROSS_TRACK_CATEGORY_MISSING', 'MISSING_TRAVEL_DESCRIPTION'] as const;
export type ValidationCode = typeof warningCodes[number] |
  'DUPLICATE_TRACK_FILENAME' | 'DUPLICATE_ZONE_ID' | 'AREA_INVALID_STAGE' | 'AREA_INVALID_DIMENSIONS' |
  'DUPLICATE_CHECKPOINT_ID' | 'DUPLICATE_SUBCONDITION_ID' | 'CHECKPOINT_MISSING_ZONE' |
  'ITEM_CONDITION_INVALID' | 'DEAD_CHECKPOINT_LINK' | 'CONDITION_SYNTAX_ERROR' |
  'CONDITION_MISSING_SUBCONDITION' | 'ACTION_INVALID_HOOK' | 'ACTION_INVALID_PARAM' | 'V2_CODE' | 'V2_PROJECT';

export type ValidationIssue = {
  id: string;
  code: ValidationCode;
  severity: 'error' | 'warning';
  message: string;
  location: string;
  target: ValidationTarget;
};

type Bounds = { min: Vec3; max: Vec3 };
export type ValidationContext = { mapBounds?: Record<string, Bounds> };
const warningSet = new Set<ValidationCode>(warningCodes);
const axes = ['x', 'y', 'z'] as const;
const stages = new Set<string>(d.stages.stages.map(stage => stage.id));
const itemTypes = new Set(d.items.dropItemTypes.filter(item => item.supportsItemCondition).map(item => item.id));
const blocks = [['condition', '节点条件'], ['travelCondition', '途经条件']] as const;
const hooks = ['onMetCondition', 'onViolateCondition', 'onComplete'] as const;
const scripts = new Map(d.actions.v1Scripts.map(script => [script.type, script]));

export function summarizeValidation(issues: readonly ValidationIssue[]) {
  const errors = issues.filter(issue => issue.severity === 'error').length;
  const warnings = issues.length - errors;
  return { errors, warnings, status: errors ? 'error' : warnings ? 'warning' : 'ok' } as const;
}

function areaPoints(area: AreaDef): Vec3[] {
  if (area.type === 'stage') return [];
  if (area.type === 'cuboid') return [
    { x: area.x1, y: area.y1, z: area.z1 }, { x: area.x2, y: area.y2, z: area.z2 },
  ];
  return [area];
}

function validDimensions(area: AreaDef, points: Vec3[]) {
  if (points.some(point => axes.some(axis => !Number.isFinite(point[axis])))) return false;
  const positive = (value: number) => Number.isFinite(value) && value > 0;
  switch (area.type) {
    case 'stage': return true;
    case 'sphere': return positive(area.r);
    case 'cylinder': return positive(area.r) && positive(area.h);
    case 'cuboid': return positive(area.w) && positive(area.h) && axes.some(axis => points[0][axis] !== points[1][axis]);
  }
}

function outside(point: Vec3, { min, max }: Bounds) {
  return axes.some(axis => point[axis] < min[axis] - (axis === 'y' ? 10 : 20) ||
    point[axis] > max[axis] + (axis === 'y' ? 30 : 20));
}

function repeated(seen: Set<string>, key: string) {
  if (seen.has(key)) return true;
  seen.add(key);
  return false;
}

function validParam(kind: string, value: unknown) {
  if (kind === 'number') return Number.isFinite(value);
  if (kind === 'boolean') return typeof value === 'boolean';
  if (kind === 'cosplayPartList' || kind === 'adultToyList') {
    return Array.isArray(value) && value.every(id => actionOptions[kind].some(option => option.id === id));
  }
  const options = actionOptions[kind as keyof typeof actionOptions];
  return options?.some(option => option.id === value) ?? false;
}

export function validateMissionProject(project: Project, context?: ValidationContext): ValidationIssue[] {
  if (project.meta.mode === 'v2') return validateV2MissionProject(project, context);
  const issues: ValidationIssue[] = [];
  function at(target: ValidationTarget, location: string, path: string) {
    return (code: ValidationCode, message: string, detail = '') => {
      issues.push({ id: JSON.stringify([path, code, detail]), code,
        severity: warningSet.has(code) ? 'warning' : 'error', target, location, message });
    };
  }
  if (!project.tracks.some(track => track.enabled)) {
    at({ kind: 'project' }, '工程设置', 'project')('EMPTY_TRACKS', '没有启用的轨道，请在大纲中添加或启用一条轨道。');
  }
  const zoneIds = new Set<string>();
  project.spatialCatalog.zones.forEach((zone, index) => {
    const location = 'Zone · ' + (zone.label || zone.id);
    const path = 'zones/' + index;
    const report = at({ kind: 'zone', id: zone.id }, location, path);
    if (repeated(zoneIds, zone.id)) report('DUPLICATE_ZONE_ID', 'Zone ID「' + zone.id + '」重复，请使用唯一 ID。');
    if (!zone.areas.length) report('ZONE_NO_AREAS', 'Zone 没有 Area，请添加至少一个区域。');
    zone.areas.forEach((area, areaIndex) => {
      const reportArea = at({ kind: 'zone', id: zone.id, areaIndex }, location + ' / 区域 ' + (areaIndex + 1), path + '/' + areaIndex);
      if (!stages.has(area.stage)) reportArea('AREA_INVALID_STAGE', '地图「' + (area.stage || '空') + '」无效，请从地图词典选择。');
      const points = areaPoints(area);
      const bounds = stages.has(area.stage) ? context?.mapBounds?.[area.stage] : undefined;
      if (!validDimensions(area, points)) {
        reportArea('AREA_INVALID_DIMENSIONS', '请使用有限坐标和正尺寸，长方体两端点须分开。');
      } else if (bounds && points.some(point => outside(point, bounds))) {
        reportArea('AREA_OUT_OF_BOUNDS', '坐标超出地图安全范围，请在 3D 视口核对越界或悬空点位。');
      }
    });
  });

  const zoneStages = new Map(project.spatialCatalog.zones.map(zone => [
    zone.id, new Set(zone.areas.map(area => area.stage).filter(stage => stages.has(stage))),
  ]));
  const fileNames = new Set<string>();
  const categories = new Set(project.tracks.flatMap(track => track.checkpoints.map(node => node.category)));
  project.tracks.forEach((track, trackIndex) => {
    const path = 'tracks/' + trackIndex;
    const location = track.title ? track.title + ' · ' + track.fileName : track.fileName;
    const target = { kind: 'track', id: track.id } as const;
    if (repeated(fileNames, track.fileName.toLowerCase())) {
      at(target, location, path)('DUPLICATE_TRACK_FILENAME', '轨道文件名重复（忽略大小写），请使用唯一文件名。');
    }
    const subIds = new Set(track.subconditions.map(sub => sub.id).filter(id => id.trim()));
    const nodeIds = new Set(track.checkpoints.flatMap(node => node.id?.trim() ? [node.id] : []));
    const seenSubs = new Set<string>();
    const seenNodes = new Set<string>();

    function checkExpression(expression: string | undefined, report: ReturnType<typeof at>) {
      if (!expression?.trim()) return;
      const result = parseConditionExpression(expression);
      if (!result.ok) {
        report('CONDITION_SYNTAX_ERROR', result.error + '，请检查括号与分隔符。');
        return;
      }
      function visit(ast: ConditionAst, path: string) {
        switch (ast.kind) {
          case 'and':
          case 'or': ast.children.forEach((child, index) => visit(child, path + '/' + index)); break;
          case 'not': visit(ast.child, path + '/not'); break;
          case 'prefix':
            if (ast.prefix === 'SubCondition_' && !subIds.has(ast.value)) {
              report('CONDITION_MISSING_SUBCONDITION', '子条件「' + ast.value + '」未定义，请在本轨道定义或替换引用。', path);
            }
            break;
          case 'raw':
            if (ast.text === 'SubCondition_') {
              report('CONDITION_MISSING_SUBCONDITION', '子条件 ID 为空，请填写本轨道已定义的子条件 ID。', path);
            } else {
              report('CONDITION_UNKNOWN_TOKEN', '词典未识别「' + ast.text + '」，请检查拼写或在游戏中验证扩展条件。', path);
            }
            break;
        }
      }
      visit(result.ast, 'expression');
    }

    function checkLink(selector: unknown, id: unknown, ids: unknown, report: ReturnType<typeof at>) {
      if (selector !== 'SpecificId' && selector !== 'RandomId') return;
      const values = selector === 'SpecificId' ? [id] : Array.isArray(ids) ? ids : [];
      if (!values.length || values.some(value => typeof value !== 'string' || !nodeIds.has(value))) {
        report('DEAD_CHECKPOINT_LINK', '跳转目标为空或已不存在，请重新选择本轨道中的节点 ID。');
      }
    }

    track.subconditions.forEach((sub, index) => {
      const report = at(target, location + ' / 子条件 ' + sub.id, path + '/subconditions/' + index);
      if (repeated(seenSubs, sub.id)) report('DUPLICATE_SUBCONDITION_ID', '子条件 ID 重复，请为子条件设置唯一 ID。');
      checkExpression(sub.condition, report);
    });

    track.checkpoints.forEach((node, index) => {
      const target = { kind: 'checkpoint', trackId: track.id, uid: node.uid } as const;
      const nodePath = path + '/checkpoints/' + index;
      const nodeLocation = location + ' / #' + (index + 1) + ' ' + (node.label || node.id || '未命名节点');
      const report = at(target, nodeLocation, nodePath);
      if (node.id?.trim() && repeated(seenNodes, node.id)) report('DUPLICATE_CHECKPOINT_ID', '节点 ID「' + node.id + '」重复，请使用唯一 ID。');
      if (!node.zoneId.trim() || !zoneIds.has(node.zoneId)) report('CHECKPOINT_MISSING_ZONE', '节点未绑定有效 Zone，请在检查器中选择 Zone。');
      const previousZoneId = track.checkpoints[index - 1]?.zoneId;
      if (previousZoneId?.trim() && node.zoneId.trim() && previousZoneId !== node.zoneId &&
        node.condition?.description?.trim() && !node.travelCondition?.description?.trim() &&
        !node.condition?.hidePanel && !node.travelCondition?.hidePanel) {
        const currentStages = zoneStages.get(node.zoneId);
        if ([...(zoneStages.get(previousZoneId) ?? [])].some(stage => currentStages?.has(stage))) {
          report('MISSING_TRAVEL_DESCRIPTION', '前往该区域途中右上角任务栏将无提示文案，建议补充「前往途中提示（圈外显示）」');
        }
      }
      for (const field of ['activate', 'deactivate'] as const) {
        const category = node[field];
        if (category && !categories.has(category)) report('CROSS_TRACK_CATEGORY_MISSING',
          field + ' 引用的分类「' + category + '」不存在，请修正名称或为目标节点设置分类。', field);
      }
      const next = node.nextCheckpoint;
      checkLink(next?.selectorType, next?.id, next?.ids, at(target, nodeLocation + ' / 完成后跳转', nodePath + '/nextCheckpoint'));

      for (const [key, label] of blocks) {
        const block = node[key];
        if (!block) continue;
        const blockPath = nodePath + '/' + key;
        const blockLocation = nodeLocation + ' / ' + label;
        checkExpression(block.condition, at(target, blockLocation, blockPath));
        if (key === 'travelCondition') {
          const next = block.nextCheckpoint;
          checkLink(next?.selectorType, next?.id, next?.ids, at(target, blockLocation + ' / 跳转', blockPath + '/nextCheckpoint'));
        }
        block.itemConditions?.forEach((item, index) => {
          if (!item.zone.trim() || !zoneIds.has(item.zone) || !itemTypes.has(item.type)) {
            at(target, blockLocation + ' / 物品条件 ' + (index + 1), blockPath + '/itemConditions/' + index)(
              'ITEM_CONDITION_INVALID', '物品类型「' + item.type + '」或 Zone「' + item.zone + '」无效，请选择支持物品条件的类型与现有 Zone。');
          }
        });
        for (const hook of hooks) block[hook]?.forEach((action, index) => {
          const reportAction = at(target, blockLocation + ' / ' + hook + ' #' + (index + 1), blockPath + '/' + hook + '/' + index);
          const script = scripts.get(action.type);
          if (!script) {
            reportAction('ACTION_UNKNOWN_TYPE', '词典未识别动作「' + action.type + '」，请核对拼写或验证游戏扩展。');
            return;
          }
          if (!script.allowedHooks.includes(hook.toLowerCase())) {
            reportAction('ACTION_INVALID_HOOK', '动作「' + action.type + '」不可配置在此钩子，请移至允许的钩子。');
          }
          const params = action.params ?? {};
          const selector = params.selectorType ?? params.selectortype;
          if (hook === 'onViolateCondition' && action.type === 'setCheckpoint') checkLink(selector, params.id, params.ids, reportAction);
          for (const { name, kind, required } of script.fields) {
            if (kind === 'checkpointId' || kind === 'checkpointIdList') continue;
            const value = kind === 'selectorType' ? selector : params[name];
            if (value === undefined && !required) continue;
            if (!validParam(kind, value) || (required && Array.isArray(value) && !value.length)) {
              reportAction('ACTION_INVALID_PARAM', '动作「' + action.type + '」的参数「' + name + '」缺失或无效，请按动作词典修正。', name);
            }
          }
        });
      }
    });
  });
  return issues;
}
