import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createDefaultProject } from '../shared/project-ir';
import { projectFiles, suggestedProjectFile } from './project-files';

const artifacts = resolve('../../test-artifacts/T3.1');
const fixture = resolve('../../tests/fixtures/sample_project.sfmproj.json');
let temporary: string;

beforeEach(async () => {
  await mkdir(artifacts, { recursive: true });
  temporary = await mkdtemp(join(artifacts, '.project-files-'));
});

afterEach(async () => {
  if (dirname(temporary) === artifacts) await rm(temporary, { recursive: true, force: true });
});

it('只授权打开并通过校验或从另存为选中的路径，无效保存保留原文件', async () => {
  const files = projectFiles(fixture, async () => null);
  const path = join(temporary, 'mission.sfmproj.json');
  const project = createDefaultProject();
  await expect(files.save(path, project)).rejects.toThrow('未获授权');
  await writeFile(path, '{}');
  await expect(files.open(path)).rejects.toThrow('不符合 Schema');
  await expect(files.save(path, project)).rejects.toThrow('未获授权');
  const created = await files.save(path, project, true);
  expect((await files.open(path)).project).toEqual(created.project);
  const original = await readFile(path, 'utf8');
  await expect(files.save(created.filePath, { ...project, extra: true })).rejects.toThrow('不支持字段 extra');
  expect(await readFile(path, 'utf8')).toBe(original);
  const changed = createDefaultProject('新版工程');
  await files.save(created.filePath, changed);
  expect((await files.open(path)).project.meta.name).toBe('新版工程');
  expect(await readdir(temporary)).toEqual(['mission.sfmproj.json']);
});

it('拒绝已配置游戏目录、指向它的目录链接与只读示例', async () => {
  const game = join(temporary, 'game');
  const child = join(game, 'missions');
  const alias = join(temporary, 'alias');
  await mkdir(child, { recursive: true });
  await symlink(game, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const project = createDefaultProject();
  let gameDir: string | null = null;
  const files = projectFiles(fixture, async () => gameDir);
  const old = await files.save(join(child, 'old.sfmproj.json'), project, true);
  gameDir = game;
  await expect(files.save(old.filePath, project)).rejects.toThrow('不允许写入游戏目录');
  await expect(files.save(join(alias, 'missions', 'new.sfmproj.json'), project, true)).rejects.toThrow('不允许写入游戏目录');
  expect((await files.sample()).filePath).toBeNull();
  await expect(files.save((await files.open(fixture)).filePath, project)).rejects.toThrow('未获授权');
  await expect(files.save(fixture, project, true)).rejects.toThrow('只读');
  expect(await readdir(child)).toEqual(['old.sfmproj.json']);
  expect(suggestedProjectFile('CON')).toBe('mission.sfmproj.json');
});
