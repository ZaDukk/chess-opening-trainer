import { extractLines } from '../chess';
import type { CardRecord, Course, LineProgress, ReviewLogRecord } from '../domain/types';
import { checkCard } from '../learning';
import type { RunRecord } from './schema';

export const BACKUP_FORMAT = 'opening-trainer-backup';
export const BACKUP_VERSION = 1;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  courses: Course[];
  cards: CardRecord[];
  logs: ReviewLogRecord[];
  progress: LineProgress[];
  runs: RunRecord[];
}

type Check = (value: unknown, path: string) => void;

function fail(path: string, expected: string): never {
  throw new Error(`This backup is damaged (${path} should be ${expected}). Nothing was changed.`);
}

const text: Check = (v, path) => { if (typeof v !== 'string') fail(path, 'text'); };
const id: Check = (v, path) => { if (typeof v !== 'string' || v === '') fail(path, 'a non-empty id'); };
const bool: Check = (v, path) => { if (typeof v !== 'boolean') fail(path, 'true or false'); };
const number: Check = (v, path) => { if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'a number'); };
const count: Check = (v, path) => { if (!Number.isSafeInteger(v) || (v as number) < 0) fail(path, 'a whole number'); };
const rowId: Check = (v, path) => { if (!Number.isSafeInteger(v) || (v as number) < 1) fail(path, 'a row number'); };
const optional = (check: Check): Check => (v, path) => { if (v !== undefined) check(v, path); };
const oneOf = (...allowed: string[]): Check => (v, path) => {
  if (typeof v !== 'string' || !allowed.includes(v)) fail(path, `one of ${allowed.join(', ')}`);
};
const list = (check: Check): Check => (v, path) => {
  if (!Array.isArray(v)) fail(path, 'a list');
  v.forEach((item, i) => check(item, `${path}[${i}]`));
};
const mapOf = (check: Check): Check => (v, path) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'an object');
  for (const [key, item] of Object.entries(v)) check(item, `${path}.${key}`);
};
const object = (fields: Record<string, Check>): Check => (v, path) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'an object');
  for (const [name, check] of Object.entries(fields)) check((v as Record<string, unknown>)[name], `${path}.${name}`);
};

const color = oneOf('white', 'black');
const shapes = list(object({ orig: text, dest: optional(text), color: oneOf('green', 'red', 'yellow', 'blue') }));
const moveNode: Check = object({
  id, san: id, uci: id, fenAfter: id, keyAfter: id,
  comment: optional(text), note: optional(text), userAdded: optional(bool), nags: list(number), shapes,
  children: (v, path) => list(moveNode)(v, path),
});
const course = object({
  id, title: text, side: color, importedAt: number,
  source: object({ type: oneOf('lichess', 'pgn'), studyId: optional(text), url: optional(text), authors: list(text) }),
  chapters: list(object({
    id, name: text, kind: oneOf('theory', 'game', 'exercise', 'text'), included: bool, orientation: color,
    startFen: id, startKey: id, intro: optional(text), introShapes: shapes, children: list(moveNode), url: optional(text),
  })),
  choices: mapOf(list(id)),
  sections: optional(list(object({ title: text, about: optional(text), chapterIds: list(id) }))),
  skipped: optional(list(id)),
});
const card = object({ id, courseId: id, key: id, fsrs: mapOf(number), due: number, lapses: count, createdAt: number });
const log = object({
  id: rowId, cardId: id, courseId: id, at: number, correct: bool, hint: oneOf('none', 'text', 'arrow'), playedUci: text, graded: bool,
});
const progress = object({
  lineId: id, courseId: id, stage: oneOf('locked', 'available', 'learning', 'drilling'),
  cleanRecalls: (v, path) => { if (![0, 1, 2, 3].includes(v as number)) fail(path, '0 to 3'); },
  lastCleanAt: optional(number), unlockedAt: optional(number), knownUntil: optional(count),
});
const run = object({
  id: rowId, courseId: id, lineId: id, mode: oneOf('watch', 'guided', 'recall', 'drill'), clean: bool, counted: bool, at: number,
});

function unique<T>(rows: T[], keyOf: (row: T) => unknown, path: string) {
  if (new Set(rows.map(keyOf)).size !== rows.length) fail(path, 'free of duplicates');
}

/** Checks everything and throws a plain-English error on the first problem. */
export function parseBackup(json: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('This file is not a backup, or it is incomplete. Nothing was changed.');
  }
  const header = (data ?? {}) as Partial<Record<keyof Backup, unknown>>;
  if (header.format !== BACKUP_FORMAT) throw new Error('This file is not an Opening Trainer backup. Nothing was changed.');
  if (typeof header.version === 'number' && header.version > BACKUP_VERSION) {
    throw new Error('This backup was made by a newer version of the app. Update the app, then try again. Nothing was changed.');
  }
  if (header.version !== BACKUP_VERSION) fail('version', String(BACKUP_VERSION));
  object({ courses: list(course), cards: list(card), logs: list(log), progress: list(progress), runs: list(run) })(data, 'backup');
  const backup = data as Backup;

  unique(backup.courses, (c) => c.id, 'courses');
  unique(backup.cards, (c) => c.id, 'cards');
  unique(backup.logs, (l) => l.id, 'logs');
  unique(backup.progress, (p) => JSON.stringify([p.courseId, p.lineId]), 'progress');
  unique(backup.runs, (r) => r.id, 'runs');

  const courseIds = new Set(backup.courses.map((c) => c.id));
  for (const table of ['cards', 'logs', 'progress', 'runs'] as const) {
    backup[table].forEach((row, i) => {
      if (!courseIds.has(row.courseId)) fail(`${table}[${i}].courseId`, 'a course in this backup');
    });
  }
  backup.cards.forEach((c, i) => {
    if (c.id !== `${c.courseId}|${c.key}`) fail(`cards[${i}].id`, 'made of its course and position');
    if (checkCard(c)) fail(`cards[${i}].fsrs`, 'valid scheduling data');
  });
  const cardIds = new Set(backup.cards.map((c) => c.id));
  backup.logs.forEach((l, i) => { if (!cardIds.has(l.cardId)) fail(`logs[${i}].cardId`, 'a card in this backup'); });
  backup.courses.forEach((c, i) => {
    try {
      extractLines(c);
    } catch {
      fail(`courses[${i}]`, 'a course with playable lines');
    }
  });
  return backup;
}
