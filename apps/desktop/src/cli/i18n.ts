import { isDeepStrictEqual } from 'node:util';
import type { Project } from '../shared/contracts';
import { v2Locales } from '../shared/v2-code-backend';
import { getV2Extensions, getV2NodeConfig } from '../shared/v2-model';
import { CliError } from './output';

type Row = { key: string; context: string; value: unknown };
const segment = (id: string) => encodeURIComponent(id).replaceAll('.', '%2E');
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function textFields(project: Project) {
  const fields = new Map<string, { row: Row; set: (value: unknown) => void; localized: boolean }>();
  function add(owner: object | null | undefined, property: string, key: string, context: string, localized = false) {
    if (!owner) return;
    const data = owner as Record<string, unknown>;
    const value = data[property];
    if (typeof value !== 'string' && !(localized && record(value))) return;
    if (fields.has(key)) throw new CliError('文案键重复：' + key, 3, 'VALIDATION_FAILED');
    fields.set(key, { row: { key, context, value }, set: text => { data[property] = text; }, localized });
  }

  const extensions = getV2Extensions(project);
  add(project.meta, 'name', 'meta.name', '工程名称');
  add(project.meta, 'description', extensions ? 'project.description' : 'meta.description', '工程描述');
  if (extensions) {
    for (const property of ['title', 'description']) add(extensions.meta, property, 'meta.' + property, '任务元数据', true);
    for (const setting of extensions.meta.settings) add(setting, 'title', 'meta.setting.' + segment(setting.id), '任务设置', true);
  }

  for (const track of project.tracks) {
    const prefix = 'track.' + segment(track.id);
    add(track, 'title', prefix + '.title', '轨道标题');
    for (const node of track.checkpoints) {
      const key = prefix + '.node.' + segment(node.uid);
      const config = getV2NodeConfig(node);
      const context = [config?.nodeType ?? 'v1', node.label ?? node.uid].join(' / ');
      for (const prop of ['description', 'failDescription']) {
        add(node.condition, prop, key + '.condition.' + prop, context);
        add(node.travelCondition, prop, key + '.travelCondition.' + prop, context);
      }
      if (!config) continue;
      for (const prop of ['travelPrompt', 'arrivalPrompt', 'failPrompt', 'panelPrompt', 'promptText', 'contactName']) {
        add(config, prop, key + '.' + prop, context);
      }
      if (config.nodeType === 'chat') {
        for (const message of config.messages) add(message, 'text', key + '.chat.msg.' + segment(message.id), context + ' / ' + message.sender);
        for (const choice of config.choices) {
          const id = key + '.chat.choice.' + segment(choice.id);
          add(choice, 'buttonText', id + '.buttonText', context);
          add(choice, 'replyText', id + '.replyText', context);
        }
      }
      if (config.nodeType === 'interact') {
        for (const option of config.options ?? []) add(option, 'label', key + '.option.' + segment(option.id), context);
      }
      if (config.nodeType === 'subtitle') {
        for (const line of config.lines) {
          const id = key + '.subtitle.' + segment(line.id);
          add(line, 'speaker', id + '.speaker', context);
          add(line, 'text', id + '.text', context);
        }
      }
    }
  }
  return fields;
}

export function exportTexts(project: Project, locales?: string[]) {
  if (locales?.some(locale => !v2Locales.some(supported => supported === locale))) {
    throw new CliError('语言必须为 Ja、En、Sc、Tc 或 Ko。');
  }
  return { entries: [...textFields(project).values()].map(({ row }) => {
    if (!locales || !record(row.value)) return row;
    return { ...row, value: Object.fromEntries(Object.entries(row.value).filter(([key]) => locales.includes(key))) };
  }) };
}

export function applyTexts(project: Project, input: unknown) {
  const fields = textFields(project);
  const invalid = (message: string) => new CliError(message, 3, 'VALIDATION_FAILED');
  if (!record(input) || !Array.isArray(input.entries)) throw invalid('文案表必须包含 entries 数组。');
  const seen = new Set<string>();
  const changes: { key: string; before: unknown; after: unknown }[] = [];
  for (const entry of input.entries) {
    const key = entry?.key;
    if (typeof key !== 'string' || seen.has(key)) throw invalid('无效或重复的文案键：' + key);
    const field = fields.get(key);
    if (!field) throw invalid('未知文案键：' + key);
    seen.add(key);
    let value: unknown = entry.value;
    const before = field.row.value;
    if (field.localized && record(value)) {
      if (Object.entries(value).some(([locale, text]) =>
        !v2Locales.some(candidate => candidate === locale) || typeof text !== 'string')) throw invalid('无效的语言值：' + key);
      value = record(before) ? { ...before, ...value } : value;
    } else if (typeof value !== 'string') throw invalid('文案值必须是字符串：' + key);
    if (!isDeepStrictEqual(before, value)) {
      changes.push({ key, before, after: value });
    }
  }
  for (const change of changes) fields.get(change.key)!.set(change.after);
  return changes;
}
