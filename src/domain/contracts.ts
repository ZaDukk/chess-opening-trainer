/**
 * What each area provides to the others. Owned by the integrator.
 * Each area's index.ts exports values with exactly these names and types.
 */
import type {
  CardRecord, Chapter, Color, Course, CourseSource, Decision, EngineLine, Finding, Hint, Line, LineProgress, MoveNode, MoveVerdict, PosKey, ReviewLogRecord,
} from './types';

/* ---------- src/import and src/chess (chess-import agent) ---------- */

export type ImportErrorCode = 'bad-link' | 'restricted' | 'not-found' | 'rate-limited' | 'network' | 'bad-pgn';
/** `import/index.ts` exports a class ImportError extends Error with this shape. */
export interface ImportErrorShape { name: 'ImportError'; code: ImportErrorCode; message: string }

export interface StudyRef { studyId: string; chapterId?: string }
export interface ParsedStudy {
  title: string;
  source: CourseSource;
  suggestedSide: Color;
  chapters: Chapter[];
  /** Plain-English notes, e.g. "Chapter X: 1 illegal move skipped". */
  warnings: string[];
}

export interface ImportApi {
  parseStudyRef(input: string): StudyRef | null;
  /** Rejects with ImportError. */
  fetchStudyPgn(ref: StudyRef, signal?: AbortSignal): Promise<string>;
  parseStudy(pgn: string, source: Omit<CourseSource, 'authors'>): ParsedStudy;
  createCourse(study: ParsedStudy, side: Color): Course;
}

export interface ChessApi {
  posKey(fen: string): PosKey;
  /** For Chessground: origin square to destination squares. */
  legalDests(fen: string): Map<string, string[]>;
  turnOf(fen: string): Color;
  isCheck(fen: string): boolean;
  /** Null when illegal. Castling accepts e1g1 and e1h1 forms and returns the e1g1 form. */
  playMove(fen: string, uci: string): { san: string; uci: string; fenAfter: string; keyAfter: PosKey } | null;
  /** True when from-to is a pawn promotion. */
  needsPromotion(fen: string, orig: string, dest: string): boolean;

  findDecisions(course: Course): Decision[];
  /** Included theory and exercise chapters only, honouring `choices`; unique lines in teaching order (main lines first). */
  extractLines(course: Course): Line[];
  /** Returns a new course. Adding a move that exists only updates its note. */
  addMove(course: Course, chapterId: string, parentId: string | null, uci: string, note?: string): { course: Course; nodeId: string };
  /** The learner's own note; empty text removes it. The author's comment is never changed. */
  setNote(course: Course, chapterId: string, nodeId: string, note: string): Course;
  /** Removes the node and everything after it. */
  removeMove(course: Course, chapterId: string, nodeId: string): Course;
  findNode(chapter: Chapter, nodeId: string): MoveNode | null;
}

/* ---------- src/engine (chess-import agent) ---------- */

export interface EngineApi {
  /** Loads Stockfish on first use. Aborting rejects with an AbortError. */
  analyse(fen: string, opts?: { nodes?: number; multiPv?: number; signal?: AbortSignal }): Promise<EngineLine[]>;
  /** Judges a move against the engine's best. */
  judgeMove(fen: string, uci: string, opts?: { nodes?: number; signal?: AbortSignal }): Promise<MoveVerdict>;
  /** Checks each learner move being taught; returns doubtful and bad ones, and the start of any stretch where the learner stands clearly worse (`poorPosition`). All are rechecked deeper. */
  scanCourse(course: Course, opts?: { onProgress?: (done: number, total: number) => void; signal?: AbortSignal }): Promise<Finding[]>;
  dispose(): void;
}

/* ---------- src/learning (learning-engine agent): pure, no I/O, clock passed in ---------- */

/**
 * watch:  learner steps through with explanations.
 * guided: learner plays each move with fading help (arrow, then text).
 * recall: unaided; a clean run counts towards unlocking.
 * drill:  spaced review of unlocked lines.
 */
export type SessionMode = 'watch' | 'guided' | 'recall' | 'drill';

export interface SessionState {
  mode: SessionMode;
  line: Line;
  /** Index into line.steps of the step about to be played. Equals steps.length when done. */
  ply: number;
  phase:
    | 'opponent' // UI animates the opponent's move, then sends 'advance'
    | 'await' // learner to move
    | 'explain' // just-played learner move is shown with its comment; 'advance' continues
    | 'correction' // wrong move: show the right move and reason; 'retry' puts the learner back before it
    | 'done';
  hint: Hint;
  /** Wrong move most recently played, while in 'correction'. */
  wrongUci?: string;
  /** Step indexes missed at least once in this run. */
  missed: number[];
  /** Step indexes where a hint was used in this run. */
  hinted: number[];
  /** Steps before this index are auto-played (long, well-known prefixes in drill). */
  autoUntil: number;
}

