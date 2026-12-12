import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Project } from '../shared/contracts';
import { createDefaultProject, parseProjectJson, serializeProject } from '../shared/project-ir';
import { summarizeValidation, validateMissionProject } from '../shared/mission-validator';
import { createDefaultV2Project, extractV2NodeSpatialPoints } from '../shared/v2-model';
import { upgradeV1ProjectToV2 } from '../shared/v1-to-v2-migrator';
import { readV1Directory, readV1Files, targetName } from '../electron/mission-io';
import { canonical, context, info } from './context';
import { applyTexts, exportTexts } from './i18n';
import { CliError, confirm } from './output';

export type Context = Awaited<ReturnType<typeof context>>;
export type Options = { get(name: string): string | undefined; require(name: string): string; has(name: string): boolean };
const invalid = (error: unknown) => new CliError(error instanceof Error ? error.message : String(error), 3, 'VALIDATION_FAILED');

export function assessment(project: Project) {
  const issues = validateMissionProject(project);
  return { ...summarizeValidation(issues), issues };
}

export function checked(project: Project, strict = false) {
  const validation = assessment(project);
  if (validation.errors || (strict && validation.warnings)) {
    throw new CliError('工程体检未通过。', 3, 'VALIDATION_FAILED', validation);
  }
  return validation;
}

export async function loadProject(file: string) {
  const raw = await readFile(file, 'utf8');
  try {
    return { raw, project: parseProjectJson(raw) };
  } catch (error) {
    throw invalid(error);
  }
}

function normalized(project: Project) {
  try {
    return serializeProject(project);
  } catch (error) {
    throw invalid(error);
  }
}

export async function save(ctx: Context, path: string, project: Project, overwrite = false) {
  const content = normalized(project);
  const target = await ctx.writable(path);
  if (!/\.sfmproj\.json$/i.test(target)) throw new CliError('请选择 .sfmproj.json 文件。');
  if (overwrite) return (await ctx.files.save(target, project, true)).filePath;
  return ctx.write(target, content, false);
}

export async function newProject(ctx: Context, opts: Options) {
  const mode = opts.require('mode');
  const name = opts.require('name').trim();
  const template = opts.get('template') ?? 'blank';
  if (!name || !['v1', 'v2'].includes(mode) || !['blank', 'vanilla'].includes(template)) {
    throw new CliError('请指定有效的模式、模板和工程名称。');
  }
  const out = await ctx.writable(opts.require('out'));
  const overwrite = !!await info(out);
  if (overwrite && !opts.has('overwrite')) throw new CliError('目标文件已存在，请使用 --overwrite --yes。');
  if (overwrite && !opts.has('yes')) confirm({ filePath: out });
  const project = template === 'vanilla' ? (await ctx.files.sample(mode === 'v2')).project
    : mode === 'v2' ? createDefaultV2Project({ name }) : createDefaultProject(name);
  project.meta.name = name;
  project.meta.id = randomUUID();
  project.meta.createdAt = new Date().toISOString();
  project.meta.exportConfig.targetSubdir = opts.get('subdir') ?? project.meta.exportConfig.targetSubdir;
  targetName(project);
  return { filePath: await save(ctx, out, project, overwrite), mode, template };
}

export async function importV1(ctx: Context, paths: string[], opts: Options) {
  const out = opts.require('out');
  const files = paths.map(path => resolve(path));
  const inputs = await Promise.all(files.map(file => stat(file)));
  if (opts.has('overwrite')) {
    const target = await canonical(await ctx.writable(out));
    if ((await Promise.all(files.map(canonical))).includes(target)) throw new CliError('导入不能覆盖源 V1 文件。');
  }
  if (inputs.some(input => !input.isFile()) && (files.length !== 1 || !inputs[0].isDirectory())) {
    throw new CliError('请输入一个目录或一个以上的 V1 JSON 文件。');
  }
  const result = inputs[0].isDirectory() ? await readV1Directory(files[0]) : await readV1Files(files);
  if (opts.has('name')) result.project.meta.name = opts.require('name').trim();
  return { filePath: await save(ctx, out, result.project, opts.has('overwrite')), ...result.stats, warnings: result.warnings,
    validationSummary: assessment(result.project) };
}

