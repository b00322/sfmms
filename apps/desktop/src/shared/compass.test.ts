import { describe, expect, it } from 'vitest';
import { cardinalDirection, formatCompassHeading, formatFacingLabel, normalizeYaw } from './compass';

describe('Unity compass headings', () => {
  it.each([
    [0, '北', 'N'], [22, '北', 'N'], [22.5, '东北', 'NE'], [23, '东北', 'NE'],
    [45, '东北', 'NE'], [90, '东', 'E'], [135, '东南', 'SE'], [180, '南', 'S'],
    [225, '西南', 'SW'], [270, '西', 'W'], [315, '西北', 'NW'],
    [337.5, '北', 'N'], [359.9, '北', 'N'], [-90, '西', 'W'], [540, '南', 'S'],
  ])('maps %s degrees to %s (%s)', (angle, zh, en) => {
    expect(cardinalDirection(angle)).toEqual({ zh, en });
  });

  it('normalizes and formats headings with the requested precision', () => {
    expect(normalizeYaw(-90)).toBe(270);
    expect(normalizeYaw(540)).toBe(180);
    expect(formatCompassHeading(359.9)).toBe('北 0°');
    expect(formatCompassHeading(181)).toBe('南 181°');
    expect(formatFacingLabel(181.2, 1)).toBe('面朝：南 181.2° (Yaw)');
  });
});
