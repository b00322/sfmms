import { app, BrowserWindow, dialog, ipcMain, protocol } from 'electron';
import { lstat, mkdir, readFile, readdir, realpath, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { runExtractorExtract, runExtractorHealth, runExtractorScan } from '../../../../scripts/extractor.mjs';
import { channels, healthChannel, isUiLocale, type UiLocale, type HealthResult, type LoadedMap, type ScanResult } from '../shared/desktop-api';
import { validateExtract, validateHealth, validateScan } from '../shared/validation';
import type { Project } from '../shared/contracts';
import { parsePois } from '../shared/pois';
import { Assets, inside } from './assets';
import { readSettings, settingsPaths, writeSettings } from './settings';
import { projectFiles, suggestedProjectFile } from './project-files';

import { missionIO, readV1Directory, readV1Files, targetName } from './mission-io';

import { runHeadlessPreview } from './headless-preview';

const previewPath = process.argv.find(arg => arg.startsWith('--headless-preview='))?.slice('--headless-preview='.length);

const missions = missionIO(async () => (await settings()).gameDir);
const root = app.isPackaged ? process.resourcesPath : resolve(app.getAppPath(), '../..');
const fixtures = join(root, app.isPackaged ? 'fixtures' : 'tests/fixtures');
const samples = join(root, app.isPackaged ? 'samples' : 'shared/samples');
const paths = settingsPaths(process.env.LOCALAPPDATA || app.getPath('appData'), process.env);
const glbs = new Assets();
const thumbnails = new Assets();
const bundles = new Set<string>();
const projects = projectFiles(join(samples, 'vanilla_sample.sfmproj.json'), async () => (await settings()).gameDir, [fixtures]);
let scan: ScanResult | undefined;
let queue: Promise<unknown> = Promise.resolve();

protocol.registerSchemesAsPrivileged([{
  scheme: 'sfm-asset',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

// Serialize changes to settings and the cache, including extraction vs. clearing.
function serial<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation);
  queue = result.catch(() => undefined);
  return result;
}

function settings() {
  return readSettings(paths.file, paths.cacheDir, paths.cacheOverride);
}

async function dialogLocale(): Promise<UiLocale> {
  const { uiLocale } = await settings();
  if (uiLocale) return uiLocale;
  const system = app.getLocale().toLowerCase();
  return system.startsWith('ja') ? 'ja' : system.startsWith('en') ? 'en' : 'zh-CN';
}

const dialogTitles = {
  importFiles: { 'zh-CN': '导入 V1 JSON 文件', en: 'Import V1 JSON files', ja: 'V1 JSON ファイルを読み込む' },
  importDirectory: { 'zh-CN': '导入 V1 整合文件夹', en: 'Import V1 bundle folder', ja: 'V1 一式のフォルダーを読み込む' },
  exportV1: { 'zh-CN': '选择外部 V1 导出目录', en: 'Select external V1 export folder', ja: 'ゲーム外の V1 出力先を選択' },
  exportV2: { 'zh-CN': '选择外部 V2 导出目录', en: 'Select external V2 export folder', ja: 'ゲーム外の V2 出力先を選択' },
  zipV1: { 'zh-CN': '打包工坊 ZIP', en: 'Package Workshop ZIP', ja: 'ワークショップ用 ZIP を作成' },
  zipV2: { 'zh-CN': '打包 V2 工坊 ZIP', en: 'Package V2 Workshop ZIP', ja: 'V2 ワークショップ用 ZIP を作成' },
  openProject: { 'zh-CN': '打开 SFM 工程', en: 'Open SFM project', ja: 'SFM プロジェクトを開く' },
  saveProjectAs: { 'zh-CN': '另存为 SFM 工程', en: 'Save SFM project as', ja: 'SFM プロジェクトに名前を付けて保存' },
  gameDirectory: { 'zh-CN': '选择 SFM 游戏目录', en: 'Select SFM game folder', ja: 'SFM ゲームフォルダーを選択' },
  bundle: { 'zh-CN': '选择地图 Bundle', en: 'Select map bundle', ja: 'マップのバンドルを選択' },
};

async function choose(options: Electron.OpenDialogOptions) {
  const window = BrowserWindow.getFocusedWindow();
  const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  return result.filePaths[0] ?? null;
}

ipcMain.handle(channels.importV1Files, () => serial(async () => {
  const options: Electron.OpenDialogOptions = {
    title: dialogTitles.importFiles[await dialogLocale()], properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'V1 JSON', extensions: ['json'] }],
  };
  const window = BrowserWindow.getFocusedWindow();
  const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  return result.canceled || !result.filePaths.length ? null : readV1Files(result.filePaths);
}));
ipcMain.handle(channels.importV1Directory, () => serial(async () => {
  const directory = await choose({ title: dialogTitles.importDirectory[await dialogLocale()], properties: ['openDirectory'] });
  return directory ? readV1Directory(directory) : null;
}));
ipcMain.handle(channels.exportV1Directory, (_event, project: unknown) => serial(async () => {
  const title = (project as Project | undefined)?.meta?.mode === 'v2' ? 'exportV2' : 'exportV1';
  const directory = await choose({ title: dialogTitles[title][await dialogLocale()], properties: ['openDirectory'] });
  return directory ? missions.exportV1Directory(project, directory) : null;
}));
ipcMain.handle(channels.exportV1Zip, (_event, project: unknown) => serial(async () => {
  const options = {
    title: dialogTitles[(project as Project | undefined)?.meta?.mode === 'v2' ? 'zipV2' : 'zipV1'][await dialogLocale()],
    defaultPath: targetName(project) + '.zip',
    filters: [{ name: 'ZIP', extensions: ['zip'] }],
  };
  const window = BrowserWindow.getFocusedWindow();
  const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
  return result.canceled || !result.filePath ? null : missions.exportV1Zip(project, result.filePath);
}));
ipcMain.handle(channels.previewSyncToGame, (_event, project: unknown) => serial(() => missions.previewSyncToGame(project)));
ipcMain.handle(channels.syncToGame, (_event, project: unknown, path: unknown) => serial(() => missions.syncToGame(project, path)));

