import { extractLines } from '../chess';
import type { CourseStats, SessionEffect } from '../domain/contracts';
import type { CardRecord, Course, Line, LineProgress, PosKey, ReviewLogRecord } from '../domain/types';
import {
  applyAttempt, applyRecall, buildDrillQueue, computeStages, drillCards, isDue, learnerKeys, newCard, recallCounts,
  retrievability, unlockAnyway,
} from '../learning';
import { BACKUP_FORMAT, BACKUP_VERSION, parseBackup, type Backup } from './backup';
import { allTables, db } from './schema';

/** The same result saved twice within this time is a repeated call: nobody answers a position twice this fast. */
const REPEAT_MS = 500;

const cardId = (courseId: string, key: PosKey) => `${courseId}|${key}`;

/** Must run inside a transaction, or with data that can't change, so lines and rows agree. */
async function loadCourse(courseId: string) {
  const [course, rows, cardRows] = await Promise.all([
    db.courses.get(courseId),
    db.progress.where('courseId').equals(courseId).toArray(),
    db.cards.where('courseId').equals(courseId).toArray(),
  ]);
  const lines: Line[] = course ? extractLines(course) : [];
  return {
    lines,
    progress: computeStages(lines, new Map(rows.map((p) => [p.lineId, p]))),
    cards: new Map<PosKey, CardRecord>(cardRows.map((c) => [c.key, c])),
  };
}

const readCourse = (courseId: string) =>
  db.transaction('r', [db.courses, db.progress, db.cards], () => loadCourse(courseId));

export async function listCourses(): Promise<Course[]> {
  return (await db.courses.toArray()).sort((a, b) => a.importedAt - b.importedAt);
}

export async function getCourse(id: string): Promise<Course | undefined> {
  return db.courses.get(id);
}

export async function saveCourse(course: Course): Promise<void> {
  const lines = extractLines(course);
  await db.transaction('rw', [db.courses, db.progress, db.cards], async () => {
    const previous = await db.courses.get(course.id);
    await db.courses.put(course);
    if (!previous) return;

    // Rows for lines that disappeared are kept: they cost nothing and count again if the line comes back.
    const oldIds = new Set(extractLines(previous).map((line) => line.id));
    const cardIds = new Set(await db.cards.where('courseId').equals(course.id).primaryKeys());
    for (const line of lines) {
      const known = learnerKeys(line).every((key) => cardIds.has(cardId(course.id, key)));
      if (oldIds.has(line.id) || !known || (await db.progress.get([course.id, line.id]))) continue;
      await db.progress.add({ lineId: line.id, courseId: course.id, stage: 'drilling', cleanRecalls: 0, unlockedAt: Date.now() });
    }
  });
}

export async function deleteCourse(id: string): Promise<void> {
  await db.transaction('rw', allTables, async () => {
    await db.courses.delete(id);
    for (const table of [db.cards, db.logs, db.progress, db.runs]) await table.where('courseId').equals(id).delete();
  });
}

export async function getProgress(courseId: string): Promise<Map<string, LineProgress>> {
  return (await readCourse(courseId)).progress;
}

export async function getCards(courseId: string): Promise<Map<PosKey, CardRecord>> {
  const rows = await db.cards.where('courseId').equals(courseId).toArray();
  return new Map(rows.map((c) => [c.key, c]));
}

export async function recordEffect(courseId: string, effect: SessionEffect, now: number = Date.now()): Promise<void> {
  await db.transaction('rw', allTables, async () => {
    if ((await db.courses.where('id').equals(courseId).count()) === 0) throw new Error('This course no longer exists.');
    if (effect.type === 'attempt') await recordAttempt(courseId, effect, now);
    else await recordFinish(courseId, effect, now);
  });
}

async function recordAttempt(courseId: string, effect: Extract<SessionEffect, { type: 'attempt' }>, now: number) {
  const id = cardId(courseId, effect.key);
  const recent = await db.logs.where('[cardId+at]').between([id, now - REPEAT_MS], [id, now], false, true).toArray();
  const repeated = recent.some((l) => l.correct === effect.correct && l.hint === effect.hint && l.playedUci === effect.playedUci);
  if (repeated) return;
  const before = (await db.cards.get(id)) ?? newCard(courseId, effect.key, now);
  const { card, log } = applyAttempt(before, effect, now);
  await db.cards.put(card);
  await db.logs.add(log);
}

