import { translate } from './i18n';
import { computeGroupBounds, flowGroupColors, nextFlowGroupId, pruneFlowGroups, readTrackFlowGroups, writeTrackFlowGroups, type FlowGroupDef } from '../shared/flow-groups';
import { create } from 'zustand';
import { actionOptions } from '../shared/outfit-presets';
import type { CheckpointNode, MissionTrack, OutfitPresetDef, Project, SubConditionDef } from '../shared/contracts';
import type { V2CompilerOptions, V2MetaConfig, V2NodeConfig, V2NodeType, V2NpcTemplate, V2ProjectExtensions, V2VariableDef } from '../shared/v2-contracts';
import { createDefaultV2Node, getV2Extensions, getV2NodeConfig, isV2ProjectExtensions, isV2NodeConfig } from '../shared/v2-model';
import { buildZoneAreaSpatialOptions } from '../shared/action-spatial';
import type { NativePoi } from '../shared/desktop-api';
import { createDefaultProject, createTrack, nextCheckpointId, nextCheckpointUid, nextSubconditionId, nextTrackFileName, nextTrackId } from '../shared/project-model';
import { initialZones, zoneState, type ZoneSnapshot, type ZoneState } from './zone-state';

import { autoLayoutCheckpoints, checkpointSpacing, connectCheckpoints, disconnectCheckpoints,
  getCheckpointBranch, renameCheckpointReferences, type BranchEdgeKind } from '../shared/flow-graph';

export type SelectedTarget = { kind: 'checkpoint'; trackId: string; uid: string } | { kind: 'project' } | { kind: 'track' | 'zone'; id: string } | { kind: 'poi'; poi: NativePoi };
type ProjectFields = Omit<Project, 'spatialCatalog'> & Pick<Project['spatialCatalog'], 'landmarks'>;
export type Snapshot = ProjectFields & ZoneSnapshot & {
  activeTrackId: string | null;
  hiddenTrackIds: string[];
  selectedTarget: SelectedTarget;
};
export type ProjectState = Snapshot & ZoneState & {
  spatialCatalog: Project['spatialCatalog'];
  filePath: string | null;
  savedProject: Project;
  dirty: boolean;
  past: Snapshot[];
  future: Snapshot[];
  undo(): void;
  redo(): void;
  loadProject(project: Project, filePath?: string | null): void;
  markSaved(filePath: string, request: Project, updatedAt: string): void;
  selectTarget(target: SelectedTarget): void;
  updateMeta(patch: Partial<Pick<Project['meta'], 'name' | 'author' | 'description' | 'exportConfig'>>): void;
  addOutfitPreset(preset: Omit<OutfitPresetDef, 'id'>): string | null;
  updateOutfitPreset(id: string, patch: Partial<Omit<OutfitPresetDef, 'id'>>): boolean;
  deleteOutfitPreset(id: string): void;
  updateV2Extensions(patch: Partial<V2ProjectExtensions>): boolean;
  updateV2Meta(patch: Partial<V2MetaConfig>): boolean;
  updateV2CompilerOptions(patch: Partial<V2CompilerOptions>): boolean;
  addNpcTemplate(template: Omit<V2NpcTemplate, 'id'> & { id?: string }): string | null;
  updateNpcTemplate(id: string, patch: Partial<Omit<V2NpcTemplate, 'id'>>): boolean;
  deleteNpcTemplate(id: string): boolean;
  addV2Variable(variable: Omit<V2VariableDef, 'id'> & { id?: string }): string | null;
  updateV2Variable(id: string, patch: Partial<Omit<V2VariableDef, 'id'>>): boolean;
  deleteV2Variable(id: string): boolean;
  addV2Checkpoint(trackId: string, nodeType: V2NodeType, position2d?: CheckpointNode['position2d']): string | null;
  updateCheckpointV2(trackId: string, uid: string, v2Config: V2NodeConfig): boolean;
  convertCheckpointV2Type(trackId: string, uid: string, nextNodeType: V2NodeType): boolean;
  connectBranchCheckpoint(trackId: string, sourceUid: string, sourceHandle: string, targetUid: string): void;
  disconnectBranchCheckpoint(trackId: string, sourceUid: string, sourceHandle: string): void;
  insertCheckpointOnBranch(trackId: string, sourceUid: string, sourceHandle: string, targetUid: string): string | null;
  addTrack(): void;
  updateTrack(id: string, patch: Partial<Omit<MissionTrack, 'id' | 'subconditions'>>): boolean;
  deleteTrack(id: string): void;
  toggleTrackHidden(id: string): void;
  addCheckpoint(trackId: string, init?: Partial<Omit<CheckpointNode, 'uid'>>): void;
  insertCheckpointBetween(trackId: string, sourceUid: string, targetUid: string, edgeKind: 'nextIndex' | 'specific' | BranchEdgeKind, sourceHandle?: string): string | null;
  insertCheckpointRelative(trackId: string, anchorUid: string, where: 'before' | 'after'): string | null;
  deleteCheckpoints(trackId: string, uids: string[]): void;
  duplicateCheckpoint(trackId: string, uid: string): void;
  deleteCheckpoint(trackId: string, uid: string): void;
  updateCheckpoint(trackId: string, uid: string, patch: Partial<Omit<CheckpointNode, 'uid'>>): boolean;
  moveCheckpoints(trackId: string, moves: { uid: string; position2d: CheckpointNode['position2d'] }[]): void;
  connectTrackCheckpoints(trackId: string, sourceUid: string, targetUid: string): void;
  disconnectTrackCheckpoints(trackId: string, sourceUid: string, targetUid: string): void;
  createFlowGroup(trackId: string, options?: { title?: string; color?: string; memberUids?: string[];
    bounds?: Pick<FlowGroupDef, 'x' | 'y' | 'width' | 'height'> }): string | null;
  updateFlowGroup(trackId: string, groupId: string, patch: Partial<Omit<FlowGroupDef, 'id'>>): void;
  deleteFlowGroup(trackId: string, groupId: string): void;
  moveFlowGroup(trackId: string, groupId: string, position: CheckpointNode['position2d'], moveMembers?: boolean): void;
  autoLayoutTrack(trackId: string): void;
  reorderCheckpoint(trackId: string, uid: string, direction: 'up' | 'down'): void;
  addSubcondition(trackId: string): void;
  updateSubcondition(trackId: string, id: string, patch: Partial<Pick<SubConditionDef, 'id' | 'condition'>>): boolean;
  deleteSubcondition(trackId: string, id: string): void;
};
export type StatePatch = Partial<ProjectState> | ((state: ProjectState) => Partial<ProjectState>);

