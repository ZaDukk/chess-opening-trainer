/** Shared data model. Owned by the integrator: agents propose changes, they don't edit it. */

export type Color = 'white' | 'black';

/**
 * Normalised position: the first four FEN fields, with the en passant square kept only
 * when a capture is legal. Transpositions share a key.
 */
export type PosKey = string;

export type ShapeColor = 'green' | 'red' | 'yellow' | 'blue';
export interface Shape {
  orig: string;
  /** Absent for a highlighted square. */
  dest?: string;
  color: ShapeColor;
}

export interface MoveNode {
  /** Path of UCI moves from the chapter root joined by spaces. Unique within a chapter. */
  id: string;
  san: string;
  uci: string;
  fenAfter: string;
  keyAfter: PosKey;
  /** Author's text, stripped of [%...] commands. Undefined when the study says nothing. */
  comment?: string;
  /** The learner's own words. Kept apart so the author's comment is never overwritten. */
  note?: string;
  /** True when the learner added this move. */
  userAdded?: boolean;
  nags: number[];
  shapes: Shape[];
  /** First child is the author's main line. */
  children: MoveNode[];
}

/**
 * `theory` chapters are trained by default. `exercise` chapters start from a set position and are
 * trained only when the learner includes them. `game` and `text` chapters can only be read.
 */
export type ChapterKind = 'theory' | 'game' | 'exercise' | 'text';

export interface Chapter {
  id: string;
  name: string;
  kind: ChapterKind;
  /** Whether its lines are part of the course. Parked chapters keep their content. */
  included: boolean;
  orientation: Color;
  startFen: string;
  startKey: PosKey;
  intro?: string;
  introShapes: Shape[];
  children: MoveNode[];
  url?: string;
}

export interface CourseSource {
  type: 'lichess' | 'pgn';
  studyId?: string;
  url?: string;
  authors: string[];
}

/** A step on the learning path. Chapters are learned in this order. */
export interface PathSection {
  title: string;
  about?: string;
  chapterIds: string[];
}

export interface Course {
  id: string;
  title: string;
  source: CourseSource;
  side: Color;
  importedAt: number;
  chapters: Chapter[];
  /**
   * For positions where the study offers the learner several moves: the UCI moves to learn,
   * preferred first. Positions without an entry use the author's first non-discouraged move.
   */
  choices: Record<PosKey, string[]>;
  /** The learner's own chapter order. Affects only the order of lines, never which moves are learned. */
  sections?: PathSection[];
  /** Positions left to another course. Lines stop here, and nothing after them is trained. */
  skipped?: PosKey[];
}

/** A learner position where the study gives more than one move. */
export interface Decision {
  key: PosKey;
  fen: string;
  /** Moves leading here, in SAN. */
  path: string[];
  options: {
    uci: string;
    san: string;
    comment?: string;
    nags: number[];
    /** Marked ?, ?? or ?! by the author, or advised against in the comment. */
    discouraged: boolean;
  }[];
  /** UCI of the default pick. */
  suggested: string;
}

export interface LineStep {
  nodeId: string;
  fenBefore: string;
  keyBefore: PosKey;
  fenAfter: string;
  san: string;
  uci: string;
  by: 'learner' | 'opponent';
  comment?: string;
  /** The learner's own note on this move. */
  note?: string;
  shapes: Shape[];
  nags: number[];
  /** Every UCI move accepted here (learner steps only); includes `uci`. */
  accepted: string[];
}

/** One root-to-leaf variation. It always ends on a learner move. */
export interface Line {
  /** Hash of course, start position and UCI moves: stable across re-imports. */
  id: string;
  courseId: string;
  chapterId: string;
  /** Short label, e.g. "9. f3 d5". */
  name: string;
  startFen: string;
  steps: LineStep[];
  /** Index of the first step not already shown by an earlier line in course order. */
  newFrom: number;
  /**
   * Opponent replies after the last learner move that carry a comment or note. Nothing to play,
   * but the text is often the verdict on the whole line, so show it once the line is done.
   */
  epilogues?: { nodeId: string; san: string; uci: string; fenAfter: string; comment?: string; note?: string }[];
}

export interface EngineScore {
  /** Centipawns from White's point of view. Mates are ±(100000 - plies). */
  cp: number;
  mate?: number;
}
export interface EngineLine {
  score: EngineScore;
  uci: string;
  san: string;
  pvSan: string[];
  depth: number;
}

export type Verdict = 'good' | 'playable' | 'doubtful' | 'bad';
export interface MoveVerdict {
  verdict: Verdict;
  /** Centipawns given up against the best move, from the mover's side. Never negative. */
  loss: number;
  /** Score after the move, from the mover's side. */
  scoreForMover: number;
  best: EngineLine;
}
export interface Finding extends MoveVerdict {
  chapterId: string;
  nodeId: string;
  fenBefore: string;
  san: string;
  /**
   * The move is fine in itself, but the line has already gone wrong: the learner stands clearly
   * worse here. Set on the first such move of a stretch; `verdict` still describes the move.
   */
  poorPosition?: true;
}

/** How much help the learner had. Only 'none' counts as recall. */
export type Hint = 'none' | 'text' | 'arrow';

export interface CardRecord {
  /** `${courseId}|${posKey}` */
  id: string;
  courseId: string;
  key: PosKey;
  /** Serialised ts-fsrs card: dates as epoch ms. */
  fsrs: Record<string, number>;
  due: number;
  lapses: number;
  createdAt: number;
}

export interface ReviewLogRecord {
  id?: number;
  cardId: string;
  courseId: string;
  at: number;
  correct: boolean;
  hint: Hint;
  playedUci: string;
  /** False when the card was not due: logged as practice, schedule untouched. */
  graded: boolean;
}

export type LineStage = 'locked' | 'available' | 'learning' | 'drilling';
export interface LineProgress {
  lineId: string;
  courseId: string;
  stage: LineStage;
  /** Unaided, mistake-free run-throughs that count towards unlocking (0-3). */
  cleanRecalls: number;
  lastCleanAt?: number;
  unlockedAt?: number;
  /**
   * Set when a learned line grew: the steps before this index stay in the drill pool while the
   * learner works on the rest. Ignored once the line is 'drilling'.
   */
  knownUntil?: number;
}
