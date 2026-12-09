import { expect, it } from 'vitest';
import fixture from '../../../../tests/fixtures/sample_v2_project.sfmproj.json';
import schema from '../../../../shared/schema/v2.schema.json';
import { v2Catalog } from './dictionaries';
import { parseProjectJson, serializeProject } from './project-ir';
import { createValidator, validateV2NodeConfig } from './validation';
import {
  computeSubtitleTotalDurationSec, createDefaultV2Extensions, createDefaultV2Node, createDefaultV2Project,
  extractV2NodeSpatialPoints, getV2Extensions, getV2NodeConfig, isV2NodeConfig, isV2Project,
  isV2ProjectExtensions, normalizeV2Prefix,
} from './v2-model';
import type { V2NodeType } from './v2-contracts';

it('round trips the locked V2 fixture and validates its parts against the root V2 schema', () => {
  const project = parseProjectJson(JSON.stringify(fixture));
  const check = createValidator().compile(schema);
  expect(check({
    v2Extensions: project.v2Extensions,
    nodes: project.tracks.flatMap(track => track.checkpoints.map(node => node.v2)),
  }), JSON.stringify(check.errors)).toBe(true);
  const reloaded = parseProjectJson(serializeProject(project));
  expect(reloaded).toEqual({ ...project, meta: { ...project.meta, updatedAt: reloaded.meta.updatedAt } });
});

it.each([
  ['unknown locale', (project: ReturnType<typeof createDefaultV2Project>) => {
    project.v2Extensions.meta = { ...getV2Extensions(project)!.meta, title: { Chs: '错误' } };
  }, '/v2Extensions/meta/title'],
  ['invalid prefix', (project: ReturnType<typeof createDefaultV2Project>) => {
    project.v2Extensions.prefix = '8-invalid';
  }, '/v2Extensions/prefix'],
  ['unknown node type', (project: ReturnType<typeof createDefaultV2Project>) => {
    project.tracks[0].checkpoints[0].v2 = { nodeType: 'unknown' };
  }, '/checkpoints/0/v2/nodeType'],
  ['missing node config', (project: ReturnType<typeof createDefaultV2Project>) => {
    delete project.tracks[0].checkpoints[0].v2;
  }, '/checkpoints/0/v2：V2 节点缺少配置'],
  ['missing required node field', (project: ReturnType<typeof createDefaultV2Project>) => {
    project.tracks[0].checkpoints[0].v2 = { nodeType: 'chat' };
  }, '缺少字段 blocking'],
] as const)('rejects %s on both parse and serialize', (_name, mutate, path) => {
  const project = createDefaultV2Project();
  mutate(project);
  expect(() => parseProjectJson(JSON.stringify(project))).toThrow(path);
  expect(() => serializeProject(project)).toThrow(path);
});

it('keeps legacy V1 extension data opaque', () => {
  const project = createDefaultV2Project();
  project.meta.mode = 'v1';
  project.v2Extensions = { vendor: 'legacy' };
  project.tracks[0].checkpoints[0].v2 = { nodeType: 'unknown' };
  const reloaded = parseProjectJson(serializeProject(project));
  expect(reloaded.v2Extensions).toEqual(project.v2Extensions);
  expect(reloaded.tracks).toEqual(project.tracks);
  expect(getV2Extensions(reloaded)).toBeUndefined();
});

const nodeTypes = [
  'objective', 'chat', 'npc', 'interact', 'subtitle', 'orgasmEdge', 'stageWarp', 'actionStep', 'rawCode',
] as const satisfies readonly V2NodeType[];

it.each(nodeTypes)('creates a schema-valid default %s node', nodeType => {
  expect(v2Catalog.nodeTypes).toHaveLength(nodeTypes.length);
  const config = createDefaultV2Node(nodeType);
  expect(config.nodeType).toBe(nodeType);
  expect(validateV2NodeConfig(config), JSON.stringify(validateV2NodeConfig.errors)).toBe(true);
});

