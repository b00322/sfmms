import { expect, it } from 'vitest';
import type { CheckpointNode, ZoneDef } from './contracts';
import { createTrack } from './project-model';
import { buildSpatialRoutes } from './spatial-routes';

it('classifies explicit, sequential, random, violation and travel routes on the current map', () => {
  const node = (id: string, patch: Partial<CheckpointNode> = {}): CheckpointNode => ({
    uid: id, id, zoneId: id, label: id, position2d: { x: 0, y: 0 }, ...patch,
  });
  const zones: ZoneDef[] = ['a', 'b', 'c', 'd', 'remote'].map((id, i) => ({
    id, areas: [{ type: 'sphere', stage: id === 'remote' ? 'Park' : 'BarberShop', x: i, y: 0, z: 0, r: 1 }],
  }));
  const main = { ...createTrack('main', 'main.json', 'Main'), checkpoints: [
    node('a', { nextCheckpoint: { selectorType: 'SpecificId', id: 'b' } }),
    node('b', {
      nextCheckpoint: { selectorType: 'RandomId', ids: ['c', 'd', 'remote', 'missing'] },
      condition: { onViolateCondition: [{ type: 'setCheckpoint', params: { selectorType: 'SpecificId', id: 'a' } }] },
    }),
    node('c', { travelCondition: { nextCheckpoint: { selectorType: 'SpecificId', id: 'a' } } }),
    node('d'), node('remote'),
  ] };
  const side = { ...createTrack('side', 'side.json', 'Side'), checkpoints: [node('d'), node('a')] };
  const routes = (hidden: string[], enabled = true) => buildSpatialRoutes(
    [main, { ...side, enabled }], zones, 'BarberShop', 'main', hidden, { trackId: 'main', uid: 'b' },
  );
  expect(routes([]).map(({ sourceZoneId, targetZoneId, edgeKind, kind }) =>
    [sourceZoneId, targetZoneId, edgeKind, kind])).toEqual([
    ['a', 'b', 'specific', 'incoming'], ['b', 'c', 'random', 'outgoing'],
    ['b', 'd', 'random', 'outgoing'], ['b', 'a', 'violate', 'violate'],
    ['c', 'd', 'nextIndex', 'activeTrack'], ['c', 'a', 'travel', 'activeTrack'],
    ['d', 'a', 'nextIndex', 'otherTrack'],
  ]);
  expect(routes(['side'])).toHaveLength(6);
  expect(routes([], false)).toHaveLength(6);
});
