import { describe, expect, it } from 'vitest';
import { extractLines, posKey } from '../chess';
import { createCourse, parseStudy } from '../import';
import type { Course } from '../domain/types';
import { findConflicts, findGaps, resolveConflict, restorePosition } from './index';

const make = (name: string, side: 'white' | 'black', ...games: string[]): Course =>
  createCourse(parseStudy(games.map((moves, i) => `[Event "x"]\n[StudyName "${name}"]\n[ChapterName "${i}"]\n[Orientation "${side}"]\n\n${moves} *\n`).join('\n\n'), { type: 'pgn' }), side);
const entry = (course: Course) => ({ course, lines: extractLines(course) });
const sans = (course: Course) => extractLines(course).map((l) => l.steps.map((s) => s.san).join(' '));

describe('conflicts', () => {
  const study = make('Study', 'black', '1. e4 c5 2. Nf3 g6 3. c3 Bg7 4. d4 cxd4', '1. e4 c5 2. Nc3 g6');
  const book = make('Book', 'black', '1. e4 c5 2. Nf3 g6 3. c3 d5 { Better. } 4. exd5 Qxd5');
  const [conflict, ...more] = findConflicts([entry(study), entry(book)]);

  it('finds the position where two courses disagree, and nothing else', () => {
    expect(more).toEqual([]);
    expect(conflict).toMatchObject({ path: ['e4', 'c5', 'Nf3', 'g6', 'c3'] });
    expect(conflict!.options.map((o) => [o.san, o.comment, o.courseIds])).toEqual([['Bg7', undefined, [study.id]], ['d5', 'Better.', [book.id]]]);
    expect(findConflicts([entry(study), entry(study)])).toEqual([]);
  });

  it('settling it stops only the other course there, and can be undone', () => {
    const settled = resolveConflict(study, conflict!, 'd7d5');
    expect(resolveConflict(book, conflict!, 'd7d5')).toBe(book);
    expect(sans(settled)).toEqual(['e4 c5 Nf3 g6', 'e4 c5 Nc3 g6']);
    expect(findConflicts([entry(settled), entry(book)])).toEqual([]);
    expect(restorePosition(settled, conflict!.key)).toEqual(study);
  });
});

describe('gaps', () => {
  const START = posKey('rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
  const G6 = posKey('rnbqkbnr/pp1ppp1p/6p1/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3');
  const stats: Record<string, [string, number][]> = { [START]: [['g1f3', 600], ['c2c3', 200], ['b1c3', 195], ['h2h4', 5]], [G6]: [['d2d4', 500], ['f1c4', 500]] };
  const asked: string[] = [];
  const lookup = async (fen: string) => {
    asked.push(posKey(fen));
    return (stats[posKey(fen)] ?? []).map(([uci, games]) => ({ uci, san: uci, games }));
  };

  it('ranks unanswered moves by how often they are met', async () => {
    const course = make('S', 'black', '1. e4 c5 2. Nf3 g6 3. d4 cxd4', '1. e4 c5 2. Nc3 g6');
    const gaps = await findGaps([entry(course)], lookup);
    expect(gaps.map((g) => [g.san, Math.round(g.share * 100)])).toEqual([['Bc4', 30], ['c3', 20]]);
    expect(gaps[0]).toMatchObject({ courseId: course.id, nodeId: 'e2e4 c7c5 g1f3 g7g6' });
    expect(asked).toEqual([START, G6]); // never the first move, nor where lines end
  });

  it('counts a move as answered when it transposes, and works for White', async () => {
    const course = make('W', 'white', '1. e4 c5 2. Nf3 d6 3. d4', '1. e4 d6 2. Nf3 c5 3. d4');
    const after = posKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
    const gaps = await findGaps([entry(course)], async (fen) => (posKey(fen) === after ? [{ uci: 'c7c5', san: 'c5', games: 90 }, { uci: 'e7e5', san: 'e5', games: 90 }] : []));
    expect(gaps.map((g) => [g.san, g.share])).toEqual([['e5', 0.5]]);
  });
});
