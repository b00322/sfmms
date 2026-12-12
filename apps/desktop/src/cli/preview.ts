import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { runExtractorExtract } from '../../../../scripts/extractor.mjs';
import { normalizeYaw } from '../shared/compass';
import type { Project } from '../shared/contracts';
import {
  cameraAngles, csvPosition, generatedShotName, numberIn, parseSize, position, safeShotName,
  type JobMap, type Overlays, type PreviewJob, type PreviewMap, type PreviewShot, type RenderBackend, type RenderResult,
} from '../shared/preview-contract';
import { validateExtract } from '../shared/validation';
import { areaAnchor } from '../renderer/zones';
import { extractorRoot, fixtures, info, root, within } from './context';
import { loadProject, type Context, type Options } from './project';

const execute = promisify(execFile);
const overlayFlags = ['colliders', 'boundaries', 'pois', 'landmarks'] as const;
const freeFlags = ['pos', 'yaw', 'pitch', 'look-at', 'shots', 'eye-height', 'shot-name'];
const directions = ['N', 'E', 'S', 'W'] as const;

function optionNumber(opts: Options, name: string, fallback: number) {
  return opts.has(name) ? Number(opts.require(name)) : fallback;
}

export function parseFreeShot(input: unknown, defaults: Pick<PreviewShot, 'fov' | 'overlays' | 'eyeHeight'>, name: string): PreviewShot {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('机位必须是 JSON 对象。');
  const shot = input as Record<string, unknown>;
  if (shot.lookAt !== undefined && (shot.yaw !== undefined || shot.pitch !== undefined)) {
    throw new Error('lookAt 与 yaw / pitch 互斥。');
  }
  const bool = (key: string, fallback: boolean) => {
    const value = shot[key];
    if (value === undefined) return fallback;
    if (typeof value !== 'boolean') throw new Error(key + ' 必须是布尔值。');
    return value;
  };
  const pos = position(shot.pos, 'pos');
  const lookAt = shot.lookAt === undefined ? undefined : position(shot.lookAt, 'lookAt');
  if (lookAt) cameraAngles(pos, lookAt);
  const overlays = { ...defaults.overlays };
  for (const key of [...overlayFlags, 'hud'] as const) overlays[key] = bool(key, overlays[key]);
  return {
    name: shot.name === undefined ? name : safeShotName(shot.name),
    pos, lookAt, overlays, view: 'free',
    yaw: normalizeYaw(numberIn(shot.yaw === undefined ? 0 : shot.yaw, 'yaw')),
    pitch: numberIn(shot.pitch === undefined ? 0 : shot.pitch, 'pitch', -85, 85),
    fov: numberIn(shot.fov === undefined ? defaults.fov : shot.fov, 'fov', 30, 110),
    eyeHeight: bool('eyeHeight', defaults.eyeHeight),
  };
}