it('creates a V2 project and valid prefixes for arbitrary names', () => {
  const project = parseProjectJson(serializeProject(createDefaultV2Project({ name: '任务 123' })));
  expect(isV2Project(project)).toBe(true);
  expect(project.tracks[0].fileName).toBe('main_story.code');
  expect(getV2NodeConfig(project.tracks[0].checkpoints[0])?.nodeType).toBe('objective');
  const extensions = getV2Extensions(project)!;
  expect(extensions).toMatchObject({ meta: { title: { Sc: '任务 123' } },
    compilerOptions: { splitFiles: true, enableDebugLog: false, autoRestoreGameOver: true } });
  expect(createDefaultV2Extensions('任务 123').prefix).not.toBe(extensions.prefix);
  for (const name of ['', '中文', 'é', ' ＿9:été! ', 'Super super long project name']) {
    const prefix = normalizeV2Prefix(name);
    expect(prefix).toMatch(/^[a-z][a-z0-9_]{1,15}$/);
    expect(normalizeV2Prefix(prefix)).toBe(prefix);
  }
});

it('extracts spawn, waypoint, zone and action coordinates and computes subtitle end time', () => {
  const project = parseProjectJson(JSON.stringify(fixture));
  const npc = project.tracks[0].checkpoints.find(node => node.v2?.nodeType === 'npc')!;
  const config = getV2NodeConfig(npc);
  if (config?.nodeType !== 'npc') throw new Error('Expected NPC fixture');
  const points = extractV2NodeSpatialPoints({ ...npc, v2: { ...config, waypoints: [
    { id: 'wp1', label: 'Waypoint', stage: 'Park', x: 1, y: 2, z: 3 },
  ] } }, project.spatialCatalog.zones);
  expect(points).toEqual([config.spawnPoint, expect.objectContaining({ stage: 'Park', x: 1, y: 2, z: 3, yaw: 0 })]);
  expect(extractV2NodeSpatialPoints({ ...npc, zoneId: 'zone', v2: {
    nodeType: 'objective', onCompleteActions: [{ id: 'drop', type: 'dropItem',
      params: { stage: 'Park', x: 9, y: 8, z: 7, yaw: 180 } }],
  } }, [{ id: 'zone', areas: [{ type: 'sphere', stage: 'Apart', x: 1, y: 2, z: 3, r: 1 }] }])).toEqual([
    { stage: 'Apart', x: 1, y: 2, z: 3, yaw: 0, sourceZoneId: 'zone', sourceAreaIndex: 0 },
    { stage: 'Park', x: 9, y: 8, z: 7, yaw: 180 },
  ]);
  const subtitle = project.tracks[0].checkpoints.map(getV2NodeConfig).find(node => node?.nodeType === 'subtitle')!;
  expect(computeSubtitleTotalDurationSec(subtitle)).toBeCloseTo(8.8);
  expect(computeSubtitleTotalDurationSec({
    nodeType: 'subtitle', waitForCompletion: true,
    lines: [
      { id: 'a', text: 'first', delaySec: 0, durationSec: 2.5 },
      { id: 'b', text: 'second', delaySec: 0, durationSec: 3.0 },
    ],
  })).toBeCloseTo(5.5);
  expect(computeSubtitleTotalDurationSec(createDefaultV2Node('subtitle'))).toBe(0);
});

it('guards all sample V2 node branches and rejects malformed nested values', () => {
  expect(isV2ProjectExtensions(fixture.v2Extensions)).toBe(true);
  expect(isV2ProjectExtensions({
    ...fixture.v2Extensions,
    npcCatalog: [{ ...fixture.v2Extensions.npcCatalog[0], avatarType: 'unsupported' }],
  })).toBe(false);
  for (const { v2 } of fixture.tracks[0].checkpoints) {
    expect(isV2NodeConfig(v2)).toBe(true);
    expect(isV2NodeConfig({ ...v2, unexpected: true })).toBe(false);
  }
  expect(isV2NodeConfig({ ...createDefaultV2Node('chat'), messages: [
    { id: 'message', sender: 'npc', text: '', delaySec: Infinity },
  ] })).toBe(false);
  expect(isV2NodeConfig({
    ...createDefaultV2Node('npc'), spawnPoint: { stage: 'Apart', x: 0, y: 0, z: 0 },
  })).toBe(false);
});