export type SessionEvent =
  | { type: 'advance' }
  | { type: 'play'; uci: string }
  | { type: 'hint' } // none -> text -> arrow
  | { type: 'retry' };

export type SessionEffect =
  /** First attempt at a learner position in this run. The store decides whether it is graded. */
  | { type: 'attempt'; key: PosKey; correct: boolean; hint: Hint; playedUci: string }
  /** Sent once, on entering 'done'. */
  | { type: 'finished'; lineId: string; mode: SessionMode; clean: boolean };

export interface LearningApi {
  startSession(line: Line, mode: SessionMode, opts?: { autoUntil?: number }): SessionState;
  reduceSession(state: SessionState, event: SessionEvent): { state: SessionState; effects: SessionEffect[] };

  newCard(courseId: string, key: PosKey, now: number): CardRecord;
  /**
   * Correct + due -> grade; correct + not due -> practice only (schedule untouched); wrong -> always a lapse.
   * Any hint counts as wrong for scheduling.
   */
  applyAttempt(card: CardRecord, attempt: { correct: boolean; hint: Hint; playedUci: string }, now: number): { card: CardRecord; log: ReviewLogRecord };
  /** 0-1: probability of recall now. */
  retrievability(card: CardRecord, now: number): number;

  /** Three clean recalls unlock drilling. A recall counts only if another line was finished, or 10 minutes passed, since the last one that counted. */
  applyRecall(progress: LineProgress, clean: boolean, now: number, otherLineSince: boolean): LineProgress;
  /** Recommended path: the first unlearned line in each chapter, plus everything already started. Override with unlockAnyway. */
  computeStages(lines: Line[], progress: Map<string, LineProgress>): Map<string, LineProgress>;
  unlockAnyway(progress: LineProgress, now: number): LineProgress;

  /** Fewest unlocked lines that cover the due cards, interleaved so neighbours differ in chapter where possible. */
  buildDrillQueue(lines: Line[], progress: Map<string, LineProgress>, cards: Map<PosKey, CardRecord>, now: number, max?: number): { line: Line; autoUntil: number }[];
}

/* ---------- src/db (learning-engine agent) ---------- */

export interface CourseStats { lines: number; drilling: number; learning: number; dueNow: number; nextDue?: number; averageRecall?: number }

export interface StoreApi {
  listCourses(): Promise<Course[]>;
  getCourse(id: string): Promise<Course | undefined>;
  /**
   * Re-saving a course keeps progress for lines and positions that still exist. A learned line that
   * grew keeps its known part in the drill pool; a position whose answer changed starts afresh.
   */
  saveCourse(course: Course): Promise<void>;
  /** Edits the stored course, not a copy that may be out of date. Rejects if it was deleted. Returns the saved course. */
  updateCourse(id: string, edit: (latest: Course) => Course): Promise<Course>;
  deleteCourse(id: string): Promise<void>;
  /** Stages for every current line of the course. */
  getProgress(courseId: string): Promise<Map<string, LineProgress>>;
  getCards(courseId: string): Promise<Map<PosKey, CardRecord>>;
  /** Persists one session effect in a transaction. Cards are created on first unaided recall or drill attempt. */
  recordEffect(courseId: string, effect: SessionEffect, now?: number): Promise<void>;
  unlockLine(courseId: string, lineId: string): Promise<void>;
  drillQueue(courseId: string, max?: number): Promise<{ line: Line; autoUntil: number }[]>;
  survivalQueue(courseId: string): Promise<{ line: Line; autoUntil: number }[]>;
  troubleQueue(courseId: string, max?: number): Promise<{ line: Line; autoUntil: number; spots: PosKey[] }[]>;
  stats(courseId: string): Promise<CourseStats>;
  /** Reviews since a time, oldest first, for one course or all. */
  getReviewLogs(since: number, courseId?: string): Promise<ReviewLogRecord[]>;
  exportBackup(): Promise<string>;
  /** Validates before writing. Replaces existing data only when the whole file is valid. */
  importBackup(json: string): Promise<{ courses: number }>;
  requestPersistence(): Promise<boolean>;
}
