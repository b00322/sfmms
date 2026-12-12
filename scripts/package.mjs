import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dotnetExecutable, runExtractorHealth } from './extractor.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = rootPkg.version;
const publish = join(root, 'tools/extractor/publish/win-x64');
const sidecarFiles = ['sfm-extractor.exe', 'classdata.tpk'];
const name = `SFM-Mission-Studio-v${version}-win-x64`;

function run(command, args, env = process.env, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' exited with ' + (result.status ?? result.signal));
}

async function rebuildExtractor(staging) {
  const relativeSource = 'tools/extractor/src/SfmExtractor';
  const source = join(staging, relativeSource);
  const dictionary = 'shared/dictionaries/stages.json';
  // Keep all intermediate and publish files outside the locked extractor tree.
  await cp(join(root, relativeSource), source, {
    recursive: true, filter: path => !/[/\\](bin|obj)$/i.test(path),
  });
  await mkdir(join(staging, 'shared/dictionaries'), { recursive: true });
  await cp(join(root, dictionary), join(staging, dictionary));
  const project = join(source, 'SfmExtractor.csproj');
  const destination = join(staging, 'extractor-publish');
  const feed = join(root, '.cache/nuget-feed');
  const env = {
    ...process.env, NuGetAudit: 'false', DOTNET_CLI_TELEMETRY_OPTOUT: '1',
    DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: 'true', DOTNET_CLI_HOME: join(staging, 'dotnet-home'),
    DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false', DOTNET_ADD_GLOBAL_TOOLS_TO_PATH: 'false',
    NUGET_PACKAGES: join(staging, 'nuget-packages'), NUGET_HTTP_CACHE_PATH: join(staging, 'nuget-http-cache'),
  };
  const runtime = ['-r', 'win-x64', '-p:SelfContained=true', '-p:PublishSingleFile=true'];
  const dotnet = dotnetExecutable();
  const restoreArgs = ['restore', project, ...runtime];
  if (existsSync(feed)) restoreArgs.push('--source', feed);
  run(dotnet, restoreArgs, env);
  run(dotnet, ['publish', project, '-c', 'Release', ...runtime,
    '-p:IncludeNativeLibrariesForSelfExtract=true', '-o', destination, '--no-restore'], env);
  return destination;
}

async function verifyContents(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    assert.ok(!entry.isSymbolicLink() && !/^(node_modules|default_app\.asar)$/i.test(entry.name) &&
      !/\.(glb|unity3d|bundle)$/i.test(entry.name), 'Unexpected release entry: ' + entry.name);
    if (entry.isDirectory()) await verifyContents(join(directory, entry.name));
  }
}

