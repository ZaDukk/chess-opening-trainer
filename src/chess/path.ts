import type { Course, PathSection } from '../domain/types';

/**
 * Suggested orders for studies whose own order isn't the best one to learn in. Only chapter ids and our
 * own headings: nothing from the study itself.
 */
const PRESETS: Record<string, PathSection[]> = {
  // Hyper-Accelerated Dragon Repertoire, https://lichess.org/study/VV8eF6Ge
  VV8eF6Ge: [
    {
      title: 'Open Sicilian: 5. Nc3',
      about: 'The heart of the opening. White plays 2. Nf3 and 3. d4, then 5. Nc3.',
      chapterIds: ['bJoobgTj', 'hI4mVaCk', 'tejncihI', 'g9itvbeO', 'lDHlxhMG', 'r6LNC4hH', 'uUIFyFU3', 'oRLxmUSM', 'Xt3PVsI9'],
    },
    {
      title: 'Maroczy Bind: 5. c4',
      about: 'The same start, but White plays 5. c4 instead of 5. Nc3.',
      chapterIds: ['d5Z0ptiB', 'DCd9veLz', '5lnvLBGh'],
    },
    {
      title: 'Closed Sicilian and Grand Prix: 2. Nc3',
      about: 'White plays 2. Nc3. Then 3. g3 is the Closed Sicilian and 3. f4 is the Grand Prix.',
      chapterIds: ['pxL93IPU', 'A3HHytAH', 'FI6fW8E1', 'fLWhHqMy'],
    },
    {
      title: 'Everything else White tries',
      about: 'Early queen captures, 3. c3, 3. Bc4, the Smith-Morra and rarer moves.',
      chapterIds: ['Q7Q2Wb7i', 'mdXwQBfe', '2hG8WlzU', 'v396SOC2', 'axP7aHXU', 'hHlaLgVe', 'lja5gpeK', 'BUWz7ns8', 'neNTLokK'],
    },
  ],
};

export const hasSuggestedPath = (course: Course) => Boolean(PRESETS[course.source.studyId ?? '']);

/** The order to learn chapters in: the learner's own, else a suggested one, else the study's. Every chapter appears once. */
export function learningPath(course: Course): PathSection[] {
  const left = new Set(course.chapters.map((c) => c.id));
  const sections = (course.sections ?? PRESETS[course.source.studyId ?? ''] ?? []).map((s) => ({
    ...s,
    chapterIds: s.chapterIds.filter((id) => left.delete(id)),
  }));
  if (left.size > 0) sections.push({ title: sections.length > 0 ? 'More chapters' : '', chapterIds: [...left] });
  return sections.filter((s) => s.chapterIds.length > 0);
}

/** Moves a chapter one place among the `visible` ones, into the neighbouring section when it is at the edge. */
export function moveChapter(course: Course, chapterId: string, by: -1 | 1, visible: string[]): Course {
  const sections = learningPath(course).map((s) => ({ ...s, chapterIds: [...s.chapterIds] }));
  const at = sections.findIndex((s) => s.chapterIds.includes(chapterId));
  const from = sections[at];
  if (!from) return course;
  const shown = from.chapterIds.filter((id) => visible.includes(id));
  const neighbour = shown[shown.indexOf(chapterId) + by];
  const without = from.chapterIds.filter((id) => id !== chapterId);
  if (neighbour) {
    from.chapterIds = without;
    without.splice(without.indexOf(neighbour) + (by === 1 ? 1 : 0), 0, chapterId);
  } else {
    let next = at + by;
    while (sections[next] && !sections[next]!.chapterIds.some((id) => visible.includes(id))) next += by;
    const target = sections[next];
    if (!target) return course;
    from.chapterIds = without;
    if (by === 1) target.chapterIds.unshift(chapterId);
    else target.chapterIds.push(chapterId);
  }
  return { ...course, sections: sections.filter((s) => s.chapterIds.length > 0) };
}
