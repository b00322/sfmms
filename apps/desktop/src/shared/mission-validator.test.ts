import { describe, expect, it } from 'vitest';
import sample from '../../../../tests/fixtures/sample_project.sfmproj.json';
import type { AreaDef, ConditionBlock, Project } from './contracts';
import { summarizeValidation, validateMissionProject, type ValidationCode, type ValidationContext } from './mission-validator';

const fixture = () => structuredClone(sample as Project);
const bounds: ValidationContext = {
  mapBounds: { ShoppingMall: { min: { x: 60, y: 0, z: -35 }, max: { x: 68, y: 4, z: -28 } } },
};
const node = (p: Project) => p.tracks[0].checkpoints[0];
const condition = (p: Project) => node(p).condition!;
const zone = (p: Project) => p.spatialCatalog.zones[0];
const clean = (): Project => {
  const p = fixture();
  condition(p).condition = '[Naked,!(Action_Pick,Exposed_Front),SubCondition_sc_expose]';
  condition(p).itemConditions = [{ type: 'Coat', zone: 'mall_entry' }];
  condition(p).onViolateCondition = [{ type: 'setCheckpoint', params: { selectortype: 'RandomId', ids: ['lib_check'] } }];
  node(p).travelCondition = { condition: 'Naked', nextCheckpoint: { selectorType: 'SpecificId', id: 'lib_check' } };
  return p;
};

const cases: { code: ValidationCode; severity: 'error' | 'warning'; breakProject(p: Project): void }[] = [
  { code: 'EMPTY_TRACKS', severity: 'warning', breakProject: p => p.tracks.forEach(track => { track.enabled = false; }) },
  { code: 'DUPLICATE_TRACK_FILENAME', severity: 'error', breakProject: p => { p.tracks[1].fileName = 'MAIN.JSON'; } },
  { code: 'DUPLICATE_ZONE_ID', severity: 'error', breakProject: p => { p.spatialCatalog.zones.push(structuredClone(zone(p))); } },
  { code: 'ZONE_NO_AREAS', severity: 'warning', breakProject: p => { zone(p).areas = []; } },
  { code: 'AREA_INVALID_STAGE', severity: 'error', breakProject: p => { zone(p).areas[0].stage = 'NoSuchStage'; } },
  { code: 'AREA_INVALID_DIMENSIONS', severity: 'error', breakProject: p => { Object.assign(zone(p).areas[0], { r: 0 }); } },
  { code: 'AREA_OUT_OF_BOUNDS', severity: 'warning', breakProject: p => { Object.assign(zone(p).areas[0], { y: 35 }); } },
  { code: 'DUPLICATE_CHECKPOINT_ID', severity: 'error', breakProject: p => { p.tracks[0].checkpoints[1].id = 'start'; } },
  { code: 'DUPLICATE_SUBCONDITION_ID', severity: 'error', breakProject: p => {
    p.tracks[0].subconditions.push({ id: 'sc_expose', condition: 'Naked' });
  } },
  { code: 'CHECKPOINT_MISSING_ZONE', severity: 'error', breakProject: p => { node(p).zoneId = ''; } },
  { code: 'ITEM_CONDITION_INVALID', severity: 'error', breakProject: p => {
    condition(p).itemConditions = [{ type: 'Coat', zone: 'missing' }, { type: 'missing', zone: 'mall_entry' }];
  } },
  { code: 'DEAD_CHECKPOINT_LINK', severity: 'error', breakProject: p => { node(p).nextCheckpoint = { selectorType: 'RandomId', ids: [] }; } },
  { code: 'CONDITION_SYNTAX_ERROR', severity: 'error', breakProject: p => { condition(p).condition = '[Naked'; } },
  { code: 'CONDITION_MISSING_SUBCONDITION', severity: 'error', breakProject: p => { condition(p).condition = '![SubCondition_missing]'; } },
  { code: 'CONDITION_UNKNOWN_TOKEN', severity: 'warning', breakProject: p => { condition(p).condition = '[Naked,Action_Missing]'; } },
  { code: 'ACTION_UNKNOWN_TYPE', severity: 'warning', breakProject: p => { condition(p).onComplete = [{ type: 'unknown' }]; } },
  { code: 'ACTION_INVALID_HOOK', severity: 'error', breakProject: p => {
    condition(p).onMetCondition = [{ type: 'setCheckpoint', params: { selectorType: 'NextIndex' } }];
  } },
  { code: 'ACTION_INVALID_PARAM', severity: 'error', breakProject: p => {
    condition(p).onComplete = [{ type: 'setPlayerPosition', params: { x: NaN, z: 0, stage: 'missing' } }];
  } },
  { code: 'CROSS_TRACK_CATEGORY_MISSING', severity: 'warning', breakProject: p => { node(p).activate = 'missing'; } },
];

