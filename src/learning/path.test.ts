import { describe, expect, it } from 'vitest';
import type { CardRecord, Line, LineProgress } from '../domain/types';
import { applyAttempt, applyRecall, buildDrillQueue, computeStages, learnerKeys, newCard, retrievability, unlockAnyway } from './index';
import { makeLine } from './testkit';

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 10, 12);
const fresh: LineProgress = { lineId: 'l', courseId: 'c', stage: 'available', cleanRecalls: 0 };

describe('unlocking', () => {
  it('cannot be done back to back', () => {
    let p = fresh;
    for (let i = 0; i < 9; i++) p = applyRecall(p, true, T0 + i * MIN, false);
    expect(p).toMatchObject({ stage: 'learning', cleanRecalls: 1, lastCleanAt: T0 });
  });

  it('takes three recalls spaced by 10 minutes or another line; misses do not count or reset', () => {
    let p = applyRecall(fresh, true, T0, false);
    p = applyRecall(p, false, T0 + 5 * MIN, true);
    p = applyRecall(p, true, T0 + 10 * MIN, false);
    expect(p).toMatchObject({ stage: 'learning', cleanRecalls: 2 });
    p = applyRecall(p, true, T0 + 11 * MIN, true);
    expect(p).toMatchObject({ stage: 'drilling', cleanRecalls: 3, unlockedAt: T0 + 11 * MIN });
    expect(applyRecall(p, false, T0 + DAY, true)).toBe(p);
  });

  it('recommends the first line not yet learned in each chapter, and honours overrides', () => {
    const lines = ['a b', 'c d', 'e f', 'g h'].map((m) => makeLine(m)).concat(makeLine('a b', { chapterId: 'ch2' }));
    const progress = new Map<string, LineProgress>();
    const put = (i: number, p: Partial<LineProgress>) => progress.set(lines[i]!.id, { ...fresh, lineId: lines[i]!.id, ...p });
    const stages = () => [...computeStages(lines, progress).values()].map((p) => p.stage);
    expect(stages()).toEqual(['available', 'locked', 'locked', 'locked', 'available']);
    put(0, { stage: 'drilling' });
    expect(stages()).toEqual(['drilling', 'available', 'locked', 'locked', 'available']);
    progress.set(lines[3]!.id, unlockAnyway(computeStages(lines, progress).get(lines[3]!.id)!, T0));
    expect(stages()).toEqual(['drilling', 'available', 'locked', 'available', 'available']);
    // A stale 'available' row does not keep a line open.
    put(2, { stage: 'available' });
    expect(stages()[2]).toBe('locked');
  });
});

const drilling = (lines: Line[]) => new Map(lines.map((l) => [l.id, { ...fresh, lineId: l.id, stage: 'drilling' } as LineProgress]));
const cardsFor = (lines: Line[], due: (key: string) => boolean) => new Map<string, CardRecord>(
  lines.flatMap(learnerKeys).map((key) => [key, { ...newCard('c', key, T0), due: due(key) ? T0 : T0 + DAY }]));

describe('drill queue', () => {
  it('covers a shared prefix once and ignores lines that are not unlocked', () => {
    const lines = ['a b c d', 'a b e f', 'a b g h'].map((m) => makeLine(m));
    const queue = buildDrillQueue(lines, drilling(lines), cardsFor(lines, (k) => k === 'start/a'), T0);
    expect(queue.map((q) => q.line.id)).toEqual([lines[0]!.id]);
    expect(buildDrillQueue(lines, new Map(), cardsFor(lines, () => true), T0)).toEqual([]);
    expect(buildDrillQueue(lines, drilling(lines), cardsFor(lines, () => false), T0)).toEqual([]);
    expect(buildDrillQueue(lines, drilling(lines), cardsFor(lines, () => true), T0)).toHaveLength(3);
  });

  it('shares cards across transpositions', () => {
    const lines = [makeLine('a b c=T d'), makeLine('c x a=T d', { chapterId: 'ch2' })];
    const cards = cardsFor(lines, (k) => k === 'T');
    expect(cards.size).toBe(3);
    expect(buildDrillQueue(lines, drilling(lines), cards, T0)).toHaveLength(1);
  });

  it('drops picks made redundant by later ones', () => {
    const lines = [makeLine('a b c=P d e=Q f'), makeLine('g h i=P d', { chapterId: 'x' }), makeLine('j k l=Q f', { chapterId: 'y' })];
    const due = (k: string) => ['P', 'Q', 'start/g', 'start/j'].includes(k);
    const queue = buildDrillQueue(lines, drilling(lines), cardsFor(lines, due), T0);
    expect(queue.map((q) => q.line.chapterId).sort()).toEqual(['x', 'y']);
  });

  it('separates chapters and respects max', () => {
    const lines = [...'abcde'].map((m) => makeLine(`${m} r`)).concat([...'fghi'].map((m) => makeLine(`${m} r`, { chapterId: 'ch2' })));
    const cards = cardsFor(lines, () => true);
    const chapters = buildDrillQueue(lines, drilling(lines), cards, T0, 20).map((q) => q.line.chapterId);
    expect(chapters).toHaveLength(9);
    expect(chapters.every((c, i) => c !== chapters[i - 1])).toBe(true);
    expect(buildDrillQueue(lines, drilling(lines), cards, T0, 4)).toHaveLength(4);
    const many = [...'abcdefghijkl'].map((m) => makeLine(`${m} r`));
    expect(buildDrillQueue(many, drilling(many), cardsFor(many, () => true), T0)).toHaveLength(10);
  });

  it('skips a long prefix only when none of it is due, leaving an opponent move', () => {
    const lines = [makeLine('a b c d e f g h i j')];
    const skip = (due: string) => buildDrillQueue(lines, drilling(lines), cardsFor(lines, (k) => k.endsWith(due)), T0)[0]!.autoUntil;
    expect(skip('/i')).toBe(8);
    expect(lines[0]!.steps[8]!.by).toBe('opponent');
    expect(skip('/c')).toBe(0);
    expect(skip('/a')).toBe(0);
  });
});

