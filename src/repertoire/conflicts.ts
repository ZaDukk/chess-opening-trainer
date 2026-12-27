import type { Course, Line, PosKey } from '../domain/types';

export interface ConflictOption {
  uci: string;
  san: string;
  comment?: string;
  courseIds: string[];
}
/** A position where two courses for the same side teach different moves. */
export interface Conflict {
  key: PosKey;
  fen: string;
  /** Moves leading here, in SAN. */
  path: string[];
  options: ConflictOption[];
}
export interface CourseLines { course: Course; lines: Line[] }

/** `entries` must share a side. Earliest first: settling one often removes those after it. */
export function findConflicts(entries: CourseLines[]): Conflict[] {
  const seen = new Map<PosKey, Conflict & { accepted: Map<string, Set<string>> }>();
  for (const { course, lines } of entries) {
    for (const line of lines) {
      line.steps.forEach((step, i) => {
        if (step.by !== 'learner') return;
        let at = seen.get(step.keyBefore);
        if (!at) seen.set(step.keyBefore, (at = { key: step.keyBefore, fen: step.fenBefore, path: line.steps.slice(0, i).map((s) => s.san), options: [], accepted: new Map() }));
        at.accepted.set(course.id, new Set(step.accepted));
        const option = at.options.find((o) => o.uci === step.uci);
        if (!option) at.options.push({ uci: step.uci, san: step.san, ...(step.comment ? { comment: step.comment } : {}), courseIds: [course.id] });
        else {
          if (!option.courseIds.includes(course.id)) option.courseIds.push(course.id);
          if (!option.comment && step.comment) option.comment = step.comment;
        }
      });
    }
  }
  const clash = (sets: Set<string>[]) => sets.some((a, i) => sets.slice(i + 1).some((b) => ![...a].some((uci) => b.has(uci))));
  return [...seen.values()]
    .filter((c) => clash([...c.accepted.values()]))
    .map(({ accepted: _accepted, ...conflict }) => conflict)
    .sort((a, b) => a.path.length - b.path.length);
}

/** What to do to each course so that only `uci` is learned here: the others stop at this position. */
export function resolveConflict(course: Course, conflict: Conflict, uci: string): Course {
  if (conflict.options.find((o) => o.uci === uci)?.courseIds.includes(course.id)) return course;
  if (!conflict.options.some((o) => o.courseIds.includes(course.id)) || course.skipped?.includes(conflict.key)) return course;
  return { ...course, skipped: [...(course.skipped ?? []), conflict.key] };
}

/** Lets the course teach its own move here again. */
export function restorePosition(course: Course, key: PosKey): Course {
  const { skipped, ...rest } = course;
  const left = (skipped ?? []).filter((k) => k !== key);
  return left.length > 0 ? { ...rest, skipped: left } : rest;
}
