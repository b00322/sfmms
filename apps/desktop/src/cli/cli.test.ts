import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { context, fixtures, root, samples } from './context';
import { CliError, output } from './output';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('CLI 输出', () => {
  const result = { filePath: 'mission.sfmproj.json' };
  const cases = [
    { exit: 0, error: undefined, code: undefined, message: '操作完成。' },
    { exit: 1, error: new Error('路径无效'), code: 'ERROR', message: '路径无效' },
    { exit: 2, error: new CliError('请确认', 2, 'CONFIRM_REQUIRED', result), code: 'CONFIRM_REQUIRED', message: '请确认' },
    { exit: 3, error: new CliError('体检失败', 3, 'VALIDATION_FAILED'), code: 'VALIDATION_FAILED', message: '体检失败' },
  ];

  it.each(cases)('JSON 模式返回 $exit 并只写一行 stdout', ({ exit, error, code, message }) => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(output(true, 'build', result, error)).toBe(exit);
    const expected = code
      ? { ok: false, command: 'build', code, error: message, data: exit === 2 ? result : undefined }
      : { ok: true, command: 'build', message, data: result };
    expect(stdout.mock.calls).toEqual([[JSON.stringify(expected) + '\n']]);
    expect(stderr).not.toHaveBeenCalled();
  });

  it.each(cases)('人类模式返回 $exit 并写入相应的输出流', ({ exit, error, code, message }) => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(output(false, 'build', result, error)).toBe(exit);
    const file = '文件：mission.sfmproj.json\n';
    if (code) {
      expect(stderr.mock.calls).toEqual([['[' + code + '] ' + message + '\n' + (exit === 2 ? file : '')]]);
      expect(stdout).not.toHaveBeenCalled();
    } else {
      expect(stdout.mock.calls).toEqual([['build 操作完成。\n' + file]]);
      expect(stderr).not.toHaveBeenCalled();
    }
  });
  it('同步确认提示列出目标目录和将覆盖的文件', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const preview = { targetDir: 'CustomMissions2/sample', files: [{ fileName: 'mission.code', willOverwrite: true }] };
    const error = new CliError('请确认', 2, 'CONFIRM_REQUIRED', { preview });
    expect(output(false, 'sync', undefined, error)).toBe(2);
    expect(stderr).toHaveBeenCalledWith(
      '[CONFIRM_REQUIRED] 请确认\n目标目录：CustomMissions2/sample\n文件数：1\n  覆盖 mission.code\n',
    );
  });
});

it('普通写入拦截游戏目录，同步仍拒绝受保护目录与联接点', async () => {
  const base = await mkdtemp(join(tmpdir(), 'sfmms-context-'));
  try {
    vi.stubEnv('SFM_STUDIO_CONFIG_DIR', base);
    const game = join(base, 'game');
    const mission = join(game, 'CustomMissions2', 'sample', 'mission.code');
    await mkdir(join(game, 'CustomMissions2'), { recursive: true });
    const ctx = await context();
    await expect(ctx.writable(join(game, 'project.sfmproj.json'))).rejects.toThrow('禁止写入游戏目录');
    await expect(ctx.writable(mission)).rejects.toThrow('禁止写入游戏目录');
    await expect(ctx.writable(mission, true)).resolves.toBe(mission);

    const configuredGame = join(base, 'configured');
    await writeFile(join(base, 'settings.json'), JSON.stringify({ gameDir: configuredGame }));
    const configured = await context(game);
    await expect(configured.writable(join(configuredGame, 'file.json'))).rejects.toThrow('受保护目录');
    for (const directory of [samples, fixtures, join(root, '.git')]) {
      await expect(ctx.writable(join(directory, 'file.json'), true)).rejects.toThrow('受保护目录');
    }

    const alias = join(base, 'alias');
    await symlink(game, alias, 'junction');
    await expect(ctx.writable(join(alias, 'CustomMissions2', 'file.code'), true)).rejects.toThrow('链接');
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
