import { describe, expect, it } from 'vitest';
import type { CardRecord } from '../domain/types';
import { applyAttempt, checkCard, dailySummary, dayStart, newCard, retrievability } from './index';

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 10, 12);
const good = { correct: true, hint: 'none', playedUci: 'a' } as const;
const bad = { correct: false, hint: 'none', playedUci: 'x' } as const;
const grade = (card: CardRecord, attempt: typeof good | typeof bad, now: number) => applyAttempt(card, attempt, now).card;

describe('scheduling', () => {
  it('grows intervals when recalled on time and stays near 90% at the due date', () => {
    let card = newCard('c', 'k', T0);
    let now = T0;
    let last = 0;
    for (let i = 0; i < 4; i++) {
      card = grade(card, good, now);
      expect(checkCard(card)).toBeNull();
      const interval = card.due - now;
      expect(interval).toBeGreaterThan(Math.max(last, DAY));
      expect(retrievability(card, card.due)).toBeCloseTo(0.9, 2);
      last = interval;
      now = card.due;
    }
  });

  it('early practice is logged but never changes the card', () => {
    const card = grade(newCard('c', 'k', T0), good, T0);
    for (const now of [T0, T0 + MIN, card.due - 1]) {
      const early = applyAttempt(card, good, now);
      expect(early.card).toEqual(card);
      expect(early.log.graded).toBe(false);
    }
    expect(applyAttempt(card, good, card.due).log.graded).toBe(true);
  });

  it('a wrong or hinted answer is a lapse even when early, and comes back in 10 minutes', () => {
    const card = grade(newCard('c', 'k', T0), good, T0);
    for (const attempt of [bad, { ...good, hint: 'text' as const }]) {
      const { card: after, log } = applyAttempt(card, attempt, T0 + DAY);
      expect(after.due).toBe(T0 + DAY + 10 * MIN);
      expect(after.lapses).toBe(1);
      expect(log).toMatchObject({ graded: true, correct: attempt.correct, hint: attempt.hint });
      const recovered = grade(after, good, after.due);
      expect(recovered.due - after.due).toBeGreaterThanOrEqual(DAY);
      expect(recovered.due - after.due).toBeLessThan(card.due - T0 + 2 * DAY);
    }
  });

  it('survives a long run of misses, time zero and a clock moved back', () => {
    let card = newCard('c', 'k', 0);
    expect(retrievability(card, 0)).toBe(0);
    for (let i = 0; i < 30; i++) card = grade(card, bad, i * MIN);
    expect(checkCard(card)).toBeNull();
    const later = grade(newCard('c', 'k', T0), good, T0);
    const back = grade(later, bad, T0 - 5 * DAY);
    expect(back.due).toBe(T0 - 5 * DAY + 10 * MIN);
    expect(retrievability(later, T0 - DAY)).toBeCloseTo(1, 3);
  });

  it('depends only on elapsed time, not on midnight, daylight saving or time zone', () => {
    const intervals = (start: number) => {
      let card = grade(newCard('c', 'k', start), good, start);
      const first = card.due - start;
      card = grade(card, good, start + first + 30 * MIN);
      return [first, card.due - start];
    };
    const zone = process.env.TZ;
    const results: number[][] = [];
    for (const tz of ['UTC', 'Pacific/Auckland', 'America/Los_Angeles']) {
      process.env.TZ = tz;
      for (const start of [T0, Date.UTC(2026, 0, 10, 23, 59), Date.UTC(2026, 2, 28, 23, 50)]) results.push(intervals(start));
    }
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
    for (const r of results) expect(r).toEqual(results[0]);
  });

  it('rejects damaged card data', () => {
    const card = grade(newCard('c', 'k', T0), good, T0);
    expect(checkCard({ ...card, fsrs: { ...card.fsrs, stability: -1 } })).toContain('stability');
    expect(checkCard({ ...card, fsrs: {} })).not.toBeNull();
    expect(checkCard({ ...card, due: card.due + 1 })).toContain('due');
  });
});

describe('daily summary', () => {
  it("uses the learner's own midnight", () => {
    const now = Date.UTC(2026, 0, 10, 1); // 1am UTC: still the 9th at UTC-5
    expect(dayStart(now, 0)).toBe(Date.UTC(2026, 0, 10));
    expect(dayStart(now, 300)).toBe(Date.UTC(2026, 0, 9, 5));
    expect(dayStart(now, -600)).toBe(Date.UTC(2026, 0, 9, 14));
    const log = (at: number, correct: boolean, graded: boolean, cardId = 'c|k') =>
      ({ cardId, courseId: 'c', at, correct, graded, hint: 'none' as const, playedUci: 'a' });
    const logs = [log(now - 2 * 3_600_000, true, true), log(now - 1000, true, false), log(now, false, true, 'c|j')];
    expect(dailySummary(logs, now, 0)).toEqual({ answered: 2, recalled: 1, recalledWhenDue: 0, missed: 1, positions: 2, accuracy: 0.5 });
    expect(dailySummary(logs, now, 300)).toMatchObject({ answered: 3, recalledWhenDue: 1 });
    expect(dailySummary([], now, 0).accuracy).toBeUndefined();
  });
});
