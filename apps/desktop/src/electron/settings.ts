import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { isUiLocale, type Settings } from '../shared/desktop-api';

export function settingsPaths(local: string, env: NodeJS.ProcessEnv) {
  const home = join(local, 'SFM_MissionStudio');
  return {
    file: resolve(env.SFM_STUDIO_CONFIG_DIR || home, 'settings.json'),
    cacheDir: resolve(join(home, 'cache')),
    cacheOverride: env.SFM_STUDIO_CACHE_DIR ? resolve(env.SFM_STUDIO_CACHE_DIR) : undefined,
  };
}

export async function readSettings(file: string, defaultCache: string, cacheOverride?: string): Promise<Settings> {
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    return {
      ...(isUiLocale(saved?.uiLocale) ? { uiLocale: saved.uiLocale } : {}),
      cacheDir: cacheOverride ?? (typeof saved?.cacheDir === 'string' && isAbsolute(saved.cacheDir) ? saved.cacheDir : defaultCache),
      gameDir: typeof saved?.gameDir === 'string' ? saved.gameDir : null,
      recentMapId: typeof saved?.recentMapId === 'string' ? saved.recentMapId : null,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return { cacheDir: cacheOverride ?? defaultCache, gameDir: null, recentMapId: null };
  }
}

export async function writeSettings(file: string, settings: Settings) {
  await mkdir(dirname(file), { recursive: true });
  const directory = await mkdtemp(join(dirname(file), '.settings-'));
  try {
    const temporary = join(directory, 'settings.json');
    await writeFile(temporary, JSON.stringify({ ...settings, uiLocale: isUiLocale(settings.uiLocale) ? settings.uiLocale : undefined }, null, 2), { flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
