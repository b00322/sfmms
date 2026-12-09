import type { MissionAction, Project } from './contracts';
import { getOutfitPresets } from './outfit-presets';
import { readTrackFlowGroups } from './flow-groups';
import { validateMissionProject } from './mission-validator';
import type { V2ActionItem, V2ObjectiveNode } from './v2-contracts';
import { normalizeV2ConditionExpression, normalizeV2HandcuffType, v2HandcuffTypes, v2VibratorModes } from './v2-code-backend';
import { createDefaultV2Extensions } from './v2-model';

export interface V1ToV2MigrationReport {
  stats: { tracks: number; nodes: number; zones: number; groups: number; outfitPresets: number; actions: number };
  validationSummary: { errors: number; warnings: number; issues: ReturnType<typeof validateMissionProject> };
  equivalentItems: string[];
  attentionItems: string[];
  enhancementSuggestions: string[];
}

export function upgradeV1ProjectToV2(v1Project: Project): { project: Project; report: V1ToV2MigrationReport } {
  if (v1Project.meta.mode !== 'v1') throw new Error('请选择 V1 工程。');
  const project = structuredClone(v1Project);
  const now = new Date().toISOString();
  const subdir = project.meta.exportConfig.targetSubdir.replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]+/g, '_').slice(0, 80);
  project.meta = { ...project.meta, id: crypto.randomUUID(), name: project.meta.name + ' (V2)',
    mode: 'v2', createdAt: now, updatedAt: now,
    exportConfig: { ...project.meta.exportConfig, targetSubdir: (subdir || 'Mission') + '_V2' } };
  const extensions = createDefaultV2Extensions(project.meta.name);
  extensions.meta.description = { Sc: project.meta.description };
  extensions.compilerOptions.splitFiles = true;
  project.v2Extensions = { ...project.v2Extensions, ...extensions };
  const presets = getOutfitPresets(project.outfitPresets ?? []);
  const attentionItems: string[] = [];
  const stats = { tracks: project.tracks.length, nodes: 0, zones: project.spatialCatalog.zones.length,
    groups: 0, outfitPresets: project.outfitPresets?.length ?? 0, actions: 0 };
  const usedAcrossTracks = new Set<string>();
  let disambiguatedNodeIds = 0;
  let upgradedConditions = 0;
  for (const [trackIndex, track] of project.tracks.entries()) {
    const trackInitialIds = new Set(track.checkpoints.map(node => node.id).filter(Boolean));
    const renameMap = new Map<string, string>();
    for (const node of track.checkpoints) {
      if (!node.id || !usedAcrossTracks.has(node.id)) continue;
      let candidate = node.id + '_t' + (trackIndex + 1);
      for (let suffix = 2; usedAcrossTracks.has(candidate) || trackInitialIds.has(candidate); suffix++) {
        candidate = node.id + '_t' + (trackIndex + 1) + '_' + suffix;
      }
      if (!renameMap.has(node.id)) renameMap.set(node.id, candidate);
      trackInitialIds.add(candidate);
      node.id = candidate;
      disambiguatedNodeIds++;
    }
    if (renameMap.size) {
      const remapSelector = (selector: typeof track.checkpoints[number]['nextCheckpoint']) => {
        if (!selector) return selector;
        if (selector.selectorType === 'SpecificId' && selector.id && renameMap.has(selector.id)) {
          return { ...selector, id: renameMap.get(selector.id)! };
        }
        if (selector.selectorType === 'RandomId' && selector.ids?.length) {
          return { ...selector, ids: selector.ids.map(id => renameMap.get(id) ?? id) };
        }
        return selector;
      };
      for (const node of track.checkpoints) {
        node.nextCheckpoint = remapSelector(node.nextCheckpoint);
        if (node.condition?.nextCheckpoint) {
          node.condition = { ...node.condition, nextCheckpoint: remapSelector(node.condition.nextCheckpoint) };
        }
      }
    }
    for (const node of track.checkpoints) if (node.id) usedAcrossTracks.add(node.id);
    stats.groups += readTrackFlowGroups(track).length;
    const subconditions = new Map(track.subconditions.map(entry => [entry.id, entry.condition]));
    for (const node of track.checkpoints) {
      stats.nodes++;
      const note = (message: string) => attentionItems.push([track.title, node.label || node.id || node.uid, message].join(' · '));
      function expand(expression?: string, stack: string[] = []): string | undefined {
        return expression?.replace(/SubCondition_([\p{L}\p{N}_-]+)/gu, (reference, id: string) => {
          const value = subconditions.get(id);
          if (value && !stack.includes(id)) return expand(value, [...stack, id]) ?? reference;
          note('子条件 ' + id + ' 缺失或循环引用，请修复后再发布。');
          return reference;
        });
      }
      function actions(entries: MissionAction[] | undefined, hook: string): V2ActionItem[] {
        return (entries ?? []).flatMap((entry, index) => {
          const p = entry.params ?? {};
          const id = [node.uid, hook, index + 1].join('_');
          const mapped = (type: V2ActionItem['type'], params?: Record<string, unknown>, presetId?: string) => {
            stats.actions++;
            return [{ id, type, params, presetId }];
          };
          const location = hook + '第 ' + (index + 1) + ' 项 ' + entry.type;
          switch (entry.type) {
            case 'equipCosplay': {
              const preset = presets.find(item => item.id === entry.presetId);
              if (preset && (p.parts == null || JSON.stringify(p.parts) === JSON.stringify(preset.parts)) &&
                (!preset.unequipAllFirst || entries?.[index - 1]?.type === 'unequipAllCosplay')) {
                return mapped('equipOutfitPreset', undefined, preset.id);
              }
              return mapped('equipCosplay', p);
            }
            case 'unequipCosplay':
            case 'unequipAllCosplay': return mapped(entry.type, p);
            case 'equipAdultToy':
            case 'unequipAdultToy':
              if (Array.isArray(p.parts) && p.parts.length) return mapped(entry.type, { toys: p.parts });
              break;
            case 'setVibrator': {
              const level = String(p.level ?? '');
              if (v2VibratorModes.some(mode => mode === level)) {
                return mapped('setVibrator', { power: level });
              }
              break;
            }
            case 'dropItem':
            case 'collectItem': {
              if (p.itemtype === 'Water') {
                note(location + ' 跳过禁用物品 Water，请改用受支持物品。');
                return [];
              }
              if (entry.type === 'dropItem' && (p.rx || p.rz || p.compasshidden || p.outlinehidden)) {
                note(location + ' 仅迁移水平朝向，请复核旋转和显示设置。');
              }
              if (entry.type === 'collectItem' && [p.stage, p.x, p.y, p.z].some(value => value != null)) {
                note(location + ' 按物品类型回收，请复核位置限制。');
              }
              const yaw = 2 * Math.atan2(Number(p.ry ?? 0), Number(p.rw ?? 1)) * 180 / Math.PI;
              return mapped(entry.type, { ...p, item: p.itemtype, yaw: (yaw + 360) % 360 });
            }
            case 'setStage':
              if (!p.stage && typeof p.daytime === 'boolean') return mapped('setStageDaytime', { daytime: p.daytime });
              break;
            case 'addRP': return mapped('addRp', p);
            case 'setAction':
              if (!p.duration) return mapped('setPlayerAction', { action: p.action });
              break;
            case 'unlockHandcuffs': return mapped('setHandcuffs', { locked: false });
            case 'lockHandcuffs':
              if (p.handcuffstype == null || p.handcuffstype === 'HundcuffTimer' ||
                  v2HandcuffTypes.some(type => type === p.handcuffstype)) {
                const handcuffstype = normalizeV2HandcuffType(p.handcuffstype);
                return mapped('setHandcuffs', { locked: true, handcuffstype,
                  attachtoobject: p.attachtoobject, duration: p.duration });
              }
              break;
          }
          note(location + ' 缺少等价钩子。' + (entry.type === 'setStage' || entry.type === 'setPlayerPosition'
            ? '请添加切图与安全落位节点。' : '请在 V2 中重新配置该行为。'));
          return [];
        });
      }
      const arrival = node.condition;
      const travel = node.travelCondition;
      for (const [key, value] of Object.entries({ activate: node.activate, deactivate: node.deactivate, category: node.category,
        rpCondition: node.rpCondition, missionCountCondition: node.missionCountCondition,
        rpPerSec: arrival?.rpPerSec, itemConditions: arrival?.itemConditions, conditionNextCheckpoint: arrival?.nextCheckpoint })) {
        if (value != null && (!Array.isArray(value) || value.length)) note(key + ' 已保留，请重新配置对应的 V2 行为。');
      }
      for (const [key, value] of Object.entries(travel ?? {})) {
        if (!['description', 'condition', 'failDescription'].includes(key) && value != null &&
          (!Array.isArray(value) || value.length)) note('途中条件的 ' + key + ' 已保留，请重新配置对应的 V2 行为。');
      }
      function migrateCondition(expression?: string): string | undefined {
        const expanded = expand(expression);
        if (!expanded) return expanded;
        const normalized = normalizeV2ConditionExpression(expanded);
        if (normalized !== expanded) upgradedConditions++;
        return normalized;
      }
      const objective: V2ObjectiveNode = {
        nodeType: 'objective', travelPrompt: travel?.description, arrivalPrompt: arrival?.description,
        failPrompt: arrival?.failDescription ?? travel?.failDescription, condition: migrateCondition(arrival?.condition),
        travelCondition: migrateCondition(travel?.condition), durationSec: arrival?.duration,
        showGauge: !arrival?.hideProgress, violateBehavior: arrival?.reset ? 'reset' : 'pause',
        rp: arrival?.rp, hidePanel: arrival?.hidePanel,
        onMetActions: actions(arrival?.onMetCondition, '达成条件'),
        onViolateActions: actions(arrival?.onViolateCondition, '违反条件'),
        onCompleteActions: actions(arrival?.onComplete, '完成'),
      };
      node.v2 = objective;
    }
  }
  const issues = validateMissionProject(project);
  return { project, report: { stats, validationSummary: { issues,
    errors: issues.filter(issue => issue.severity === 'error').length,
    warnings: issues.filter(issue => issue.severity === 'warning').length },
    equivalentItems: ['保留轨道、检查点、连线和画布位置', '保留共享区域、地点标记、编组与换装套装',
      '转换目标提示、条件、计时、进度与支持的动作',
      ...(upgradedConditions ? [`已自动将 ${upgradedConditions} 处 V1 条件名（如 Naked/FrontOpen1）升级为 V2 枚举（CoatDropped/CoatFrontOpen1 等）`] : []),
      ...(disambiguatedNodeIds ? [`已自动为 ${disambiguatedNodeIds} 个跨轨道重名节点 ID 消歧并同步更新跳转连线`] : [])],
    attentionItems, enhancementSuggestions: ['将开场改为短信选项分支', '用切图节点配置跨图安全落位',
      '加入角色带路与连续字幕'] } };
}