async function canonicalDestination(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || dirname(path) === path) throw error;
    return join(await canonicalDestination(dirname(path)), basename(path));
  }
}

async function checkDestination(path: string, gameDir: string) {
  const target = await canonicalDestination(path);
  const game = await realpath(gameDir);
  if (!inside(game, target) && !inside(target, game) && relative(game, target) !== '') return;
  throw new Error('设置与缓存目录必须和游戏目录分开。');
}

async function cacheEntries(create = false) {
  const { gameDir, cacheDir } = await settings();
  // Cache mutation requires a validated game directory.
  if (!gameDir) return { root: cacheDir, entries: [] };
  await checkDestination(cacheDir, gameDir);
  if (create) await mkdir(cacheDir, { recursive: true });
  const root = await canonicalDestination(cacheDir);
  const entries = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  return {
    root,
    entries: entries.filter(entry => entry.isDirectory() && /_[a-f0-9]{16}$/i.test(entry.name)),
  };
}

const cacheFiles = ['scene.glb', 'colliders.glb', 'meta.json', 'pois.json', 'boundaries.glb'];
const thumbnailTypes: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
};

ipcMain.handle(healthChannel, async (): Promise<HealthResult> => {
  try {
    const health: unknown = await runExtractorHealth(root);
    if (!validateHealth(health)) throw new Error('提取器响应不符合健康检查契约。');
    return { health };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle(channels.getSettings, settings);
ipcMain.handle(channels.setUiLocale, (_event, locale: unknown) => serial(async () => {
  if (!isUiLocale(locale)) throw new TypeError('Invalid UI locale');
  const current = await settings();
  await writeSettings(paths.file, { ...current, uiLocale: locale });
}));
const projectFilters = [{ name: 'SFM (*.sfmproj.json)', extensions: ['json'] }];
ipcMain.handle(channels.openProject, () => serial(async () => {
  const file = await choose({ title: dialogTitles.openProject[await dialogLocale()], properties: ['openFile'], filters: projectFilters });
  return file ? projects.open(file) : null;
}));
ipcMain.handle(channels.saveProject, (_event, file: string, project: unknown) => serial(() => projects.save(file, project)));
ipcMain.handle(channels.saveProjectAs, (_event, project: unknown, name: unknown, sourcePath: unknown) => serial(async () => {
  const options = { title: dialogTitles.saveProjectAs[await dialogLocale()], defaultPath: suggestedProjectFile(name), filters: projectFilters };
  const window = BrowserWindow.getFocusedWindow();
  const { canceled, filePath } = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
  if (canceled || !filePath) return null;
  return projects.save(filePath, project, true, sourcePath);
}));
ipcMain.handle(channels.loadV2SampleProject, () => projects.sample(true));
ipcMain.handle(channels.loadSampleProject, () => projects.sample());
ipcMain.handle(channels.selectGameDir, () => choose({
  title: '选择 SFM 游戏目录', properties: ['openDirectory'],
}));
ipcMain.handle(channels.selectBundleFile, async () => {
  const file = await choose({
    title: dialogTitles.bundle[await dialogLocale()], properties: ['openFile'], filters: [{ name: 'Unity Bundle', extensions: ['bundle'] }],
  });
  if (file && extname(file).toLowerCase() === '.bundle') {
    bundles.add(file);
    return file;
  }
  return null;
});
ipcMain.handle(channels.scanMaps, (_event, gameDir: string) => serial(async () => {
  const result: unknown = await runExtractorScan(root, gameDir);
  if (!validateScan(result)) throw new Error('扫描响应不符合 Schema 契约。');
  const previous = await settings();
  const game = await realpath(result.gameDir);
  await checkDestination(dirname(paths.file), game);
  await checkDestination(previous.cacheDir, game);
  await writeSettings(paths.file, {
    ...previous, gameDir: result.gameDir,
    recentMapId: previous.gameDir === result.gameDir ? previous.recentMapId : null,
  });
  thumbnails.clear();
  const urls: Record<string, string> = Object.create(null);
  for (const map of result.maps) {
    if (!map.thumbnailPath) continue;
    const type = thumbnailTypes[extname(map.thumbnailPath).toLowerCase()];
    if (type && inside(game, map.thumbnailPath)) urls[map.id] = thumbnails.add(map.thumbnailPath, game, type);
  }
  scan = { ...result, thumbnails: urls };
  glbs.clear();
  return scan;
}));
ipcMain.handle(channels.extractMap, (_event, gameDir: string, selector: string) => serial(async (): Promise<LoadedMap> => {
  const descriptor = scan?.maps.find(map => map.id === selector);
  if (!scan || scan.gameDir !== gameDir || (!descriptor && !bundles.has(selector))) {
    throw new Error('请先扫描游戏目录并选择地图。');
  }
  const { root: cache } = await cacheEntries(true);
  // A junction under an existing cache can redirect the sidecar's output.
  for (const entry of await readdir(cache, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('缓存目录含符号链接或联接点。');
    if (!entry.isDirectory()) continue;
    const files = await readdir(join(cache, entry.name), { withFileTypes: true });
    if (files.some(file => file.isSymbolicLink())) throw new Error('地图缓存含符号链接。');
  }
  const meta: unknown = await runExtractorExtract(root, gameDir, selector, cache);
  if (!validateExtract(meta)) throw new Error('提取响应不符合 Schema 契约。');
  const scene = await realpath(meta.files.sceneGlb);
  const colliders = await realpath(meta.files.collidersGlb);
  if (!inside(cache, scene) || !inside(cache, colliders) ||
      basename(scene) !== 'scene.glb' || basename(colliders) !== 'colliders.glb') {
    throw new Error('提取文件超出缓存白名单。');
  }
  await checkDestination(dirname(paths.file), gameDir);
  await writeSettings(paths.file, { ...(await settings()), recentMapId: meta.mapId });
  const directory = dirname(scene);
  async function companion(name: string) {
    const file = join(directory, name);
    const info = await lstat(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    return info?.isFile() ? file : null;
  }
  const [poiFile, boundaries] = await Promise.all([companion('pois.json'), companion('boundaries.glb')]);
  const pois = poiFile ? parsePois(await readFile(poiFile, 'utf8').catch(() => '')) : [];
  glbs.clear();
  return {
    meta, descriptor, pois,
    boundariesUrl: boundaries ? glbs.add(boundaries, cache, 'model/gltf-binary') : null,
    sceneUrl: glbs.add(scene, cache, 'model/gltf-binary'),
    colliderUrl: glbs.add(colliders, cache, 'model/gltf-binary'),
  };
}));
ipcMain.handle(channels.getCacheStats, () => serial(async () => {
  const { root, entries } = await cacheEntries();
  const stats = { maps: 0, files: 0, bytes: 0 };
  for (const entry of entries) {
    const before = stats.files;
    for (const file of cacheFiles) {
      const info = await lstat(join(root, entry.name, file)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      });
      if (info?.isFile()) {
        stats.files++;
        stats.bytes += info.size;
      }
    }
    if (stats.files > before) stats.maps++;
  }
  return stats;
}));
ipcMain.handle(channels.clearCache, () => serial(async () => {
  const { root, entries } = await cacheEntries();
  glbs.clear();
  for (const entry of entries) {
    const directory = join(root, entry.name);
    for (const file of cacheFiles) await rm(join(directory, file), { force: true });
    await rmdir(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOTEMPTY') throw error;
    });
  }
  return { maps: 0, files: 0, bytes: 0 };
}));
ipcMain.handle(channels.loadGroundTruthLandmarks, async () => {
  try {
    const file = await readFile(join(fixtures, 'landmark_ground_truth.json'), 'utf8');
    return JSON.parse(file).maps;
  } catch (error) {
    if (app.isPackaged && (error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
});

function createWindow() {
  const window = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 960,
    minHeight: 640,
    useContentSize: true,
    backgroundColor: '#10141d',
    title: 'SFM Mission Studio',
    icon: join(app.getAppPath(), app.isPackaged ? 'dist/studio-icon.png' : 'src/electron/studio-icon.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  void window.loadFile(join(app.getAppPath(), 'dist', 'index.html'));
}

void app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('SFM.MissionStudio');
  protocol.handle('sfm-asset', async request => {
    const response = await glbs.serve(request);
    return response.status === 404 ? thumbnails.serve(request) : response;
  });
  if (previewPath !== undefined) {
    const work = dirname(resolve(previewPath));
    const parent = dirname(work);
    const temp = await realpath(tmpdir());
    if (basename(previewPath) !== 'job.json' || !['gpu', 'swiftshader'].includes(basename(work)) ||
      !/^sfm-preview-[a-z0-9]+$/i.test(basename(parent)) ||
      relative(temp, await realpath(dirname(parent))) ||
      relative(work, await realpath(work)) ||
      relative(join(work, 'shots'), await realpath(join(work, 'shots'))) ||
      !(await lstat(previewPath)).isFile()) {
      throw new Error('Invalid headless preview job directory.');
    }
    await runHeadlessPreview(previewPath, glbs);
    return;
  }
  createWindow();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
app.on('window-all-closed', () => { if (previewPath === undefined) app.quit(); });
