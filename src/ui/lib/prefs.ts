import { useSyncExternalStore } from 'react';

export type Theme = 'system' | 'light' | 'dark';
const KEY = 'opening-trainer:theme';
const listeners = new Set<() => void>();

/** Storage can be blocked (private windows); the app still works without it. */
export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* nothing to do */
  }
}

export function getTheme(): Theme {
  const stored = readLocal(KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}
export function applyTheme() {
  const theme = getTheme();
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}
export function setTheme(theme: Theme) {
  writeLocal(KEY, theme === 'system' ? null : theme);
  applyTheme();
  listeners.forEach((notify) => notify());
}
export const useTheme = () =>
  useSyncExternalStore((notify) => {
    listeners.add(notify);
    return () => listeners.delete(notify);
  }, getTheme);

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}
export const useReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)');
