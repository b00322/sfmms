import { beforeEach, describe, expect, it } from 'vitest';
import { initialZones, isHidden, orientation, selection, useZones } from './zone-store';
import { areaAnchor, areaCenter, boxMetricsToCuboid, cuboidToBoxMetrics, changeShape, formatV1Zone, makeArea, moveArea, type SpatialArea } from './zones';

const point = { x: 2012, y: 0.1, z: 2001.8 };
const stage = 'BarberShop';
const state = useZones.getState;
const area = () => selection(state()).area as SpatialArea;

beforeEach(() => {
  useZones.setState({ ...initialZones(), past: [], future: [], dragStart: null, defaultShape: 'sphere' });
});

describe('共享 Zone', () => {
  it('增删 Zone 与 Area，拒绝重复 ID，重命名时保留编辑状态', () => {
    state().addZone(stage, point);
    state().addZone(stage, point);
    expect(state().zones.map(zone => zone.id)).toEqual(['zone_01', 'zone_02']);
    expect(state().duplicateId('zone_01')).toBe(true);
    expect(state().rename('zone_01')).toBe(false);
    state().toggleHidden('zone_02');
    state().setYaw(45);
    expect(state().rename('reading')).toBe(true);
    expect(isHidden(state(), 'reading')).toBe(true);
    expect(orientation(state(), 'reading')).toBe(45);
    state().updateZone({ label: '阅览室', notes: '入口', color: '#ffffff' });
    expect(selection(state()).zone).toMatchObject({ label: '阅览室', notes: '入口', color: '#ffffff' });
    state().addArea(makeArea('cylinder', stage, point));
    expect(state().selectedAreaIndex).toBe(1);
    state().deleteArea();
    expect(state().selectedAreaIndex).toBe(0);
    state().undo();
    expect(selection(state()).area?.type).toBe('cylinder');
    state().deleteZone('reading');
    expect(state().selectedZoneId).toBeNull();
    state().undo();
    expect(state().selectedZoneId).toBe('reading');
    state().redo();
    expect(state().zones).toHaveLength(1);
    expect(isHidden(state(), 'reading')).toBe(false);
  });

  it('将多帧拖拽合并为一次历史操作，撤销后编辑会分叉', () => {
    state().addZone(stage, point);
    state().beginDrag();
    state().editArea(moveArea(area(), { ...point, x: 2013 }), true);
    state().editArea(moveArea(area(), { ...point, x: 2015 }), true);
    expect(areaAnchor(area()).x).toBe(2015);
    expect(state().past).toHaveLength(1);
    state().endDrag(true);
    expect(state().past).toHaveLength(2);
    state().undo();
    expect(areaAnchor(area())).toEqual(point);
    state().redo();
    expect(areaAnchor(area()).x).toBe(2015);
    state().beginDrag();
    state().editArea(moveArea(area(), point), true);
    state().endDrag(false);
    expect(areaAnchor(area()).x).toBe(2015);
    expect(state().past).toHaveLength(2);
    state().undo();
    state().editArea({ ...area(), compassHidden: true });
    expect(state().future).toHaveLength(0);
  });

  it('支持切换几何锚点、整体平移和 V1 字段格式', () => {
    const sphere = { ...makeArea('sphere', stage, point, 1.8), outlineHidden: true, compassHidden: false };
    const cylinder = changeShape(sphere, 'cylinder', point) as SpatialArea;
    const cuboid = changeShape(cylinder, 'cuboid', point) as SpatialArea;
    expect(areaAnchor(sphere)).toEqual(point);
    expect(areaCenter(sphere)).toEqual(point);
    expect(areaAnchor(cylinder)).toEqual(point);
    expect(areaCenter(cylinder).y).toBeCloseTo(1.2);
    expect(cuboid).toMatchObject({ x1: 2012, z1: 2000, x2: 2012, z2: 2003.6, w: 3.6, h: 2.2 });
    expect(areaAnchor(cuboid)).toEqual(point);
    expect(areaCenter(cuboid).y).toBeCloseTo(1.2);
    expect(changeShape(cuboid, 'sphere', point)).toMatchObject({ ...point, r: 1.8 });
    const moved = moveArea(cuboid, { x: 2013, y: 2, z: 2002.8 });
    expect(moved).toMatchObject({ x1: 2013, x2: 2013, y1: 2, y2: 2, z1: 2001, z2: 2004.6 });
    const output = formatV1Zone({ id: 'reading', color: '#ffffff', label: '阅览室', areas: [cylinder] });
    expect(JSON.parse(output)).toEqual({ id: 'reading', areas: [{
      ...point, type: 'cylinder', stage, r: 1.8, h: 2.2, outlinehidden: true, compasshidden: false,
    }] });
  });
});


describe('cuboid dimensions', () => {
  const flat = makeArea('cuboid', stage, point);
  if (flat.type !== 'cuboid') throw new Error('Expected a cuboid fixture');
  const slope = { ...flat, x1: 1.01, x2: 4, y1: -1, y2: 1.21, z1: 1, z2: 5,
    outlineHidden: true, compassHidden: false, extensions: { legacy: true } };

  it.each([flat, slope])('round-trips an existing cuboid and its V1 shape', area => {
    const next = boxMetricsToCuboid(area, cuboidToBoxMetrics(area));
    expect(next).toEqual(area);
    expect(formatV1Zone({ id: 'box', areas: [next] })).toBe(formatV1Zone({ id: 'box', areas: [area] }));
  });

  it('translates the base center and preserves the endpoint slope', () => {
    const next = boxMetricsToCuboid(slope, { cx: -4, cy: 10, cz: 12 });
    const center = areaAnchor(next);
    expect(Math.abs(center.x - (-4))).toBeLessThanOrEqual(0.005000001);
    expect(Math.abs(center.y - 10)).toBeLessThanOrEqual(0.005000001);
    expect(center.z).toBe(12);
    expect(next.y2 - next.y1).toBeCloseTo(slope.y2 - slope.y1, 10);
    expect(next.x2 - next.x1).toBeCloseTo(slope.x2 - slope.x1, 10);
  });

  it('rotates and resizes through the legacy endpoint and dimension fields', () => {
    const next = boxMetricsToCuboid(slope, { yaw: 90, length: 8, width: 3.5, height: 4 });
    expect(next).toMatchObject({ stage, x1: -1.49, x2: 6.51, z1: 3, z2: 3,
      y1: slope.y1, y2: slope.y2, w: 3.5, h: 4, extensions: slope.extensions });
    expect(cuboidToBoxMetrics(next)).toMatchObject({ yaw: 90, length: 8, width: 3.5, height: 4 });
    const minimum = boxMetricsToCuboid(flat, { length: 0, width: -1, height: 0 });
    expect(cuboidToBoxMetrics(minimum)).toMatchObject({ length: 0.01, width: 0.01, height: 0.01 });
  });
});
