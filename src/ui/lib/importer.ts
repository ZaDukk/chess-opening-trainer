import { useSyncExternalStore } from 'react';
import { addMove, findNode, setNote } from '../../chess';
import type { CourseSource, Course, MoveNode, Color } from '../../domain/types';
import type { ParsedStudy } from '../../domain/contracts';
import { getCourse } from '../../db';
import { createCourse, fetchStudyPgn, ImportError, parseStudy, parseStudyRef } from '../../import';
import { withIncluded } from './courseData';
import { go, to } from './router';
import { asError, isAbort } from './useAsync';

/** The import in progress lives outside React, so moving between screens doesn't restart a download. */
interface Draft {
  study: ParsedStudy;
  course: Course;
}
interface State {
  loading: boolean;
  error?: Error;
  draft?: Draft;
}
interface Saved {
  pgn: string;
  source: Omit<CourseSource, 'authors'>;
  side: Color;
  included: Record<string, boolean>;
  choices: Course['choices'];
}

const KEY = 'opening-trainer:draft';
let state: State = { loading: false };
let origin: Pick<Saved, 'pgn' | 'source'> | undefined;
let request: AbortController | undefined;
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((notify) => notify());
};
export const useImporter = () =>
  useSyncExternalStore((notify) => {
    listeners.add(notify);
    return () => listeners.delete(notify);
  }, () => state);

async function open(pgn: string, source: Omit<CourseSource, 'authors'>) {
  const study = parseStudy(pgn, source);
  const course = await courseFor(study, study.suggestedSide);
  origin = { pgn, source };
  setDraftCourse(study, course);
  go(to.review());
}

/** A course to review. If the learner already has it, their moves, notes and picks are put back first. */
export async function courseFor(study: ParsedStudy, side: Color): Promise<Course> {
  const fresh = createCourse(study, side);
  const old = await getCourse(fresh.id);
  return old ? carryOver(old, fresh) : fresh;
}

export async function startImport(text: string): Promise<void> {
  cancelImport();
  // A PGN can contain a study link in its headers, so look for a PGN first.
  const looksLikePgn = /^\s*\[\w+\s+"/m.test(text) || /\b1\s*\./.test(text);
  if (looksLikePgn) {
    try {
      await open(text, { type: 'pgn' });
    } catch (e) {
      set({ loading: false, error: asError(e) });
    }
    return;
  }
  const ref = parseStudyRef(text);
  if (!ref) {
    return set({ loading: false, error: new ImportError('bad-link', "That isn't a Lichess study link or a PGN. A study link looks like lichess.org/study/VV8eF6Ge.") });
  }
  const mine = (request = new AbortController());
  set({ loading: true });
  try {
    // A link to one chapter still means the whole study: that is what the address bar gives you.
    const pgn = await fetchStudyPgn({ studyId: ref.studyId }, mine.signal);
    if (request !== mine) return;
    await open(pgn, { type: 'lichess', studyId: ref.studyId, url: `https://lichess.org/study/${ref.studyId}` });
  } catch (e) {
    if (request === mine) set({ loading: false, error: isAbort(e) ? undefined : asError(e) });
  }
}

export function cancelImport() {
  request?.abort();
  request = undefined;
  set({ loading: false, draft: state.draft });
}

export function setDraftCourse(study: ParsedStudy, course: Course) {
  set({ loading: false, draft: { study, course } });
  if (!origin) return;
  const saved: Saved = { ...origin, side: course.side, choices: course.choices, included: Object.fromEntries(course.chapters.map((c) => [c.id, c.included])) };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* Too big or blocked: only a reload mid-review is affected. */
  }
}

export function clearDraft() {
  origin = undefined;
  set({ loading: false });
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
}

/** After a reload, picks the review up where it was. */
export async function restoreDraft(): Promise<boolean> {
  if (state.draft) return true;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw) as Saved;
    const study = parseStudy(saved.pgn, saved.source);
    origin = { pgn: saved.pgn, source: saved.source };
    const course = await courseFor(study, saved.side);
    setDraftCourse(study, { ...course, choices: saved.choices, chapters: withIncluded(course.chapters, saved.included) });
    return true;
  } catch {
    return false;
  }
}

/** Re-importing a study brings in the author's updates; the learner's own work goes back on top. */
function carryOver(old: Course, fresh: Course): Course {
  const included = Object.fromEntries(old.chapters.map((c) => [c.id, c.included]));
  let course: Course = { ...fresh, choices: { ...old.choices }, chapters: withIncluded(fresh.chapters, included), ...(old.sections ? { sections: old.sections } : {}), ...(old.skipped ? { skipped: old.skipped } : {}) };
  for (const chapter of old.chapters) {
    if (!course.chapters.some((c) => c.id === chapter.id)) continue;
    const visit = (nodes: MoveNode[], parentId: string | null) => {
      for (const node of nodes) {
        const target = course.chapters.find((c) => c.id === chapter.id)!;
        const exists = findNode(target, node.id);
        if (!exists && !node.userAdded) continue; // the author removed this move
        if (!exists) course = addMove(course, chapter.id, parentId, node.uci, node.note).course;
        else if (node.note) course = setNote(course, chapter.id, node.id, node.note);
        visit(node.children, node.id);
      }
    };
    visit(chapter.children, null);
  }
  return course;
}