export async function planPreview(file: string | undefined, opts: Options, inlineShots?: unknown[]) {
  const backend = opts.get('backend') ?? 'auto';
  if (backend !== 'auto' && backend !== 'gpu' && backend !== 'swiftshader') throw new Error('--backend 必须为 auto、gpu 或 swiftshader。');
  const size = parseSize(opts.get('size') ?? '1280x720');
  const overlays: Overlays = { zones: !!file, hud: !opts.has('no-hud'), colliders: opts.has('colliders'),
    boundaries: opts.has('boundaries'), pois: opts.has('pois'), landmarks: opts.has('landmarks') };
  const fov = numberIn(optionNumber(opts, 'fov', 66), 'fov', 30, 110);
  const groups = new Map<string, PreviewShot[]>();
  let project: Project | undefined;
  if (file) {
    if (opts.has('map') || freeFlags.some(flag => opts.has(flag))) throw new Error('工程模式与地图自由机位选项互斥。');
    if (opts.has('zone') === opts.has('all-zones')) throw new Error('请选择 --zone 或 --all-zones。');
    const views = opts.get('views') ?? 'both';
    if (!['both', 'eye4', 'overview'].includes(views)) throw new Error('--views 必须为 eye4、overview 或 both。');
    ({ project } = await loadProject(file));
    const zones = project.spatialCatalog.zones;
    const selected = opts.has('all-zones') ? zones : opts.require('zone').split(',').map(id => {
      const zone = zones.find(zone => zone.id === id.trim());
      if (!zone) throw new Error('找不到 Zone：' + id);
      return zone;
    });
    if (!selected.length) throw new Error('工程没有 Zone。');
    for (const zone of selected) {
      const area = zone.areas[0];
      if (!area) throw new Error('Zone 缺少主区域：' + zone.id);
      const map = project.worldRegistry.maps.find(map => map.id === area.stage)
        ?? project.worldRegistry.maps.find(map => map.stageType === area.stage);
      const selector = map?.customBundlePath ? resolve(dirname(resolve(file)), map.customBundlePath) : map?.id ?? area.stage;
      const useEntry = area.type === 'stage';
      const pos = useEntry ? { x: 0, y: 0, z: 0 } : areaAnchor(area);
      const overviewSize = area.type === 'stage' ? 1.5 : area.type === 'cuboid' ? Math.max(area.w / 2, area.h / 2) : area.r;
      const shots = groups.get(selector) ?? [];
      const common = { pos, fov, overlays, zoneId: zone.id, useEntry };
      if (views !== 'overview') directions.forEach((direction, index) => {
        const view = 'eye_' + direction as PreviewShot['view'];
        shots.push({ ...common, name: generatedShotName(zone.id, view), view, yaw: index * 90, pitch: -6, eyeHeight: true });
      });
      if (views !== 'eye4') shots.push({ ...common, name: generatedShotName(zone.id, 'overview'), view: 'overview',
        yaw: 0, pitch: 0, eyeHeight: false, overviewSize });
      groups.set(selector, shots);
    }
  } else {
    if (['zone', 'all-zones', 'views'].some(flag => opts.has(flag))) throw new Error('此选项需要工程路径。');
    const map = opts.require('map');
    if (opts.has('shots') && freeFlags.some(flag => !['shots', 'eye-height'].includes(flag) && opts.has(flag))) {
      throw new Error('--shots 与单机位选项互斥。');
    }
    const defaults = { fov, overlays, eyeHeight: opts.has('eye-height') };
    let shots: PreviewShot[];
    if (opts.has('shots') || inlineShots) {
      const data = inlineShots ?? JSON.parse((await readFile(opts.require('shots'), 'utf8')).replace(/^\uFEFF/, ''));
      const entries: unknown = Array.isArray(data) ? data : data?.shots;
      if (!Array.isArray(entries) || !entries.length) throw new Error('--shots 需要非空机位数组。');
      shots = entries.map((entry, index) => parseFreeShot(entry, defaults, 'shot_' + String(index + 1).padStart(2, '0')));
    } else {
      const input = {
        pos: csvPosition(opts.require('pos'), '--pos'),
        yaw: opts.has('yaw') ? optionNumber(opts, 'yaw', 0) : undefined,
        pitch: opts.has('pitch') ? optionNumber(opts, 'pitch', 0) : undefined,
        lookAt: opts.has('look-at') ? csvPosition(opts.require('look-at'), '--look-at') : undefined,
        name: opts.get('shot-name'),
      };
      shots = [parseFreeShot(input, defaults, generatedShotName(basename(map, extname(map)), 'preview'))];
    }
    groups.set(extname(map).toLowerCase() === '.bundle' ? resolve(map) : map, shots);
  }
  const names = new Set<string>();
  for (const shot of [...groups.values()].flat()) {
    const key = shot.name.toLowerCase();
    if (names.has(key)) throw new Error('机位文件名重复：' + shot.name);
    names.add(key);
  }
  return { backend, size, project, groups };
}

export async function extractMap(ctx: Context, gameDir: string, map: string, requested: string) {
  const out = await ctx.writable(requested);
  if (await info(out)) {
    for (const child of await readdir(out, { withFileTypes: true })) {
      if (!/_[a-f0-9]{16}(?:\.lock)?$/i.test(child.name)) continue;
      await ctx.writable(join(out, child.name));
      if (child.isDirectory()) {
        for (const name of ['scene.glb', 'colliders.glb', 'meta.json', 'boundaries.glb', 'pois.json']) {
          await ctx.writable(join(out, child.name, name));
        }
      }
    }
  }
  const data: unknown = await runExtractorExtract(extractorRoot, gameDir, map, out);
  if (!validateExtract(data)) throw new Error('地图提取结果不符合 Sidecar Schema。');
  return data;
}

