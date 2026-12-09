import type { CheckpointNode, MissionTrack } from './contracts';

export type FlowGroupDef = {
  id: string;
  title: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  memberUids: string[];
};

export const flowGroupColors = ['#55cfc3', '#eab66b', '#b59bf3', '#78adf5', '#ee92b4', '#91cb87'] as const;

export function readTrackFlowGroups(track: MissionTrack): FlowGroupDef[] {
  const raw = track.extensions?.__studioGroups;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap(value => {
    if (!value || typeof value !== 'object') return [];
    const { id, title, color, x, y, width, height, memberUids } = value;
    if (typeof id !== 'string' || !id || seen.has(id) || typeof title !== 'string' ||
        typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color) ||
        ![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0 ||
        !Array.isArray(memberUids) || !memberUids.every(uid => typeof uid === 'string')) return [];
    seen.add(id);
    return [{ id, title, color, x, y, width, height, memberUids: [...new Set<string>(memberUids)] }];
  });
}

export function writeTrackFlowGroups(track: MissionTrack, groups: FlowGroupDef[]): MissionTrack {
  if (groups.length) return { ...track, extensions: { ...track.extensions, __studioGroups: groups } };
  if (!track.extensions || !('__studioGroups' in track.extensions)) return track;
  const { __studioGroups, ...extensions } = track.extensions;
  const { extensions: previous, ...rest } = track;
  return Object.keys(extensions).length ? { ...rest, extensions } : rest;
}

export function computeGroupBounds(checkpoints: CheckpointNode[], memberUids: string[], padding = 24) {
  const members = new Set(memberUids);
  const positions = checkpoints.filter(node => members.has(node.uid)).map(node => node.position2d);
  if (!positions.length) return { x: 0, y: 0, width: 360, height: 230 };
  const left = Math.min(...positions.map(pos => pos.x));
  const top = Math.min(...positions.map(pos => pos.y));
  const right = Math.max(...positions.map(pos => pos.x + 256));
  const bottom = Math.max(...positions.map(pos => pos.y + 158));
  return { x: left - padding, y: top - padding - 38, width: right - left + padding * 2, height: bottom - top + padding * 2 + 38 };
}

export function pruneFlowGroups(groups: FlowGroupDef[], validUids: ReadonlySet<string>): FlowGroupDef[] {
  return groups.map(group => ({ ...group, memberUids: group.memberUids.filter(uid => validUids.has(uid)) }));
}

export function nextFlowGroupId(groups: FlowGroupDef[]): string {
  const ids = new Set(groups.map(group => group.id));
  let index = 1;
  while (ids.has('group_' + index)) index++;
  return 'group_' + index;
}
