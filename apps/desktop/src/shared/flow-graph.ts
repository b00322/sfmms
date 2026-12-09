import type { CheckpointNode, MissionAction, MissionTrack, NextCheckpointSelector, ZoneDef } from './contracts';
import { nextCheckpointId } from './project-model';
import { getV2NodeConfig } from './v2-model';
import type { V2ChatChoice, V2InteractOption, V2NodeConfig } from './v2-contracts';

export type BranchEdgeKind = 'choice' | 'interactOption';
type EdgeKind = 'nextIndex' | 'specific' | 'random' | 'violate' | 'travel' | BranchEdgeKind;
export type FlowEdge = {
  id: string; source: string; target: string; kind: EdgeKind; label: string;
  sourceHandle?: string; branchItemId?: string;
};

function branchOptions(config?: V2NodeConfig) {
  if (config?.nodeType === 'chat' && config.blocking) {
    return config.choices.map(({ id, buttonText, nextCheckpointId }) => ({
      id, text: buttonText, nextCheckpointId, kind: 'choice' as const, sourceHandle: 'choice:' + id,
    }));
  }
  if (config?.nodeType === 'interact') {
    return (config.options ?? []).map(({ id, label, nextCheckpointId }) => ({
      id, text: label, nextCheckpointId, kind: 'interactOption' as const, sourceHandle: 'interact:' + id,
    }));
  }
  return [];
}

export function getCheckpointBranch(node: CheckpointNode, sourceHandle: string) {
  return branchOptions(getV2NodeConfig(node)).find(branch => branch.sourceHandle === sourceHandle);
}

function mapBranchTargets(node: CheckpointNode,
  replace: (option: V2ChatChoice | V2InteractOption, handle: string) => string | null | undefined,
): CheckpointNode {
  const config = getV2NodeConfig(node);
  let changed = false;
  function update<Option extends V2ChatChoice | V2InteractOption>(options: Option[], prefix: string) {
    return options.map(option => {
      const nextCheckpointId = replace(option, prefix + option.id);
      if (nextCheckpointId === option.nextCheckpointId) return option;
      changed = true;
      return { ...option, nextCheckpointId };
    });
  }
  if (config?.nodeType === 'chat') {
    const choices = update(config.choices, 'choice:');
    if (changed) return { ...node, v2: { ...config, choices } };
  }
  if (config?.nodeType === 'interact' && config.options) {
    const options = update(config.options, 'interact:');
    if (changed) return { ...node, v2: { ...config, options } };
  }
  return node;
}
export const checkpointSpacing = { x: 320, y: 185 };

function targetIds(selector?: NextCheckpointSelector | null): string[] {
  if (selector?.selectorType === 'SpecificId') return selector.id ? [selector.id] : [];
  return selector?.selectorType === 'RandomId' ? selector.ids ?? [] : [];
}

function violationSelector(action: MissionAction): NextCheckpointSelector | undefined {
  if (action.type !== 'setCheckpoint') return;
  const { selectortype, selectorType = selectortype, id, ids } = action.params ?? {};
  if (selectorType === 'NextIndex' || selectorType === 'SpecificId' || selectorType === 'RandomId') {
    return { selectorType, id: typeof id === 'string' ? id : undefined,
      ids: Array.isArray(ids) ? ids.filter((value): value is string => typeof value === 'string') : undefined };
  }
}

