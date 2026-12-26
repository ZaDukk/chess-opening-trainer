import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionEffect, SessionMode, StoreApi } from '../domain/contracts';
import { linesOf, makeCourse } from '../learning/testkit';
import * as store from './index';
import { allTables, db } from './schema';

// The toy courses aren't legal chess, so lines are read back by the test kit.
vi.mock('../chess', async () => ({ extractLines: (await import('../learning/testkit')).linesOf }));

const api: StoreApi = store;
const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 10, 12);
const course = makeCourse('c', { one: ['a b c d', 'a b e f'], two: ['g h i=T j', 'i h g=T j'] });
const [first, second, third, fourth] = linesOf(course).map((l) => l.id) as [string, string, string, string];

const attempt = (key: string, correct = true, hint: 'none' | 'text' = 'none'): SessionEffect =>
  ({ type: 'attempt', key, correct, hint, playedUci: correct ? 'ok' : 'bad' });
const finished = (lineId: string, mode: SessionMode = 'recall', clean = true): SessionEffect =>
  ({ type: 'finished', lineId, mode, clean });
const logsOf = (id: string) => db.logs.where('courseId').equals(id).toArray();

afterEach(() => void vi.useRealTimers());
beforeEach(async () => {
  await db.transaction('rw', allTables, () => Promise.all(allTables.map((t) => t.clear())));
  await api.saveCourse(course);
});

describe('recording', () => {
  it('creates the card on first recall and keeps it untouched by early practice', async () => {
    await api.recordEffect('c', attempt('start/a'), T0);
    const before = (await api.getCards('c')).get('start/a')!;
    expect(before.due).toBeGreaterThan(T0 + DAY);
    await api.recordEffect('c', attempt('start/a'), T0 + MIN);
    expect((await api.getCards('c')).get('start/a')).toEqual(before);
    expect((await logsOf('c')).map((l) => l.graded)).toEqual([true, false]);
  });

  it('loses nothing when called at the same moment, and ignores exact repeats', async () => {
    await Promise.all([
      ...['p', 'q', 'r'].map((k) => api.recordEffect('c', attempt(k), T0)),
      api.recordEffect('c', attempt('w', false), T0), api.recordEffect('c', attempt('w', false), T0 + 5),
      api.recordEffect('c', finished(first), T0), api.recordEffect('c', finished(first), T0 + 5),
    ]);
    const cards = await api.getCards('c');
    expect([...cards.keys()].sort()).toEqual(['p', 'q', 'r', 'w']);
    expect(cards.get('w')!.lapses).toBe(1);
    expect(await logsOf('c')).toHaveLength(4);
    expect((await api.getProgress('c')).get(first)).toMatchObject({ cleanRecalls: 1, stage: 'learning' });
  });

  it('counts recalls after another line or 10 minutes, never back to back', async () => {
    const recalls = async () => (await api.getProgress('c')).get(first)!;
    await api.recordEffect('c', finished(second, 'watch', false), T0 - MIN);
    await api.recordEffect('c', finished(first), T0);
    await api.recordEffect('c', finished(first), T0 + MIN);
    expect((await recalls()).cleanRecalls).toBe(1);
    await api.recordEffect('c', finished(third, 'guided', false), T0 + 2 * MIN);
    await api.recordEffect('c', finished(first), T0 + 3 * MIN);
    expect((await recalls()).cleanRecalls).toBe(2);
    await api.recordEffect('c', finished(first), T0 + 4 * MIN);
    expect((await recalls()).stage).toBe('learning');
    await api.recordEffect('c', finished(first), T0 + 13 * MIN);
    expect(await recalls()).toMatchObject({ stage: 'drilling', cleanRecalls: 3 });
    expect((await api.getProgress('c')).get(second)!.stage).toBe('learning');
  });

  it('refuses to write for a deleted course', async () => {
    await api.recordEffect('c', attempt('p'), T0);
    await api.recordEffect('c', finished(first), T0);
    await api.deleteCourse('c');
    await expect(api.recordEffect('c', attempt('p'), T0)).rejects.toThrow('no longer exists');
    for (const table of allTables) expect(await table.count()).toBe(0);
  });
});

/** Recalls every learner position of a line once and unlocks it. */
async function learn(lineId: string, now: number, correct = true) {
  const line = linesOf(course).find((l) => l.id === lineId)!;
  for (const step of line.steps.filter((s) => s.by === 'learner')) await api.recordEffect('c', attempt(step.keyBefore, correct), now);
  for (const m of [0, 10, 20]) await api.recordEffect('c', finished(lineId), now + m * MIN);
}