export function summarizeProject(project: Project, includeZones = false, includeTracks = true) {
  const maps = [...new Set([
    ...project.worldRegistry.maps.map(map => map.stageType),
    ...project.spatialCatalog.zones.flatMap(zone => zone.areas.map(area => area.stage)),
    ...project.spatialCatalog.landmarks.map(landmark => landmark.stage),
    ...project.tracks.flatMap(track => track.checkpoints.flatMap(node =>
      extractV2NodeSpatialPoints(node, project.spatialCatalog.zones).map(point => point.stage))),
  ])];
  const { entries } = exportTexts(project);
  const localized = entries.filter(entry => typeof entry.value === 'object');
  return { mode: project.meta.mode, name: project.meta.name, targetSubdir: targetName(project),
    trackCount: project.tracks.length, nodeCount: project.tracks.reduce((sum, track) => sum + track.checkpoints.length, 0),
    zoneCount: project.spatialCatalog.zones.length, maps,
    i18n: { textCount: entries.length, localizedCount: localized.length,
      locales: Object.fromEntries(['Ja', 'En', 'Sc', 'Tc', 'Ko'].map(locale =>
        [locale, localized.filter(entry => Object.hasOwn(entry.value as object, locale)).length])) },
    ...(includeZones && { zones: project.spatialCatalog.zones }),
    ...(includeTracks && { tracks: project.tracks.map(track => ({
      id: track.id, title: track.title, enabled: track.enabled, fileName: track.fileName, nodeCount: track.checkpoints.length,
    })) }),
  };
}

export async function projectCommand(command: string, file: string, opts: Options, ctx: Context) {
  const { raw, project } = await loadProject(file);
  switch (command) {
    case 'project validate': return checked(project, opts.has('strict'));
    case 'project inspect': return summarizeProject(project, opts.has('zones'), opts.has('tracks'));
    case 'project format': {
      const stable = parseProjectJson(normalized(project));
      stable.meta.updatedAt = project.meta.updatedAt;
      const changed = raw !== JSON.stringify(stable, null, 2) + '\n';
      if (!changed) return { changed };
      await ctx.writable(file);
      if (!opts.has('yes')) confirm({ changed, filePath: resolve(file) });
      return { changed, filePath: await save(ctx, file, project, true) };
    }
    case 'project migrate': {
      const out = opts.require('out');
      if (project.meta.mode !== 'v1') throw new CliError('迁移源必须是 V1 工程。');
      if (await canonical(resolve(out)) === await canonical(resolve(file))) throw new CliError('升级不能覆盖源 V1 工程。');
      const upgraded = upgradeV1ProjectToV2(project);
      return { filePath: await save(ctx, out, upgraded.project, opts.has('overwrite')), report: upgraded.report,
        validationSummary: assessment(upgraded.project) };
    }
    case 'project i18n export': {
      const locales = opts.get('locales')?.split(',').map(locale => locale.trim()).filter(Boolean);
      if (locales?.length === 0) throw new CliError('请提供至少一个 --locales 语言代码。');
      const table = exportTexts(project, locales);
      const out = opts.require('out');
      return { filePath: await ctx.write(out, JSON.stringify(table, null, 2) + '\n', false), count: table.entries.length };
    }
    case 'project i18n apply': {
      const out = opts.get('out') ?? file;
      await ctx.writable(out);
      const table: unknown = JSON.parse((await readFile(opts.require('in'), 'utf8')).replace(/^\uFEFF/, ''));
      const diff = applyTexts(project, table);
      normalized(project);
      const preview = { filePath: resolve(out), changed: diff.length, diff };
      if (!opts.has('yes')) confirm(preview);
      const inPlace = !opts.has('out') || resolve(out) === resolve(file);
      if (diff.length || !inPlace) await save(ctx, out, project, inPlace);
      return preview;
    }
  }
  throw new CliError('未知工程命令。');
}