describe('19 mission validation rules', () => {
  it.each(cases)('$code detects bad data and accepts legal projects', ({ code, severity, breakProject }) => {
    expect(validateMissionProject(clean(), bounds)).toEqual([]);
    expect(validateMissionProject(fixture(), bounds)).toEqual([]);
    const p = clean();
    breakProject(p);
    const issues = validateMissionProject(p, bounds);
    expect(issues).toContainEqual(expect.objectContaining({ id: expect.any(String), code, severity,
      message: expect.any(String), location: expect.any(String), target: expect.objectContaining({ kind: expect.any(String) }) }));
    expect(new Set(issues.map(issue => issue.id)).size).toBe(issues.length);
  });

  it('validates every link source and returns checkpoint navigation data', () => {
    const p = fixture();
    const cp = node(p);
    cp.nextCheckpoint = { selectorType: 'SpecificId' };
    cp.travelCondition = { nextCheckpoint: { selectorType: 'RandomId', ids: ['lib_check', 'missing'] },
      onViolateCondition: [{ type: 'setCheckpoint', params: { selectortype: 'SpecificId', id: '' } }] };
    condition(p).onViolateCondition = [{ type: 'setCheckpoint', params: { selectorType: 'RandomId', ids: [] } }];
    const issues = validateMissionProject(p);
    expect(issues.map(issue => issue.code)).toEqual(Array(4).fill('DEAD_CHECKPOINT_LINK'));
    expect(issues.every(issue => issue.target.kind === 'checkpoint' && issue.target.uid === cp.uid)).toBe(true);
  });

  it.each([
    { type: 'sphere', stage: 'ShoppingMall', x: Infinity, y: 0, z: 0, r: 2 },
    { type: 'cylinder', stage: 'ShoppingMall', x: 64, y: 0, z: -30, r: 2, h: -1 },
    { type: 'cuboid', stage: 'ShoppingMall', x1: 64, y1: 0, z1: -30, x2: 64, y2: 0, z2: -30, w: 1, h: 1 },
    { type: 'cuboid', stage: 'ShoppingMall', x1: 64, y1: 0, z1: -30, x2: 65, y2: 0, z2: -30, w: -1, h: 1 },
  ] satisfies AreaDef[])('rejects invalid spatial dimensions (%j)', area => {
    const p = fixture();
    zone(p).areas = [area];
    expect(validateMissionProject(p, bounds)).toMatchObject([{ code: 'AREA_INVALID_DIMENSIONS',
      target: { kind: 'zone', id: 'mall_entry', areaIndex: 0 } }]);
  });

  it('checks the horizontal and asymmetric vertical safety margins only with map bounds', () => {
    const p = fixture();
    zone(p).areas = [{ type: 'sphere', stage: 'ShoppingMall', x: 88, y: -10, z: -55, r: 1 }];
    expect(validateMissionProject(p, bounds)).toEqual([]);
    for (const delta of [{ x: 88.01 }, { z: -55.01 }, { y: -10.01 }, { y: 34.01 }]) {
      const changed = fixture();
      changed.spatialCatalog.zones[0].areas = zone(p).areas.map(area => ({ ...area, ...delta }));
      expect(validateMissionProject(changed)).toEqual([]);
      expect(validateMissionProject(changed, bounds)).toMatchObject([{ code: 'AREA_OUT_OF_BOUNDS' }]);
    }
  });

  it('classifies expressions in subconditions and both checkpoint blocks', () => {
    const p = fixture();
    p.tracks[0].subconditions[0].condition = '[Naked';
    node(p).travelCondition = { condition: '[SubCondition_absent,!RawExtension]' };
    condition(p).condition = '[Action_missing,Exposed_missing,Cosplay_missing,AdultToy_missing,Item_missing,Skill_missing]';
    const issues = validateMissionProject(p);
    expect(issues[0]).toMatchObject({ code: 'CONDITION_SYNTAX_ERROR', target: { kind: 'track', id: 'track_main' } });
    expect(issues.filter(issue => issue.code === 'CONDITION_UNKNOWN_TOKEN')).toHaveLength(7);
    expect(summarizeValidation(issues)).toEqual({ status: 'error', errors: 2, warnings: 7 });
    expect(summarizeValidation(issues.filter(issue => issue.severity === 'warning')).status).toBe('warning');
    expect(summarizeValidation([])).toEqual({ status: 'ok', errors: 0, warnings: 0 });
  });

  it('validates all dictionary-backed action parameter families', () => {
    const p = fixture();
    const onComplete: ConditionBlock['onComplete'] = [
      { type: 'setStage', params: { stage: 'unknown' } },
      { type: 'lockHandcuffs', params: { handcuffstype: 'unknown' } },
      { type: 'setVibrator', params: { level: 'unknown' } },
      { type: 'setAction', params: { action: 'unknown' } },
      { type: 'collectItem', params: { itemtype: 'unknown' } },
      { type: 'equipCosplay', params: { parts: ['unknown'] } },
      { type: 'equipAdultToy', params: { parts: ['unknown'] } },
      { type: 'setPlayerPosition', params: { y: Infinity, z: 3 } },
    ];
    node(p).travelCondition = { onComplete };
    expect(validateMissionProject(p).map(issue => issue.code)).toEqual(Array(9).fill('ACTION_INVALID_PARAM'));
  });
});

