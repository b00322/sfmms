import type { UiLocale } from './desktop-api';

const directions = [
  { zh: '北', en: 'N' }, { zh: '东北', en: 'NE' },
  { zh: '东', en: 'E' }, { zh: '东南', en: 'SE' },
  { zh: '南', en: 'S' }, { zh: '西南', en: 'SW' },
  { zh: '西', en: 'W' }, { zh: '西北', en: 'NW' },
];

export function normalizeYaw(yawDeg: number): number {
  return ((yawDeg % 360) + 360) % 360;
}

export function cardinalDirection(yawDeg: number): { zh: string; en: string } {
  return directions[Math.round(normalizeYaw(yawDeg) / 45) % directions.length];
}

const japanese = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];

export function compassDirection(yawDeg: number, locale: UiLocale = 'zh-CN'): string {
  const index = Math.round(normalizeYaw(yawDeg) / 45) % directions.length;
  return locale === 'ja' ? japanese[index] : directions[index][locale === 'en' ? 'en' : 'zh'];
}

export function formatCompassHeading(yawDeg: number, decimals = 0, locale: UiLocale = 'zh-CN'): string {
  const angle = Number(normalizeYaw(yawDeg).toFixed(decimals)) % 360;
  return `${compassDirection(yawDeg, locale)} ${angle.toFixed(decimals)}°`;
}

export function formatFacingLabel(yawDeg: number, decimals = 0, locale: UiLocale = 'zh-CN'): string {
  const prefix = { 'zh-CN': '面朝：', en: 'Facing: ', ja: '向き：' }[locale];
  return `${prefix}${formatCompassHeading(yawDeg, decimals, locale)} (Yaw)`;
}
