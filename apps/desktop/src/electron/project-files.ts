import { randomUUID } from 'node:crypto';
import { lstat, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { parseProjectJson, serializeProject } from '../shared/project-ir';
import { inside } from './assets';

const isProjectFile = (file: string) => /\.sfmproj\.json$/i.test(file);
const samePath = (left: string, right: string) => relative(left, right) === '';
const within = (root: string, path: string) => samePath(root, path) || inside(root, path);

export function suggestedProjectFile(name: unknown) {
  const clean = typeof name === 'string' ? name.replace(/\.sfmproj\.json$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 100) : '';
  return `${clean && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? clean : 'mission'}.sfmproj.json`;
}

export function projectFiles(samplePath: string, getGameDir: () => Promise<string | null>, readOnlyDirs: string[] = []) {
  const authorized = new Set<string>();
  async function target(file: unknown) {
    if (typeof file !== 'string' || !isAbsolute(file) || !isProjectFile(file) || basename(file).includes(':')) {
      throw new Error('请选择有效的 .sfmproj.json 文件。');
    }
    const path = join(await realpath(dirname(file)), basename(file));
    const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (info && !info.isFile()) throw new Error('工程路径必须是普通文件，不能使用链接。');
    return path;
  }
  async function protectedPath(path: string) {
    const directories = await Promise.all([dirname(await realpath(samplePath)), ...readOnlyDirs].map(dir => realpath(dir)));
    return directories.some(directory => within(directory, path));
  }
  async function writable(file: string, path: string) {
    if (await protectedPath(path)) throw new Error('示例与测试夹具目录只读。');
    const gameDir = await getGameDir();
    if (gameDir && (within(resolve(gameDir), resolve(file)) || within(await realpath(gameDir), path))) {
      throw new Error('不允许写入游戏目录。请选择其他保存位置。');
    }
  }
  async function save(file: string, value: unknown, fromDialog = false, sourcePath?: unknown) {
    if (!fromDialog && !authorized.has(file)) throw new Error('此路径未获授权，请使用另存为。');
    const path = await target(file);
    if (!fromDialog && !samePath(file, path)) throw new Error('工程路径已变更，请使用另存为。');
    await writable(file, path);
    if (typeof sourcePath === 'string' && samePath(path, await target(sourcePath))) {
      throw new Error('请选择新文件名，升级工程不能覆盖原 V1 文件。');
    }
    const json = serializeProject(value);
    const tmp = join(dirname(path), `.sfm-project-${randomUUID()}.tmp`);
    const handle = await open(tmp, 'wx');
    try {
      try {
        await handle.writeFile(json, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (!samePath(path, await target(file))) throw new Error('工程路径已变更，请重新选择。');
      await writable(file, path);
      await rename(tmp, path);
    } finally {
      await rm(tmp, { force: true });
    }
    authorized.add(path);
    return { filePath: path, project: parseProjectJson(json) };
  }
  return {
    async open(file: string) {
      const path = await target(file);
      const project = parseProjectJson(await readFile(path, 'utf8'));
      if (!(await protectedPath(path))) authorized.add(path);
      return { filePath: path, project };
    },
    save,
    async sample(v2 = false) {
      return { filePath: null, project: parseProjectJson(await readFile(v2 ? join(dirname(samplePath), 'vanilla_v2_sample.sfmproj.json') : samplePath, 'utf8')) };
    },
  };
}