describe('MISSING_TRAVEL_DESCRIPTION', () => {
  function setup() {
    const project = fixture();
    const track = project.tracks[0];
    const [previous, current] = track.checkpoints;
    const destination = project.spatialCatalog.zones.find(zone => zone.id === current.zoneId)!;
    destination.areas.push({ type: 'stage', stage: 'ShoppingMall' });
    current.condition = { description: '进入目标区' };
    current.travelCondition = null;
    return { project, track, previous, current, destination };
  }
  const warnings = (project: Project) => validateMissionProject(project)
    .filter(issue => issue.code === 'MISSING_TRAVEL_DESCRIPTION');

  it('warns at the destination if distinct zones share a valid stage', () => {
    const { project, track, current } = setup();
    expect(warnings(project)).toEqual([expect.objectContaining({
      severity: 'warning', target: { kind: 'checkpoint', trackId: track.id, uid: current.uid },
    })]);
  });

  it.each<[string, (data: ReturnType<typeof setup>) => void]>([
    ['different stages', ({ destination }) => { destination.areas.pop(); }],
    ['same zone', ({ current, previous }) => { current.zoneId = previous.zoneId; }],
    ['missing zone', ({ current }) => { current.zoneId = 'missing'; }],
    ['travel text', ({ current }) => { current.travelCondition = { description: '前往目标区' }; }],
    ['hidden arrival panel', ({ current }) => { current.condition!.hidePanel = true; }],
    ['hidden travel panel', ({ current }) => { current.travelCondition = { hidePanel: true }; }],
    ['blank arrival text', ({ current }) => { current.condition!.description = ' '; }],
    ['invalid shared stage', ({ project, destination }) => {
      destination.areas.at(-1)!.stage = project.spatialCatalog.zones[0].areas[0].stage = 'invalid';
    }],
  ])('does not warn for %s', (_, change) => {
    const data = setup();
    change(data);
    expect(warnings(data.project)).toEqual([]);
  });
});
