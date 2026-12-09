import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { Assets, inside } from './assets';
import { readSettings, settingsPaths, writeSettings } from './settings';

const artifacts = resolve('../../test-artifacts/T2.1-T2.3');

async function temporaryDirectory(prefix: string) {
  await mkdir(artifacts, { recursive: true });
  return mkdtemp(join(artifacts, prefix));
}

it('keeps isolated config and cache overrides and restores recent map settings', async () => {
  const temporary = await temporaryDirectory('.settings-');
  try {
    const { file, cacheDir: fallback, cacheOverride } = settingsPaths(temporary, {
      SFM_STUDIO_CONFIG_DIR: join(temporary, 'config'),
      SFM_STUDIO_CACHE_DIR: join(temporary, 'cache'),
    });
    const cacheDir = join(temporary, 'cache');
    expect(file).toBe(join(temporary, 'config', 'settings.json'));
    const settings = await readSettings(file, fallback, cacheOverride);
    expect(settings).toEqual({ cacheDir, gameDir: null, recentMapId: null });
    await writeSettings(file, { ...settings, gameDir: 'game', recentMapId: 'Park' });
    expect(await readSettings(file, fallback, cacheOverride)).toEqual({ cacheDir, gameDir: 'game', recentMapId: 'Park' });
    expect(await readSettings(file, fallback)).toMatchObject({ cacheDir });
    expect(await readSettings(file, fallback, fallback)).toMatchObject({ cacheDir: fallback });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

it('serves only registered files under their allowed root and revokes stale URLs', async () => {
  const temporary = await temporaryDirectory('.assets-');
  try {
    const file = join(temporary, 'scene.glb');
    await writeFile(file, 'glTF');
    const assets = new Assets();
    expect(inside(temporary, join(temporary, '..', 'scene.glb'))).toBe(false);
    expect(inside(temporary, temporary)).toBe(false);
    const url = assets.add(file, temporary, 'model/gltf-binary');
    const request = new Request(url);
    const response = await assets.serve(request);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Length')).toBe('4');
    expect(await response.text()).toBe('glTF');
    expect((await assets.serve(new Request(url + '?x=1'))).status).toBe(404);
    assets.clear();
    expect((await assets.serve(request)).status).toBe(404);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
