import type { Vec3 } from '../shared/contracts';
import type { LoadedMap } from '../shared/desktop-api';

export const eyeHeight = 1.6;
export const stepUp = 0.36;
export const stepDown = 0.48;

const officialEntries: Record<string, { ground: Vec3; yaw: number }> = {
  ShoppingMall: { ground: { x: 19.35, y: -8.53, z: 14.48 }, yaw: 180 },
  Apart: { ground: { x: 0.95, y: -0.15, z: -0.25 }, yaw: 338 },
  Convenience: { ground: { x: 3.4, y: 0.113, z: -8.6 }, yaw: 270 },
  FashionShop: { ground: { x: 64, y: 0.075, z: -152.3 }, yaw: 325 },
  Mansion: { ground: { x: 17.5, y: -0.08, z: 158.9 }, yaw: 118 },
  Residence: { ground: { x: 36.4, y: -0.0814, z: -90 }, yaw: 43 },
  StationFront: { ground: { x: -287.3, y: 0.269, z: 24.6 }, yaw: 240 },
  Park: { ground: { x: 68, y: 50.01, z: 24.14 }, yaw: 0 },
};

const modEntries: typeof officialEntries = {
  library: { ground: { x: 2012, y: 0.1, z: 2001.8 }, yaw: 330 },
  izakaya: { ground: { x: 1.2, y: 0, z: -5.23 }, yaw: 0 },
};

export function entryCamera({ meta }: LoadedMap) {
  const entries = meta.sourceType === 'official' ? officialEntries : meta.sourceType === 'mod' ? modEntries : null;
  if (!entries || !Object.hasOwn(entries, meta.mapId)) return meta.defaultCamera;
  const { ground, yaw: degrees } = entries[meta.mapId];
  const yaw = degrees * Math.PI / 180;
  const position = { ...ground, y: ground.y + eyeHeight };
  return {
    position,
    lookAt: { x: position.x + Math.sin(yaw), y: position.y - 0.23, z: position.z + Math.cos(yaw) },
  };
}

export type GroundProbe = (x: number, z: number, top: number, bottom: number) => number | null;

export function groundProbe(colliders: GroundProbe, scene: GroundProbe): GroundProbe {
  return (x, z, top, bottom) => colliders(x, z, top, bottom) ?? scene(x, z, top, bottom);
}

export function walkStep(probe: GroundProbe, x: number, z: number, feet: number): number | null {
  const ground = probe(x, z, feet + stepUp, feet - stepDown);
  return ground === null ? null : ground + eyeHeight;
}