describe('queue and stats', () => {
  it('only counts unlocked lines and shares a transposed card', async () => {
    const past = Date.now() - 60 * DAY;
    await learn(third, past);
    expect(await api.stats('c')).toMatchObject({ lines: 4, drilling: 1, dueNow: 2 });
    await learn(fourth, past + DAY);
    expect((await api.getCards('c')).size).toBe(3); // start/g, start/i and the shared T
    expect(await api.stats('c')).toMatchObject({ drilling: 2, dueNow: 3 });
    expect((await api.drillQueue('c')).map((q) => q.line.id).sort()).toEqual([third, fourth].sort());
    expect(await api.drillQueue('c', 1)).toHaveLength(1);
    for (const key of ['start/g', 'T', 'start/i']) await api.recordEffect('c', attempt(key));
    const stats = await api.stats('c');
    expect(stats.dueNow).toBe(0);
    expect(stats.nextDue).toBeGreaterThan(Date.now());
    expect(stats.averageRecall).toBeCloseTo(1, 2);
    expect(await api.drillQueue('c')).toEqual([]);
  });

  it('unlockLine opens a locked line for learning, not for drilling', async () => {
    expect((await api.getProgress('c')).get(second)!.stage).toBe('locked');
    await api.unlockLine('c', second);
    expect((await api.getProgress('c')).get(second)!.stage).toBe('available');
    await expect(api.unlockLine('c', 'nope')).rejects.toThrow();
  });
});

describe('saving an edited course', () => {
  it('keeps progress, and drills a new line only when every position is known', async () => {
    await learn(first, T0);
    const cards = await api.getCards('c');
    // 'a b c d' is cut short (all known), a longer version is not all known, and 'a b e f' is untouched.
    const edited = makeCourse('c', { one: ['a b', 'a b c d x y', 'a b e f'], two: ['g h i=T j', 'i h g=T j'] });
    await api.saveCourse(edited);
    const stages = [...(await api.getProgress('c')).values()].map((p) => p.stage);
    expect(stages).toEqual(['drilling', 'learning', 'locked', 'available', 'locked']);
    expect(await api.getCards('c')).toEqual(cards);
    await api.saveCourse(course);
    expect((await api.getProgress('c')).get(first)).toMatchObject({ stage: 'drilling', cleanRecalls: 3 });
  });

  it('keeps drilling the known part of a line that grew, until the rest is learned', async () => {
    await learn(first, T0);
    const cards = await api.getCards('c');
    const grown = makeCourse('c', { one: ['a b c d x y', 'a b e f'], two: ['g h i=T j', 'i h g=T j'] });
    const longer = linesOf(grown)[0]!.id;
    await api.saveCourse(grown);
    expect((await api.getProgress('c')).get(longer)).toMatchObject({ stage: 'learning', cleanRecalls: 0, knownUntil: 4 });
    expect(await api.getCards('c')).toEqual(cards);
    vi.setSystemTime(T0 + 300 * DAY);
    expect((await api.drillQueue('c')).map((q) => q.line.steps.map((s) => s.uci).join(' '))).toEqual(['a b c d']);
    await api.recordEffect('c', finished(longer, 'drill'), Date.now());
    expect((await api.getProgress('c')).get(longer)).toMatchObject({ stage: 'learning', knownUntil: 4 });

    // Growing again, and a backup, keep it too.
    const again = makeCourse('c', { one: ['a b c d x y v w', 'a b e f'], two: ['g h i=T j', 'i h g=T j'] });
    await api.saveCourse(again);
    expect((await api.drillQueue('c')).map((q) => q.line.steps.length)).toEqual([4]);
    await api.importBackup(await api.exportBackup());
    expect((await api.drillQueue('c')).map((q) => q.line.steps.length)).toEqual([4]);
  });

  it('starts a position afresh when its answer changes, both ways', async () => {
    await learn(first, T0);
    const key = [...(await api.getCards('c')).keys()][1]!;
    const switched = makeCourse('c', { one: ['a b c z', 'a b e f'], two: ['g h i=T j', 'i h g=T j'] });
    await api.saveCourse(switched);
    expect((await api.getProgress('c')).get(linesOf(switched)[0]!.id)?.stage).not.toBe('drilling');
    expect((await api.getCards('c')).has(key)).toBe(false);
    vi.setSystemTime(T0 + 60 * DAY);
    await api.saveCourse(course);
    expect((await api.getProgress('c')).get(first)?.stage).toBe('drilling');
    expect((await api.getCards('c')).get(key)).toMatchObject({ due: T0 + 60 * DAY, lapses: 0 });
  });

  it('edits the stored course, not a stale copy', async () => {
    await api.updateCourse('c', (c) => ({ ...c, title: 'One' }));
    const saved = await api.updateCourse('c', (c) => ({ ...c, title: `${c.title}, two` }));
    expect(saved.title).toBe('One, two');
    expect(await api.getCourse('c')).toEqual(saved);
    await api.deleteCourse('c');
    await expect(api.updateCourse('c', (c) => c)).rejects.toThrow('no longer exists');
  });

  it('does not promote existing lines or touch other courses', async () => {
    await api.saveCourse(makeCourse('other', { one: ['a b'] }));
    await learn(first, T0);
    await api.saveCourse({ ...course, title: 'Renamed' });
    expect((await api.getCourse('c'))!.title).toBe('Renamed');
    expect([...(await api.getProgress('c')).values()].map((p) => p.stage)).toEqual(['drilling', 'available', 'available', 'locked']);
    expect((await api.getCards('other')).size).toBe(0);
    expect((await api.listCourses()).length).toBe(2);
  });
});

