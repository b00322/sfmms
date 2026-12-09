import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFreeShot, planPreview } from './preview';
import type { Options } from './project';
import { cameraAngles, cameraDirection, csvPosition, generatedShotName, parseSize, safeShotName } from '../shared/preview-contract';

const options = (values: Record<string, string | true>): Options => ({
  has: key => Object.hasOwn(values, key),
  get: key => typeof values[key] === 'string' ? values[key] : undefined,
  require(key) {
    const value = this.get(key);
    if (!value) throw new Error('missing ' + key);
    return value;
  },
});
const sample = resolve('../../shared/samples/vanilla_v2_sample.sfmproj.json');
const origin = { x: 0, y: 0, z: 0 };
const defaults = {
  fov: 66, eyeHeight: true,
  overlays: { zones: false, hud: true, pois: true, landmarks: false, colliders: false, boundaries: false },
};

describe('preview contract', () => {
  it.each([[0, 0, 1], [90, 1, 0], [180, 0, -1], [270, -1, 0]])('maps Unity yaw %s to compass directions', (yaw, x, z) => {
    const direction = cameraDirection(yaw, -6);
    expect(direction.x).toBeCloseTo(x * Math.cos(Math.PI / 30));
    expect(direction.z).toBeCloseTo(z * Math.cos(Math.PI / 30));
    expect(cameraAngles(origin, direction).yaw).toBeCloseTo(yaw);
    expect(cameraAngles(origin, direction).pitch).toBeCloseTo(-6);
  });

  it('validates exact dimensions and all coordinate components', () => {
    expect(parseSize('2560x1440')).toEqual({ width: 2560, height: 1440 });
    expect(parseSize('320X240')).toEqual({ width: 320, height: 240 });
    for (const size of ['319x240', '320x1441', '1280 720', 'Infinityx720']) expect(() => parseSize(size)).toThrow();
    expect(csvPosition('1,-2,3e-1', 'pos')).toEqual({ x: 1, y: -2, z: 0.3 });
    for (const pos of ['1,,2', '1,2,Infinity', '1,2,3,4']) expect(() => csvPosition(pos, 'pos')).toThrow();
  });

  it('normalizes names while rejecting path traversal and device names', () => {
    expect(safeShotName('  扶梯 入口：一层 ')).toBe('扶梯_入口_一层');
    for (const name of ['../exit', '..\\exit', 'parent/child', 'COM1', '.', '..', '   ']) expect(() => safeShotName(name)).toThrow();
  });

  it('normalizes generated names from arbitrary project IDs while preserving view suffixes', () => {
    expect(generatedShotName('A/B', 'overview')).toBe('A_B_overview');
    expect(generatedShotName('CON', 'eye_N')).toBe('CON_eye_N');
    expect(generatedShotName('A'.repeat(200), 'eye_E')).toBe('A'.repeat(96) + '_eye_E');
  });

  it('inherits command defaults and applies explicit per-shot overrides', () => {
    expect(parseFreeShot({ pos: origin, yaw: -45, hud: false, eyeHeight: false, colliders: true }, defaults, 'shot_01'))
      .toMatchObject({ name: 'shot_01', yaw: 315, pitch: 0, fov: 66, eyeHeight: false,
        overlays: { hud: false, pois: true, colliders: true } });
  });

  it.each([
    { lookAt: origin }, { lookAt: { x: 1, y: 0, z: 0 }, pitch: 0 }, { pitch: -86 }, { fov: 111 },
    { eyeHeight: 'true' }, { hud: null }, { yaw: Infinity }, { name: null },
  ])('rejects invalid free shot %j', patch => {
    expect(() => parseFreeShot({ pos: origin, ...patch }, defaults, 'shot_01')).toThrow();
  });

  it('groups selected project zones by map and plans all five views', async () => {
    const plan = await planPreview(sample, options({ 'all-zones': true }));
    expect([...plan.groups.keys()]).toEqual(['ShoppingMall', 'Park']);
    expect(plan.groups.get('ShoppingMall')?.slice(0, 5).map(shot => shot.view))
      .toEqual(['eye_N', 'eye_E', 'eye_S', 'eye_W', 'overview']);
    expect(plan.groups.get('Park')?.every(shot => shot.overlays.zones)).toBe(true);
    const single = await planPreview(sample, options({ zone: 'park_fountain', views: 'overview' }));
    expect(single.groups.get('Park')).toMatchObject([{ name: 'park_fountain_overview', eyeHeight: false }]);
  });

  it.each([
    { map: 'Park', 'all-zones': true }, { zone: 'missing' }, { zone: 'park_fountain,park_fountain' },
    { zone: 'park_fountain', 'all-zones': true }, { 'all-zones': true, views: 'front' },
  ] as Array<Record<string, string | true>>)('rejects invalid project options %j', async values => {
    await expect(planPreview(sample, options(values))).rejects.toThrow();
  });
});