describe('60 simulated days', () => {
  it('keeps the workload sane while intervals grow', () => {
    // 24 lines in 4 chapters; each chapter shares an opening prefix and pairs of lines share more.
    const lines = [0, 1, 2, 3].flatMap((c) => [0, 1, 2, 3, 4, 5].map((v) => {
      const pair = Math.floor(v / 2);
      return makeLine(`o${c} r p r q${pair} r s${v} r t r`, { chapterId: `ch${c}` });
    }));
    let seed = 7;
    const random = () => { // mulberry32
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const cards = new Map<string, CardRecord>();
    const progress = new Map<string, LineProgress>();
    let answers = 0;
    // Due answers and how many were right, apart for cards on day-long intervals and those just missed.
    const onTime = { review: [0, 0], relearning: [0, 0] };
    const play = (line: Line, now: number, from: number, chanceIfNew: number) => {
      for (const step of line.steps.slice(from).filter((s) => s.by === 'learner')) {
        const card = cards.get(step.keyBefore);
        const correct = random() < (card ? retrievability(card, now) : chanceIfNew);
        const next = applyAttempt(card ?? newCard('c', step.keyBefore, now), { correct, hint: 'none', playedUci: 'r' }, now);
        cards.set(step.keyBefore, next.card);
        answers++;
        if (card && card.due <= now) {
          const tally = onTime[card.fsrs.state === 2 ? 'review' : 'relearning'];
          tally[0]!++;
          if (correct) tally[1]!++;
        }
      }
    };

    const dueByDay: number[] = [];
    const linesByDay: number[] = [];
    for (let day = 0; day < 60; day++) {
      const morning = T0 + day * DAY;
      const pool = new Set(lines.filter((l) => progress.get(l.id)?.stage === 'drilling').flatMap(learnerKeys));
      dueByDay.push([...pool].filter((k) => cards.get(k)!.due <= morning).length);
      let drilled = 0;
      for (let session = 0; session < 3; session++) {
        const now = morning + session * 15 * MIN;
        const queue = buildDrillQueue(lines, progress, cards, now);
        queue.forEach((q, i) => play(q.line, now + i * MIN, q.autoUntil, 0.8));
        drilled += queue.length;
      }
      linesByDay.push(drilled);
      const line = lines[day];
      if (line) {
        for (let r = 0; r < 3; r++) play(line, morning + (60 + 15 * r) * MIN, 0, 0.8);
        progress.set(line.id, { ...fresh, lineId: line.id, stage: 'drilling' });
      }
    }
    const intervals = [...cards.values()].map((c) => c.fsrs.scheduledDays!).sort((a, b) => a - b);
    const median = intervals[Math.floor(intervals.length / 2)]!;
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const result = {
      cards: cards.size, answers, reviewRecall: +(onTime.review[1]! / onTime.review[0]!).toFixed(3), relearnRecall: +(onTime.relearning[1]! / onTime.relearning[0]!).toFixed(3),
      peakDue: Math.max(...dueByDay), meanDueDays1to24: +mean(dueByDay.slice(0, 24)).toFixed(1), meanDueLast14: +mean(dueByDay.slice(-14)).toFixed(1),
      peakLinesPerDay: Math.max(...linesByDay), meanLinesLast14: +mean(linesByDay.slice(-14)).toFixed(1),
      medianInterval: +median.toFixed(1), maxInterval: +intervals.at(-1)!.toFixed(1),
    };
    if (process.env.SIM_REPORT) console.log(result);
    expect(result.peakDue).toBeLessThan(cards.size / 2);
    expect(result.meanDueLast14).toBeLessThan(result.meanDueDays1to24 + 3);
    expect(result.peakLinesPerDay).toBeLessThanOrEqual(30);
    expect(result.reviewRecall).toBeGreaterThan(0.8);
    expect(result.medianInterval).toBeGreaterThan(7);
  });
});
