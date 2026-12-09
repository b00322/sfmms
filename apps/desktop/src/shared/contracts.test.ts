import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import projectSchema from '../../../../shared/schema/project.sfmproj.schema.json';
import project from '../../../../tests/fixtures/sample_project.sfmproj.json';
import healthGolden from '../../../../tests/fixtures/sidecar_health.golden.json';
import { runExtractorHealth } from '../../../../scripts/extractor.mjs';
import { createValidator, validateHealth } from './validation';
import { dictionaries } from './dictionaries';
import { CoordinateConverter as converter } from './coordinate-converter';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

test('sample project matches the locked project schema', () => {
  const check = createValidator().compile(projectSchema);
  expect(check(project), JSON.stringify(check.errors)).toBe(true);
});

test('golden health matches the locked health schema', () => {
  expect(validateHealth(healthGolden), JSON.stringify(validateHealth.errors)).toBe(true);
});

test('real sfm-extractor health matches the locked health schema', async () => {
  const health: unknown = await runExtractorHealth(root);
  expect(validateHealth(health), JSON.stringify(validateHealth.errors)).toBe(true);
  expect(health).toMatchObject({ status: 'ok' });
}, 8000);

test('all locked dictionaries load and contain entries', () => {
  const directory = new URL('../../../../shared/dictionaries/', import.meta.url);
  const files = readdirSync(directory).filter(name => name.endsWith('.json'));
  expect(files).toHaveLength(Object.keys(dictionaries).length);
  for (const name of files) {
    const dictionary = JSON.parse(readFileSync(new URL(name, directory), 'utf8'));
    expect(Object.values(dictionary).some(value => Array.isArray(value) && value.length > 0), name).toBe(true);
    expect(Object.values(dictionaries)).toContainEqual(dictionary);
  }
});

test.each([
  { x: 4.25, y: -2.5, z: 3.125, yaw: 91.125 },
  { x: -7.07, y: 0, z: -13.3, yaw: -270.5 },
])('negateX reflection and round trip for $x, $y, $z', ({ x, y, z, yaw }) => {
  const vector = { x, y, z };
  const norm = Math.hypot(x, y, z);
  const normal = { x: x / norm, y: y / norm, z: z / norm };
  const rotationNorm = Math.hypot(x, y, z, 1);
  const rotation = { rx: x / rotationNorm, ry: y / rotationNorm, rz: z / rotationNorm, rw: 1 / rotationNorm };
  expect(converter.position(vector)).toEqual({ x: -x, y, z });
  expect(converter.normal(normal)).toEqual({ ...normal, x: -normal.x });
  expect(converter.rotation(rotation)).toEqual({ ...rotation, ry: -rotation.ry, rz: -rotation.rz });
  expect(converter.yaw(yaw)).toBe(-yaw);
  expect(converter.triangle([2, 7, 9])).toEqual([2, 9, 7]);
  expect(converter.triangle(converter.triangle([2, 7, 9]))).toEqual([2, 7, 9]);

  const position = converter.position(converter.position(vector));
  const direction = converter.normal(converter.normal(normal));
  const quaternion = converter.rotation(converter.rotation(rotation));
  expect(Math.hypot(position.x - x, position.y - y, position.z - z)).toBeLessThan(1e-5);
  expect(Math.hypot(direction.x - normal.x, direction.y - normal.y, direction.z - normal.z)).toBeLessThan(1e-5);
  expect(Math.hypot(quaternion.rx - rotation.rx, quaternion.ry - rotation.ry,
    quaternion.rz - rotation.rz, quaternion.rw - rotation.rw)).toBeLessThan(1e-5);
  expect(Math.abs(converter.yaw(converter.yaw(yaw)) - yaw)).toBeLessThan(1e-5);
});
