import { expect, it } from 'vitest';
import sample from '../../../../shared/samples/vanilla_sample.sfmproj.json';
import { parseProjectJson, serializeProject } from './project-ir';
import { exportV2Project } from './v2-code-backend';
import { upgradeV1ProjectToV2 } from './v1-to-v2-migrator';

it('clones the original and retains the entire graph and authored data on disk', () => {
  const source = parseProjectJson(JSON.stringify(sample));
  source.tracks[1].enabled = false;
  source.spatialCatalog.zones[0].color = '#55cfc3';
  const before = structuredClone(source);
  const { project, report } = upgradeV1ProjectToV2(source);
  expect(source).toEqual(before);
  const saved = parseProjectJson(serializeProject(project));
  expect(saved.meta.mode).toBe('v2');
  expect(saved.meta.id).not.toBe(source.meta.id);
  expect(saved.meta.exportConfig.targetSubdir).toBe('OfficialVanillaSample_V2');
  expect(saved.spatialCatalog).toEqual(source.spatialCatalog);
  expect(project.spatialCatalog.zones[0].areas).not.toBe(source.spatialCatalog.zones[0].areas);
  expect(saved.worldRegistry).toEqual(source.worldRegistry);
  expect(saved.outfitPresets).toEqual(source.outfitPresets);
  expect(saved.tracks.map(track => ({ ...track, checkpoints: track.checkpoints.map(({ v2, ...node }) => node) })))
    .toEqual(source.tracks);
  expect(saved.tracks[0].checkpoints[0].v2).toMatchObject({
    nodeType: 'objective', condition: '[Exposed_Front,!Exposed_All]', durationSec: 4, rp: 100,
    onCompleteActions: expect.arrayContaining([expect.objectContaining({ type: 'equipOutfitPreset' })]),
  });
  expect(report.stats).toMatchObject({ tracks: 2, nodes: 5, groups: 2 });
  expect(report.validationSummary.errors).toBe(0);
  expect(exportV2Project(saved).map(file => file.fileName)).toContain('main.code');
});

it('reports filtered and unsupported actions with their hook and position', () => {
  const source = parseProjectJson(JSON.stringify(sample));
  const node = source.tracks[0].checkpoints[0];
  node.condition!.onViolateCondition = [
    { type: 'dropItem', params: { itemtype: 'Water' } },
    { type: 'setCheckpoint', params: { selectortype: 'NextIndex' } },
  ];
  node.condition!.onMetCondition = [
    { type: 'setStage', params: { daytime: false } },
    { type: 'collectItem', params: { itemtype: 'Coat' } },
  ];
  const { project, report } = upgradeV1ProjectToV2(source);
  expect(project.tracks[0].checkpoints[0].v2).toMatchObject({
    onMetActions: [{ type: 'setStageDaytime', params: { daytime: false } }, { type: 'collectItem', params: { item: 'Coat' } }],
    onViolateActions: [],
  });
  expect(report.attentionItems).toEqual(expect.arrayContaining([
    expect.stringContaining('违反条件第 1 项 dropItem'),
    expect.stringContaining('违反条件第 2 项 setCheckpoint'),
    expect.stringContaining('activate'),
  ]));
});

it('preserves exact V2 vibrator enums and disambiguates cross-track duplicate node IDs', () => {
  const source = parseProjectJson(JSON.stringify(sample));
  source.tracks[0].checkpoints[0].condition!.onMetCondition = [
    { type: 'setVibrator', params: { level: 'Low' } },
    { type: 'setVibrator', params: { level: 'Random' } },
  ];
  // Give track 2 a checkpoint colliding with track 1's first node ID and referencing it
  const collidingId = source.tracks[0].checkpoints[0].id!;
  source.tracks[1].checkpoints[0].id = collidingId;
  source.tracks[1].checkpoints[0].nextCheckpoint = { selectorType: 'SpecificId', id: collidingId };
  const { project, report } = upgradeV1ProjectToV2(source);
  expect(project.tracks[0].checkpoints[0].v2).toMatchObject({
    onMetActions: [
      { type: 'setVibrator', params: { power: 'Low' } },
      { type: 'setVibrator', params: { power: 'Random' } },
    ],
  });
  expect(project.tracks[1].checkpoints[0].id).not.toBe(collidingId);
  expect(project.tracks[1].checkpoints[0].nextCheckpoint).toEqual({
    selectorType: 'SpecificId', id: project.tracks[1].checkpoints[0].id,
  });
  expect(report.validationSummary.errors).toBe(0);
  expect(report.equivalentItems.some(item => item.includes('消歧'))).toBe(true);
});

it('upgrades V1 coat condition tokens to V2 ConditionType enums including inside expanded SubConditions', () => {
  const source = parseProjectJson(JSON.stringify(sample));
  source.tracks[0].subconditions = [{ id: 'coat_rule', condition: '[(FrontOpen1,FrontOpen2,BackOpen),!FrontClosed]' }];
  source.tracks[0].checkpoints[0].condition!.condition = '[SubCondition_coat_rule, Naked]';
  source.tracks[0].checkpoints[0].travelCondition = { condition: '[!BackClosed, isDayTime]' };
  const { project, report } = upgradeV1ProjectToV2(source);
  expect(project.tracks[0].checkpoints[0].v2).toMatchObject({
    condition: '[[(CoatFrontOpen1,CoatFrontOpen2,CoatBackOpen),!CoatFrontClosed], CoatDropped]',
    travelCondition: '[!CoatBackClosed, IsDayTime]',
  });
  expect(report.validationSummary.errors).toBe(0);
  expect(report.equivalentItems.some(item => item.includes('CoatDropped'))).toBe(true);
});

it('migrates canonical and legacy handcuff parameters and reports unsupported types', () => {
  const source = parseProjectJson(JSON.stringify(sample));
  source.tracks[0].checkpoints[0].condition!.onMetCondition = [
    { type: 'lockHandcuffs', params: { handcuffstype: 'Handcuff' } },
    { type: 'lockHandcuffs', params: { handcuffstype: 'KeyHandcuff', attachtoobject: true } },
    { type: 'lockHandcuffs', params: { handcuffstype: 'HundcuffTimer', duration: 15 } },
    { type: 'lockHandcuffs', params: { handcuffstype: 'bad' } },
  ];
  const { project, report } = upgradeV1ProjectToV2(source);
  const actions = project.tracks[0].checkpoints[0].v2!.onMetActions;
  expect(actions).toMatchObject([
    { type: 'setHandcuffs', params: { locked: true, handcuffstype: 'Handcuff' } },
    { type: 'setHandcuffs', params: { locked: true, handcuffstype: 'KeyHandcuff', attachtoobject: true } },
    { type: 'setHandcuffs', params: { locked: true, handcuffstype: 'TimerHandcuff', duration: 15 } },
  ]);
  expect(report.attentionItems.some(item => item.includes('lockHandcuffs'))).toBe(true);
});
