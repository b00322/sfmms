import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSettings, writeSettings } from '../../electron/settings';
import { formatCompassHeading, formatFacingLabel } from '../../shared/compass';
import { createDefaultV2Node } from '../../shared/v2-model';
import { builtinOutfitPresets } from '../../shared/outfit-presets';
import { parseConditionExpression, prefixOptions } from '../../shared/condition-ast';
import { v2NodeSummary } from '../V2NodeInspector';
import { dictionaries, v2Catalog } from '../../shared/dictionaries';
import { defaultLocale, messages, stringsByLocale } from './index';
import {
  comparisonLabel, conditionErrorLabel, conditionFamilyLabel, conditionOptionLabel, conditionSummary, npcActionLabel, npcAvatarLabel,
  outfitPresetLabel, playerActionLabel, v2ActionIntent, v2SoundLabel,
  areaTypeLabel, coatStateLabel, cosplayPartLabel, cosplaySeriesLabel, handcuffLabel,
  poiTypeLabel, stageLabel, toyLabel, v1ScriptFieldLabel, v1ScriptLabel, v2NodeIntent,
} from './dictionaries';
import { localizeIssue } from './validation';

function leaves(tree: Record<string, unknown>, prefix = ''): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix + key;
    return typeof value === 'string' ? [[path, value]] : leaves(value as Record<string, unknown>, path + '.');
  });
}

