import type { Quat, ZoneDef } from './contracts';
import { dictionaries as d } from './dictionaries';

import { normalizeYaw } from './compass';

export function extractYawFromUnityQuaternion({ rx = 0, ry = 0, rz = 0, rw = 1 }: Partial<Quat>): number {
  const fx = 2 * (rx * rz + rw * ry);
  const fz = 1 - 2 * (rx * rx + ry * ry);
  if (Math.hypot(fx, fz) < 1e-6) return 0;
  return Number(normalizeYaw(Math.atan2(fx, fz) * 180 / Math.PI).toFixed(2)) % 360;
}

export function isPureYawQuaternion({ rx = 0, rz = 0 }: Partial<Quat>): boolean {
  return Math.abs(rx) <= 1e-3 && Math.abs(rz) <= 1e-3;
}

export function yawToUnityQuaternion(yawDeg: number): Quat {
  const rad = yawDeg * Math.PI / 180;
  const round4 = (value: number) => Number(value.toFixed(4)) || 0;
  return { rx: 0, ry: round4(Math.sin(rad / 2)), rz: 0, rw: round4(Math.cos(rad / 2)) };
}

export function buildZoneAreaSpatialOptions(zones: ZoneDef[], orientations: Record<string, number>) {
  return zones.flatMap(zone => zone.areas.flatMap((area, areaIndex) => {
    if (area.type === 'stage') return [];
    const center = (a: number, b: number) => Number(((a + b) / 2).toFixed(2));
    const { x, y, z } = area.type === 'cuboid' ? {
      x: center(area.x1, area.x2), y: center(area.y1, area.y2), z: center(area.z1, area.z2),
    } : area;
    const { stage } = area;
    const map = d.stages.stages.find(item => item.id === stage);
    const previewYaw = zone.extensions?.previewYaw;
    const yaw = orientations[zone.id] ?? (typeof previewYaw === 'number' ? previewYaw : 0);
    const labelZh = [
      zone.label && zone.label !== zone.id ? `${zone.label} (${zone.id})` : zone.id,
      ...(zone.areas.length > 1 ? [`Area #${areaIndex + 1}`] : []),
      map ? `${map.labelZh} (${stage})` : stage,
      `(${[x, y, z].map(value => value.toFixed(2)).join(', ')})`,
    ].join(' · ');
    return [{ id: JSON.stringify([zone.id, areaIndex]), zoneId: zone.id, areaIndex, labelZh, stage, x, y, z, yaw }];
  }));
}

export function applyZoneAreaToActionParams(actionType: string, params: Record<string, unknown>,
  { stage, x, y, z, yaw }: ReturnType<typeof buildZoneAreaSpatialOptions>[number]) {
  return { ...params, stage, x, y, z, ...(actionType === 'setPlayerPosition' && yawToUnityQuaternion(yaw)) };
}
