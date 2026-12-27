import { useSyncExternalStore } from 'react';
import type { SessionMode } from '../../domain/contracts';

export type LearnMode = Exclude<SessionMode, 'drill'>;

export type DrillKind = 'due' | 'survival' | 'trouble';

export type Route =
  | { name: 'home' }
  | { name: 'import' }
  | { name: 'review' }
  | { name: 'settings' }
  | { name: 'repertoire' }
  | { name: 'course'; id: string }
  | { name: 'choices'; id: string }
  | { name: 'learn'; id: string; lineId: string; mode: LearnMode }
  | { name: 'drill'; id: string; kind: DrillKind }
  | { name: 'map'; id: string }
  | { name: 'edit'; id: string; chapterId: string; nodeId: string | null }
  | { name: 'missing' };

const enc = encodeURIComponent;
export const to = {
  home: () => '#/',
  import: () => '#/import',
  review: () => '#/import/review',
  settings: () => '#/settings',
  repertoire: () => '#/repertoire',
  course: (id: string) => `#/course/${enc(id)}`,
  choices: (id: string) => `#/course/${enc(id)}/choices`,
  learn: (id: string, lineId: string, mode: LearnMode) => `#/course/${enc(id)}/line/${enc(lineId)}/${mode}`,
  drill: (id: string, kind: DrillKind = 'due') => `#/course/${enc(id)}/drill${kind === 'due' ? '' : `/${kind}`}`,
  map: (id: string) => `#/course/${enc(id)}/map`,
  edit: (id: string, chapterId: string, nodeId?: string | null) =>
    `#/course/${enc(id)}/edit/${enc(chapterId)}${nodeId ? `/${enc(nodeId)}` : ''}`,
};

const isLearnMode = (value: string | undefined): value is LearnMode => value === 'watch' || value === 'guided' || value === 'recall';

export function parseRoute(hash: string): Route {
  let parts: string[];
  try {
    parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return { name: 'missing' };
  }
  const [head, id, sub, a, b] = parts;
  if (!head) return { name: 'home' };
  if (head === 'import') return id === 'review' ? { name: 'review' } : { name: 'import' };
  if (head === 'settings') return { name: 'settings' };
  if (head === 'repertoire') return { name: 'repertoire' };
  if (head === 'course' && id) {
    if (!sub) return { name: 'course', id };
    if (sub === 'choices') return { name: 'choices', id };
    if (sub === 'drill' && (!a || a === 'survival' || a === 'trouble')) return { name: 'drill', id, kind: a === 'survival' || a === 'trouble' ? a : 'due' };
    if (sub === 'map') return { name: 'map', id };
    if (sub === 'line' && a && isLearnMode(b)) return { name: 'learn', id, lineId: a, mode: b };
    if (sub === 'edit' && a) return { name: 'edit', id, chapterId: a, nodeId: b ?? null };
  }
  return { name: 'missing' };
}

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
export const useHash = () => useSyncExternalStore(subscribe, () => window.location.hash);

export function go(hash: string, replace = false) {
  if (replace) {
    window.history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = hash;
  }
}