export function buildTrackFlowGraph(track: MissionTrack, zones: ZoneDef[]) {
  const byId = new Map(track.checkpoints.filter(node => node.id).map(node => [node.id, node]));
  const byZone = new Map(zones.map(zone => [zone.id, zone]));
  const edges = new Map<string, FlowEdge>();
  const nodes = track.checkpoints.map((checkpoint, index) => {
    const missing = new Set<string>();
    function add(selector: NextCheckpointSelector | null | undefined, kind: EdgeKind, label: string) {
      const ordered = !selector || selector.selectorType === 'NextIndex';
      const targets = ordered ? track.checkpoints.slice(index + 1, index + 2) : [...new Set(targetIds(selector))].flatMap(id => {
        const target = byId.get(id);
        if (!target) missing.add(id);
        return target ? [target] : [];
      });
      for (const target of targets) {
        const id = JSON.stringify([checkpoint.uid, target.uid, kind]);
        edges.set(id, { id, source: checkpoint.uid, target: target.uid, kind, label });
      }
    }
    const branches = branchOptions(getV2NodeConfig(checkpoint));
    const selector = checkpoint.nextCheckpoint;
    if (selector?.selectorType === 'SpecificId') add(selector, 'specific', '跳转');
    else if (selector?.selectorType === 'RandomId') add(selector, 'random', '随机 1/' + new Set(targetIds(selector)).size);
    else if (selector || !branches.length) add(selector, 'nextIndex', '顺序');
    branches.forEach((branch, index) => {
      const targetId = branch.nextCheckpointId;
      if (!targetId) return;
      const target = byId.get(targetId);
      if (!target) {
        missing.add(targetId);
        return;
      }
      const { kind, sourceHandle } = branch;
      const characters = Array.from(branch.text.trim().replace(/\s+/g, ' '));
      const text = characters.length > 16 ? characters.slice(0, 16).join('') + '…' : characters.join('');
      const label = text ? `选项${index + 1} · ${text}` : `选项${index + 1}`;
      const id = JSON.stringify([checkpoint.uid, target.uid, kind, sourceHandle]);
      edges.set(id, { id, source: checkpoint.uid, target: target.uid, kind, label, sourceHandle, branchItemId: branch.id });
    });
    if (checkpoint.travelCondition?.nextCheckpoint) add(checkpoint.travelCondition.nextCheckpoint, 'travel', '途经跳转');
    for (const condition of [checkpoint.condition, checkpoint.travelCondition]) {
      for (const action of condition?.onViolateCondition ?? []) {
        const jump = violationSelector(action);
        if (jump) add(jump, 'violate', '违例跳转');
      }
    }
    return { checkpoint, index, zone: byZone.get(checkpoint.zoneId), danglingIds: [...missing] };
  });
  return { nodes, edges: [...edges.values()] };
}

export function explicitCheckpointSelector(ids: string[], extensions?: NextCheckpointSelector['extensions']): NextCheckpointSelector | null {
  const metadata = extensions ? { extensions } : {};
  if (ids.length === 0) return null;
  if (ids.length === 1) return { ...metadata, selectorType: 'SpecificId', id: ids[0] };
  return { ...metadata, selectorType: 'RandomId', ids };
}

export function replaceCheckpointReference(selector: CheckpointNode['nextCheckpoint'], from: string, to: string | null) {
  const ids = targetIds(selector);
  if (!ids.includes(from)) return selector;
  if (!to) return explicitCheckpointSelector(ids.filter(id => id !== from), selector?.extensions);
  return selector?.selectorType === 'SpecificId' ? { ...selector, id: to }
    : { ...selector!, ids: ids.map(id => id === from ? to : id) };
}

export function renameConditionCheckpointReferences(block: CheckpointNode['condition'], from: string, to: string) {
  if (!block) return block;
  const nextCheckpoint = replaceCheckpointReference(block.nextCheckpoint, from, to);
  let actionsChanged = false;
  const onViolateCondition = block.onViolateCondition?.map(action => {
    const selector = violationSelector(action);
    const next = replaceCheckpointReference(selector, from, to);
    if (selector === next || !next) return action;
    actionsChanged = true;
    return { ...action, params: { ...action.params, ...(next.selectorType === 'SpecificId' ? { id: next.id } : { ids: next.ids }) } };
  });
  if (!actionsChanged && nextCheckpoint === block.nextCheckpoint) return block;
  return { ...block, nextCheckpoint, onViolateCondition };
}

export function renameCheckpointReferences(node: CheckpointNode, from: string, to: string | null, includeV2 = true): CheckpointNode {
  const updated = includeV2
    ? mapBranchTargets(node, option => option.nextCheckpointId === from ? to : option.nextCheckpointId)
    : node;
  const nextCheckpoint = replaceCheckpointReference(updated.nextCheckpoint, from, to);
  const condition = to ? renameConditionCheckpointReferences(updated.condition, from, to) : updated.condition;
  const travelCondition = to ? renameConditionCheckpointReferences(updated.travelCondition, from, to) : updated.travelCondition;
  if (nextCheckpoint === updated.nextCheckpoint && condition === updated.condition && travelCondition === updated.travelCondition) return updated;
  return { ...updated, ...(nextCheckpoint !== updated.nextCheckpoint && { nextCheckpoint }),
    ...(condition !== updated.condition && { condition }), ...(travelCondition !== updated.travelCondition && { travelCondition }) };
}