describe('desktop GUI localization', () => {
  it('has identical locale keys, nonempty strings and matching placeholders', () => {
    const catalogs = (['zh-CN', 'en', 'ja'] as const).map(locale =>
      leaves({ messages: messages[locale], strings: stringsByLocale[locale] }).sort(([a], [b]) => a.localeCompare(b)));
    const placeholders = (value: string) => [...value.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
    for (const catalog of catalogs) {
      expect(catalog.map(([key]) => key)).toEqual(catalogs[0].map(([key]) => key));
      expect(catalog.every(([, value]) => value.trim() && !/^\?+$/.test(value))).toBe(true);
      expect(catalog.map(([, value]) => placeholders(value))).toEqual(catalogs[0].map(([, value]) => placeholders(value)));
    }
    expect(catalogs[1].map(([, value]) => value).join('\n')).not.toMatch(/\p{Script=Han}/u);
  });

  it('localizes core Japanese UI labels', () => {
    for (const key of ['validationIssues', 'selectMap', 'addV2Node', 'v1ExportSync', 'gameFolder'] as const) {
      expect(messages.ja[key]).toMatch(/[\u3040-\u30ff]/);
      expect(messages.ja[key]).not.toBe(messages['zh-CN'][key]);
    }
  });

  it('covers all dictionary entries with English labels free of Han characters', () => {
    for (const locale of ['zh-CN', 'en', 'ja'] as const) {
      const values = [
        ...dictionaries.stages.stages.map(item => stageLabel(item.id, locale)),
        ...dictionaries.actions.v1Scripts.flatMap(item => [
          v1ScriptLabel(item.type, locale),
          ...item.fields.map(field => v1ScriptFieldLabel(item.type, field.name, locale)),
        ]),
        ...dictionaries.items.adultToys.map(item => toyLabel(item.id, locale)),
        ...dictionaries.items.handcuffTypes.map(item => handcuffLabel(item.id, locale)),
        ...dictionaries.cosplay.series.map(item => cosplaySeriesLabel(item.id, locale)),
        ...dictionaries.cosplay.parts.map(item => cosplayPartLabel(item, locale)),
        ...v2Catalog.coatStates.map(item => coatStateLabel(item.id, locale)),
        ...v2Catalog.nodeTypes.flatMap(item => {
          const { label, category, help, timingBadge } = v2NodeIntent(item.id, locale);
          return [label, category, help, timingBadge];
        }),
        ...['sphere', 'cylinder', 'cuboid', 'stage'].map(id => areaTypeLabel(id, locale)),
        ...['portal', 'vending', 'chair', 'toilet', 'door', 'elevator', 'register', 'interact', 'washer', 'handcuff']
          .map(id => poiTypeLabel(id, locale)),
      ];
      expect(values.every(value => value.trim())).toBe(true);
      if (locale === 'en') expect(values.join('\n')).not.toMatch(/\p{Script=Han}/u);
    }
    for (const part of dictionaries.cosplay.parts) {
      expect(cosplayPartLabel(part, 'zh-CN')).toBe(part.labelZh);
      expect(cosplayPartLabel(part, 'ja')).toBe(part.labelJa);
    }
  });

  it('persists supported settings and falls through for missing and invalid locales', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sfm-i18n-'));
    try {
      const file = join(root, 'settings.json');
      const current = { gameDir: null, cacheDir: root, recentMapId: null };
      expect(await readSettings(file, root)).toEqual(current);
      for (const uiLocale of ['zh-CN', 'en', 'ja'] as const) {
        await writeSettings(file, { ...current, uiLocale });
        expect(await readSettings(file, root)).toEqual({ ...current, uiLocale });
      }
      await writeFile(file, JSON.stringify({ ...current, uiLocale: 'ja-JP' }));
      expect(await readSettings(file, root)).toEqual(current);
      await writeSettings(file, { ...current, uiLocale: 'fr' as 'en' });
      expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(current);
      expect(defaultLocale('ja-JP')).toBe('ja');
      expect(defaultLocale('en-GB')).toBe('en');
      expect(defaultLocale('fr-FR')).toBe('zh-CN');
      expect(defaultLocale()).toBe('zh-CN');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('formats compass headings and facing labels in all locales', () => {
    expect(formatCompassHeading(45)).toBe('东北 45°');
    expect(formatCompassHeading(45, 0, 'en')).toBe('NE 45°');
    expect(formatCompassHeading(45, 0, 'ja')).toBe('北東 45°');
    expect(formatFacingLabel(-90, 1)).toBe('面朝：西 270.0° (Yaw)');
    expect(formatFacingLabel(-90, 1, 'en')).toBe('Facing: W 270.0° (Yaw)');
    expect(formatFacingLabel(-90, 1, 'ja')).toBe('向き：西 270.0° (Yaw)');
  });

  it('translates diagnostic text while retaining identifiers and filenames', () => {
    const issue = { code: 'ACTION_INVALID_PARAM', message: '动作「dropItem」的参数「x」缺失或无效，请按动作词典修正。' } as const;
    expect(localizeIssue(issue, 'zh-CN')).toBe(issue.message);
    expect(localizeIssue(issue, 'en')).toContain('“dropItem” has a missing or invalid parameter “x”');
    expect(localizeIssue(issue, 'ja')).toContain('「dropItem」のパラメーター「x」');
    expect(localizeIssue('zone-a.json 的区域 zone-1 有多个定义，引用指向首个定义', 'en'))
      .toBe('Area zone-1 in zone-a.json has multiple definitions. References use the first definition.');
    expect(localizeIssue('mission.code · 第 20 行', 'ja')).toBe('mission.code · 20 行目');
  });
});


describe('inspector and editor localization', () => {
  const locales = ['zh-CN', 'en', 'ja'] as const;
  const han = /\p{Script=Han}/u;
  const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
  const expectLabels = (getLabels: (locale: typeof locales[number]) => string[]) => {
    for (const locale of locales) {
      const labels = getLabels(locale);
      expect(labels.every(value => value.trim())).toBe(true);
      if (locale === 'en') expect(labels.join(' ')).not.toMatch(han);
      if (locale === 'ja') expect(labels.join(' ')).toMatch(kana);
    }
  };

  it('formats V2 summaries for all nine nodes and preserves project text', () => {
    expectLabels(locale => v2Catalog.nodeTypes.map(({ id }) => {
      const config = createDefaultV2Node(id as Parameters<typeof createDefaultV2Node>[0]);
      if (config.nodeType === 'objective') return v2NodeSummary({ ...config, durationSec: 3, travelPrompt: '', arrivalPrompt: '' }, locale);
      if (config.nodeType === 'interact') return v2NodeSummary({ ...config, promptText: '' }, locale);
      return v2NodeSummary(config, locale);
    }));
    const chat = createDefaultV2Node('chat');
    expect(v2NodeSummary(chat, 'en')).toBe('0 messages · Wait for reply');
    expect(v2NodeSummary(chat, 'ja')).toBe('SMS 0 件 · 返信待ち');
    const npc = createDefaultV2Node('npc');
    expect(v2NodeSummary(npc, 'en', '聯絡員')).toContain('聯絡員');
  });

  it('localizes all 17 built-in outfit names and preserves custom names', () => {
    expect(builtinOutfitPresets).toHaveLength(17);
    expectLabels(locale => builtinOutfitPresets.map(preset => outfitPresetLabel(preset, locale)));
    const preset = builtinOutfitPresets.find(item => item.id === 'preset_maid')!;
    expect(locales.map(locale => outfitPresetLabel(preset, locale)))
      .toEqual([preset.name, 'Tactical Maid Outfit', 'タクティカルメイド']);
    const custom = { ...preset, name: '自定义套装' };
    expect(locales.map(locale => outfitPresetLabel(custom, locale))).toEqual(locales.map(() => custom.name));
  });

  it('localizes condition syntax, tokens, prefixes, and their values', () => {
    const { booleanTokens, numericTokens, syntax, prefixFamilies } = dictionaries.conditions;
    expectLabels(locale => [
      ...booleanTokens.map(item => conditionOptionLabel('boolean', item.id, locale)),
      ...numericTokens.map(item => conditionOptionLabel('numeric', item.id, locale)),
      ...syntax.comparisonOperators.map(operator => comparisonLabel(operator, locale)),
      ...prefixFamilies.flatMap(family => [conditionFamilyLabel(family.prefix, locale),
        ...prefixOptions(family.valueSource).map(item => conditionOptionLabel(family.valueSource, item.id, locale))]),
    ]);
    const invalid = parseConditionExpression('[Moving');
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(conditionErrorLabel(invalid.error, 'en')).toBe('Missing closing ] at position 8.');
      expect(conditionErrorLabel(invalid.error, 'zh-CN')).toBe(invalid.error);
      expect(conditionErrorLabel(invalid.error, 'ja')).toContain('閉じ括弧');
    }
    const condition = { kind: 'not', child: { kind: 'boolean', token: 'FrontClosed' } } as const;
    expect(conditionSummary(condition, 'en')).toBe('NOT · Coat closed at the front');
    expect(conditionSummary(condition, 'ja')).toBe('否定・コートの前が閉じている');
  });

  it('localizes every player action, NPC action and avatar, V2 action, and sound effect', () => {
    expect(dictionaries.actions.playerActions).toHaveLength(116);
    expectLabels(locale => [
      ...dictionaries.actions.playerActions.map(item => playerActionLabel(item.id, locale)),
      ...v2Catalog.npcActions.map(item => npcActionLabel(item.id, locale)),
      ...v2Catalog.npcAvatarTypes.map(item => npcAvatarLabel(item.id, locale)),
      ...v2Catalog.soundEffects.map(item => v2SoundLabel(item.id, locale)),
      ...v2Catalog.v2Actions.flatMap(item => {
        const { label, category, help } = v2ActionIntent(item.type, locale);
        return [label, category, help];
      }),
    ]);
    for (const { id } of dictionaries.actions.playerActions) {
      expect(playerActionLabel(id, 'ja'), id).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      expect(playerActionLabel(id, 'en'), id).not.toContain('undefined');
    }
    expect(npcActionLabel('HandWash', 'ja')).toBe('手を洗う');
    expect(npcAvatarLabel('NewOji', 'en')).toBe('Middle-aged male passerby');
    expect(v2SoundLabel('OpenDoor', 'en')).toBe('Door opening');
    expect(v2SoundLabel('OpenDoor', 'ja')).toBe('ドアを開ける音');
  });
});
