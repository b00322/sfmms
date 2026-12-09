import { expect, it } from 'vitest';
import schema from '../../../../shared/schema/project.sfmproj.schema.json';
import { dictionaries as d } from './dictionaries';
import { prefixOptions } from './condition-ast';
import { importV1Files, exportV1Project } from './v1-json-backend';
import { createCoatShortcutAction, partitionSelectedOptions, actionOptions, matchesCosplaySearch, createDefaultAction, expandOutfitPresetToActions, getOutfitPresets } from './outfit-presets';
import { createValidator } from './validation';

const validator = createValidator();
validator.addSchema(schema, 'project');
const validateAction = validator.compile({ $ref: 'project#/$defs/MissionAction' });

it('合并 17 套内置套装和工程套装，按选项原子展开', () => {
  const custom = { id: 'preset_custom', name: '自定义', parts: ['m_part'], unequipAllFirst: true };
  const presets = getOutfitPresets([custom]);
  expect(presets).toHaveLength(18);
  expect(presets).toContain(custom);
  for (const preset of presets) {
    const equip = { type: 'equipCosplay', params: { parts: preset.parts }, presetId: preset.id };
    const actions = expandOutfitPresetToActions(preset, true);
    expect(actions).toEqual([{ type: 'unequipAllCosplay', presetId: preset.id }, equip]);
    expect(actions[1].params?.parts).not.toBe(preset.parts);
    expect(expandOutfitPresetToActions(preset, false)).toEqual([equip]);
    for (const action of actions) expect(validateAction(action), JSON.stringify(validateAction.errors)).toBe(true);
  }
});

it('初始化全部 18 种动作及其必填字段，符合锁定 Schema', () => {
  expect(d.actions.v1Scripts).toHaveLength(18);
  for (const script of d.actions.v1Scripts) {
    const action = createDefaultAction(script.type);
    expect(action.type).toBe(script.type);
    expect(validateAction(action), JSON.stringify(validateAction.errors)).toBe(true);
    for (const field of script.fields.filter(item => item.required)) {
      expect(action.params?.[field.name], script.type + '.' + field.name).toBeDefined();
    }
  }
});


it('uses 191 distinct game labels in actions and conditions while exporting original IDs', () => {
  const parts = d.cosplay.parts;
  expect(parts).toHaveLength(191);
  const labels = parts.map(part => `${part.seriesLabelZh} · ${part.labelZh}`);
  expect(new Set(labels).size).toBe(191);
  for (const part of parts) {
    expect(part.labelZh).toMatch(/\p{Script=Han}/u);
    expect(part.labelZh).not.toMatch(/RCosplayParts/i);
    expect(part.labelJa.trim()).not.toBe('');
  }
  expect(actionOptions.cosplayPartList.map(part => part.labelZh)).toEqual(labels);
  expect(prefixOptions('cosplay.parts')).toEqual(parts.map(({ id }, index) => ({ id, labelZh: labels[index] })));
  const bunny = parts.find(part => part.id === 'm_cosplay_bunny_ear')!;
  for (const query of [bunny.labelZh, bunny.labelJa, bunny.seriesLabelZh, bunny.seriesId, bunny.id.toUpperCase()]) {
    expect(matchesCosplaySearch(bunny, query)).toBe(true);
  }
  const ids = parts.map(part => part.id);
  const checkpoints = [{ zone: '', condition: { condition: 'Cosplay_' + bunny.id,
    oncomplete: [{ type: 'equipCosplay', parts: ids }] } }];
  const { project } = importV1Files([{ fileName: 'main.json', content: JSON.stringify({ checkpoints }) }]);
  expect(JSON.parse(exportV1Project(project)[0].content).checkpoints).toEqual(checkpoints);
});

it('creates standard Coat actions with only the required position fields', () => {
  const drop = createCoatShortcutAction('drop');
  const collect = createCoatShortcutAction('collect');
  expect(drop).toEqual({ type: 'dropItem', params: { itemtype: 'Coat', stage: actionOptions.stage[0].id, x: 0, y: 0, z: 0 } });
  expect(collect).toEqual({ type: 'collectItem', params: { itemtype: 'Coat' } });
  for (const action of [drop, collect]) expect(validateAction(action)).toBe(true);
});

it('pins all chosen options in selection order across series and search filters', () => {
  const all = actionOptions.cosplayPartList;
  const first = all[0];
  const other = all.find(part => part.seriesId !== first.seriesId)!;
  const filtered = all.filter(part => part.seriesId === other.seriesId && matchesCosplaySearch(part, other.labelZh));
  expect(filtered).toContain(other);
  const options = all.map(({ id, labelZh }) => ({ id, labelZh }));
  expect(partitionSelectedOptions(options, filtered, [other.id, first.id, other.id, 'legacy'],
    id => ({ id, labelZh: '词典外' }))).toEqual({
    selectedOptions: [options.find(option => option.id === other.id), options[0], { id: 'legacy', labelZh: '词典外' }],
    unselectedOptions: filtered.filter(option => option.id !== other.id),
  });
});
