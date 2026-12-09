import { replaceConditionBody, unwrapCondition } from './condition-ast';
import { expect, it } from 'vitest';
import { expandOutfitPresetCondition, parseConditionExpression, prefixOptions, serializeConditionExpression } from './condition-ast';
import { dictionaries as d } from './dictionaries';
import { getOutfitPresets } from './outfit-presets';

it('expands every part of a built-in outfit as editable AND conditions', () => {
  const preset = getOutfitPresets([]).find(item => item.parts.length > 1)!;
  const ast = expandOutfitPresetCondition(preset, 'Cosplay_')!;
  expect(ast).toEqual({ kind: 'and', children: preset.parts.map(value => ({ kind: 'prefix', prefix: 'Cosplay_', value })) });
  expect(parseConditionExpression(serializeConditionExpression(ast))).toEqual({ ok: true, ast });
});

it('expands custom outfits for inventory checks, preserving a single part as a leaf', () => {
  const custom = { id: 'custom', name: '自定义套装', parts: ['m_cosplay_bunny_ear', 'm_custom_part'] };
  expect(getOutfitPresets([custom]).at(-1)).toBe(custom);
  expect(expandOutfitPresetCondition(custom, 'OwnsCosplay_')).toEqual({
    kind: 'and', children: custom.parts.map(value => ({ kind: 'prefix', prefix: 'OwnsCosplay_', value })),
  });
  expect(expandOutfitPresetCondition({ parts: custom.parts.slice(0, 1) }, 'OwnsCosplay_')).toEqual({
    kind: 'prefix', prefix: 'OwnsCosplay_', value: custom.parts[0],
  });
  expect(expandOutfitPresetCondition({ parts: [] }, 'OwnsCosplay_')).toBeNull();
});

it('保留嵌套、取反、比较与社区令牌的语义', () => {
  const value = ' [ Exposed_Front, !( Ecstasy >= 0.5, SubCondition_sc_expose), Custom token != 42 ] ';
  const result = parseConditionExpression(value);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  const compact = serializeConditionExpression(result.ast);
  expect(compact).toBe('[Exposed_Front,!(Ecstasy>=0.5,SubCondition_sc_expose),Custom token != 42]');
  expect(parseConditionExpression(compact)).toEqual(result);
});

it.each(['[Naked)', '[Naked,]', 'Naked,Ecstasy>=0.5', '!', '([Naked])]', '[,Naked]'])('拒绝损坏表达式 %s 并保留原文', raw => {
  expect(parseConditionExpression(raw)).toEqual({ ok: false, error: expect.any(String), raw });
});

it('识别词典中的全部布尔、数值及前缀条件族', () => {
  for (const { id } of d.conditions.booleanTokens) {
    expect(parseConditionExpression(id)).toMatchObject({ ok: true, ast: { kind: 'boolean', token: id } });
  }
  for (const { id } of d.conditions.numericTokens) {
    for (const operator of d.conditions.syntax.comparisonOperators) {
      expect(parseConditionExpression(id + operator + '0.2')).toMatchObject({
        ok: true, ast: { kind: 'numeric', token: id, comparison: { operator, value: '0.2' } },
      });
    }
  }
  for (const family of d.conditions.prefixFamilies) {
    const options = prefixOptions(family.valueSource, [{ id: 'sc_expose' }]);
    for (const { id } of options.length ? options : [{ id: '42' }]) {
      const expression = family.prefix + id + (family.supportsComparison ? '>=2' : '');
      expect(parseConditionExpression(expression)).toMatchObject({
        ok: true, ast: { kind: 'prefix', prefix: family.prefix, value: id },
      });
    }
  }
});


it('edits a raw leaf into a numeric comparison and back while preserving outer NOT', () => {
  const parse = (text: string) => {
    const parsed = parseConditionExpression(text);
    if (!parsed.ok) throw new Error(parsed.error);
    return parsed.ast;
  };
  const original = parse('!!FutureCondition');
  expect(unwrapCondition(original)).toEqual({ negations: 2, leaf: { kind: 'raw', text: 'FutureCondition' } });
  const replaced = replaceConditionBody(original, parse('Ecstasy<=0.25'));
  const expression = serializeConditionExpression(replaced);
  expect(expression).toBe('!!Ecstasy<=0.25');
  expect(parse(expression)).toEqual(replaced);
  const editedAgain = replaceConditionBody(parse(expression), parse('SubCondition_route'));
  expect(serializeConditionExpression(editedAgain)).toBe('!!SubCondition_route');
});
