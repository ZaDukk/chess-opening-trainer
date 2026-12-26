import type { Course, Line, LineStep, MoveNode } from '../domain/types';

/**
 * Toy lines for tests. Moves are made-up tokens, White first, and the learner plays Black.
 * A position is named after the moves so far; writing "move=KEY" names it KEY, which makes a transposition.
 */
export function makeLine(moves: string, opts: { chapterId?: string; courseId?: string; newFrom?: number } = {}): Line {
  const { chapterId = 'ch1', courseId = 'c', newFrom = 0 } = opts;
  let key = 'start';
  const steps = moves.split(' ').map((token, i): LineStep => {
    const [uci = '', named] = token.split('=');
    const keyBefore = key;
    key = named ?? `${key}/${uci}`;
    return {
      nodeId: `n${i}`, fenBefore: keyBefore, keyBefore, fenAfter: key, san: uci, uci,
      by: i % 2 ? 'learner' : 'opponent', shapes: [], nags: [], accepted: i % 2 ? [uci] : [],
    };
  });
  return { id: `${courseId}:${chapterId}:${moves}`, courseId, chapterId, name: moves, startFen: 'start', steps, newFrom };
}

/** A course whose chapters each hold the given lines as separate branches; `linesOf` reads them back. */
export function makeCourse(id: string, chapters: Record<string, string[]>): Course {
  const branch = (moves: string): MoveNode => {
    const [first = '', ...rest] = moves.split(' ');
    return {
      id: moves, san: first, uci: first, fenAfter: 'fen', keyAfter: 'key', nags: [], shapes: [],
      children: rest.length > 0 ? [branch(rest.join(' '))] : [],
    };
  };
  return {
    id, title: id, side: 'black', importedAt: 1, choices: {},
    source: { type: 'pgn', authors: ['Test'] },
    chapters: Object.entries(chapters).map(([chapterId, lines]) => ({
      id: chapterId, name: chapterId, kind: 'theory', included: true, orientation: 'black',
      startFen: 'start', startKey: 'start', introShapes: [], children: lines.map(branch),
    })),
  };
}

export function linesOf(course: Course): Line[] {
  return course.chapters.flatMap((ch) =>
    ch.children.map((node) => makeLine(node.id, { chapterId: ch.id, courseId: course.id })));
}
