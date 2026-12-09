import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { promisify } from 'node:util';

export function localDotnet() {
  const root = process.env.LOCALAPPDATA;
  const path = root && join(root, 'Microsoft', 'dotnet', 'dotnet.exe');
  return path && existsSync(path) ? path : undefined;
}

export function dotnetExecutable() {
  return localDotnet() ?? 'dotnet';
}

export function runExtractorHealth(root) {
  return runExtractor(root, ['health']);
}

export function runExtractorScan(root, gameDir) {
  return runExtractor(root, ['scan', '--game-dir', gameDir]);
}

export function runExtractorExtract(root, gameDir, map, out, onPeakWorkingSet) {
  return runExtractor(root, ['extract', '--game-dir', gameDir, '--map', map, '--out', out], 600_000, onPeakWorkingSet);
}

async function runExtractor(root, args, timeout = 5000, onPeakWorkingSet) {
  const bin = join(root, 'tools', 'extractor', 'src', 'SfmExtractor', 'bin');
  const filename = process.platform === 'win32' ? 'sfm-extractor.exe' : 'sfm-extractor';
  const standalone = [
    process.env.SFM_EXTRACTOR_PATH,
    process.resourcesPath && join(process.resourcesPath, 'sidecar', filename),
    join(root, 'sidecar', filename),
    join(root, 'tools', 'extractor', 'publish', 'win-x64', filename),
  ];
  const candidates = [...standalone, ...['Release', 'Debug'].map(config => join(bin, config, 'net8.0', filename))];
  const executable = candidates.find(path => path && existsSync(path));
  if (!executable) throw new Error('找不到 sfm-extractor，请先构建提取器。');

  const dotnet = standalone.includes(executable) ? undefined : localDotnet();
  const env = { ...process.env };
  if (dotnet) {
    env.DOTNET_ROOT = dirname(dotnet);
    env.DOTNET_ROOT_X64 = dirname(dotnet);
  }

  if (onPeakWorkingSet) env.SFM_EXTRACTOR_MEASURE_PEAK = '1';
  const { stdout, stderr } = await promisify(execFile)(executable, args, {
    env, windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024,
  });
  const peak = /^peakWorkingSetBytes=(\d+)\s*$/m.exec(stderr);
  if (onPeakWorkingSet && peak) onPeakWorkingSet(Number(peak[1]));
  return JSON.parse(stdout);
}
