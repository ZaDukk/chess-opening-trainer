import Dexie, { type EntityTable, type Table } from 'dexie';
import type { SessionMode } from '../domain/contracts';
import type { CardRecord, Course, LineProgress, ReviewLogRecord } from '../domain/types';

/** One finished run through a line. Needed to tell whether another line came between two recalls. */
export interface RunRecord {
  id?: number;
  courseId: string;
  lineId: string;
  mode: SessionMode;
  clean: boolean;
  /** True when this recall moved the line closer to unlocking. */
  counted: boolean;
  at: number;
}

class TrainerDb extends Dexie {
  courses!: EntityTable<Course, 'id'>;
  cards!: EntityTable<CardRecord, 'id'>;
  logs!: EntityTable<ReviewLogRecord, 'id'>;
  progress!: Table<LineProgress, [courseId: string, lineId: string]>;
  runs!: EntityTable<RunRecord, 'id'>;

  constructor() {
    super('opening-trainer');
    // Never edit a released version: add this.version(2) with an upgrade function.
    this.version(1).stores({
      courses: 'id',
      cards: 'id, courseId',
      logs: '++id, courseId, at, [cardId+at]',
      progress: '[courseId+lineId], courseId',
      runs: '++id, courseId',
    });
  }
}

export const db = new TrainerDb();
export const allTables = [db.courses, db.cards, db.logs, db.progress, db.runs];
