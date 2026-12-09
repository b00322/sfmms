import type { Quat, Vec3 } from './contracts';

type Triangle = readonly [number, number, number];

function position({ x, y, z }: Vec3): Vec3 {
  return { x: -x, y, z };
}

// Each reflection is its own inverse.
export const CoordinateConverter = {
  position,
  normal: position,
  triangle: ([first, second, third]: Triangle): Triangle => [first, third, second],
  rotation: ({ rx, ry, rz, rw }: Quat): Quat => ({ rx, ry: -ry, rz: -rz, rw }),
  yaw: (degrees: number): number => -degrees,
};
