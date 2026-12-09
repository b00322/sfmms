import type { NativePoi } from './desktop-api';

function isPoi(value: unknown): value is NativePoi {
  if (!value || typeof value !== 'object') return false;
  const poi = value as Record<string, unknown>;
  return ['type', 'label', 'name', 'path'].every(key => typeof poi[key] === 'string' && poi[key].trim()) &&
    ['x', 'y', 'z'].every(key => Number.isFinite(poi[key]));
}

export function parsePois(json: string): NativePoi[] {
  try {
    const data = JSON.parse(json);
    return data?.schemaVersion === '1.0.0' && Array.isArray(data.pois) && data.pois.every(isPoi)
      ? data.pois : [];
  } catch {
    return [];
  }
}

export function filterPois(pois: NativePoi[], type: string) {
  return type ? pois.filter(poi => poi.type === type) : pois;
}

const colors: Record<string, string> = {
  portal: '#c882ff', vending: '#42baff', chair: '#36f795', toilet: '#ffdb5e',
  door: '#ffb37b', elevator: '#ffd0a3', register: '#ff8982', interact: '#51f4e0',
  washer: '#f99de4', handcuff: '#ff79ab',
};
export const poiColor = (type: string) => Object.hasOwn(colors, type) ? colors[type] : '#eef6ff';
export const poiCoordinates = ({ x, y, z }: NativePoi) => [x, y, z].join(', ');
