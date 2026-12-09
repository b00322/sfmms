import type { ConditionBlock, MissionTrack, Project } from './contracts';

export function createTrack(id: string, fileName: string, title: string): MissionTrack {
  return { id, fileName, title, enabled: true, listMission: null, addTitleInList: null,
    addTitleInPanel: null, subconditions: [], checkpoints: [] };
}

export function createDefaultProject(name = '未命名工程'): Project {
  const now = new Date().toISOString();
  return {
    schemaVersion: '1.0.0',
    meta: { id: crypto.randomUUID(), name: name.trim() || '未命名工程', author: '', description: '', mode: 'v1',
      createdAt: now, updatedAt: now, exportConfig: { targetSubdir: 'MyMission', bundleAsMultiFile: false } },
    worldRegistry: { maps: [] }, spatialCatalog: { zones: [], landmarks: [] }, outfitPresets: [],
    tracks: [createTrack('track_main', 'main.json', '主线任务')], v2Extensions: {},
  };
}

const conditionKeys = ['condition', 'travelCondition'] as const;
export type ZoneReference = { trackId: string; trackTitle: string } & (
  { kind: 'zoneIdsFilter'; index: number } |
  { kind: 'checkpoint' | typeof conditionKeys[number]; checkpointUid: string; checkpointLabel: string; index?: number }
);

export function findZoneReferences(tracks: MissionTrack[], zoneId: string): ZoneReference[] {
  if (!zoneId) return [];
  const references: ZoneReference[] = [];
  for (const track of tracks) {
    const owner = { trackId: track.id, trackTitle: track.title || track.fileName };
    track.zoneIdsFilter?.forEach((id, index) => {
      if (id === zoneId) references.push({ ...owner, kind: 'zoneIdsFilter', index });
    });
    for (const node of track.checkpoints) {
      const checkpoint = { ...owner, checkpointUid: node.uid, checkpointLabel: node.label || node.id || node.uid };
      if (node.zoneId === zoneId) references.push({ ...checkpoint, kind: 'checkpoint' });
      for (const key of conditionKeys) node[key]?.itemConditions?.forEach((item, index) => {
        if (item.zone === zoneId) references.push({ ...checkpoint, kind: key, index });
      });
    }
  }
  return references;
}

function replaceZoneReferences(tracks: MissionTrack[], oldId: string, newId: string) {
  if (!oldId || oldId === newId) return tracks;
  function updateCondition(block: ConditionBlock | null | undefined) {
    if (!block?.itemConditions?.some(item => item.zone === oldId)) return block;
    return { ...block, itemConditions: block.itemConditions.flatMap(item => item.zone !== oldId ? [item]
      : newId ? [{ ...item, zone: newId }] : []) };
  }
  const updated = tracks.map(track => {
    const checkpoints = track.checkpoints.map(node => {
      const zoneId = node.zoneId === oldId ? newId : node.zoneId;
      const condition = updateCondition(node.condition);
      const travelCondition = updateCondition(node.travelCondition);
      return zoneId === node.zoneId && condition === node.condition && travelCondition === node.travelCondition ? node
        : { ...node, zoneId, ...(condition !== node.condition && { condition }),
          ...(travelCondition !== node.travelCondition && { travelCondition }) };
    });
    const filter = track.zoneIdsFilter;
    const zoneIdsFilter = filter?.includes(oldId)
      ? filter.flatMap(id => id !== oldId ? [id] : newId ? [newId] : []) : filter;
    return zoneIdsFilter === filter && checkpoints.every((node, index) => node === track.checkpoints[index]) ? track
      : { ...track, checkpoints, ...(zoneIdsFilter !== filter && { zoneIdsFilter }) };
  });
  return updated.every((track, index) => track === tracks[index]) ? tracks : updated;
}

export const renameZoneReferences = replaceZoneReferences;
export const clearZoneReferences = (tracks: MissionTrack[], zoneId: string) => replaceZoneReferences(tracks, zoneId, '');

function nextUnique(existing: Iterable<string | null | undefined>, prefix: string, suffix = '') {
  const used = new Set(Array.from(existing, value => value?.toLowerCase()));
  let number = 1;
  while (used.has(`${prefix}${number}${suffix}`.toLowerCase())) number++;
  return `${prefix}${number}${suffix}`;
}

export const nextTrackId = (tracks: MissionTrack[]) => nextUnique(tracks.map(track => track.id), 'track_');
export const nextTrackFileName = (tracks: MissionTrack[], suffix = '.json') => nextUnique(tracks.map(track => track.fileName), 'track_', suffix);
export const nextCheckpointUid = (tracks: MissionTrack[]) =>
  nextUnique(tracks.flatMap(track => track.checkpoints.map(node => node.uid)), 'checkpoint_');
export const nextCheckpointId = (track: MissionTrack) => nextUnique(track.checkpoints.map(node => node.id), 'checkpoint_');
export const nextSubconditionId = (track: MissionTrack) => nextUnique(track.subconditions.map(condition => condition.id), 'subcondition_');

export function updateTravelDescription(block: ConditionBlock | null | undefined, description: string): ConditionBlock | null {
  if (description.trim()) return { ...block, description };
  const next = { ...block };
  delete next.description;
  const configured = next.condition?.trim() || next.failDescription?.trim() ||
    [next.duration, next.rp, next.rpPerSec].some(Number.isFinite) ||
    [next.reset, next.hideProgress, next.hidePanel].some(value => value === true) ||
    [next.itemConditions, next.onMetCondition, next.onViolateCondition, next.onComplete].some(entries => entries?.length) ||
    next.nextCheckpoint || Object.keys(next.extensions ?? {}).length;
  return configured ? next : null;
}
