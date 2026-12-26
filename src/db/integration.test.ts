import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { extractLines } from '../chess';
import type { SessionMode } from '../domain/contracts';
import type { Line } from '../domain/types';
import { createCourse, parseStudy } from '../import';
import { reduceSession, startSession } from '../learning';
import * as store from './index';

const MIN = 60_000;
const PGN = `[Event "Test: One"]
[Result "*"]

1. e4 c5 2. Nf3 (2. c3 d5 { Hit the centre. } 3. exd5 Qxd5) 2... Nc6 { Develops. } 3. d4 cxd4 4. Nxd4 g6 *

[Event "Test: Two"]
[Result "*"]

1. Nf3 c5 2. e4 Nc6 3. Bb5 g6 *
`;

/** Plays a whole run perfectly through the real session, saving every effect. */
async function perfectRun(line: Line, mode: SessionMode, now: number, autoUntil = 0) {
  let state = startSession(line, mode, { autoUntil });
  while (state.phase !== 'done') {
    const next = reduceSession(state, state.phase === 'await' ? { type: 'play', uci: line.steps[state.ply]!.uci } : { type: 'advance' });
    state = next.state;
    for (const effect of next.effects) await store.recordEffect(line.courseId, effect, now);
  }
}

it('goes from a PGN to a finished drill, a backup and a re-import', async () => {
  const course = createCourse(parseStudy(PGN, { type: 'pgn' }), 'black');
  await store.saveCourse(course);
  const lines = extractLines(course);
  expect(lines).toHaveLength(3);

  const start = Date.now() - 30 * 24 * 60 * MIN;
  for (let round = 0; round < 3; round++) {
    for (const [i, line] of lines.entries()) await perfectRun(line, 'recall', start + (round * 3 + i) * MIN);
  }
  expect(await store.stats(course.id)).toMatchObject({ lines: 3, drilling: 3, dueNow: (await store.getCards(course.id)).size });

  const queue = await store.drillQueue(course.id);
  for (const { line, autoUntil } of queue) await perfectRun(line, 'drill', Date.now(), autoUntil);
  expect((await store.stats(course.id)).dueNow).toBe(0);

  const json = await store.exportBackup();
  await store.importBackup(json);
  expect(await store.exportBackup()).toBe(json);
  await store.saveCourse({ ...createCourse(parseStudy(PGN, { type: 'pgn' }), 'black'), id: course.id });
  expect((await store.stats(course.id)).drilling).toBe(3);
});