async function packageRelease() {
  assert.equal(process.platform, 'win32');
  assert.equal(process.arch, 'x64');
  const npm = process.env.npm_execpath ?? join(process.execPath, '../node_modules/npm/bin/npm-cli.js');
  const release = join(root, 'release');
  await mkdir(release, { recursive: true });
  assert.equal(relative(await realpath(root), await realpath(release)), 'release');
  const staging = await mkdtemp(join(release, '.package-'));
  const directory = join(staging, name);
  const zip = join(staging, name + '.zip');
  try {
    // Build in staging so packaging never rewrites outputs under the locked source trees.
    const buildRoot = join(staging, 'build');
    const desktop = join(buildRoot, 'apps/desktop');
    await cp(join(root, 'apps/desktop'), desktop, {
      recursive: true, filter: source => !/[/\\](?:dist|dist-cli|dist-electron|node_modules)$/i.test(source),
    });
    await cp(join(root, 'package.json'), join(buildRoot, 'package.json'));
    await cp(join(root, 'shared'), join(buildRoot, 'shared'), { recursive: true });
    for (const script of ['build-cli-launcher.mjs', 'extractor.mjs']) {
      await cp(join(root, 'scripts', script), join(buildRoot, 'scripts', script));
    }
    await cp(join(root, 'tools/cli-launcher/Program.cs'), join(buildRoot, 'tools/cli-launcher/Program.cs'));
    run(process.execPath, [npm, 'run', 'build'], process.env, desktop);
    run(process.execPath, [join(buildRoot, 'scripts/build-cli-launcher.mjs')]);

    const extractor = process.argv.includes('--rebuild-extractor') || !sidecarFiles.every(file => existsSync(join(publish, file)))
      ? await rebuildExtractor(staging) : publish;
    await cp(join(root, 'node_modules/electron/dist'), directory, {
      recursive: true, filter: source => !/[/\\]default_app\.asar$/i.test(source),
    });
    await rename(join(directory, 'electron.exe'), join(directory, 'SFM Mission Studio.exe'));
    const launcher = join(directory, 'sfmms.exe');
    await cp(join(buildRoot, 'tools/cli-launcher/bin/sfmms.exe'), launcher);
    assert.ok((await stat(launcher)).size < 100 * 1024);
    await cp(join(root, 'docs/skills/sfmms'), join(directory, 'skills/sfmms'), { recursive: true });
    const resources = join(directory, 'resources');
    const app = join(resources, 'app');
    await mkdir(app, { recursive: true });
    await writeFile(join(app, 'package.json'), JSON.stringify({
      name: 'sfm-mission-studio', productName: 'SFM Mission Studio', version,
      main: 'dist-electron/main.cjs',
    }, null, 2) + '\n');
    for (const folder of ['dist', 'dist-electron', 'dist-cli']) {
      await cp(join(desktop, folder), join(app, folder), { recursive: true });
    }
    await cp(join(root, 'apps/desktop/src/electron/studio-icon.png'), join(app, 'dist/studio-icon.png'));
    await mkdir(join(resources, 'sidecar'));
    for (const file of sidecarFiles) await cp(join(extractor, file), join(resources, 'sidecar', file));
    // Test the staged binary even when a developer override is configured.
    const previousOverride = process.env.SFM_EXTRACTOR_PATH;
    try {
      process.env.SFM_EXTRACTOR_PATH = join(resources, 'sidecar', sidecarFiles[0]);
      assert.equal((await runExtractorHealth(resources)).extractorVersion, '0.3.1');
    } finally {
      if (previousOverride === undefined) delete process.env.SFM_EXTRACTOR_PATH;
      else process.env.SFM_EXTRACTOR_PATH = previousOverride;
    }
    await mkdir(join(resources, 'fixtures'));
    const rawLandmarks = JSON.parse(await readFile(join(root, 'tests/fixtures/landmark_ground_truth.json'), 'utf8'));
    delete rawLandmarks.defaultGameDir;
    await writeFile(join(resources, 'fixtures/landmark_ground_truth.json'), JSON.stringify(rawLandmarks, null, 2) + '\n');
    await mkdir(join(resources, 'samples'));
    await cp(join(root, 'shared/samples/vanilla_sample.sfmproj.json'), join(resources, 'samples/vanilla_sample.sfmproj.json'));
    await cp(join(root, 'shared/samples/vanilla_v2_sample.sfmproj.json'), join(resources, 'samples/vanilla_v2_sample.sfmproj.json'));
    await cp(join(root, 'USER_GUIDE_CN.md'), join(directory, 'USER_GUIDE_CN.md'));
    assert.ok((await stat(join(directory, 'USER_GUIDE_CN.md'))).size > 0);
    const v2Guide = 'USER_GUIDE_V2_CN.md';
    await cp(join(root, v2Guide), join(directory, v2Guide));
    await writeFile(join(directory, 'README_CN.txt'), '\uFEFF' + [
      `SFM Mission Studio v${version}（Windows x64）`,
      '完整解压 ZIP，双击 SFM Mission Studio.exe 即可启动。',
      'V1 手册请参阅同目录的 USER_GUIDE_CN.md。',
      'V2 手册请参阅同目录的 USER_GUIDE_V2_CN.md。',
      '在终端运行 sfmms.exe --help 查看命令。发行包已包含所需运行时。',
      '运行 sfmms.exe mcp --print-config 获取 MCP 客户端配置 JSON（支持内置深度游戏机制知识库检索、受控工程读写与 3D 原生截图回传）。',
      'sfmms preview --map Park --pos 70.32,57.17,82.96 --yaw 324.9 --out previews',
      'AI Agent 既可通过 sfmms.exe mcp 接入，也可加载 skills/sfmms/SKILL.md，按需查阅同目录 references 中的深度游戏机制与创作参考，并使用 --json 获取结构化输出。',
      '首次启动，在左栏选择游戏目录并扫描地图。选择地图后进入 3D 视口，可漫游并点击采点建立 Zone。',
      '在流程图中编排多条轨道，绑定共享 Zone，配置条件和动作。可先打开内置示例熟悉操作。',
      '在 V1 任务菜单中导入 JSON 或任务文件夹，使用体检定位问题，再导出文件夹或工坊 ZIP。',
      '支持 V1 与 V2 双模式。V2 编译 / 同步菜单可预览 .code 并同步到 CustomMissions2。',
      '一键同步前请配置测试游戏目录，并核对目标子目录与覆盖清单。',
    ].join('\r\n') + '\r\n');
    await verifyContents(directory);
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; " +
      '[IO.Compression.ZipFile]::CreateFromDirectory($env:SFM_RELEASE_SOURCE, $env:SFM_RELEASE_ZIP, [IO.Compression.CompressionLevel]::Optimal, $true)'],
    { ...process.env, SFM_RELEASE_SOURCE: directory, SFM_RELEASE_ZIP: zip });
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(zip)) hash.update(chunk);
    const checksum = hash.digest('hex');
    const bytes = (await stat(zip)).size;
    const target = join(release, name);
    if (existsSync(target)) {
      assert.ok(!(await lstat(target)).isSymbolicLink());
      assert.equal(relative(await realpath(release), await realpath(target)), name);
      await rm(target, { recursive: true });
    }
    await rename(directory, target);
    await rename(zip, join(release, name + '.zip'));
    const sums = join(release, 'SHA256SUMS.txt');
    const previous = await lstat(sums).then(entry => {
      assert.ok(entry.isFile() && !entry.isSymbolicLink());
      return readFile(sums, 'utf8');
    }, error => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    const lines = previous.split(/\r?\n/).filter(line => line && !line.endsWith('  ' + name + '.zip'));
    await writeFile(join(staging, 'SHA256SUMS.txt'), [...lines, checksum + '  ' + name + '.zip'].join('\n') + '\n');
    await rename(join(staging, 'SHA256SUMS.txt'), sums);
    console.log(name + '.zip: ' + bytes + ' bytes');
    console.log('SHA-256: ' + checksum);
  } finally {
    assert.equal(await realpath(staging), staging);
    await rm(staging, { recursive: true, force: true, maxRetries: 5 });
  }
}

await packageRelease();