function snapshot(state: Snapshot): Snapshot {
  const { schemaVersion, meta, worldRegistry, landmarks, outfitPresets, tracks, v2Extensions, zones,
    selectedZoneId, selectedAreaIndex, hidden, orientations, activeTrackId, hiddenTrackIds, selectedTarget } = state;
  return { schemaVersion, meta, worldRegistry, landmarks, outfitPresets, tracks, v2Extensions, zones,
    selectedZoneId, selectedAreaIndex, hidden, orientations, activeTrackId, hiddenTrackIds, selectedTarget };
}

export function selectedCheckpoint(state: Pick<ProjectState, 'selectedTarget' | 'tracks'>) {
  const target = state.selectedTarget;
  if (target.kind === 'checkpoint') {
    return state.tracks.find(track => track.id === target.trackId)?.checkpoints.find(node => node.uid === target.uid);
  }
}

export function currentProject(state: ProjectState = useProject.getState()): Project {
  const { schemaVersion, meta, worldRegistry, spatialCatalog, outfitPresets, tracks, v2Extensions } = state;
  return { schemaVersion, meta, worldRegistry, spatialCatalog, outfitPresets, tracks, v2Extensions };
}

function readOrientations(zones: Project['spatialCatalog']['zones']) {
  return Object.fromEntries(zones.flatMap(zone => {
    const yaw = zone.extensions?.previewYaw;
    return typeof yaw === 'number' && Number.isFinite(yaw) ? [[zone.id, yaw]] : [];
  }));
}

function loaded(project: Project, filePath: string | null) {
  const { spatialCatalog, ...fields } = project;
  return {
    ...fields, ...initialZones(), ...spatialCatalog, spatialCatalog, orientations: readOrientations(spatialCatalog.zones),
    activeTrackId: project.tracks[0]?.id ?? null, hiddenTrackIds: [], selectedTarget: { kind: 'project' } as const,
    filePath, savedProject: project, dirty: false, past: [], future: [], dragStart: null, dragReadout: null,
    hit: null, focusStage: null,
  };
}

function changed<Value extends object>(value: Value, patch: Partial<Value>) {
  return (Object.keys(patch) as (keyof Value)[]).some(key => value[key] !== patch[key]);
}

