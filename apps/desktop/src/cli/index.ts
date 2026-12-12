import { parseArgs, type ParseArgsConfig } from 'node:util';
import { version } from '../../../../package.json';
import { launcherConfig } from './context';
import { dispatch } from './commands';
import { CliError, output } from './output';
import { listKbDocs, searchKb, readKb } from './kb';
import { runMcp } from './mcp-server';
import type { Options } from './project';
import type { preview } from './preview';
const commands = {
  mcp: [0, 'print-config'],
  'kb list': [0, ''],
  'kb search': [1, 'doc limit top'],
  'kb read': [1, 'outline'],
  preview: [0, 'map pos yaw pitch look-at shots eye-height shot-name zone all-zones views out size fov colliders boundaries pois landmarks no-hud backend'],
  doctor: [0, ''],
  dict: [1, 'search limit'],
  schema: [1, ''],
  'project new': [0, 'mode name out template subdir overwrite yes'],
  'project inspect': [1, 'zones tracks'],
  'project validate': [1, 'strict'],
  'project format': [1, 'yes'],
  'project migrate': [1, 'out'],
  'project i18n export': [1, 'out locales'],
  'project i18n apply': [1, 'in out yes'],
  'import v1': [1, 'out name'],
  build: [1, 'out zip preview include-disabled debug-log single-file'],
  sync: [1, 'debug-log yes'],
  'map scan': [0, ''],
  'map extract': [0, 'map out'],
  'map landmarks': [0, 'map'],
} as const;
const flags = ['print-config', 'outline', 'json', 'help', 'version', 'overwrite', 'yes', 'zones', 'tracks', 'strict',
  'all-zones', 'eye-height', 'colliders', 'boundaries', 'pois', 'landmarks', 'no-hud',
  'preview', 'include-disabled', 'debug-log', 'single-file'];
const parserOptions: NonNullable<ParseArgsConfig["options"]> = Object.fromEntries([
  ...flags.map(name => [name, { type: 'boolean' as const }]),
  ...'doc top game-dir search limit mode name out template subdir locales in zip map pos yaw pitch look-at shots shot-name zone views size fov backend'.split(' ')
    .map(name => [name, { type: 'string' as const }]),
]);
parserOptions.help = { type: 'boolean', short: 'h' };
parserOptions.version = { type: 'boolean', short: 'v' };
const globals = new Set(['json', 'game-dir', 'help', 'version']);

function parse(args: string[]) {
  // node:util treats separate negative numbers as ambiguous option values.
  const numeric = new Set(['--pos', '--yaw', '--pitch', '--look-at', '--fov']);
  args = args.flatMap((arg, index) => {
    if (numeric.has(arg) && /^-(?:\d|\.\d)/.test(args[index + 1] ?? '')) return [arg + '=' + args[index + 1]];
    if (/^-(?:\d|\.\d)/.test(arg) && numeric.has(args[index - 1])) return [];
    return [arg];
  });
  const parsed = parseArgs({ args, options: parserOptions, allowPositionals: true, tokens: true });
  const get = (name: string) => {
    const value = parsed.values[name];
    return typeof value === 'string' ? value : undefined;
  };
  const opts: Options = {
    get,
    require(name) {
      const value = get(name);
      if (!value?.trim()) throw new CliError('请提供 --' + name + ' 的值。');
      return value;
    },
    has: name => parsed.values[name] === true || get(name) !== undefined,
  };
  return { ...parsed, opts };
}

function help(command?: string) {
  const lines = Object.entries(commands).filter(([name]) => !command || name === command || name.startsWith(command + ' '))
    .map(([name, [count, options]]) => '  sfmms ' + name + (name === 'preview' ? ' [<proj.sfmproj.json>]' : count ? ' <参数>' : '') +
      (options ? ' [' + options.split(' ').map(option => '--' + option + (flags.includes(option) ? '' : ' <值>')).join(' | ') + ']' : ''));
  return ['这是 SFM Mission Studio 命令行工具。图形界面请启动 SFM Mission Studio.exe。',
    '用法（全局选项 --json、--game-dir <目录>、--help、--version）', ...lines].join('\n');
}

