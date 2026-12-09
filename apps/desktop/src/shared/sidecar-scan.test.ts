import { existsSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { runExtractorScan } from '../../../../scripts/extractor.mjs';
import { validateScan } from './validation';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const gameDir = process.env.SFM_TEST_GAME_DIR ?? '';

test.runIf(Boolean(gameDir) && existsSync(gameDir))('real scan matches the schema and discovers the ten test maps', async () => {
  const scan: unknown = await runExtractorScan(root, gameDir);
  if (!validateScan(scan)) throw new Error(JSON.stringify(validateScan.errors));

  expect(scan.gameDir).toBe(gameDir);
  expect(scan.unityVersion).toBe('2022.3.62f2');
  expect(scan.warnings).toEqual([]);
  expect(scan.maps).toHaveLength(10);
  const officialBundle = join(gameDir, 'SecretFlasherManaka_Data', 'data.unity3d');
  const officialScenes = {
    Apart: 'Apartment',
    Convenience: 'Konbini',
    FashionShop: 'Fashion_shop',
    Residence: 'Night_Demo 1',
    ShoppingMall: 'Mall',
    StationFront: 'StationFront',
    Park: 'MyPark',
    Mansion: 'Mansion',
  };
  expect(scan.maps.filter(map => map.sourceType === 'official').map(map => map.id).sort())
    .toEqual(Object.keys(officialScenes).sort());
  for (const [id, sceneName] of Object.entries(officialScenes)) {
    expect(scan.maps.find(map => map.id === id)).toMatchObject({
      stageType: id, sceneName, sourceType: 'official', sourcePath: officialBundle,
    });
  }

  const plugins = join(gameDir, 'BepInEx', 'plugins');
  expect(scan.maps.find(map => map.id === 'library')).toMatchObject({
    stageType: 'BarberShop', sourceType: 'mod', sceneName: 'Library_Stage',
    entryPos: { x: 2012, y: 0.1, z: 2001.8 },
    mapJsonPath: join(plugins, 'SFM_Library', 'Maps', 'library', 'map.json'),
  });
  expect(scan.maps.find(map => map.id === 'izakaya')).toMatchObject({
    stageType: 'TokyoStreet', sourceType: 'mod', sceneName: 'PoCScene',
    entryPos: { x: 1.2, y: 0, z: -5.23 },
    mapJsonPath: join(plugins, 'SfmPoC', 'Maps', 'izakaya', 'map.json'),
  });
  expect(scan.maps.map(map => map.mapJsonPath && normalize(map.mapJsonPath).toLowerCase()))
    .not.toContain(join(plugins, 'SFM_Library', 'map.json').toLowerCase());
}, 8000);
