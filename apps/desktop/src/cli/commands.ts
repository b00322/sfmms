import { readFile, mkdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { runExtractorHealth, runExtractorScan } from '../../../../scripts/extractor.mjs';
import { version } from '../../../../package.json';
import projectSchema from '../../../../shared/schema/project.sfmproj.schema.json';
import v2Schema from '../../../../shared/schema/v2.schema.json';
import { dictionaries as d, dictionaryStats } from '../shared/dictionaries';
import { builtinOutfitPresets } from '../shared/outfit-presets';
import { exportV1Project } from '../shared/v1-json-backend';
import { exportV2Project } from '../shared/v2-code-backend';
import { getV2Extensions } from '../shared/v2-model';
import { validateHealth, validateScan } from '../shared/validation';
import { missionIO, targetName } from '../electron/mission-io';
import { cliSettingsPaths, context, extractorRoot, fixtures, info } from './context';
import { checked, importV1, loadProject, newProject, projectCommand, type Context, type Options } from './project';
import { CliError, confirm } from './output';

import { extractMap, preview } from './preview';

const topics: Record<string, unknown[]> = {
  stages: d.stages.stages,
  actions: d.actions.playerActions,
  'v1-scripts': d.actions.v1Scripts,
  conditions: Object.entries(d.conditions).filter(([key]) => !['schemaVersion', 'source'].includes(key))
    .flatMap(([category, entries]) => (Array.isArray(entries) ? entries : [entries]).map(entry => ({ category, entry }))),
  cosplay: d.cosplay.parts,
  presets: builtinOutfitPresets,
  items: Object.entries(d.items).filter(([, entries]) => Array.isArray(entries))
    .flatMap(([category, entries]) => (entries as unknown[]).map(entry => ({ category, entry }))),
  'v2-nodes': d.v2Catalog.nodeTypes,
  'v2-npcs': [...d.v2Catalog.npcAvatarTypes, ...d.v2Catalog.npcActions],
  'v2-sfx': [...d.v2Catalog.soundEffects, ...d.v2Catalog.coatStates],
};

export function dictionary(topic: string, opts: Options) {
  if (topic === 'list') return { topics: Object.entries(topics).map(([id, entries]) => ({ id, count: entries.length })) };
  const rawLimit = opts.get('limit');
  const limit = rawLimit === undefined ? undefined : Number(rawLimit);
  if (limit !== undefined && (!/^\d+$/.test(rawLimit!) || !Number.isSafeInteger(limit))) throw new CliError('--limit 必须为非负整数。');
  if (topic === 'all') {
    let remaining = limit ?? 30;
    return { topic, groups: Object.keys(topics).map(id => {
      const result = queryTopic(id, opts.get('search'), opts.get('id'), remaining);
      remaining -= result.items.length;
      return result;
    }).filter(group => group.total > 0) };
  }
  if (!Object.hasOwn(topics, topic)) throw new CliError('未知词典主题：' + topic);
  return queryTopic(topic, opts.get('search'), opts.get('id'), limit);
}

function queryTopic(topic: string, search?: string, id?: string, limit?: number) {
  const keyword = search?.toLowerCase();
  const matchesId = (item: unknown): boolean => {
    if (!item || typeof item !== 'object') return String(item) === id;
    return Object.entries(item).some(([key, value]) => key === 'entry' ? matchesId(value) :
      ['id', 'uid', 'enumValue', 'value', 'key', 'name', 'type', 'tag', 'nodeType'].includes(key) && String(value) === id);
  };
  const items = topics[topic].filter(item => (!keyword || JSON.stringify(item).toLowerCase().includes(keyword))
    && (id === undefined || matchesId(item)));
  return { topic, total: items.length, items: limit === undefined ? items : items.slice(0, limit) };
}
export async function gameDirectory(ctx: Context) {
  if (!ctx.gameDir || !(await stat(ctx.gameDir)).isDirectory()) throw new CliError('请指定有效的游戏目录。');
  return ctx.gameDir;
}

async function transfer(command: string, file: string, opts: Options, ctx: Context) {
  const { project } = await loadProject(file);
  const extensions = getV2Extensions(project);
  if (extensions && opts.has('debug-log')) extensions.compilerOptions.enableDebugLog = true;
  if (extensions && opts.has('single-file')) extensions.compilerOptions.splitFiles = false;
  if (opts.has('include-disabled')) for (const track of project.tracks) track.enabled = true;
  const validationSummary = checked(project);
  const targetSubdir = targetName(project);
  const io = missionIO(async () => ctx.gameDir && await info(ctx.gameDir) ? ctx.gameDir : null);
  if (command === 'sync') {
    await ctx.writable(await gameDirectory(ctx), true);
    const preview = await io.previewSyncToGame(project);
    await ctx.writable(preview.targetDir, true);
    for (const { fileName } of preview.files) await ctx.writable(join(preview.targetDir, fileName), true);
    if (!opts.has('yes')) confirm({ preview });
    return io.syncToGame(project, preview.targetDir);
  }
  if (['out', 'zip', 'preview'].filter(option => opts.has(option)).length !== 1) {
    throw new CliError('请选择一个导出方式：--out、--zip 或 --preview。');
  }
  const artifacts = extensions ? exportV2Project(project) : exportV1Project(project);
  if (!artifacts.length) throw new CliError('没有可导出的任务文件。');
  if (!extensions && opts.has('single-file') && artifacts.length !== 1) {
    throw new CliError('V1 单文件导出需要恰好一条启用轨道。');
  }
  if (opts.has('preview')) return { targetSubdir, files: artifacts.map(artifact => ({
    ...artifact, bytes: Buffer.byteLength(artifact.content),
  })), validationSummary };
  if (opts.has('zip')) {
    const path = await ctx.writable(opts.require('zip'));
    if (!/\.zip$/i.test(path)) throw new CliError('请选择 .zip 文件。');
    await mkdir(resolve(path, '..'), { recursive: true });
    return io.exportV1Zip(project, path);
  }
  const directory = await ctx.writable(opts.require('out'));
  await ctx.writable(join(directory, targetSubdir));
  for (const artifact of artifacts) await ctx.writable(join(directory, targetSubdir, artifact.fileName));
  await mkdir(directory, { recursive: true });
  return io.exportV1Directory(project, directory);
}

export async function dispatch(command: string, paths: string[], opts: Options) {
  const [first] = paths;
  if (command === 'dict') return dictionary(first, opts);
  if (command === 'schema') {
    if (first === 'project') return projectSchema;
    if (first === 'v2') return v2Schema;
    throw new CliError('请选择 project 或 v2 Schema。');
  }
  if (command === 'map landmarks') {
    const data = JSON.parse(await readFile(join(fixtures, 'landmark_ground_truth.json'), 'utf8'));
    const map = opts.get('map');
    if (map) data.maps = data.maps.filter((entry: { mapId: string }) => entry.mapId === map);
    return data;
  }
  const ctx = await context(opts.get('game-dir')).catch(error => {
    if (command !== 'doctor') throw error;
    throw new CliError('读取设置失败：' + (error instanceof Error ? error.message : String(error)),
      1, 'SETTINGS_ERROR', { settingsPath: cliSettingsPaths().file, settingsStatus: 'error' });
  });
  if (command === 'doctor') {
    const health: unknown = await runExtractorHealth(extractorRoot);
    if (!validateHealth(health) || health.status === 'error') throw new CliError('提取器健康检查失败。', 1, 'EXTRACTOR_ERROR', health);
    return { studioVersion: version, cliVersion: version, settingsPath: ctx.paths.file,
      settingsStatus: await stat(ctx.paths.file).then(() => 'loaded', () => 'missing'),
      gameDir: ctx.gameDir, gameDirExists: !!ctx.gameDir && await stat(ctx.gameDir).then(value => value.isDirectory(), () => false),
      cacheDir: ctx.settings.cacheDir, extractor: health, dictionaryStats };
  }
  if (command === 'map scan') {
    const data: unknown = await runExtractorScan(extractorRoot, await gameDirectory(ctx));
    if (!validateScan(data)) throw new CliError('地图扫描结果不符合 Sidecar Schema。');
    return data;
  }
  if (command === 'map extract') {
    const gameDir = await gameDirectory(ctx);
    const map = opts.require('map');
    const data = await extractMap(ctx, gameDir, map, opts.get('out') ?? ctx.settings.cacheDir);
    return { ...data, meta: JSON.parse(await readFile(data.files.metaJson, 'utf8')) };
  }
  if (command === 'preview') return preview(first, opts, ctx, () => gameDirectory(ctx));
  if (command === 'build' || command === 'sync') return transfer(command, first, opts, ctx);
  if (command === 'project new') return newProject(ctx, opts);
  if (command === 'import v1') return importV1(ctx, paths, opts);
  return projectCommand(command, first, opts, ctx);
}

