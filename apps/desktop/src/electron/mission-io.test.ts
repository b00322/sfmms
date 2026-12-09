import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import type { Project } from '../shared/contracts';
import { getV2Extensions } from '../shared/v2-model';
import { createDefaultProject } from '../shared/project-model';
import { createMissionZip, missionIO } from './mission-io';

describe('V2 mission transfer', () => {
  const parent = fileURLToPath(new URL('../../../../test-artifacts/T5.2/', import.meta.url));
  let workspace: string;
  let game: string;
  let project: Project;
  const io = missionIO(async () => game);

  beforeEach(async () => {
    await mkdir(parent, { recursive: true });
    workspace = await mkdtemp(join(parent, '.unit-'));
    game = join(workspace, 'game');
    project = JSON.parse(await readFile(new URL('../../../../tests/fixtures/sample_v2_project.sfmproj.json', import.meta.url), 'utf8'));
    await mkdir(join(game, 'CustomMissions2', 'Sibling'), { recursive: true });
    await mkdir(join(game, 'CustomMissions'));
    await writeFile(join(game, 'CustomMissions2', 'Sibling', 'main.code'), '# Independent mission');
    await writeFile(join(game, 'CustomMissions', 'keep.json'), '{}');
  });
  afterEach(async () => {
    if (workspace) await rm(workspace, { recursive: true, force: true });
  });

  it('writes only the allowlisted artifacts and preserves sibling and V1 bytes', async () => {
    project.tracks[0].fileName = '../CON.code';
    const preview = await io.previewSyncToGame(project);
    expect(preview.targetDir).toBe(join(game, 'CustomMissions2', 'GoldenV2Sample'));
    expect(preview.untouchedSiblings).toEqual(['Sibling']);
    await expect(io.syncToGame(project, join(game, 'CustomMissions2', 'Sibling'))).rejects.toThrow();
    await io.syncToGame(project, preview.targetDir);
    const names = (await readdir(preview.targetDir)).sort();
    expect(names).toEqual(['coords.code', 'main.code', 'meta.json', 'track_con.code']);
    expect(await readFile(join(game, 'CustomMissions2', 'Sibling', 'main.code'), 'utf8')).toBe('# Independent mission');
    expect(await readFile(join(game, 'CustomMissions', 'keep.json'), 'utf8')).toBe('{}');
    getV2Extensions(project)!.compilerOptions.splitFiles = false;
    await expect(io.previewSyncToGame(project)).rejects.toThrow('旧版本');
    expect((await readdir(preview.targetDir)).sort()).toEqual(names);
  });

  it('reports compiler errors and refuses to create the target directory', async () => {
    project.tracks[0].checkpoints.at(-1)!.v2!.code = 'DropItem(itemtype="Water")';
    const preview = await io.previewSyncToGame(project);
    expect(preview.validationSummary.errors).toBeGreaterThan(0);
    await expect(io.syncToGame(project, preview.targetDir)).rejects.toThrow();
    expect(await readdir(join(game, 'CustomMissions2'))).toEqual(['Sibling']);
  });

  it('rejects symbolic links for the V2 target or generated files', async () => {
    const { targetDir } = await io.previewSyncToGame(project);
    const outside = join(workspace, 'outside');
    await mkdir(outside);
    await symlink(outside, targetDir, 'junction');
    await expect(io.previewSyncToGame(project)).rejects.toThrow();
    expect(await readdir(outside)).toEqual([]);
  });

  it('exports a folder and a ZIP with exactly the same UTF-8 artifacts', async () => {
    const directory = await io.exportV1Directory(project, workspace);
    const { zipPath } = await io.exportV1Zip(project, join(workspace, 'workshop.zip'));
    const zip = await readFile(zipPath);
    const entries = [];
    let offset = 0;
    while (zip.readUInt32LE(offset) === 0x04034b50) {
      const start = offset + 30;
      const dataStart = start + zip.readUInt16LE(offset + 26);
      const file = zip.subarray(start, dataStart).toString('utf8');
      const dataEnd = dataStart + zip.readUInt32LE(offset + 18);
      const filename = file.split('/')[1];
      expect(file).toBe('GoldenV2Sample/' + filename);
      expect(inflateRawSync(zip.subarray(dataStart, dataEnd))).toEqual(await readFile(join(directory.outputDir, filename)));
      entries.push(filename);
      offset = dataEnd;
    }
    expect(entries).toEqual(directory.files);
  });
});

