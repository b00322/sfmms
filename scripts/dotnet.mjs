import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dotnetExecutable } from './extractor.mjs';

const [command, ...args] = process.argv.slice(2);
const solution = fileURLToPath(new URL('../tools/extractor/SFMExtractor.sln', import.meta.url));
const localPackages = fileURLToPath(new URL('../.cache/nuget-packages', import.meta.url));
const localFeed = fileURLToPath(new URL('../.cache/nuget-feed', import.meta.url));
const env = { ...process.env, NuGetAudit: 'false' };
if (existsSync(localPackages) && !env.NUGET_PACKAGES) env.NUGET_PACKAGES = localPackages;
if (existsSync(localFeed) && !env.RestoreSources) env.RestoreSources = localFeed;
const result = spawnSync(dotnetExecutable(), [command, solution, ...args], { stdio: 'inherit', env });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
