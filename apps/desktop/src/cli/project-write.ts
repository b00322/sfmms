import { isDeepStrictEqual } from 'node:util';
import type { Project } from '../shared/contracts';
import { parseProjectJson, serializeProject } from '../shared/project-ir';
import { info } from './context';
import { CliError } from './output';
import { checked, loadProject, summarizeProject, type Context } from './project';

type Track = Project['tracks'][number];
type Zone = Project['spatialCatalog']['zones'][number];
type Node = Track['checkpoints'][number];

export type ProjectView = {
  view?: 'summary' | 'zones' | 'track' | 'nodes' | 'full';
  zoneIds?: string[];
  trackId?: string;
  nodeIds?: string[];
};

export async function readProjectView(file: string, opts: ProjectView = {}) {
  const { project } = await loadProject(file);
  switch (opts.view ?? 'summary') {
    case 'summary': return summarizeProject(project);
    case 'full': return project;
    case 'zones': return { zones: project.spatialCatalog.zones.filter(zone => !opts.zoneIds || opts.zoneIds.includes(zone.id)) };
    case 'track': {
      const track = project.tracks.find(item => item.id === opts.trackId);
      if (!track) throw new CliError('Unknown track: ' + opts.trackId);
      return { track };
    }
    case 'nodes': {
      if (opts.trackId && !project.tracks.some(track => track.id === opts.trackId)) throw new CliError('Unknown track: ' + opts.trackId);
      return { nodes: project.tracks.filter(track => !opts.trackId || track.id === opts.trackId)
        .flatMap(track => track.checkpoints.filter(node => !opts.nodeIds || opts.nodeIds.includes(node.uid))
          .map(node => ({ trackId: track.id, node }))) };
    }
    default: throw new CliError('Unknown project view.');
  }
}

export type ProjectPatch = {
  meta?: Partial<Project['meta']>;
  upsertZones?: (Partial<Zone> & Pick<Zone, 'id'>)[];
  removeZoneIds?: string[];
  upsertTracks?: (Partial<Track> & Pick<Track, 'id'>)[];
  removeTrackIds?: string[];
  upsertNodes?: { trackId: string; node: Partial<Node> & Pick<Node, 'uid'> }[];
  removeNodes?: { trackId: string; nodeId: string }[];
  v2Extensions?: Record<string, unknown>;
};

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function merge(base: unknown, update: Record<string, unknown>): Record<string, unknown> {
  const existing = record(base) ? base : {};
  return { ...existing, ...Object.fromEntries(Object.entries(update).map(([key, value]) => [
    key, record(value) ? merge(Object.hasOwn(existing, key) ? existing[key] : undefined, value) : value,
  ])) };
}

function updateList<T, K extends keyof T>(items: T[], key: K, updates: (Partial<T> & Pick<T, K>)[] = [], removals: T[K][] = []) {
  const byId = new Map(items.map(item => [String(item[key]), item]));
  const seen = new Set<string>();
  for (const item of updates) {
    const id = item?.[key];
    if (typeof id !== 'string' || !id.trim() || seen.has(id) || removals.some(removed => removed === id)) {
      throw new CliError('Invalid, duplicate or conflicting patch ID: ' + String(id));
    }
    seen.add(id);
    byId.set(id, { ...byId.get(id), ...item } as T);
  }
  for (const id of removals) byId.delete(String(id));
  return [...byId.values()];
}

function applyPatch(project: Project, patch: ProjectPatch): Project {
  const tracks = updateList(project.tracks, 'id', patch.upsertTracks, patch.removeTrackIds);
  const trackIds = new Set(tracks.map(track => track.id));
  for (const entry of [...(patch.upsertNodes ?? []), ...(patch.removeNodes ?? [])]) {
    if (!trackIds.has(entry.trackId)) throw new CliError('Unknown track: ' + entry.trackId);
  }
  return {
    ...project,
    meta: patch.meta ? merge(project.meta, patch.meta) as Project['meta'] : project.meta,
    v2Extensions: patch.v2Extensions ? merge(project.v2Extensions, patch.v2Extensions) : project.v2Extensions,
    spatialCatalog: { ...project.spatialCatalog, zones: updateList(project.spatialCatalog.zones, 'id', patch.upsertZones, patch.removeZoneIds) },
    tracks: tracks.map(track => {
      const upserts = patch.upsertNodes?.filter(entry => entry.trackId === track.id).map(entry => entry.node);
      const removals = patch.removeNodes?.filter(entry => entry.trackId === track.id).map(entry => entry.nodeId);
      return upserts?.length || removals?.length
        ? { ...track, checkpoints: updateList(track.checkpoints ?? [], 'uid', upserts, removals) }
        : track;
    }),
  };
}