describe('backups', () => {
  const snapshot = () => Promise.all(allTables.map((t) => t.toArray()));

  it('round-trips exactly, even over other data', async () => {
    await learn(first, T0, false);
    await api.recordEffect('c', attempt('start/a', true, 'text'), T0 + DAY);
    const [json, before] = [await api.exportBackup(), await snapshot()];
    await api.deleteCourse('c');
    await api.saveCourse(makeCourse('other', { one: ['a b'] }));
    expect(await api.importBackup(json)).toEqual({ courses: 1 });
    expect(await snapshot()).toEqual(before);
    expect(await api.exportBackup()).toBe(json);
    await api.recordEffect('c', attempt('start/a'), T0 + 2 * DAY); // new log ids don't collide
    expect(await store.getReviewLogs(T0 + DAY)).toHaveLength(2);
  });

  it('rejects damaged files without changing anything', async () => {
    await learn(first, T0);
    const json = await api.exportBackup();
    const before = await snapshot();
    const damage: [string, (b: any) => void][] = [
      ['version', (b) => { delete b.version; }],
      ['newer version', (b) => { b.version = 2; }],
      ['not an Opening Trainer', (b) => { b.format = 'x'; }],
      ['cards', (b) => { delete b.cards; }],
      ['runs', (b) => { delete b.runs; }],
      ['logs[0].at', (b) => { b.logs[0].at = 'yesterday'; }],
      ['logs[0].cardId', (b) => { b.logs[0].cardId = 'c|gone'; }],
      ['cards[0].fsrs', (b) => { delete b.cards[0].fsrs.stability; }],
      ['cards[0].fsrs', (b) => { b.cards[0].due += 1; }],
      ['cards[0].id', (b) => { b.cards[0].id = 'c|other'; }],
      ['cards should be free of duplicates', (b) => { b.cards.push(b.cards[0]); }],
      ['progress[0].stage', (b) => { b.progress[0].stage = 'mastered'; }],
      ['progress[0].courseId', (b) => { b.courses = []; b.cards = []; b.logs = []; }],
      ['children[0].children[0].uci', (b) => { b.courses[0].chapters[0].children[0].children[0].uci = 5; }],
      ['choices', (b) => { b.courses[0].choices = { k: 'e4' }; }],
    ];
    for (const [message, edit] of damage) {
      const broken = JSON.parse(json);
      edit(broken);
      await expect(api.importBackup(JSON.stringify(broken)), message).rejects.toThrow(message);
    }
    for (const text of ['', 'null', '[]', '{}', json.slice(0, json.length / 2)]) {
      await expect(api.importBackup(text)).rejects.toThrow('Nothing was changed');
    }
    expect(await snapshot()).toEqual(before);
  });

  it('keeps the old data if writing fails part-way', async () => {
    await learn(first, T0);
    const json = await api.exportBackup();
    const before = await snapshot();
    const spy = vi.spyOn(db.runs, 'bulkAdd').mockImplementation(() => { throw new Error('disk full'); });
    await expect(api.importBackup(json)).rejects.toThrow('disk full');
    spy.mockRestore();
    expect(await snapshot()).toEqual(before);
  });
});

it('requestPersistence is false where storage cannot be persisted', async () => {
  expect(await api.requestPersistence()).toBe(false);
});
