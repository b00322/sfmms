import { describe, expect, it } from 'vitest';
import fixture from '../../../../tests/fixtures/sample_project.sfmproj.json';
import type { Project } from './contracts';
import { parseProjectJson } from './project-ir';
import { validateProject } from './validation';
import { compareV1Documents, exportV1Project, importV1Files, V1JsonBackend } from './v1-json-backend';

const file = (fileName: string, value: unknown) => ({ fileName, content: JSON.stringify(value) });
const area = { type: 'sphere', stage: 'ShoppingMall', x: 0, y: 0, z: 0, r: 2 };
const zone = { id: 'gate', areas: [area] };
const checkpoints = [{ zone: 'gate', condition: { itemconditions: [{ type: 'Toy', zone: 'gate' }] },
  travelcondition: { itemconditions: [{ type: 'Toy', zone: 'gate' }] } }];
const document = { title: '', zones: [zone], checkpoints };

function assertRoundtrip(files: ReturnType<typeof file>[], project: Project) {
  expect(validateProject(project)).toBe(true);
  const exported = exportV1Project(project);
  expect(exported.map(entry => entry.fileName)).toEqual(files.map(entry => entry.fileName));
  exported.forEach((entry, index) => {
    expect(compareV1Documents(JSON.parse(files[index].content), JSON.parse(entry.content))).toBe(true);
    expect(entry.content).not.toContain('__v1');
  });
}

