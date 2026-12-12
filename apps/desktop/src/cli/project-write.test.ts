import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultV2Node, createDefaultV2Project } from '../shared/v2-model';
import { context, fixtures } from './context';
import { loadProject } from './project';
import { readProjectView, writeProjectControlled } from './project-write';

describe('controlled project writes', () => {
  let directory: string;
  let file: string;
  const create = () => {
    const project = createDefaultV2Project({ name: 'Patch Test' });
    project.tracks[0].checkpoints[0].v2 = createDefaultV2Node('actionStep');
    return project;
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'sfm-project-write-'));
    vi.stubEnv('SFM_STUDIO_CONFIG_DIR', directory);
    file = join(directory, 'project.sfmproj.json');
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it('validates replace, refuses implicit overwrite and keeps dry runs off disk', async () => {
    const ctx = await context();
    const project = create();
    const params = { projectPath: file, mode: 'replace' as const, project };
    const dry = await writeProjectControlled(ctx, { ...params, dryRun: true });
    expect(dry.validationSummary.errors).toBe(0);
    await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
    await writeProjectControlled(ctx, params);
    await expect(writeProjectControlled(ctx, params)).rejects.toThrow('overwrite');
    const raw = await readFile(file, 'utf8');
    await expect(writeProjectControlled(ctx, { ...params, project: {}, overwrite: true })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await readFile(file, 'utf8')).toBe(raw);
  });

  it('applies meta, Zone, Track, Node and V2 extension changes with scoped reads', async () => {
    const ctx = await context();
    const project = create();
    const main = project.tracks[0];
    await writeProjectControlled(ctx, { projectPath: file, mode: 'replace', project });
    const zone = { id: 'p', label: 'Park Zone', color: '#aabbcc', areas: [{ stage: 'Park', type: 'stage' as const }] };
    const node = { ...main.checkpoints[0], uid: 'extra_node', id: 'extra_node', v2: createDefaultV2Node('actionStep') };
    const track = { ...main, id: 'extra_track', fileName: 'extra.code', checkpoints: [node] };
    const patch = { meta: { description: 'edited' }, upsertZones: [zone], upsertTracks: [track],
      upsertNodes: [{ trackId: main.id, node: { uid: main.checkpoints[0].uid, label: 'updated node' } }],
      v2Extensions: { compilerOptions: { enableDebugLog: true } } };
    const result = await writeProjectControlled(ctx, { projectPath: file, mode: 'patch', patch });
    expect(result.diffSummary).toMatchObject({ meta: ['description'], zones: { added: ['p'] },
      tracks: { added: ['extra_track'] }, nodes: { added: ['extra_track/extra_node'] }, v2Extensions: true });
    expect(await readProjectView(file, { view: 'zones', zoneIds: ['p'] })).toEqual({ zones: [zone] });
    expect(await readProjectView(file, { view: 'nodes', trackId: main.id })).toMatchObject({ nodes: [{ node: { label: 'updated node' } }] });
    expect(await readProjectView(file, { view: 'track', trackId: track.id })).toEqual({ track });
    expect((await loadProject(file)).project.v2Extensions.compilerOptions).toMatchObject({ enableDebugLog: true });
    const deleted = await writeProjectControlled(ctx, { projectPath: file, mode: 'patch', patch: {
      removeZoneIds: [zone.id], removeTrackIds: [track.id],
      removeNodes: [{ trackId: main.id, nodeId: main.checkpoints[0].uid }],
      upsertNodes: [{ trackId: main.id, node }],
    } });
    expect(deleted.diffSummary).toMatchObject({ zones: { removed: [zone.id] }, tracks: { removed: [track.id] },
      nodes: { removed: expect.arrayContaining([main.id + '/' + main.checkpoints[0].uid, track.id + '/' + node.uid]) } });
  });

  it('rejects invalid references and writes to game or protected directories', async () => {
    const game = join(directory, 'game');
    await mkdir(join(game, 'CustomMissions2'), { recursive: true });
    const ctx = await context(game);
    const project = create();
    await writeProjectControlled(ctx, { projectPath: file, mode: 'replace', project });
    await expect(writeProjectControlled(ctx, { projectPath: file, mode: 'patch', patch: {
      upsertNodes: [{ trackId: 'missing', node: { uid: 'new' } }],
    } })).rejects.toThrow('Unknown track');
    for (const directory of [game, fixtures]) {
      await expect(writeProjectControlled(ctx, { projectPath: join(directory, 'blocked.sfmproj.json'),
        mode: 'replace', project, dryRun: true })).rejects.toThrow('受保护目录');
    }
  });
});