export async function main(args: string[]) {
  let command = '';
  let json = args.includes('--json');
  try {
    const { positionals, opts, tokens } = parse(args);
    const protocolMode = positionals[0] === 'mcp' && !opts.has('print-config');
    json = opts.has('json') && !protocolMode;
    const key = Object.keys(commands).find(name =>
      name.split(' ').every((part, index) => part === positionals[index]));
    if (opts.has('version')) {
      if (protocolMode) process.stderr.write(version + '\n');
      else return output(json, 'version', { version });
      return 0;
    }
    command = key ?? positionals.join(' ');
    if (opts.has('help')) {
      const usage = help(command);
      if (json) return output(true, command || 'help', { usage });
      process.stderr.write(usage + '\n');
      return 0;
    }
    if (!key) {
      if (!json && !command) {
        process.stderr.write('请指定命令。\n用法：sfmms <命令> [选项]。运行 sfmms --help 查看命令。\n');
        return 1;
      }
      throw new CliError(command ? '未知命令。' : '请指定命令。');
    }
    const [count, options] = commands[key as keyof typeof commands];
    const paths = positionals.slice(key.split(' ').length);
    if (paths.length < count || (key === 'preview' ? paths.length > 1 : !['import v1', 'kb search', 'kb read'].includes(key) && paths.length !== count)) throw new CliError('位置参数数量错误。');
    const seen = new Set<string>();
    for (const token of tokens) {
      if (token.kind !== 'option') continue;
      if (seen.has(token.name) || (!globals.has(token.name) && !options.split(' ').includes(token.name))) {
        throw new CliError('选项重复或不适用于当前命令：--' + token.name);
      }
      seen.add(token.name);
    }
    if (command === 'mcp') {
      if (!opts.has('print-config')) {
        await runMcp(opts.get('game-dir'));
        return 0;
      }
      const config = launcherConfig(opts.get('game-dir'));
      if (json) return output(true, command, config);
      process.stdout.write(JSON.stringify(config, null, 2) + '\n');
      return 0;
    }
    if (command.startsWith('kb ')) {
      const integer = (key: string, max: number) => {
        const value = opts.get(key);
        if (value === undefined) return undefined;
        if (!/^\d+$/.test(value) || Number(value) > max) throw new CliError('Invalid --' + key);
        return Number(value);
      };
      const outlineOnly = opts.has('outline');
      if (command === 'kb read' && paths.length > 1 && paths.some(path => !path.includes('#'))) {
        throw new CliError('Batch reads require section IDs.');
      }
      const result = command === 'kb list' ? { docs: listKbDocs() } : command === 'kb search'
        ? searchKb(paths.join(' '), { doc: opts.get('doc'), limit: integer('limit', 30), includeTop: integer('top', 10) })
        : readKb(paths[0].includes('#') ? { sectionIds: paths, outlineOnly } : { docId: paths[0], outlineOnly });
      if (json) return output(true, command, result);
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      return 0;
    }
    if (command === 'preview') {
      const result = await dispatch(command, paths, opts) as Awaited<ReturnType<typeof preview>>;
      const message = '已生成 ' + result.shots.length + ' 张 3D 预览图（' + result.renderBackend + '）';
      process.stdout.write(json ? JSON.stringify({ ok: true, command, message, data: result }) + '\n'
        : [message, ...result.shots.map(shot => shot.filePath)].join('\n') + '\n');
      return 0;
    }
    return output(json, command, await dispatch(command, paths, opts));
  } catch (error) {
    return output(json && !(args.includes('mcp') && !args.includes('--print-config')), command, undefined, error);
  }
}

void main(process.argv.slice(2)).then(code => { process.exitCode = code; });
