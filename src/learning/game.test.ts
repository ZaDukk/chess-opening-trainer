import { describe, expect, it } from 'vitest';
import type { ReviewLogRecord } from '../domain/types';
import { gameState, survivalOrder, troubleSpots, whyPrompts } from './index';
import { makeLine } from './testkit';

const DAY = 86_400_000;
const dayOf = (at: number) => Math.floor(at / DAY);
const log = (day: number, over: Partial<ReviewLogRecord> = {}): ReviewLogRecord =>
  ({ cardId: 'c|a', courseId: 'c', at: day * DAY + 1, correct: true, hint: 'none', playedUci: 'x', graded: true, ...over });
const on = (...days: number[]) => gameState(days.map((d) => log(d)), 100 * DAY + 2, dayOf);

describe('XP', () => {
  it('rewards only due moves recalled unaided', () => {
    const logs = [log(100), log(99), log(100, { graded: false }), log(100, { hint: 'text' }), log(100, { correct: false }), log(101)];
    expect(gameState(logs, 100 * DAY + 2, dayOf)).toMatchObject({ xp: 20, xpToday: 10, level: 1, levelFrom: 0, levelTo: 100 });
  });
  it('levels take longer each time', () => {
    const at = (n: number) => gameState(Array.from({ length: n }, () => log(100)), 100 * DAY + 2, dayOf);
    expect([at(9), at(10), at(29), at(30)].map((g) => g.level)).toEqual([1, 2, 2, 3]);
  });
});

describe('streaks', () => {
  it('waits for today, forgives one day in seven, and ends after two', () => {
    expect(on()).toMatchObject({ streak: 0, streakWaiting: false });
    expect(on(100)).toMatchObject({ streak: 1, streakWaiting: false });
    expect(on(98, 99)).toMatchObject({ streak: 2, streakWaiting: true });
    expect(on(97, 98, 100)).toMatchObject({ streak: 3, week: ['none', 'none', 'none', 'done', 'done', 'rest', 'done'] });
    expect(on(96, 97, 100).streak).toBe(1);
    expect(on(95, 97, 99, 100).streak).toBe(3); // 98 is forgiven, 96 comes too soon after
    expect(on(90, 92, 93, 94, 95, 96, 97, 99, 100).streak).toBe(9); // 98 and 91 are seven days apart
  });
});

it('a trouble spot clears after three clean answers', () => {
  const miss = (id: string) => log(1, { cardId: id, correct: false });
  const ok = (id: string) => log(1, { cardId: id });
  expect(troubleSpots([miss('a'), ok('b'), miss('b'), miss('b'), ok('c'), miss('d'), ok('d'), ok('d'), ok('d')])).toEqual(['b', 'a']);
});

it('survival plays every line once', () => {
  const lines = ['a b', 'c d', 'e f'].map((m) => makeLine(m));
  let n = 0;
  const order = survivalOrder(lines, () => [0.1, 0.9][n++ % 2]!);
  expect(order.map((o) => o.line.name).sort()).toEqual(['a b', 'c d', 'e f']);
});

it('asks why at most twice, only where the author gives a reason for a new move', () => {
  const line = makeLine('a b c d e f g h');
  const words = 'Because it fights for the centre right away.';
  const steps = line.steps.map((s) => ({ ...s, comment: words }));
  expect(whyPrompts({ ...line, steps })).toEqual([1, 7]);
  expect(whyPrompts({ ...line, steps, newFrom: 6 })).toEqual([7]);
  expect(whyPrompts(line)).toEqual([]);
});
