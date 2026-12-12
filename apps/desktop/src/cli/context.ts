import { existsSync } from 'node:fs';
import { link, lstat, mkdir, mkdtemp, open, realpath, rename, rm, rmdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, parse, relative, resolve, sep } from 'node:path';
import { inside } from '../electron/assets';
import { projectFiles } from '../electron/project-files';
import { readSettings, settingsPaths } from '../electron/settings';

const app = resolve(__dirname, '..');
const resources = process.resourcesPath ?? dirname(app);
export const root = resolve(app, basename(app) === 'src' ? '../../..' : '../..');
export function launcherConfig(gameDir?: string) {
  const packaged = !!process.versions.electron;
  const command = packaged ? join(dirname(process.execPath), 'sfmms.exe') : process.execPath;
  const args = [...(packaged ? [] : [resolve(process.argv[1])]), 'mcp'];
  if (gameDir) args.push('--game-dir', resolve(gameDir));
  return { mcpServers: { sfmms: { command, args } } };
}

export const extractorRoot = existsSync(join(resources, 'sidecar')) ? resources : root;
const shared = [join(root, 'shared'), join(resources, 'shared'), join(app, 'shared')]
  .find(path => existsSync(join(path, 'samples'))) ?? join(root, 'shared');
export const samples = [join(shared, 'samples'), join(resources, 'samples'), join(app, 'samples')]
  .find(path => existsSync(path)) ?? join(shared, 'samples');
export const fixtures = [join(root, 'tests/fixtures'), join(resources, 'fixtures'), join(app, 'fixtures')]
  .find(path => existsSync(path)) ?? join(root, 'tests/fixtures');
const protectedDirs = [samples, fixtures, join(shared, 'schema'), join(shared, 'dictionaries')];

export const within = (root: string, path: string) => !relative(root, path) || inside(root, path);

export async function info(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
}

export async function canonical(path: string): Promise<string> {
  if (await info(path)) return realpath(path);
  const parent = dirname(path);
  if (parent === path) throw new Error('目标路径的根目录不存在：' + path);
  return join(await canonical(parent), basename(path));
}

export function cliSettingsPaths() {
  return settingsPaths(process.env.LOCALAPPDATA ?? homedir(), process.env);
}

export async function context(override?: string) {
  const paths = cliSettingsPaths();
  const settings = await readSettings(paths.file, paths.cacheDir, paths.cacheOverride);
  const gameDir = override ? resolve(override) : settings.gameDir ? resolve(settings.gameDir) : null;
  const gameRoots = [gameDir, settings.gameDir ? resolve(settings.gameDir) : null];
  async function writable(request: string, sync = false) {
    const path = resolve(request);
    const components = path.slice(parse(path).root.length).split(sep).filter(Boolean);
    if (process.platform === 'win32' && (/^[\\/]{2}/.test(path) || components.some(name =>
      /[<>:"|?*\x00-\x1f]|[ .]$|^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name)))) {
      throw new Error('目标包含无效路径组件：' + path);
    }
    const actual = await canonical(path);
    const blocked = [...protectedDirs, join(root, '.git'), ...(sync ? [] : gameRoots)];
    for (const directory of blocked) {
      if (!directory) continue;
      if (within(directory, path) || within(await canonical(directory), actual)) {
        throw new Error('目标位于受保护目录：' + path);
      }
    }
    if (!sync) {
      for (let dir = actual; ; dir = dirname(dir)) {
        if (['CustomMissions', 'CustomMissions2'].some(name =>
          name.toLowerCase() === basename(dir).toLowerCase() || existsSync(join(dir, name))) ||
            existsSync(join(dir, 'SecretFlasherManaka_Data', 'data.unity3d')) ||
            existsSync(join(dir, 'SecretFlasherManaka.exe'))) {
          throw new Error('禁止写入游戏目录：' + path);
        }
        if (dirname(dir) === dir) break;
      }
    }
    if (relative(path, actual)) throw new Error('写入路径不能经过链接：' + path);
    return path;
  }

  async function write(file: string, content: Buffer | string, overwrite: boolean) {
    const path = await writable(file);
    const existing = await info(path);
    if (existing && (!existing.isFile() || !overwrite)) throw new Error('文件已存在或目标不是普通文件：' + path);
    await mkdir(dirname(path), { recursive: true });
    const temporaryDir = await mkdtemp(join(dirname(path), '.sfm-cli-'));
    const temporary = join(temporaryDir, 'content');
    try {
      const handle = await open(temporary, 'wx');
      try {
        await handle.writeFile(content);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await writable(path);
      const current = await info(path);
      if (current && !current.isFile()) throw new Error('目标必须是普通文件：' + path);
      if (overwrite) await rename(temporary, path);
      else await link(temporary, path);
    } finally {
      await rm(temporary, { force: true });
      await rmdir(temporaryDir);
    }
    return path;
  }

  const files = projectFiles(join(samples, 'vanilla_sample.sfmproj.json'),
    async () => gameDir && existsSync(gameDir) ? gameDir : null, existsSync(fixtures) ? [fixtures] : []);
  return { paths, settings, gameDir, writable, write, files };
}
