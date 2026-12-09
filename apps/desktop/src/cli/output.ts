export class CliError extends Error {
  constructor(message: string, readonly exit = 1, readonly code = 'ERROR', readonly data?: unknown) {
    super(message);
  }
}

export function confirm(data: unknown): never {
  throw new CliError('请核对预览后添加 --yes。', 2, 'CONFIRM_REQUIRED', data);
}

function summary(data: unknown): string[] {
  if (!data || typeof data !== 'object') return [];
  const fields = data as Record<string, unknown>;
  const labels = {
    version: '版本', cliVersion: 'CLI 版本', settingsPath: '设置文件', gameDir: '游戏目录',
    filePath: '文件', zipPath: '压缩包', outputDir: '输出目录', targetDir: '目标目录',
    targetSubdir: '任务子目录', name: '名称', mode: '模式', mapId: '地图',
    trackCount: '轨道数', nodeCount: '节点数', zoneCount: '区域数',
    errors: '错误数', warnings: '警告数', count: '条目数', total: '匹配数',
    title: 'Schema', '$id': '标识',
  };
  const lines = Object.entries(labels).flatMap(([key, label]) => {
    const value = fields[key];
    return typeof value === 'string' || typeof value === 'number' ? [label + '：' + value] : [];
  });
  if (Array.isArray(fields.files)) {
    lines.push('文件数：' + fields.files.length);
    for (const file of fields.files) {
      if (typeof file?.fileName !== 'string') continue;
      const action = typeof file.willOverwrite === 'boolean' ? (file.willOverwrite ? '覆盖 ' : '新增 ') : '';
      lines.push('  ' + action + file.fileName);
    }
  }
  if (Array.isArray(fields.maps)) lines.push('地图数：' + fields.maps.length);
  if (typeof fields.changed === 'number') lines.push('变更数：' + fields.changed);
  if (fields.changed === false) lines.push('文件已符合格式。');
  return lines;
}

export function output(json: boolean, command: string, result: unknown, error?: unknown) {
  const failure = error === undefined ? undefined : error instanceof CliError ? error
    : new CliError(error instanceof Error ? error.message : String(error));
  if (json) {
    const envelope = failure
      ? { ok: false, command, code: failure.code, error: failure.message, data: failure.data }
      : { ok: true, command, message: '操作完成。', data: result };
    process.stdout.write(JSON.stringify(envelope) + '\n');
  } else if (failure) {
    const data = failure.data as { preview?: unknown } | undefined;
    const details = failure.code === 'CONFIRM_REQUIRED' ? summary(data?.preview ?? data) : [];
    process.stderr.write(['[' + failure.code + '] ' + failure.message, ...details].join('\n') + '\n');
  } else {
    process.stdout.write([command + ' 操作完成。', ...summary(result)].join('\n') + '\n');
  }
  return failure?.exit ?? 0;
}
