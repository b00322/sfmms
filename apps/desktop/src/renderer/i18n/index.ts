import { useMemo } from 'react';
import { create } from 'zustand';
import { isUiLocale, type UiLocale } from '../../shared/desktop-api';
import zhCN, { strings as zhStrings } from './locales/zh-CN';
import en, { strings as enStrings } from './locales/en';
import ja, { strings as jaStrings } from './locales/ja';

export const messages = { 'zh-CN': zhCN, en, ja };
export const stringsByLocale = { 'zh-CN': zhStrings, en: enStrings, ja: jaStrings };
export type MessageKey = keyof typeof zhCN;
type Argument = string | number;
const storageKey = 'sfm.uiLocale';

export function defaultLocale(language?: string): UiLocale {
  const normalized = language?.toLowerCase();
  if (normalized?.startsWith('ja')) return 'ja';
  if (normalized?.startsWith('en')) return 'en';
  return 'zh-CN';
}

function applyLocale(locale: UiLocale, remember: boolean) {
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  if (remember && typeof window !== 'undefined') {
    try { window.localStorage.setItem(storageKey, locale); } catch { /* Storage can be disabled. */ }
  }
}

function initialLocale(): UiLocale {
  if (typeof window === 'undefined') return 'zh-CN';
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (isUiLocale(saved)) return saved;
  } catch { /* Storage can be disabled. */ }
  return defaultLocale(window.navigator.language);
}

const initial = initialLocale();
applyLocale(initial, false);
let revision = 0;

export const useLocaleStore = create<{ locale: UiLocale; setLocale(locale: UiLocale): void }>(set => ({
  locale: initial,
  setLocale(locale) {
    revision++;
    applyLocale(locale, true);
    set({ locale });
    if (typeof window !== 'undefined') void window.desktop?.setUiLocale?.(locale).catch(console.error);
  },
}));

export async function syncUiLocale(settings: Promise<{ uiLocale?: UiLocale }>) {
  const requestedAt = revision;
  const { uiLocale } = await settings;
  if (revision !== requestedAt || !isUiLocale(uiLocale)) return;
  applyLocale(uiLocale, true);
  useLocaleStore.setState({ locale: uiLocale });
}

export function formatMessage(locale: UiLocale, key: MessageKey, ...args: Argument[]) {
  return messages[locale][key].replace(/\{(\d+)\}/g, (token, index: string) => String(args[Number(index)] ?? token));
}

export function translate(key: MessageKey, ...args: Argument[]) {
  return formatMessage(useLocaleStore.getState().locale, key, ...args);
}

export function useI18n() {
  const { locale, setLocale } = useLocaleStore();
  return useMemo(() => ({
    locale, setLocale, strings: stringsByLocale[locale],
    t: (key: MessageKey, ...args: Argument[]) => formatMessage(locale, key, ...args),
  }), [locale, setLocale]);
}

export const localeNames = { 'zh-CN': '简体中文', en: 'English', ja: '日本語' };
