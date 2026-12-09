import { afterEach, describe, expect, it } from 'vitest';
import { CoordinateConverter } from '../shared/coordinate-converter';
import { filterPois, parsePois } from '../shared/pois';
import { createPoiZone } from './PoiPanels';
import { selection, useZones } from './zone-store';
import { areaAnchor } from './zones';

const poi = { type: 'chair', label: 'Seat', name: 'Stool', path: 'Room/Stool', x: 2009.3, y: 0.015766263, z: 2005.595 };
const portal = { ...poi, type: 'portal', name: 'Exit' };
const payload = { schemaVersion: '1.0.0', pois: [poi, portal] };

afterEach(() => useZones.setState(useZones.getInitialState(), true));

describe('native points of interest', () => {
  it('parses the companion with its full Unity precision', () => {
    expect(parsePois(JSON.stringify(payload))).toEqual([poi, portal]);
  });

  it.each(['', '{', 'null', '{}', JSON.stringify({ ...payload, schemaVersion: '2.0.0' }),
    JSON.stringify({ ...payload, pois: [poi, { ...portal, x: '2000' }] }),
    JSON.stringify({ ...payload, pois: [{ ...poi, path: ' ' }] }),
    '{"schemaVersion":"1.0.0","pois":[{"x":1e999}]}',
  ])('falls back to an empty list for invalid companion %s', json => {
    expect(parsePois(json)).toEqual([]);
  });

  it('filters by stable type without changing the order of the input', () => {
    expect(filterPois(payload.pois, 'chair')).toEqual([poi]);
    expect(filterPois(payload.pois, '')).toEqual([poi, portal]);
    expect(filterPois(payload.pois, 'washer')).toEqual([]);
  });

  it('creates and selects one undoable Zone at the exact Unity anchor', () => {
    const { x, y, z } = poi;
    expect(CoordinateConverter.position(poi)).toEqual({ x: -x, y, z });
    useZones.setState({ defaultShape: 'cuboid' });
    createPoiZone('library', poi);
    const state = useZones.getState();
    const { zone, area } = selection(state);
    expect(zone?.id).toBe(state.selectedZoneId);
    if (!area || area.type === 'stage') throw new Error('Expected spatial Area');
    expect(area.stage).toBe('library');
    expect(areaAnchor(area)).toEqual({ x, y, z });
    state.undo();
    expect(useZones.getState().zones).toHaveLength(state.zones.length - 1);
  });
});
