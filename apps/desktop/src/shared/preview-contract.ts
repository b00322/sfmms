import type { Project, Vec3 } from './contracts';
import type { LandmarkMap, LoadedMap } from './desktop-api';
import { normalizeYaw } from './compass';

export type RenderBackend = 'gpu' | 'swiftshader';
export type PreviewSize = { width: number; height: number };
export type Overlays = Record<'zones' | 'colliders' | 'boundaries' | 'pois' | 'landmarks' | 'hud', boolean>;
export type PreviewShot = {
  name: string;
  pos: Vec3;
  yaw: number;
  pitch: number;
  lookAt?: Vec3;
  eyeHeight: boolean;
  fov: number;
  overlays: Overlays;
  zoneId?: string;
  view: 'free' | 'eye_N' | 'eye_E' | 'eye_S' | 'eye_W' | 'overview';
  overviewSize?: number;
  useEntry?: boolean;
};
export type PreviewMap<T> = { map: T; shots: PreviewShot[] };
export type JobMap = Pick<LoadedMap, 'meta'> & { scene: string; colliders: string; boundaries?: string; poiFile?: string };
export type PreviewJob<T = JobMap> = {
  size: PreviewSize;
  maps: PreviewMap<T>[];
  project?: Project;
  landmarks: LandmarkMap[];
};
export type PreviewFrame = {
  name: string;
  mapId: string;
  zoneId?: string;
  view: PreviewShot['view'];
  camera: { pos: Vec3; yaw: number; pitch: number; fov: number; eyeHeight: boolean; groundY: number | null; groundSnapped: boolean };
  overlays: Overlays;
  triangles: number;
  durationMs: number;
};
export type RenderResult = {
  maps: { mapId: string; stageType: string; triangles: number; durationMs: number }[];
  shots: PreviewFrame[];
};
export const previewChannels = { job: 'preview:job', map: 'preview:map', frame: 'preview:frame', done: 'preview:done', error: 'preview:error' };

export function parseSize(value: string): PreviewSize {
  const match = /^(\d+)x(\d+)$/i.exec(value);
  if (!match) throw new Error('--size 格式必须为 WxH。');
  return { width: numberIn(Number(match[1]), '宽度', 320, 2560), height: numberIn(Number(match[2]), '高度', 240, 1440) };
}

export function numberIn(value: unknown, label: string, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(label + ' 数值无效' + (Number.isFinite(min) ? '，允许范围 ' + min + '..' + max : '') + '。');
  }
  return value;
}

export function position(value: unknown, label: string): Vec3 {
  if (!value || typeof value !== 'object') throw new Error(label + ' 需要 x、y、z 坐标。');
  const { x, y, z } = value as Partial<Vec3>;
  return { x: numberIn(x, label + '.x'), y: numberIn(y, label + '.y'), z: numberIn(z, label + '.z') };
}

export function csvPosition(value: string, label: string): Vec3 {
  const fields = value.split(',');
  if (fields.length !== 3 || fields.some(field => !field.trim())) throw new Error(label + ' 需要三个逗号分隔的坐标。');
  const [x, y, z] = fields.map(Number);
  return position({ x, y, z }, label);
}

function fileStem(name: string) {
  return Array.from(name.normalize('NFC').trim().replace(/[^\p{L}\p{N}_-]+/gu, '_')).slice(0, 96).join('');
}

export function generatedShotName(id: string, suffix: string) {
  return (fileStem(id) || '_') + '_' + suffix;
}

export function safeShotName(name: unknown): string {
  if (typeof name !== 'string' || /[\\/]/.test(name) || /^\.{1,2}$/.test(name.trim())) throw new Error('机位名称包含路径或无效字符。');
  const safe = fileStem(name);
  if (!safe || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/i.test(safe)) throw new Error('机位名称无效：' + name);
  return safe;
}

export function cameraAngles(pos: Vec3, target: Vec3) {
  const x = target.x - pos.x, y = target.y - pos.y, z = target.z - pos.z;
  if (!(Math.hypot(x, y, z) > 0) || ![x, y, z].every(Number.isFinite)) throw new Error('观察目标必须与相机位置不同。');
  return { yaw: normalizeYaw(Math.atan2(x, z) * 180 / Math.PI), pitch: Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI };
}

export function cameraDirection(yaw: number, pitch: number): Vec3 {
  const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
  return { x: Math.sin(a) * Math.cos(b), y: Math.sin(b), z: Math.cos(a) * Math.cos(b) };
}