export function connectCheckpoints(track: MissionTrack, sourceUid: string, targetUid: string, sourceHandle?: string): MissionTrack {
  const source = track.checkpoints.find(node => node.uid === sourceUid);
  const target = track.checkpoints.find(node => node.uid === targetUid);
  if (!source || !target || source === target) return track;
  const id = target.id || nextCheckpointId(track);
  if (sourceHandle !== undefined) {
    if (!getCheckpointBranch(source, sourceHandle)) return track;
    const updated = mapBranchTargets(source, (option, handle) => handle === sourceHandle ? id : option.nextCheckpointId);
    if (updated === source && target.id) return track;
    return { ...track, checkpoints: track.checkpoints.map(node => node === source ? updated
      : node === target && !node.id ? { ...node, id } : node) };
  }
  const ids = targetIds(source.nextCheckpoint);
  if (ids.includes(id)) return track;
  const nextCheckpoint = source.nextCheckpoint?.selectorType === 'RandomId'
    ? { ...source.nextCheckpoint, ids: [...ids, id] }
    : explicitCheckpointSelector([...ids, id], source.nextCheckpoint?.extensions);
  return { ...track, checkpoints: track.checkpoints.map(node => node === source ? { ...node, nextCheckpoint }
    : node === target && !node.id ? { ...node, id } : node) };
}

export function disconnectCheckpoints(track: MissionTrack, sourceUid: string, targetUid?: string, sourceHandle?: string): MissionTrack {
  const source = track.checkpoints.find(node => node.uid === sourceUid);
  const target = track.checkpoints.find(node => node.uid === targetUid);
  if (!source) return track;
  if (sourceHandle !== undefined) {
    const branch = getCheckpointBranch(source, sourceHandle);
    if (!branch?.nextCheckpointId || (targetUid !== undefined && target?.id !== branch.nextCheckpointId)) return track;
    const updated = mapBranchTargets(source, (option, handle) => handle === sourceHandle ? null : option.nextCheckpointId);
    return { ...track, checkpoints: track.checkpoints.map(node => node === source ? updated : node) };
  }
  if (!target?.id) return track;
  const nextCheckpoint = replaceCheckpointReference(source.nextCheckpoint, target.id, null);
  return nextCheckpoint === source.nextCheckpoint ? track : { ...track,
    checkpoints: track.checkpoints.map(node => node === source ? { ...node, nextCheckpoint } : node) };
}

export function autoLayoutCheckpoints(track: MissionTrack): MissionTrack {
  const { edges } = buildTrackFlowGraph(track, []);
  const outgoing = new Map<string, string[]>();
  const incoming = new Set<string>();
  for (const { source, target, kind } of edges) {
    if (kind === 'travel' || kind === 'violate') continue;
    const targets = outgoing.get(source) ?? [];
    targets.push(target);
    outgoing.set(source, targets);
    incoming.add(target);
  }
  const columns = new Map<string, number>();
  function visit(uid: string) {
    if (columns.has(uid)) return;
    columns.set(uid, 0);
    const queue = [uid];
    for (const source of queue) {
      for (const target of outgoing.get(source) ?? []) {
        if (columns.has(target)) continue;
        columns.set(target, columns.get(source)! + 1);
        queue.push(target);
      }
    }
  }
  for (const node of track.checkpoints) if (!incoming.has(node.uid)) visit(node.uid);
  for (const node of track.checkpoints) visit(node.uid);
  const rows = new Map<number, number>();
  const checkpoints = track.checkpoints.map(node => {
    const column = columns.get(node.uid)!;
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    const position2d = { x: column * checkpointSpacing.x, y: row * checkpointSpacing.y };
    return position2d.x === node.position2d.x && position2d.y === node.position2d.y ? node : { ...node, position2d };
  });
  return checkpoints.every((node, index) => node === track.checkpoints[index]) ? track : { ...track, checkpoints };
}

export function searchCheckpoints(track: MissionTrack, query: string) {
  const needle = query.trim().toLowerCase();
  return track.checkpoints.filter(node => !needle || [node.label, node.id, node.uid, node.zoneId, node.category,
    node.activate, node.deactivate, node.condition?.description, node.condition?.condition]
    .some(value => value?.toLowerCase().includes(needle)));
}
