import { extractLines } from '../../chess';
import { getCourse, getProgress, stats as loadStats } from '../../db';
import type { CourseStats } from '../../domain/contracts';
import type { Chapter, Course, Line, LineProgress } from '../../domain/types';
import { plural } from './chessText';
import { type LearnMode, to } from './router';
import { useAsync } from './useAsync';

export interface CourseData {
  course: Course;
  lines: Line[];
  progress: Map<string, LineProgress>;
  stats: CourseStats;
}

export async function withProgress(course: Course): Promise<CourseData> {
  const [progress, stats] = await Promise.all([getProgress(course.id), loadStats(course.id)]);
  return { course, lines: extractLines(course), progress, stats };
}
export async function loadCourseData(id: string): Promise<CourseData | null> {
  const course = await getCourse(id);
  return course ? withProgress(course) : null;
}
export const useCourseData = (id: string) => useAsync(() => loadCourseData(id), id);

const RECALL_GAP = 10 * 60_000;

export interface LinePick {
  line: Line;
  mode: LearnMode;
  /** The line is still locked and has to be opened first. */
  unlock: boolean;
}

/**
 * The line to work on next. `justDone` is the line that was just run: a different one is better now,
 * because back-to-back recalls don't count. Keeps about three lines in rotation.
 */
export function pickLine(lines: Line[], progress: Map<string, LineProgress>, now: number, justDone?: string): LinePick | null {
  const at = (stage: LineProgress['stage']) => lines.filter((l) => l.id !== justDone && progress.get(l.id)?.stage === stage);
  const last = (l: Line) => progress.get(l.id)?.lastCleanAt ?? 0;
  const learning = at('learning').sort((a, b) => last(a) - last(b));
  // Watched but never recalled: give the arrows another go before asking for it cold.
  const mode = (l: Line): LearnMode => (progress.get(l.id)?.cleanRecalls ? 'recall' : 'guided');
  const ready = justDone ? learning : learning.filter((l) => now - last(l) >= RECALL_GAP);
  const [fresh] = at('available');
  if (ready[0] && (ready.length >= 2 || !justDone || !fresh)) return { line: ready[0], mode: mode(ready[0]), unlock: false };
  if (fresh) return { line: fresh, mode: 'watch', unlock: false };
  const [locked] = at('locked');
  if (locked) return { line: locked, mode: 'watch', unlock: true };
  return learning[0] ? { line: learning[0], mode: mode(learning[0]), unlock: false } : null;
}

/** A line is named after its moves, so before a recall only its chapter is mentioned. */
export const pickTitle = ({ line, mode }: LinePick, course: Course) =>
  mode === 'recall'
    ? `Recall a line from ${chapterName(chapterOf(course, line.chapterId))}`
    : `${mode === 'watch' ? 'Learn' : 'Practise'} ${line.newFrom === 0 ? 'the main line' : lineTitle(line)}`;

/** A chapter's opening line is named after move 1, which says nothing; the rest are named by where they branch off. */
export const lineTitle = (line: Line) => (line.newFrom === 0 ? 'Main line' : line.name.replace(/(\d\.+) /g, '$1'));

export interface NextAction {
  title: string;
  cta: string;
  href: string;
  line?: Line;
  /** Locked line to open before following `href`. */
  unlockId?: string;
}

export function nextAction({ course, lines, progress, stats }: CourseData, now: number): NextAction | null {
  if (stats.dueNow > 0) {
    return { title: `${plural(stats.dueNow, 'move')} due`, cta: `Drill ${plural(stats.dueNow, 'move')}`, href: to.drill(course.id) };
  }
  const pick = pickLine(lines, progress, now);
  if (!pick) return null;
  const { line, mode } = pick;
  return {
    title: pickTitle(pick, course),
    cta: mode === 'watch' ? 'Learn this line' : mode === 'guided' ? 'Carry on with this line' : 'Recall this line',
    href: to.learn(course.id, line.id, mode),
    line,
    unlockId: pick.unlock ? line.id : undefined,
  };
}

export const chapterOf = (course: Course, id: string): Chapter | undefined => course.chapters.find((c) => c.id === id);
/** Studies often dress up divider chapters, as in "** Main Lines **". */
export const chapterName = (c: Chapter | undefined) => c?.name.replace(/^[\s*=_~-]+|[\s*=_~-]+$/g, '') || c?.name || '';
/** Example games and text chapters can only be read. */
export const isTrainable = (c: Chapter) => c.kind === 'theory' || c.kind === 'exercise';
export const withIncluded = (chapters: Chapter[], included: Record<string, boolean>) =>
  chapters.map((c) => (included[c.id] === undefined ? c : { ...c, included: included[c.id]! }));