describe('V1 mission transfer', () => {
  const parent = fileURLToPath(new URL('../../../../test-artifacts/T4.3/', import.meta.url));
  let directory: string;
  let game: string;
  const io = missionIO(async () => game);

  beforeEach(async () => {
    await mkdir(parent, { recursive: true });
    directory = await mkdtemp(join(parent, '.unit-'));
    game = join(directory, 'game');
    await mkdir(join(game, 'CustomMissions', 'OtherMod'), { recursive: true });
    await mkdir(join(game, 'Saves'));
    await writeFile(join(game, 'CustomMissions', 'OtherMod', 'keep.json'), '{}');
    await writeFile(join(game, 'Saves', 'save.dat'), 'existing save');
  });
  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it('stores UTF-8 filenames in both ZIP headers and preserves exact deflated bytes', () => {
    const name = '我的任务/1-1剧情.json';
    const data = Buffer.from('{"title":"剧情"}\n', 'utf8');
    const zip = createMissionZip([{ name, data }]);
    const nameLength = zip.readUInt16LE(26);
    const contentStart = 30 + nameLength;
    const centralStart = contentStart + zip.readUInt32LE(18);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.readUInt16LE(6)).toBe(0x0800);
    expect(zip.readUInt16LE(8)).toBe(8);
    expect(zip.subarray(30, contentStart).toString('utf8')).toBe(name);
    expect(inflateRawSync(zip.subarray(contentStart, centralStart))).toEqual(data);
    expect(zip.readUInt32LE(centralStart)).toBe(0x02014b50);
    expect(zip.readUInt16LE(centralStart + 8)).toBe(0x0800);
    expect(zip.subarray(centralStart + 46, centralStart + 46 + nameLength).toString('utf8')).toBe(name);
    expect(zip.readUInt32LE(zip.length - 6)).toBe(centralStart);
  });

  it.each(['..', '_SFM_MissionManager_Disabled', '_sfm_missionmanager_disabled', 'CON'])(
    'rejects unsafe sync subdirectory %s', async targetSubdir => {
      const project = createDefaultProject();
      project.meta.exportConfig.targetSubdir = targetSubdir;
      await expect(io.previewSyncToGame(project)).rejects.toThrow(/子目录名称无效|工程内容不符合 SFM 工程格式/);
    });

  it('rejects folder and ZIP export under the configured game', async () => {
    const project = createDefaultProject();
    await expect(io.exportV1Directory(project, game)).rejects.toThrow('不能导出到游戏目录');
    await expect(io.exportV1Zip(project, join(game, 'Saves', 'mission.zip'))).rejects.toThrow('不能导出到游戏目录');
    expect(await readdir(game)).toEqual(['CustomMissions', 'Saves']);
  });

  it('rejects a CustomMissions alias and an outbound project junction', async () => {
    const custom = join(game, 'CustomMissions');
    const external = join(directory, 'external');
    await mkdir(external);
    const project = createDefaultProject();
    await symlink(external, join(custom, 'MyMission'), 'junction');
    await expect(io.previewSyncToGame(project)).rejects.toThrow('联接点');
    expect(await readdir(external)).toEqual([]);
    const secondGame = join(directory, 'second-game');
    await mkdir(secondGame);
    await symlink(external, join(secondGame, 'CustomMissions'), 'junction');
    await expect(missionIO(async () => secondGame).previewSyncToGame(project)).rejects.toThrow('联接点');
  });

  it('rejects mismatched confirmation and only writes enabled mission files in the confirmed directory', async () => {
    const project = createDefaultProject();
    project.tracks[0].fileName = '1-1剧情.json';
    project.tracks.push({ ...project.tracks[0], id: 'disabled', fileName: 'disabled.json', enabled: false });
    const preview = await io.previewSyncToGame(project);
    expect(preview.files).toEqual([{ fileName: '1-1剧情.json', willOverwrite: false, bytes: expect.any(Number) }]);
    expect(preview.untouchedSiblings).toEqual(['OtherMod']);
    await expect(io.syncToGame(project, join(game, 'CustomMissions', 'OtherMod'))).rejects.toThrow('白名单');
    expect(await readdir(join(game, 'CustomMissions'))).toEqual(['OtherMod']);
    await io.syncToGame(project, preview.targetDir);
    expect(await readdir(preview.targetDir)).toEqual(['1-1剧情.json']);
    expect(JSON.parse(await readFile(join(preview.targetDir, '1-1剧情.json'), 'utf8'))).toMatchObject({
      title: '主线任务', checkpoints: [],
    });
    expect((await io.previewSyncToGame(project)).files[0].willOverwrite).toBe(true);
    expect(await readFile(join(game, 'CustomMissions', 'OtherMod', 'keep.json'), 'utf8')).toBe('{}');
    expect(await readFile(join(game, 'Saves', 'save.dat'), 'utf8')).toBe('existing save');
  });

  it('previews a project with zero enabled tracks and refuses to write it', async () => {
    const project = createDefaultProject();
    project.tracks[0].enabled = false;
    const preview = await io.previewSyncToGame(project);
    expect(preview.files).toEqual([]);
    await expect(io.syncToGame(project, preview.targetDir)).rejects.toThrow('至少启用');
    expect(await readdir(join(game, 'CustomMissions'))).toEqual(['OtherMod']);
  });
});
