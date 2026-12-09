import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

assert.equal(process.platform, 'win32');
const source = fileURLToPath(new URL('../tools/cli-launcher/', import.meta.url));
const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
const output = join(source, 'bin/sfmms.exe');
await mkdir(join(source, 'bin'), { recursive: true });
const result = spawnSync(compiler, ['/nologo', '/target:exe', '/platform:x64', '/optimize+', '/codepage:65001',
  '/out:' + output, join(source, 'Program.cs')], { stdio: 'inherit', windowsHide: true });
assert.ifError(result.error);
assert.equal(result.status, 0, 'csc.exe 编译失败');
const { size } = await stat(output);
assert.ok(size > 0 && size < 100 * 1024, 'sfmms.exe 大小超出限制');
console.log('sfmms.exe: ' + size + ' bytes');
