import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { readLocal, writeLocal } from './prefs';

/** The Chess Breaks add-on for Anki, on this computer. */
const ADDON = 'http://127.0.0.1:8777';
const KEY = 'opening-trainer:study-lock';
const listeners = new Set<() => void>();

export const setLock = (on: boolean) => {
  writeLocal(KEY, on ? 'on' : null);
  listeners.forEach((notify) => notify());
};
export const useLockOn = () =>
  useSyncExternalStore((notify) => {
    listeners.add(notify);
    window.addEventListener('storage', notify);
    return () => {
      listeners.delete(notify);
      window.removeEventListener('storage', notify);
    };
  }, () => readLocal(KEY) === 'on');

export interface Breaks { cardsLeft: number; cardsPerBreak: number; breakMinutes: number; saved: number; secondsLeft: number }

export async function askAnki(what: 'state' | 'start' = 'state'): Promise<Breaks> {
  const response = await fetch(`${ADDON}/${what}`, { method: what === 'start' ? 'POST' : 'GET', signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`Chess Breaks answered ${response.status}.`);
  return (await response.json()) as Breaks;
}

/** `breaks` is undefined until Anki first answers, and null while it can't be reached. */
export function useBreaks(on: boolean) {
  const [breaks, setBreaks] = useState<Breaks | null>();
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const take = useCallback((next: Breaks) => {
    setBreaks(next);
    setNow(Date.now());
    setUntil(Date.now() + next.secondsLeft * 1000);
  }, []);
  useEffect(() => {
    if (!on) return;
    let live = true;
    // A break already granted carries on if Anki is closed.
    const poll = () => askAnki().then((b) => live && take(b), () => live && setBreaks(null));
    void poll();
    const asking = setInterval(poll, 2000);
    const ticking = setInterval(() => setNow(Date.now()), 500);
    return () => {
      live = false;
      clearInterval(asking);
      clearInterval(ticking);
    };
  }, [on, take]);
  const start = useCallback(() => askAnki('start').then(take, () => setBreaks(null)), [take]);
  return { breaks, secondsLeft: Math.max(0, Math.ceil((until - now) / 1000)), start };
}