export const useProject = create<ProjectState>((internalSet, get, api) => {
  const set = (patch: StatePatch) => internalSet(state => {
    const update = typeof patch === 'function' ? patch(state) : patch;
    if (state === update) return state;
    const zones = update.zones ?? update.spatialCatalog?.zones ?? state.zones;
    const landmarks = update.landmarks ?? update.spatialCatalog?.landmarks ?? state.landmarks;
    const spatialCatalog = zones === state.zones && landmarks === state.landmarks ? state.spatialCatalog : { zones, landmarks };
    const merged = { ...state, ...update, zones, landmarks, spatialCatalog };
    if (zones !== state.zones && !update.orientations) merged.orientations = readOrientations(zones);
    const saved = merged.savedProject;
    const project = currentProject(merged);
    merged.dirty = changed(saved.meta, { ...project.meta, updatedAt: saved.meta.updatedAt }) ||
      saved.spatialCatalog.zones !== zones || saved.spatialCatalog.landmarks !== landmarks ||
      saved.tracks !== project.tracks || saved.worldRegistry !== project.worldRegistry ||
      saved.outfitPresets !== project.outfitPresets || saved.v2Extensions !== project.v2Extensions;
    return merged;
  });
  api.setState = set;
  const record = (patch: Partial<Snapshot>) => set(state => state.dragStart ? state : ({
    ...patch, past: [...state.past, snapshot(state)], future: [],
  }));
  const replaceTrack = (track: MissionTrack, replacement: MissionTrack, selection?: Partial<Snapshot>) => {
    if (track !== replacement) record({ ...selection, tracks: get().tracks.map(item => item === track ? replacement : item) });
  };
  const findTrack = (id: string) => get().tracks.find(track => track.id === id);
  const checkpointSelection = (trackId: string, uid: string): Partial<Snapshot> => ({
    activeTrackId: trackId, selectedTarget: { kind: 'checkpoint', trackId, uid }, selectedZoneId: null, selectedAreaIndex: 0,
  });
  const insertCheckpoint = (track: MissionTrack, index: number, anchor: CheckpointNode,
    position2d: CheckpointNode['position2d'], shiftFrom: number, jumpTargetId?: string | null, sourceHandle?: string) => {
    const uid = nextCheckpointUid(get().tracks);
    const node: CheckpointNode = { uid, label: translate('newNodeDefault'), zoneId: anchor.zoneId || '', position2d,
      id: jumpTargetId ? nextCheckpointId(track) : null,
      nextCheckpoint: jumpTargetId ? { selectorType: 'SpecificId', id: jumpTargetId } : null,
      ...(get().meta.mode === 'v2' && { v2: createDefaultV2Node('objective') }) };
    const before = track.checkpoints[index] === anchor;
    const shifted = new Map<string, number>();
    const fixedPositions = before ? [position2d] : [anchor.position2d, position2d];
    const toShift = track.checkpoints.filter(item => item.position2d.x >= shiftFrom && (item !== anchor || before))
      .sort((a, b) => a.position2d.x - b.position2d.x);
    let shift = checkpointSpacing.x;
    for (const item of toShift) {
      const { x, y } = item.position2d;
      // Very short and backward edges can still overlap after the standard shift.
      for (const fixed of fixedPositions) {
        if (Math.abs(x + shift - fixed.x) < 256 && Math.abs(y - fixed.y) < 158) {
          shift = fixed.x + checkpointSpacing.x - x;
        }
      }
      shifted.set(item.uid, x + shift);
    }
    const checkpoints = track.checkpoints.map(item => {
      let updated = item;
      const x = shifted.get(item.uid);
      if (x !== undefined) updated = { ...item, position2d: { ...item.position2d, x } };
      if (item !== anchor || jumpTargetId === undefined || sourceHandle !== undefined) return updated;
      return { ...updated, nextCheckpoint: node.id
        ? { ...anchor.nextCheckpoint, selectorType: 'SpecificId' as const, id: node.id } : null };
    });
    checkpoints.splice(index, 0, node);
    let replacement = { ...track, checkpoints };
    if (sourceHandle !== undefined) {
      if (anchor.nextCheckpoint?.selectorType === 'NextIndex') {
        const originalNext = track.checkpoints[index];
        if (originalNext) replacement = connectCheckpoints(replacement, anchor.uid, originalNext.uid);
        else replacement = { ...replacement, checkpoints: replacement.checkpoints.map(item =>
          item.uid === anchor.uid ? { ...item, nextCheckpoint: null } : item) };
      }
      replacement = connectCheckpoints(replacement, anchor.uid, uid, sourceHandle);
    }
    const groups = shifted.size ? readTrackFlowGroups(track) : [];
    const expanded = groups.map(group => {
      if (!group.memberUids.some(member => shifted.has(member))) return group;
      const bounds = computeGroupBounds(checkpoints, group.memberUids);
      const x = Math.min(group.x, bounds.x);
      const y = Math.min(group.y, bounds.y);
      return { ...group, x, y, width: Math.max(group.x + group.width, bounds.x + bounds.width) - x,
        height: Math.max(group.y + group.height, bounds.y + bounds.height) - y };
    });
    replaceTrack(track, groups.length ? writeTrackFlowGroups(replacement, expanded) : replacement,
      checkpointSelection(track.id, uid));
    return uid;
  };
  const duplicateId = (track: MissionTrack, id: string | null | undefined, uid?: string) =>
    !!id && track.checkpoints.some(node => node.uid !== uid && node.id === id);
  const updateV2Collection = <Key extends 'npcCatalog' | 'variables'>(key: Key,
    update: (items: V2ProjectExtensions[Key]) => V2ProjectExtensions[Key]) => {
    const extensions = getV2Extensions(get());
    if (!extensions || get().dragStart) return false;
    const items = extensions[key];
    const updated = update(items);
    return updated !== items && get().updateV2Extensions({ [key]: updated });
  };
  const nodeContext = (zoneId: string, previous?: V2NodeConfig) => {
    const previousPoint = previous?.nodeType === 'interact' ? previous.point
      : previous?.nodeType === 'stageWarp' ? previous.destination
      : previous?.nodeType === 'npc' ? previous.spawnPoint : undefined;
    const { zones, orientations } = get();
    const zone = zones.find(item => item.id === zoneId);
    const zonePoint = zone && buildZoneAreaSpatialOptions([zone], orientations)[0];
    const point = previousPoint ?? zonePoint;
    return { zoneId: previousPoint ? previousPoint.sourceZoneId ?? undefined : zoneId,
      areaIndex: previousPoint ? previousPoint.sourceAreaIndex : zonePoint?.areaIndex,
      stage: point?.stage ?? zone?.areas[0]?.stage, point };
  };
  return {
    ...zoneState(set, get, record, snapshot), ...loaded(createDefaultProject(), null),
    loadProject: (project, path = null) => set(loaded(project, path)),
    markSaved(filePath, request, updatedAt) {
      set(state => ({ filePath, savedProject: request, meta: { ...state.meta, updatedAt } }));
    },
    selectTarget(target) {
      if (target.kind === 'zone') return get().select(target.id);
      if (target.kind === 'checkpoint' && !findTrack(target.trackId)?.checkpoints.some(node => node.uid === target.uid)) return;
      if (!get().dragStart) set({ selectedTarget: target, selectedZoneId: null, selectedAreaIndex: 0,
        ...(target.kind === 'track' && { activeTrackId: target.id }),
        ...(target.kind === 'checkpoint' && { activeTrackId: target.trackId }) });
    },
    updateMeta(patch) {
      const { meta } = get();
      if (patch.name !== undefined && !patch.name.trim()) return;
      if (patch.exportConfig && !/^[A-Za-z0-9_\-\u4e00-\u9fa5 ]+$/.test(patch.exportConfig.targetSubdir)) return;
      if (changed(meta, patch)) record({ meta: { ...meta, ...patch } });
    },
    addOutfitPreset(preset) {
      const { dragStart, outfitPresets } = get();
      const name = preset.name.trim();
      if (dragStart || !name || !preset.parts.length || preset.parts.some(part => !part.trim())) return null;
      const id = 'preset_custom_' + crypto.randomUUID();
      record({ outfitPresets: [...outfitPresets, { ...preset, id, name, parts: [...preset.parts] }] });
      return id;
    },
    updateOutfitPreset(id, patch) {
      const { dragStart, outfitPresets } = get();
      const current = outfitPresets.find(item => item.id === id);
      if (dragStart || !current) return false;
      const next = { ...current, ...patch, id };
      const name = next.name?.trim();
      if (!name || !next.parts?.length || next.parts.some(part => !actionOptions.cosplayPartList.some(option => option.id === part))) return false;
      record({ outfitPresets: outfitPresets.map(item => item === current
        ? { ...next, name, parts: [...next.parts] } : item) });
      return true;
    },
    deleteOutfitPreset(id) {
      const { outfitPresets } = get();
      if (outfitPresets.some(item => item.id === id)) record({ outfitPresets: outfitPresets.filter(item => item.id !== id) });
    },
    updateV2Extensions(patch) {
      const state = get();
      const current = getV2Extensions(state);
      if (!current || state.dragStart) return false;
      if (!changed(current, patch)) return true;
      const next = { ...current, ...patch };
      if (!isV2ProjectExtensions(next)) return false;
      record({ v2Extensions: structuredClone(next) });
      return true;
    },
    updateV2Meta(patch) {
      const current = getV2Extensions(get());
      return !!current && (!changed(current.meta, patch) || get().updateV2Extensions({ meta: { ...current.meta, ...patch } }));
    },
    updateV2CompilerOptions(patch) {
      const current = getV2Extensions(get());
      return !!current && (!changed(current.compilerOptions, patch) ||
        get().updateV2Extensions({ compilerOptions: { ...current.compilerOptions, ...patch } }));
    },
    addNpcTemplate(template) {
      const id = template.id ?? 'npc_' + crypto.randomUUID();
      return updateV2Collection('npcCatalog', items => items.some(item => item.id === id)
        ? items : [...items, { ...template, id }]) ? id : null;
    },
    updateNpcTemplate(id, patch) {
      return updateV2Collection('npcCatalog', items => items.some(item => item.id === id && changed(item, patch))
        ? items.map(item => item.id === id ? { ...item, ...patch, id } : item) : items);
    },
    deleteNpcTemplate(id) {
      const state = get();
      const extensions = getV2Extensions(state);
      if (state.dragStart || !extensions?.npcCatalog.some(item => item.id === id)) return false;
      const tracks = state.tracks.map(track => {
        const checkpoints = track.checkpoints.map(checkpoint => {
          const config = getV2NodeConfig(checkpoint);
          return config?.nodeType === 'npc' && config.templateId === id
            ? { ...checkpoint, v2: { ...config, templateId: null } } : checkpoint;
        });
        return checkpoints.some((checkpoint, index) => checkpoint !== track.checkpoints[index])
          ? { ...track, checkpoints } : track;
      });
      record({ v2Extensions: { ...extensions, npcCatalog: extensions.npcCatalog.filter(item => item.id !== id) }, tracks });
      return true;
    },
    addV2Variable(variable) {
      const id = variable.id ?? 'variable_' + crypto.randomUUID();
      return updateV2Collection('variables', items => items.some(item => item.id === id)
        ? items : [...items, { ...variable, id }]) ? id : null;
    },
    updateV2Variable(id, patch) {
      return updateV2Collection('variables', items => items.some(item => item.id === id && changed(item, patch))
        ? items.map(item => item.id === id ? { ...item, ...patch, id } : item) : items);
    },
    deleteV2Variable(id) {
      return updateV2Collection('variables', items => items.some(item => item.id === id)
        ? items.filter(item => item.id !== id) : items);
    },
    addV2Checkpoint(trackId, nodeType, position2d) {
      const state = get();
      const track = findTrack(trackId);
      if (state.meta.mode !== 'v2' || !track || state.dragStart) return null;
      const uid = nextCheckpointUid(state.tracks);
      state.addCheckpoint(trackId, { id: nextCheckpointId(track),
        v2: createDefaultV2Node(nodeType, nodeContext(state.selectedZoneId ?? '')),
        ...(position2d && { position2d }) });
      return uid;
    },
    updateCheckpointV2(trackId, uid, v2Config) {
      return get().meta.mode === 'v2' && isV2NodeConfig(v2Config) &&
        get().updateCheckpoint(trackId, uid, { v2: structuredClone(v2Config) });
    },
    convertCheckpointV2Type(trackId, uid, nextNodeType) {
      const node = findTrack(trackId)?.checkpoints.find(item => item.uid === uid);
      if (!node || get().meta.mode !== 'v2' || get().dragStart) return false;
      const current = getV2NodeConfig(node);
      if (current?.nodeType === nextNodeType) return true;
      return get().updateCheckpointV2(trackId, uid, createDefaultV2Node(nextNodeType, nodeContext(node.zoneId, current)));
    },
    connectBranchCheckpoint(trackId, sourceUid, sourceHandle, targetUid) {
      const track = findTrack(trackId);
      if (track && get().meta.mode === 'v2') replaceTrack(track, connectCheckpoints(track, sourceUid, targetUid, sourceHandle));
    },
    disconnectBranchCheckpoint(trackId, sourceUid, sourceHandle) {
      const track = findTrack(trackId);
      if (track && get().meta.mode === 'v2') replaceTrack(track, disconnectCheckpoints(track, sourceUid, undefined, sourceHandle));
    },
    insertCheckpointOnBranch(trackId, sourceUid, sourceHandle, targetUid) {
      const track = findTrack(trackId);
      const source = track?.checkpoints.find(node => node.uid === sourceUid);
      const branch = source && getCheckpointBranch(source, sourceHandle);
      return branch ? get().insertCheckpointBetween(trackId, sourceUid, targetUid, branch.kind, sourceHandle) : null;
    },
    addTrack() {
      const { tracks, meta } = get();
      const id = nextTrackId(tracks);
      const fileName = meta.mode === 'v2' ? nextTrackFileName(tracks, '.code') : nextTrackFileName(tracks);
      record({ tracks: [...tracks, createTrack(id, fileName, translate('newTrackDefault', id.slice(6)))],
        activeTrackId: id, selectedTarget: { kind: 'track', id }, selectedZoneId: null, selectedAreaIndex: 0 });
    },
    updateTrack(id, patch) {
      const { tracks, dragStart } = get();
      const track = tracks.find(item => item.id === id);
      if (!track || dragStart) return false;
      if (patch.fileName !== undefined) {
        const fileName = patch.fileName.trim();
        if (!fileName || tracks.some(item => item !== track && item.fileName.toLowerCase() === fileName.toLowerCase())) return false;
        patch = { ...patch, fileName };
      }
      if (changed(track, patch)) replaceTrack(track, { ...track, ...patch });
      return true;
    },
    deleteTrack(id) {
      const state = get();
      if (state.tracks.length <= 1 || !state.tracks.some(track => track.id === id)) return;
      const tracks = state.tracks.filter(track => track.id !== id);
      const activeTrackId = state.activeTrackId === id ? tracks[0].id : state.activeTrackId;
      record({ tracks, activeTrackId, hiddenTrackIds: state.hiddenTrackIds.filter(hidden => hidden !== id),
        ...(((state.selectedTarget.kind === 'track' && state.selectedTarget.id === id) ||
          (state.selectedTarget.kind === 'checkpoint' && state.selectedTarget.trackId === id)) &&
          { selectedTarget: { kind: 'track', id: activeTrackId ?? tracks[0].id } }) });
    },
    toggleTrackHidden(id) {
      const { hiddenTrackIds } = get();
      record({ hiddenTrackIds: hiddenTrackIds.includes(id) ? hiddenTrackIds.filter(hidden => hidden !== id) : [...hiddenTrackIds, id] });
    },
    addCheckpoint(trackId, init) {
      const state = get();
      const track = findTrack(trackId);
      if (!track) return;
      const uid = nextCheckpointUid(state.tracks);
      const id = init?.id?.trim() || null;
      if (duplicateId(track, id)) return;
      const last = track.checkpoints.at(-1)?.position2d;
      const position2d = last ? { x: Math.max(...track.checkpoints.map(node => node.position2d.x)) + checkpointSpacing.x, y: last.y }
        : { x: 0, y: 0 };
      const node: CheckpointNode = { label: translate('newNodeDefault'), zoneId: state.selectedZoneId ?? '', position2d,
        nextCheckpoint: null, ...(state.meta.mode === 'v2' && { v2: createDefaultV2Node('objective') }), ...init, id, uid };
      replaceTrack(track, { ...track, checkpoints: [...track.checkpoints, node] }, checkpointSelection(trackId, uid));
    },
    insertCheckpointBetween(trackId, sourceUid, targetUid, edgeKind, sourceHandle) {
      const track = findTrack(trackId);
      if (!track || get().dragStart) return null;
      const index = track.checkpoints.findIndex(node => node.uid === sourceUid);
      const source = track.checkpoints[index];
      const target = track.checkpoints.find(node => node.uid === targetUid);
      if (!source || !target) return null;
      if (edgeKind === 'nextIndex' && track.checkpoints[index + 1] !== target) return null;
      if (edgeKind === 'nextIndex' && source.nextCheckpoint && source.nextCheckpoint.selectorType !== 'NextIndex') return null;
      if (edgeKind === 'specific' && target.id &&
        (source.nextCheckpoint?.selectorType !== 'SpecificId' || source.nextCheckpoint.id !== target.id)) return null;
      const isBranch = edgeKind === 'choice' || edgeKind === 'interactOption';
      if (isBranch) {
        const branch = sourceHandle && getCheckpointBranch(source, sourceHandle);
        if (get().meta.mode !== 'v2' || !branch || branch.kind !== edgeKind ||
          !target.id || branch.nextCheckpointId !== target.id) return null;
      }
      const { x: sourceX, y: sourceY } = source.position2d;
      const { x: targetX, y: targetY } = target.position2d;
      const useMidpoint = targetX - sourceX >= checkpointSpacing.x * 1.8;
      const position2d = { x: useMidpoint ? Math.round((sourceX + targetX) / 2) : sourceX + checkpointSpacing.x,
        y: Math.round((sourceY + targetY) / 2) };
      return insertCheckpoint(track, index + 1, source, position2d, useMidpoint ? Infinity : targetX - 20,
        edgeKind === 'specific' || isBranch ? target.id || null : undefined, isBranch ? sourceHandle : undefined);
    },
    insertCheckpointRelative(trackId, anchorUid, where) {
      const track = findTrack(trackId);
      if (!track || get().dragStart) return null;
      const index = track.checkpoints.findIndex(node => node.uid === anchorUid);
      const anchor = track.checkpoints[index];
      if (!anchor) return null;
      const { x, y } = anchor.position2d;
      if (where === 'before') return insertCheckpoint(track, index, anchor, { x, y }, x - 20);
      const next = track.checkpoints[index + 1];
      if (next && (!anchor.nextCheckpoint || anchor.nextCheckpoint.selectorType === 'NextIndex')) {
        return get().insertCheckpointBetween(trackId, anchorUid, next.uid, 'nextIndex');
      }
      const position2d = { x: x + checkpointSpacing.x, y };
      return insertCheckpoint(track, index + 1, anchor, position2d, x + 20);
    },
    duplicateCheckpoint(trackId, uid) {
      const track = findTrack(trackId);
      const node = track?.checkpoints.find(item => item.uid === uid);
      if (!track || !node) return;
      get().addCheckpoint(trackId, { ...structuredClone(node), id: nextCheckpointId(track),
        position2d: { x: node.position2d.x + 32, y: node.position2d.y + checkpointSpacing.y } });
    },
    deleteCheckpoint(trackId, uid) {
      get().deleteCheckpoints(trackId, [uid]);
    },
    deleteCheckpoints(trackId, uids) {
      const track = findTrack(trackId);
      if (!track) return;
      const removed = new Set(uids);
      const deleted = track.checkpoints.filter(node => removed.has(node.uid));
      if (!deleted.length) return;
      const ids = deleted.flatMap(node => node.id ? [node.id] : []);
      const includeV2 = get().meta.mode === 'v2';
      const checkpoints = track.checkpoints.filter(item => !removed.has(item.uid))
        .map(item => ids.reduce((updated, id) => renameCheckpointReferences(updated, id, null, includeV2), item));
      const selected = get().selectedTarget;
      const groups = pruneFlowGroups(readTrackFlowGroups(track), new Set(checkpoints.map(item => item.uid)));
      replaceTrack(track, writeTrackFlowGroups({ ...track, checkpoints }, groups), selected.kind === 'checkpoint' && selected.trackId === trackId && removed.has(selected.uid)
        ? { selectedTarget: { kind: 'track', id: trackId } } : undefined);
    },
    updateCheckpoint(trackId, uid, patch) {
      const track = findTrack(trackId);
      const node = track?.checkpoints.find(item => item.uid === uid);
      if (!track || !node || get().dragStart) return false;
      if (patch.id !== undefined) patch = { ...patch, id: patch.id?.trim() || null };
      if (duplicateId(track, patch.id, uid)) return false;
      if (!changed(node, patch)) return true;
      const includeV2 = get().meta.mode === 'v2';
      const checkpoints = track.checkpoints.map(item => {
        const updated = item === node ? { ...item, ...patch } : item;
        if (!node.id || patch.id === undefined || patch.id === node.id) return updated;
        return renameCheckpointReferences(updated, node.id, patch.id, includeV2);
      });
      replaceTrack(track, { ...track, checkpoints });
      return true;
    },
    moveCheckpoints(trackId, moves) {
      const track = findTrack(trackId);
      if (!track) return;
      const positions = new Map(moves.map(move => [move.uid, move.position2d]));
      const checkpoints = track.checkpoints.map(node => {
        const position2d = positions.get(node.uid);
        return position2d && (position2d.x !== node.position2d.x || position2d.y !== node.position2d.y)
          ? { ...node, position2d } : node;
      });
      if (checkpoints.some((node, index) => node !== track.checkpoints[index])) replaceTrack(track, { ...track, checkpoints });
    },
    connectTrackCheckpoints(trackId, sourceUid, targetUid) {
      const track = findTrack(trackId);
      if (track) replaceTrack(track, connectCheckpoints(track, sourceUid, targetUid));
    },
    disconnectTrackCheckpoints(trackId, sourceUid, targetUid) {
      const track = findTrack(trackId);
      if (track) replaceTrack(track, disconnectCheckpoints(track, sourceUid, targetUid));
    },
    createFlowGroup(trackId, options = {}) {
      const track = findTrack(trackId);
      if (!track || get().dragStart) return null;
      const groups = readTrackFlowGroups(track);
      const requested = new Set(options.memberUids);
      const memberUids = track.checkpoints.filter(node => requested.has(node.uid)).map(node => node.uid);
      const id = nextFlowGroupId(groups);
      const group = { id, title: options.title ?? translate('newGroupDefault', id.slice(6)),
        color: options.color ?? flowGroupColors[groups.length % flowGroupColors.length], memberUids,
        ...(options.bounds ?? computeGroupBounds(track.checkpoints, memberUids)) };
      replaceTrack(track, writeTrackFlowGroups(track, [...groups, group]));
      return id;
    },
    updateFlowGroup(trackId, groupId, patch) {
      const track = findTrack(trackId);
      if (!track || get().dragStart) return;
      const groups = readTrackFlowGroups(track);
      const group = groups.find(item => item.id === groupId);
      if (!group || !changed(group, patch)) return;
      const updated = { ...group, ...patch };
      if (patch.memberUids) {
        const requested = new Set(patch.memberUids);
        updated.memberUids = track.checkpoints.filter(node => requested.has(node.uid)).map(node => node.uid);
      }
      replaceTrack(track, writeTrackFlowGroups(track, groups.map(item => item === group ? updated : item)));
    },
    deleteFlowGroup(trackId, groupId) {
      const track = findTrack(trackId);
      if (!track || get().dragStart) return;
      const groups = readTrackFlowGroups(track);
      if (groups.some(group => group.id === groupId)) {
        replaceTrack(track, writeTrackFlowGroups(track, groups.filter(group => group.id !== groupId)));
      }
    },
    moveFlowGroup(trackId, groupId, position, moveMembers = true) {
      const track = findTrack(trackId);
      if (!track || get().dragStart) return;
      const groups = readTrackFlowGroups(track);
      const group = groups.find(item => item.id === groupId);
      if (!group) return;
      const dx = position.x - group.x;
      const dy = position.y - group.y;
      if ((!dx && !dy) || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
      const members = new Set(group.memberUids);
      const checkpoints = moveMembers ? track.checkpoints.map(node => members.has(node.uid)
        ? { ...node, position2d: { x: node.position2d.x + dx, y: node.position2d.y + dy } } : node) : track.checkpoints;
      replaceTrack(track, writeTrackFlowGroups({ ...track, checkpoints },
        groups.map(item => item === group ? { ...item, ...position } : item)));
    },
    autoLayoutTrack(trackId) {
      const track = findTrack(trackId);
      if (!track) return;
      const laidOut = autoLayoutCheckpoints(track);
      const groups = pruneFlowGroups(readTrackFlowGroups(track), new Set(laidOut.checkpoints.map(node => node.uid)));
      replaceTrack(track, writeTrackFlowGroups(laidOut, groups.map(group => group.memberUids.length
        ? { ...group, ...computeGroupBounds(laidOut.checkpoints, group.memberUids) } : group)));
    },
    reorderCheckpoint(trackId, uid, direction) {
      const track = findTrack(trackId);
      if (!track) return;
      const index = track.checkpoints.findIndex(node => node.uid === uid);
      const next = index + (direction === 'up' ? -1 : 1);
      if (index < 0 || !track.checkpoints[next]) return;
      const checkpoints = [...track.checkpoints];
      [checkpoints[index], checkpoints[next]] = [checkpoints[next], checkpoints[index]];
      replaceTrack(track, { ...track, checkpoints });
    },
    addSubcondition(trackId) {
      const track = get().tracks.find(item => item.id === trackId);
      if (track) replaceTrack(track, { ...track, subconditions: [...track.subconditions,
        { id: nextSubconditionId(track), condition: '' }] });
    },
    updateSubcondition(trackId, id, patch) {
      const track = get().tracks.find(item => item.id === trackId);
      const condition = track?.subconditions.find(item => item.id === id);
      if (!track || !condition || get().dragStart) return false;
      const next = { ...condition, ...patch, id: patch.id?.trim() ?? id };
      if (!next.id || track.subconditions.some(item => item !== condition && item.id === next.id)) return false;
      if (changed(condition, next)) replaceTrack(track, { ...track, subconditions: track.subconditions.map(item => item === condition ? next : item) });
      return true;
    },
    deleteSubcondition(trackId, id) {
      const track = get().tracks.find(item => item.id === trackId);
      if (track?.subconditions.some(item => item.id === id)) replaceTrack(track, { ...track,
        subconditions: track.subconditions.filter(item => item.id !== id) });
    },
    undo() {
      const state = get();
      const before = state.past.at(-1);
      if (before && !state.dragStart) set({ ...before, meta: { ...before.meta, updatedAt: state.meta.updatedAt },
        past: state.past.slice(0, -1), future: [...state.future, snapshot(state)] });
    },
    redo() {
      const state = get();
      const after = state.future.at(-1);
      if (after && !state.dragStart) set({ ...after, meta: { ...after.meta, updatedAt: state.meta.updatedAt },
        future: state.future.slice(0, -1), past: [...state.past, snapshot(state)] });
    },
  };
});
