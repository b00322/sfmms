import { expect, it } from 'vitest';
import type { ZoneDef } from './contracts';
import { applyZoneAreaToActionParams, buildZoneAreaSpatialOptions, extractYawFromUnityQuaternion, isPureYawQuaternion, yawToUnityQuaternion } from './action-spatial';

it.each([
  [0, 0, 1], [90, 0.7071, 0.7071], [180, 1, 0], [-90, -0.7071, 0.7071], [-360, 0, -1],
])('converts Unity yaw %s to quaternion', (yaw, ry, rw) => {
  expect(yawToUnityQuaternion(yaw)).toEqual({ rx: 0, ry, rz: 0, rw });
});

const zones: ZoneDef[] = [{
  id: 'mall_entry', label: '入口', extensions: { previewYaw: 90 }, areas: [
    { type: 'stage', stage: 'ShoppingMall' },
    { type: 'cuboid', stage: 'ShoppingMall', x1: 1, x2: 2.248, y1: -1, y2: 1, z1: 2, z2: 4.8, w: 2, h: 2 },
    { type: 'sphere', stage: 'CommunityMap', x: 12.345, y: 2, z: 0, r: 4 },
    { type: 'cylinder', stage: 'ShoppingMall', x: 3, y: 4, z: 5, r: 2, h: 1 },
  ],
}, { id: 'only_stage', areas: [{ type: 'stage', stage: 'ShoppingMall' }] }];

it('lists spatial areas with their original indexes, Unity centers and orientation precedence', () => {
  const options = buildZoneAreaSpatialOptions(zones, {});
  expect(options).toHaveLength(3);
  expect(options[0]).toMatchObject({ stage: 'ShoppingMall', areaIndex: 1, x: 1.62, y: 0, z: 3.4, yaw: 90 });
  expect(options[0].labelZh).toMatch(/入口 \(mall_entry\) · Area #2 · 购物中心 \(ShoppingMall\) · \(1.62, 0.00, 3.40\)/);
  expect(options[1]).toMatchObject({ stage: 'CommunityMap', areaIndex: 2, x: 12.345, y: 2, z: 0 });
  expect(options[1].labelZh).toContain('CommunityMap');
  expect(options[2]).toMatchObject({ areaIndex: 3, x: 3, y: 4, z: 5 });
  expect(buildZoneAreaSpatialOptions(zones, { mall_entry: 0 })[0].yaw).toBe(0);
  expect(buildZoneAreaSpatialOptions([{ ...zones[0], extensions: undefined }], {})[0].yaw).toBe(0);
});

it.each(['setPlayerPosition', 'dropItem', 'collectItem'])('fills %s and preserves unrelated params', action => {
  const [option] = buildZoneAreaSpatialOptions(zones, {});
  const params = { type: 'Toy', x: 99 };
  expect(applyZoneAreaToActionParams(action, params, option)).toEqual({
    type: 'Toy', stage: 'ShoppingMall', x: 1.62, y: 0, z: 3.4,
    ...(action === 'setPlayerPosition' ? { rx: 0, ry: 0.7071, rz: 0, rw: 0.7071 } : {}),
  });
  expect(params.x).toBe(99);
});


it.each([0, 45, 90, 180, 270, 330])('reads back Unity yaw %s within four-decimal quaternion precision', yaw => {
  const quat = yawToUnityQuaternion(yaw);
  expect(extractYawFromUnityQuaternion(quat)).toBeCloseTo(yaw, 1);
  expect(isPureYawQuaternion(quat)).toBe(true);
});

it('reads legacy defaults and pitched rotations without mutating quaternion components', () => {
  const pitched = { rx: 0.15, ry: 0.25, rz: -0.06, rw: 0.95 };
  expect(extractYawFromUnityQuaternion({})).toBe(0);
  expect(extractYawFromUnityQuaternion({ rx: Math.SQRT1_2, rw: Math.SQRT1_2 })).toBe(0);
  expect(isPureYawQuaternion({ rx: -0.001, rz: 0.001 })).toBe(true);
  expect(isPureYawQuaternion({ rz: -0.0011 })).toBe(false);
  expect(isPureYawQuaternion(pitched)).toBe(false);
  expect(extractYawFromUnityQuaternion(pitched)).toBe(28.84);
  expect(pitched).toEqual({ rx: 0.15, ry: 0.25, rz: -0.06, rw: 0.95 });
});