function diff<T>(before: T[], after: T[], key: (item: T) => string) {
  const previous = new Map(before.map(item => [key(item), item]));
  const current = new Map(after.map(item => [key(item), item]));
  return {
    added: [...current.keys()].filter(id => !previous.has(id)),
    removed: [...previous.keys()].filter(id => !current.has(id)),
    updated: [...current.keys()].filter(id => previous.has(id) && !isDeepStrictEqual(previous.get(id), current.get(id))),
  };
}

export async function writeProjectControlled(ctx: Context, opts: {
  projectPath: string; mode: 'replace' | 'patch'; project?: unknown; patch?: ProjectPatch;
  overwrite?: boolean; dryRun?: boolean;
}) {
  const filePath = await ctx.writable(opts.projectPath);
  if (!/\.sfmproj\.json$/i.test(filePath)) throw new CliError('Expected a .sfmproj.json path.');
  const existing = await info(filePath);
  if (existing && !existing.isFile()) throw new CliError('Project target must be a regular file.');
  if (opts.mode === 'replace' && existing && !opts.overwrite) throw new CliError('Replacing an existing project requires overwrite: true.');
  if (opts.mode === 'patch' && (!existing || !opts.patch || opts.project !== undefined)) throw new CliError('Patch requires an existing project and a patch object.');
  if (opts.mode === 'replace' && (opts.project === undefined || opts.patch !== undefined)) throw new CliError('Replace requires a project object.');
  if (opts.mode !== 'replace' && opts.mode !== 'patch') throw new CliError('Unknown write mode.');
  let before: Project | undefined;
  if (existing) {
    try {
      before = (await loadProject(filePath)).project;
    } catch (error) {
      if (opts.mode === 'patch' || !(error instanceof CliError)) throw error;
    }
  }
  const candidate = opts.mode === 'patch' ? applyPatch(before!, opts.patch!) : opts.project;
  let data: string;
  let project: Project;
  try {
    project = parseProjectJson(JSON.stringify(candidate));
    data = serializeProject(project);
    project = parseProjectJson(data);
  } catch (error) {
    throw new CliError((error as Error).message, 3, 'VALIDATION_FAILED');
  }
  const validationSummary = checked(project);
  const trackInfo = ({ checkpoints: _nodes, ...track }: Track) => track;
  const nodes = (tracks: Track[]) => tracks.flatMap(track => track.checkpoints.map(node => ({ trackId: track.id, node })));
  const diffSummary = {
    meta: [...new Set([...Object.keys(before?.meta ?? {}), ...Object.keys(project.meta)])].filter(key =>
      key !== 'updatedAt' && !isDeepStrictEqual(before?.meta[key as keyof Project['meta']], project.meta[key as keyof Project['meta']])),
    zones: diff(before?.spatialCatalog.zones ?? [], project.spatialCatalog.zones, zone => zone.id),
    tracks: diff((before?.tracks ?? []).map(trackInfo), project.tracks.map(trackInfo), track => track.id),
    nodes: diff(nodes(before?.tracks ?? []), nodes(project.tracks), ({ trackId, node }) => trackId + '/' + node.uid),
    v2Extensions: !isDeepStrictEqual(before?.v2Extensions, project.v2Extensions),
  };
  if (!opts.dryRun) await ctx.write(filePath, data, !!existing);
  return { filePath, dryRun: !!opts.dryRun, diffSummary, validationSummary };
}