function electronCommand() {
  const executable = join(dirname(process.execPath), 'SFM Mission Studio.exe');
  if (process.versions.electron && existsSync(executable)) return { executable, args: [] };
  const desktop = resolve(__dirname, '..');
  const path = join(root, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  return { executable: path, args: [desktop] };
}

export const swiftShaderArgs = ['--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

async function render(job: PreviewJob, work: string, backend: RenderBackend) {
  const dir = join(work, backend);
  await mkdir(join(dir, 'shots'), { recursive: true });
  const jobPath = join(dir, 'job.json');
  await writeFile(jobPath, JSON.stringify(job));
  const { executable, args } = electronCommand();
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete env[name];
  if (backend === 'swiftshader') args.push(...swiftShaderArgs);
  else args.push('--disable-software-rasterizer');
  if (env.SFM_PREVIEW_NO_SANDBOX === '1') args.push('--no-sandbox');
  args.push('--user-data-dir=' + join(dir, 'profile'), '--headless-preview=' + jobPath);
  try {
    await execute(executable, args, { env, windowsHide: true, timeout: 300_000, maxBuffer: 4 * 1024 * 1024 });
  } catch (error) {
    const detail = await readFile(join(dir, 'error.txt'), 'utf8').catch(() => '');
    throw new Error(backend + ' 渲染失败：' + (detail || (error as Error).message));
  }
  const result = JSON.parse(await readFile(join(dir, 'result.json'), 'utf8')) as RenderResult;
  const expected = new Set(job.maps.flatMap(({ shots }) => shots.map(shot => shot.name)));
  if (result.maps.length !== job.maps.length || result.shots.length !== expected.size ||
    result.shots.some(shot => !expected.delete(shot.name))) throw new Error('渲染结果机位不完整。');
  return { dir, result };
}

export async function preview(file: string | undefined, opts: Options, ctx: Context, gameDirectory: () => Promise<string>, inlineShots?: unknown[]) {
  const outDir = await ctx.writable(opts.require('out'));
  const plan = await planPreview(file, opts, inlineShots);
  const checkDestination = async (shot: PreviewShot) => {
    const dest = await ctx.writable(join(outDir, shot.name + '.png'));
    const existing = await info(dest);
    if (existing && !existing.isFile()) throw new Error('PNG 目标必须是普通文件：' + dest);
  };
  for (const shot of [...plan.groups.values()].flat()) await checkDestination(shot);
  const gameDir = await gameDirectory();
  const cache = await ctx.writable(ctx.settings.cacheDir);
  const maps: PreviewMap<JobMap>[] = [];
  for (const [selector, shots] of plan.groups) {
    const meta = await extractMap(ctx, gameDir, selector, cache);
    const { sceneGlb: scene, collidersGlb: colliders } = meta.files;
    const directory = dirname(await ctx.writable(scene));
    if (directory === cache || !within(cache, directory) || basename(scene) !== 'scene.glb' ||
      basename(colliders) !== 'colliders.glb' || dirname(await ctx.writable(colliders)) !== directory) {
      throw new Error('Unexpected extracted asset paths.');
    }
    const boundary = join(directory, 'boundaries.glb');
    const poiFile = join(directory, 'pois.json');
    const map = { meta, scene, colliders, boundaries: (await info(boundary))?.isFile() ? boundary : undefined,
      poiFile: (await info(poiFile))?.isFile() ? poiFile : undefined };
    if (!file && !opts.has('shots') && !inlineShots && !opts.has('shot-name')) {
      shots[0].name = generatedShotName(meta.mapId, 'preview');
      await checkDestination(shots[0]);
    }
    maps.push({ map, shots });
  }
  const landmarks = maps.some(({ shots }) => shots.some(shot => shot.overlays.landmarks))
    ? JSON.parse(await readFile(join(fixtures, 'landmark_ground_truth.json'), 'utf8')).maps : [];
  const job = { size: plan.size, project: plan.project, maps, landmarks };
  const work = await mkdtemp(join(await ctx.writable(tmpdir()), 'sfm-preview-'));
  let renderBackend: RenderBackend = plan.backend === 'swiftshader' ? 'swiftshader' : 'gpu';
  let fallbackUsed = false;
  try {
    const rendered = await render(job, work, renderBackend).catch(async error => {
      if (plan.backend !== 'auto') throw error;
      fallbackUsed = true;
      renderBackend = 'swiftshader';
      try {
        return await render(job, work, renderBackend);
      } catch (fallback) {
        throw new Error((error as Error).message + '\n' + (fallback as Error).message);
      }
    });
    const shots = [];
    for (const shot of rendered.result.shots) {
      const name = shot.name + '.png';
      const buffer = await readFile(join(rendered.dir, 'shots', name));
      const filePath = await ctx.write(join(outDir, name), buffer, true);
      shots.push({ ...shot, filePath, bytes: buffer.length });
    }
    return { ...rendered.result, shots, outDir, renderBackend, fallbackUsed, size: plan.size };
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
}
