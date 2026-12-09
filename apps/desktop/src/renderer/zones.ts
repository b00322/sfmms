import type { AreaDef, CuboidArea, Vec3, ZoneDef } from '../shared/contracts';

import { normalizeYaw } from '../shared/compass';

export type { AreaDef, ZoneDef } from '../shared/contracts';

export type Shape = 'sphere' | 'cylinder' | 'cuboid';
export type SpatialArea = Exclude<AreaDef, { type: 'stage' }>;

export const round = (value: number) => Math.round(value * 100) / 100;
export const shapes = { sphere: 'sphere', cylinder: 'cylinder', cuboid: 'cuboid' } as const;
export const colors = ['#44dfd2', '#ffaf62', '#c396ff', '#7fb5ff', '#ff82b5'];

export function areaAnchor(area: SpatialArea): Vec3 {
  if (area.type === 'cuboid') return {
    x: (area.x1 + area.x2) / 2,
    y: (area.y1 + area.y2) / 2,
    z: (area.z1 + area.z2) / 2,
  };
  return { x: area.x, y: area.y, z: area.z };
}

export function areaCenter(area: SpatialArea): Vec3 {
  const anchor = areaAnchor(area);
  if (area.type !== 'sphere') anchor.y += area.h / 2;
  return anchor;
}

export function cuboidToBoxMetrics(area: CuboidArea) {
  const center = areaAnchor(area);
  const dx = area.x2 - area.x1, dz = area.z2 - area.z1;
  return {
    cx: round(center.x), cy: round(center.y), cz: round(center.z),
    length: round(Math.max(0.01, Math.hypot(dx, dz))),
    width: area.w, height: area.h,
    yaw: round(normalizeYaw(Math.atan2(dx, dz) * 180 / Math.PI)) % 360,
    slopeY: area.y2 - area.y1,
  };
}

type BoxPatch = Partial<Omit<ReturnType<typeof cuboidToBoxMetrics>, 'slopeY'>>;

function endpoints(center: number, delta: number): [number, number] {
  const span = Math.round(delta * 100);
  // Quantize the span first so rounding both endpoints cannot change their separation.
  const first = Math.round(center * 100 - span / 2);
  return [first / 100, (first + span) / 100];
}

export function boxMetricsToCuboid(area: CuboidArea, patch: BoxPatch): CuboidArea {
  const metrics = cuboidToBoxMetrics(area);
  const center = areaAnchor(area);
  // Use exact source coordinates for unchanged fields, including half-centimeter midpoints.
  const cx = patch.cx === undefined || patch.cx === metrics.cx ? center.x : patch.cx;
  const cy = patch.cy === undefined || patch.cy === metrics.cy ? center.y : patch.cy;
  const cz = patch.cz === undefined || patch.cz === metrics.cz ? center.z : patch.cz;
  let dx = area.x2 - area.x1, dz = area.z2 - area.z1;
  const length = patch.length === metrics.length ? undefined : patch.length;
  const yaw = patch.yaw === undefined || normalizeYaw(patch.yaw) === metrics.yaw ? undefined : patch.yaw;
  const reshape = length !== undefined || yaw !== undefined;
  if (reshape) {
    const size = Math.max(0.01, length === undefined ? Math.hypot(dx, dz) : round(length));
    const radians = yaw === undefined ? Math.atan2(dx, dz) : normalizeYaw(yaw) * Math.PI / 180;
    dx = size * Math.sin(radians);
    dz = size * Math.cos(radians);
  }
  const next = { ...area };
  if (reshape || cx !== center.x) [next.x1, next.x2] = endpoints(cx, dx);
  if (reshape || cz !== center.z) [next.z1, next.z2] = endpoints(cz, dz);
  if (reshape && next.x1 === next.x2 && next.z1 === next.z2) {
    if (Math.abs(dx) > Math.abs(dz)) next.x2 = round(next.x1 + Math.sign(dx) * 0.01);
    else next.z2 = round(next.z1 + Math.sign(dz) * 0.01);
  }
  if (cy !== center.y) [next.y1, next.y2] = endpoints(cy, metrics.slopeY);
  if (patch.width !== undefined && patch.width !== metrics.width) next.w = Math.max(0.01, round(patch.width));
  if (patch.height !== undefined && patch.height !== metrics.height) next.h = Math.max(0.01, round(patch.height));
  return next;
}

export function makeArea(type: Shape, stage: string, point: Vec3, r = 1.5, h = 2.2): SpatialArea {
  const { x, y, z } = point;
  switch (type) {
    case 'sphere': return { type, stage, x, y, z, r };
    case 'cylinder': return { type, stage, x, y, z, r, h };
    case 'cuboid': return { type, stage, x1: x, y1: y, z1: round(z - r), x2: x, y2: y, z2: round(z + r), w: round(2 * r), h };
  }
}

export function changeShape(area: AreaDef, type: Shape, fallback: Vec3): AreaDef {
  if (area.type === type) return area;
  const point = area.type === 'stage' ? fallback : areaAnchor(area);
  const radius = area.type === 'cuboid' ? area.w / 2 : area.type === 'stage' ? undefined : area.r;
  const { outlineHidden, compassHidden, extensions } = area;
  return { ...makeArea(type, area.stage, point, radius, area.type === 'cylinder' || area.type === 'cuboid' ? area.h : undefined),
    outlineHidden, compassHidden, extensions };
}

export function moveArea(area: SpatialArea, point: Vec3): SpatialArea {
  const anchor = areaAnchor(area);
  const dx = point.x - anchor.x, dy = point.y - anchor.y, dz = point.z - anchor.z;
  if (area.type !== 'cuboid') return { ...area, x: round(point.x), y: round(point.y), z: round(point.z) };
  return { ...area, x1: round(area.x1 + dx), y1: round(area.y1 + dy), z1: round(area.z1 + dz),
    x2: round(area.x2 + dx), y2: round(area.y2 + dy), z2: round(area.z2 + dz) };
}

export function formatV1Zone(zone: ZoneDef): string {
  return JSON.stringify({ id: zone.id, areas: zone.areas.map(area => {
    const { outlineHidden, compassHidden, extensions, ...shape } = area;
    return { ...extensions, ...shape, outlinehidden: outlineHidden, compasshidden: compassHidden };
  }) }, null, 2);
}