describe('V1JsonBackend', () => {
  it('exports the locked fixture with lowercase keys, filtered zones and flattened action parameters', () => {
    const project = parseProjectJson(JSON.stringify(fixture));
    const artifacts = V1JsonBackend.exportProject(project);
    expect(artifacts.map(entry => entry.fileName)).toEqual(['main.json', 'trap_layer.json']);
    const main = JSON.parse(artifacts[0].content);
    const trap = JSON.parse(artifacts[1].content);
    expect(main).toMatchObject({ listmission: true, addtitleinlist: true, addtitleinpanel: true });
    expect(main.zones.map((entry: typeof zone) => entry.id)).toEqual(['mall_entry', 'library_lobby']);
    expect(trap.zones.map((entry: typeof zone) => entry.id)).toEqual(['mall_entry']);
    expect(main.zones[0].areas[0]).toMatchObject({ outlinehidden: false, compasshidden: false });
    expect(main.checkpoints[0].nextcheckpoint).toEqual({ selectortype: 'SpecificId', id: 'lib_check' });
    expect(main.checkpoints[0].condition.oncomplete[0]).toEqual({
      type: 'equipCosplay', parts: ['m_cosplay_maid_onepiece', 'm_cosplay_maid_apron'],
    });
    expect(artifacts[0].content).not.toMatch(/presetId|zoneId|onComplete|position2d/);
    project.tracks[1].enabled = false;
    expect(exportV1Project(project)).toHaveLength(1);
    expect(exportV1Project(project, { includeDisabled: true })).toHaveLength(2);
  });

  it('preserves missing fields versus empty values, and auto-layouts checkpoints', () => {
    const files = [file('absent.json', { checkpoints: [{ zone: '' }, { zone: '' }] }),
      file('empty.json', { title: '', zones: [], subconditions: [], checkpoints: [] })];
    const { project } = importV1Files(files);
    expect(project.tracks[0].checkpoints[0].position2d).not.toEqual(project.tracks[0].checkpoints[1].position2d);
    assertRoundtrip(files, project);
    project.tracks[0].title = '新标题';
    expect(JSON.parse(exportV1Project(project)[0].content).title).toBe('新标题');
  });

  it('deduplicates normalized Zone variants and isolates conflicting checkpoint and item references', () => {
    const equalArea = { stage: 'ShoppingMall', r: 2, z: 0, y: 0, x: 0, type: 'sphere' };
    const conflict = { ...zone, areas: [{ ...area, r: 4 }] };
    const reserved = { ...zone, id: 'gate__2' };
    const files = [
      file('a.json', document),
      file('b.json', { ...document, zones: [reserved, { ...zone, areas: [equalArea] }] }),
      file('c.json', { ...document, zones: [conflict] }),
      file('d.json', { ...document, zones: [conflict] }),
    ];
    const { project, stats } = importV1Files(files);
    expect(stats).toEqual({ files: 4, mergedSharedZones: 2, disambiguatedZones: 1 });
    expect(project.spatialCatalog.zones.map(entry => entry.id)).toEqual(['gate', 'gate__2', 'gate__3']);
    expect(project.tracks.map(track => track.zoneIdsFilter)).toEqual([['gate'], ['gate__2', 'gate'], ['gate__3'], ['gate__3']]);
    expect(project.tracks[2].checkpoints[0]).toMatchObject({
      zoneId: 'gate__3', condition: { itemConditions: [{ zone: 'gate__3' }] },
      travelCondition: { itemConditions: [{ zone: 'gate__3' }] },
    });
    expect(project.worldRegistry.maps).toMatchObject([{ id: 'ShoppingMall', sceneName: 'Mall', sourceType: 'official' }]);
    assertRoundtrip(files, project);
  });

  it('auto-collects Zones referenced exclusively by item conditions', () => {
    const input = file('items.json', { ...document, zones: [zone, { ...zone, id: 'item-zone' }],
      checkpoints: [{ zone: 'gate', travelcondition: { itemconditions: [{ type: 'Toy', zone: 'item-zone' }] } }] });
    const { project } = importV1Files([input]);
    project.tracks[0].zoneIdsFilter = null;
    assertRoundtrip([input], project);
  });

  it('roundtrips historical fields, case-sensitive action parameters and unknown extensions', () => {
    const input = file('history.json', {
      ...document,
      customRoot: { kept: true },
      zones: [{ ...zone, customZone: 1, areas: [{ ...area, outlinehidden: false, extraArea: [1] }] }],
      checkpoints: [{
        zone: 'gate', description: 'legacy', hideprogress: true, duration: 5, reset: true, rp: 4,
        nextcheckpoint2: { selectortype: 'NextIndex' },
        nextcheckpoint: { selectortype: 'RandomId', ids: ['one', 'two'], extraJump: 1 },
        condition: { 'condition:': 'old spelling', hidepanel: 'true', rppersec: 3,
          oncomplete: [{ type: 'playAction', Action: 'Naked', action: 'another value' }] },
      }],
    });
    const { project } = importV1Files([{ ...input, content: '\uFEFF' + input.content }]);
    const node = project.tracks[0].checkpoints[0];
    expect(node.extensions).toMatchObject({ description: 'legacy', hideprogress: true, rp: 4 });
    expect(node.condition?.extensions).toEqual({ 'condition:': 'old spelling', hidepanel: 'true' });
    expect(node.condition?.onComplete?.[0].params).toEqual({ Action: 'Naked', action: 'another value' });
    assertRoundtrip([input], project);
  });

  it('compares object keys without ignoring array order or field types', () => {
    expect(compareV1Documents({ a: 1, b: [2, 3] }, { b: [2, 3], a: 1 })).toBe(true);
    expect(compareV1Documents({ b: [2, 3] }, { b: [3, 2] })).toBe(false);
    expect(compareV1Documents({ a: false }, { a: 'false' })).toBe(false);
    expect(compareV1Documents({}, { a: [] })).toBe(false);
  });

  it('reports malformed JSON, missing structure and Schema errors in Chinese', () => {
    expect(() => importV1Files([{ fileName: 'bad.json', content: '{' }])).toThrow('bad.json 的 JSON 格式无效');
    expect(() => importV1Files([file('missing.json', {})])).toThrow('missing.json.checkpoints 必须是数组');
    expect(() => importV1Files([file('bad-zone.json', { zones: [{ id: 'gate' }], checkpoints: [] })]))
      .toThrow('bad-zone.json.zones[0].areas 必须是数组');
    expect(() => importV1Files([file('bad-node.json', { checkpoints: [{}] })])).toThrow(/不符合 Schema[\s\S]*zoneId/);
  });
});
