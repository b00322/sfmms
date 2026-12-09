import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, realpath, rename, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import type { Project } from '../shared/contracts';
import type { ExportArtifact } from '../shared/mission-backend';
import type { SyncPreview } from '../shared/desktop-api';
import { summarizeValidation, validateMissionProject } from '../shared/mission-validator';
import { validateProject } from '../shared/validation';
import { exportV1Project, importV1Files } from '../shared/v1-json-backend';
import { inside } from './assets';
import { exportV2Project } from '../shared/v2-code-backend';

const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i;
const within = (root: string, path: string) => relative(root, path) === '' || inside(root, path);
const crcTable = Uint32Array.from({ length: 256 }, (_, initial) => {
  let value = initial;
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

export function createMissionZip(entries: readonly { name: string; data: Buffer }[]) {
  if (entries.length >= 0xffff) throw new Error('ZIP 文件数量超出限制。');
  const chunks: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, data } of entries) {
    const filename = Buffer.from(name, 'utf8');
    const compressed = deflateRawSync(data);
    const nextOffset = offset + 30 + filename.length + compressed.length;
    directorySize += 46 + filename.length;
    if (filename.length > 0xffff || data.length >= 0xffffffff || nextOffset + directorySize >= 0xffffffff) {
      throw new Error('ZIP 大小超出限制。');
    }
    let crc = 0xffffffff;
    for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(0x21, 12);
    header.writeUInt32LE((crc ^ 0xffffffff) >>> 0, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(filename.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    header.copy(central, 6, 4, 30);
    central.writeUInt32LE(offset, 42);
    chunks.push(header, filename, compressed);
    directory.push(central, filename);
    offset = nextOffset;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...directory, end]);
}

async function info(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

async function plainDirectory(path: string, create = false) {
  if (!(await info(path)) && create) await mkdir(path);
  const stat = await info(path);
  if (stat && (!stat.isDirectory() || relative(path, await realpath(path)) !== '')) {
    throw new Error('目标必须是普通目录，不能使用符号链接或联接点：' + path);
  }
}

async function ordinaryFile(path: string) {
  const stat = await info(path);
  if (stat && !stat.isFile()) throw new Error('目标必须是普通文件：' + path);
  return !!stat;
}

async function atomicWrite(path: string, data: Buffer, recheck: () => Promise<void>) {
  await recheck();
  const temp = join(dirname(path), '.sfm-' + randomUUID() + '.tmp');
  const handle = await open(temp, 'wx');
  try {
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await recheck();
    await ordinaryFile(path);
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export function targetName(project: unknown) {
  if (!validateProject(project)) throw new Error('工程内容不符合 SFM 工程格式。');
  const name = project.meta.exportConfig.targetSubdir;
  if (!/^[A-Za-z0-9_\-\u4e00-\u9fa5 ]+$/.test(name) || name !== name.trim() ||
      reserved.test(name) || name.toLowerCase() === '_sfm_missionmanager_disabled') {
    throw new Error('工程的导出子目录名称无效。');
  }
  return name;
}

function prepare(project: unknown, preview = false) {
  const targetSubdir = targetName(project);
  const value = project as Project;
  const seen = new Set<string>();
  const v2 = value.meta.mode === 'v2';
  const validationSummary = summarizeValidation(validateMissionProject(value));
  let artifacts: ExportArtifact[];
  try {
    artifacts = v2 ? exportV2Project(value) : exportV1Project(value);
  } catch (error) {
    if (!v2 || !preview || !validationSummary.errors) throw error;
    artifacts = [];
  }
  const entries = artifacts.map(({ fileName, content }) => {
    const key = fileName.toLowerCase();
    const allowed = v2 ? fileName === 'meta.json' || /^[a-z0-9_]+\.code$/.test(fileName)
      : /^[^<>:"/\\|?*\x00-\x1f]+\.json$/i.test(fileName);
    if (!allowed || reserved.test(fileName) || ((v2 || !preview) && seen.has(key))) {
      throw new Error((v2 ? 'V2' : 'V1') + ' 文件名无效或重复：' + fileName);
    }
    seen.add(key);
    return { fileName, data: Buffer.from(content, 'utf8') };
  });
  return { targetSubdir, entries, validationSummary, v2 };
}

async function checkV2Contents(directory: string, entries: readonly { fileName: string }[]) {
  if (!(await info(directory))) return;
  const allowed = new Set(entries.map(entry => entry.fileName.toLowerCase()));
  const unexpected = (await readdir(directory, { withFileTypes: true }))
    .find(entry => entry.isDirectory() || entry.isSymbolicLink() ||
      (/\.code$/i.test(entry.name) && !allowed.has(entry.name.toLowerCase())));
  if (unexpected) throw new Error('目标目录包含额外任务文件、子目录或链接「' + unexpected.name +
    '」。请使用干净的任务子目录，避免游戏同时加载旧版本。');
}

export async function readV1Files(paths: string[], directory?: string) {
  const files = await Promise.all(paths.map(async path => ({
    fileName: basename(path), content: await readFile(path, 'utf8'),
  })));
  const sourceLabel = directory ? basename(directory) : files.length === 1 ? files[0].fileName : files.length + ' 个 V1 JSON 文件';
  return { ...importV1Files(files, directory ? { projectName: sourceLabel } : undefined), sourceLabel };
}

export async function readV1Directory(directory: string) {
  const names = (await readdir(directory, { withFileTypes: true }))
    .filter(entry => entry.isFile() && /\.json$/i.test(entry.name)).map(entry => entry.name).sort();
  return readV1Files(names.map(name => join(directory, name)), directory);
}

export function missionIO(getGameDir: () => Promise<string | null>) {
  async function outsideGame(requested: string, canonical: string) {
    const game = await getGameDir();
    if (game && (within(resolve(game), resolve(requested)) || within(await realpath(game), canonical))) {
      throw new Error('不能导出到游戏目录。请在外部保存，或使用一键同步。');
    }
  }

  async function syncPlan(project: unknown, previewOnly = false) {
    const configured = await getGameDir();
    if (!configured || !isAbsolute(configured)) throw new Error('请先配置有效的游戏目录。');
    const gameDir = await realpath(configured);
    if (!(await info(gameDir))?.isDirectory()) throw new Error('请先配置有效的游戏目录。');
    const { targetSubdir, entries, validationSummary, v2 } = prepare(project, previewOnly);
    if (v2) await plainDirectory(resolve(configured));
    const custom = join(gameDir, v2 ? 'CustomMissions2' : 'CustomMissions');
    const targetDir = join(custom, targetSubdir);
    const check = async (create = false) => {
      await plainDirectory(gameDir);
      await plainDirectory(custom, create);
      await plainDirectory(targetDir, create);
    };
    await check();
    if (v2 && !validationSummary.errors) await checkV2Contents(targetDir, entries);
    const untouchedSiblings = (await info(custom) ? await readdir(custom, { withFileTypes: true }) : [])
      .filter(entry => entry.isDirectory() && entry.name.toLowerCase() !== targetSubdir.toLowerCase())
      .map(entry => entry.name).sort();
    const files = await Promise.all(entries.map(async ({ fileName, data }) => ({
      fileName, willOverwrite: await ordinaryFile(join(targetDir, fileName)), bytes: data.length,
    })));
    const preview: SyncPreview = { gameDir, targetDir, targetSubdir, files, untouchedSiblings, validationSummary };
    return { preview, entries, check };
  }

  return {
    async exportV1Directory(project: unknown, directory: string) {
      const { targetSubdir, entries, v2, validationSummary } = prepare(project);
      if (v2 && validationSummary.errors) throw new Error('请先修复 V2 体检错误。');
      if (!entries.length) throw new Error('没有启用的任务轨道可供导出。');
      const outputDir = join(await realpath(directory), targetSubdir);
      const check = async () => {
        await outsideGame(join(directory, targetSubdir), outputDir);
        await plainDirectory(dirname(outputDir));
        await plainDirectory(outputDir);
      };
      await check();
      if (v2) await checkV2Contents(outputDir, entries);
      for (const { fileName } of entries) await ordinaryFile(join(outputDir, fileName));
      await plainDirectory(outputDir, true);
      for (const { fileName, data } of entries) await atomicWrite(join(outputDir, fileName), data, check);
      return { outputDir, files: entries.map(entry => entry.fileName),
        stats: { files: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.data.length, 0) } };
    },
    async exportV1Zip(project: unknown, file: string) {
      const { targetSubdir, entries, v2, validationSummary } = prepare(project);
      if (v2 && validationSummary.errors) throw new Error('请先修复 V2 体检错误。');
      if (!entries.length) throw new Error('没有启用的任务轨道可供导出。');
      if (!/^[^<>:"/\\|?*\x00-\x1f]+\.zip$/i.test(basename(file)) || reserved.test(basename(file))) {
        throw new Error('请选择有效的 ZIP 文件名。');
      }
      const zipPath = join(await realpath(dirname(file)), basename(file));
      const check = async () => {
        await outsideGame(file, zipPath);
        await plainDirectory(dirname(zipPath));
      };
      await check();
      await ordinaryFile(zipPath);
      const zip = createMissionZip(entries.map(({ fileName, data }) => ({ name: targetSubdir + '/' + fileName, data })));
      await atomicWrite(zipPath, zip, check);
      return { zipPath, files: entries.map(entry => entry.fileName), bytes: zip.length };
    },
    async previewSyncToGame(project: unknown) {
      return (await syncPlan(project, true)).preview;
    },
    async syncToGame(project: unknown, confirmedTargetDir: unknown) {
      const { preview, entries, check } = await syncPlan(project);
      if (confirmedTargetDir !== preview.targetDir) throw new Error('确认目录与同步白名单路径不一致，请重新预览。');
      if (!entries.length || preview.validationSummary.errors) throw new Error('请修复体检错误并至少启用一条轨道。');
      await check(true);
      if ((project as Project).meta.mode === 'v2') await checkV2Contents(preview.targetDir, entries);
      for (const { fileName, data } of entries) await atomicWrite(join(preview.targetDir, fileName), data, check);
      return preview;
    },
  };
}