async function recordFinish(courseId: string, effect: Extract<SessionEffect, { type: 'finished' }>, now: number) {
  const { lineId, mode, clean } = effect;
  const runs = await db.runs.where('courseId').equals(courseId).reverse().sortBy('id');
  const last = runs[0];
  if (last && last.lineId === lineId && last.mode === mode && last.clean === clean && now >= last.at && now - last.at < REPEAT_MS) return;

  const before: LineProgress =
    (await db.progress.get([courseId, lineId])) ?? { lineId, courseId, stage: 'available', cleanRecalls: 0 };
  const lastCounted = runs.findIndex((r) => r.lineId === lineId && r.counted);
  const otherLineSince = runs.slice(0, lastCounted === -1 ? undefined : lastCounted).some((r) => r.lineId !== lineId);
  const counted = mode === 'recall' && clean && before.stage !== 'drilling' && recallCounts(before, now, otherLineSince);

  let after = before;
  if (mode === 'recall') after = applyRecall(before, clean, now, otherLineSince);
  else if (before.stage !== 'drilling') after = { ...before, stage: 'learning' };

  await db.progress.put(after);
  await db.runs.add({ courseId, lineId, mode, clean, counted, at: now });
}

export async function unlockLine(courseId: string, lineId: string): Promise<void> {
  await db.transaction('rw', [db.courses, db.progress, db.cards], async () => {
    const current = (await loadCourse(courseId)).progress.get(lineId);
    if (!current) throw new Error('This line is no longer in the course.');
    await db.progress.put(unlockAnyway(current, Date.now()));
  });
}

export async function drillQueue(courseId: string, max?: number): Promise<{ line: Line; autoUntil: number }[]> {
  const { lines, progress, cards } = await readCourse(courseId);
  return buildDrillQueue(lines, progress, cards, Date.now(), max);
}

export async function stats(courseId: string): Promise<CourseStats> {
  const { lines, progress, cards } = await readCourse(courseId);
  const now = Date.now();
  const stages = [...progress.values()].map((p) => p.stage);
  const pool = [...drillCards(lines, progress, cards).values()];
  const result: CourseStats = {
    lines: lines.length,
    drilling: stages.filter((s) => s === 'drilling').length,
    learning: stages.filter((s) => s === 'learning').length,
    dueNow: pool.filter((c) => isDue(c, now)).length,
  };
  const later = pool.filter((c) => !isDue(c, now)).map((c) => c.due);
  if (later.length > 0) result.nextDue = Math.min(...later);
  if (pool.length > 0) result.averageRecall = pool.reduce((sum, c) => sum + retrievability(c, now), 0) / pool.length;
  return result;
}

/** Not in StoreApi: raw answers for the daily summary, oldest first. */
export async function getReviewLogs(since: number, courseId?: string): Promise<ReviewLogRecord[]> {
  const logs = await db.logs.where('at').aboveOrEqual(since).toArray();
  return courseId === undefined ? logs : logs.filter((l) => l.courseId === courseId);
}

export async function exportBackup(): Promise<string> {
  const backup = await db.transaction('r', allTables, async (): Promise<Backup> => ({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    courses: await db.courses.toArray(),
    cards: await db.cards.toArray(),
    logs: await db.logs.toArray(),
    progress: await db.progress.toArray(),
    runs: await db.runs.toArray(),
  }));
  return JSON.stringify(backup);
}

export async function importBackup(json: string): Promise<{ courses: number }> {
  const backup = parseBackup(json);
  await db.transaction('rw', allTables, async () => {
    for (const table of allTables) await table.clear();
    await db.courses.bulkAdd(backup.courses);
    await db.cards.bulkAdd(backup.cards);
    await db.logs.bulkAdd(backup.logs);
    await db.progress.bulkAdd(backup.progress);
    await db.runs.bulkAdd(backup.runs);
  });
  return { courses: backup.courses.length };
}

export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}
