import { parseArgs, type ParseArgsConfig } from 'node:util';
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
import { CliError, confirm, output } from './output';

import { extractMap, preview } from './preview';

const commands = {
  preview: [0, 'map pos yaw pitch look-at shots eye-height shot-name zone all-zones views out size fov colliders boundaries pois landmarks no-hud backend'],
  doctor: [0, ''],
  dict: [1, 'search limit'],
  schema: [1, ''],
  'project new': [0, 'mode name out template subdir overwrite yes'],
  'project inspect': [1, 'zones tracks'],
  'project validate': [1, 'strict'],
  'project format': [1, 'yes'],
  'project migrate': [1, 'out'],
  'project i18n export': [1, 'out locales'],
  'project i18n apply': [1, 'in out yes'],
  'import v1': [1, 'out name'],
  build: [1, 'out zip preview include-disabled debug-log single-file'],
  sync: [1, 'debug-log yes'],
  'map scan': [0, ''],
  'map extract': [0, 'map out'],
  'map landmarks': [0, 'map'],
} as const;
const flags = ['json', 'help', 'version', 'overwrite', 'yes', 'zones', 'tracks', 'strict',
  'all-zones', 'eye-height', 'colliders', 'boundaries', 'pois', 'landmarks', 'no-hud',
  'preview', 'include-disabled', 'debug-log', 'single-file'];
const parserOptions: NonNullable<ParseArgsConfig["options"]> = Object.fromEntries([
  ...flags.map(name => [name, { type: 'boolean' as const }]),
  ...'game-dir search limit mode name out template subdir locales in zip map pos yaw pitch look-at shots shot-name zone views size fov backend'.split(' ')
    .map(name => [name, { type: 'string' as const }]),
]);
parserOptions.help = { type: 'boolean', short: 'h' };
parserOptions.version = { type: 'boolean', short: 'v' };
const globals = new Set(['json', 'game-dir', 'help', 'version']);

function parse(args: string[]) {
  // node:util treats separate negative numbers as ambiguous option values.
  const numeric = new Set(['--pos', '--yaw', '--pitch', '--look-at', '--fov']);
  args = args.flatMap((arg, index) => {
    if (numeric.has(arg) && /^-(?:\d|\.\d)/.test(args[index + 1] ?? '')) return [arg + '=' + args[index + 1]];
    if (/^-(?:\d|\.\d)/.test(arg) && numeric.has(args[index - 1])) return [];
    return [arg];
  });
  const parsed = parseArgs({ args, options: parserOptions, allowPositionals: true, tokens: true });
  const get = (name: string) => {
    const value = parsed.values[name];
    return typeof value === 'string' ? value : undefined;
  };
  const opts: Options = {
    get,
    require(name) {
      const value = get(name);
      if (!value?.trim()) throw new CliError('请提供 --' + name + ' 的值。');
      return value;
    },
    has: name => parsed.values[name] === true || get(name) !== undefined,
  };
  return { ...parsed, opts };
}

function help(command?: string) {
  const lines = Object.entries(commands).filter(([name]) => !command || name === command || name.startsWith(command + ' '))
    .map(([name, [count, options]]) => '  sfmms ' + name + (name === 'preview' ? ' [<proj.sfmproj.json>]' : count ? ' <参数>' : '') +
      (options ? ' [' + options.split(' ').map(option => '--' + option + (flags.includes(option) ? '' : ' <值>')).join(' | ') + ']' : ''));
  return ['这是 SFM Mission Studio 命令行工具。图形界面请启动 SFM Mission Studio.exe。',
    '用法（全局选项 --json、--game-dir <目录>、--help、--version）', ...lines].join('\n');
}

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

function dictionary(topic: string, opts: Options) {
  if (topic === 'list') return { topics: Object.entries(topics).map(([id, entries]) => ({ id, count: entries.length })) };
  if (!Object.hasOwn(topics, topic)) throw new CliError('未知词典主题：' + topic);
  const rawLimit = opts.get('limit');
  const limit = rawLimit === undefined ? undefined : Number(rawLimit);
  if (limit !== undefined && (!/^\d+$/.test(rawLimit!) || !Number.isSafeInteger(limit))) throw new CliError('--limit 必须为非负整数。');
  const keyword = opts.get('search')?.toLowerCase();
  const items = topics[topic].filter(item => !keyword || JSON.stringify(item).toLowerCase().includes(keyword));
  return { topic, total: items.length, items: items.slice(0, limit) };
}

async function gameDirectory(ctx: Context) {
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

async function dispatch(command: string, paths: string[], opts: Options) {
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

export async function main(args: string[]) {
  let command = '';
  let json = args.includes('--json');
  try {
    const { positionals, opts, tokens } = parse(args);
    json = opts.has('json');
    const key = Object.keys(commands).find(name =>
      name.split(' ').every((part, index) => part === positionals[index]));
    if (opts.has('version')) return output(json, 'version', { version });
    command = key ?? positionals.join(' ');
    if (opts.has('help')) {
      const usage = help(command);
      if (json) return output(true, command || 'help', { usage });
      process.stderr.write(usage + '\n');
      return 0;
    }
    if (!key) {
      if (!json && !command) {
        process.stderr.write('请指定命令。\n用法：sfmms <命令> [选项]。运行 sfmms --help 查看命令。\n');
        return 1;
      }
      throw new CliError(command ? '未知命令。' : '请指定命令。');
    }
    const [count, options] = commands[key as keyof typeof commands];
    const paths = positionals.slice(key.split(' ').length);
    if (paths.length < count || (key === 'preview' ? paths.length > 1 : key !== 'import v1' && paths.length !== count)) throw new CliError('位置参数数量错误。');
    const seen = new Set<string>();
    for (const token of tokens) {
      if (token.kind !== 'option') continue;
      if (seen.has(token.name) || (!globals.has(token.name) && !options.split(' ').includes(token.name))) {
        throw new CliError('选项重复或不适用于当前命令：--' + token.name);
      }
      seen.add(token.name);
    }
    if (command === 'preview') {
      const result = await dispatch(command, paths, opts) as Awaited<ReturnType<typeof preview>>;
      const message = '已生成 ' + result.shots.length + ' 张 3D 预览图（' + result.renderBackend + '）';
      process.stdout.write(json ? JSON.stringify({ ok: true, command, message, data: result }) + '\n'
        : [message, ...result.shots.map(shot => shot.filePath)].join('\n') + '\n');
      return 0;
    }
    return output(json, command, await dispatch(command, paths, opts));
  } catch (error) {
    return output(json, command, undefined, error);
  }
}

void main(process.argv.slice(2)).then(code => { process.exitCode = code; });
