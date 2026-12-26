import { useCallback, useEffect, useState } from 'react';

export interface Async<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
  reload: () => void;
}

export const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));
export const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError';

/** Loads on mount and whenever `key` changes. Keeps old data on screen while reloading the same key. */
export function useAsync<T>(load: () => Promise<T>, key: string): Async<T> {
  const [tick, setTick] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: T; error?: Error }>();
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setResult({ key, data }),
      (e) => live && setResult({ key, error: asError(e) }),
    );
    return () => {
      live = false;
    };
    // `key` stands in for everything `load` closes over.
  }, [key, tick]);
  const current = result?.key === key ? result : undefined;
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data: current?.data, error: current?.error, loading: !current, reload };
}
