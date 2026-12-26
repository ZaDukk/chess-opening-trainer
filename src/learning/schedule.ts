import { dateChrono, defineScheduler, Rating } from 'ts-fsrs';
import {
  schedulerDesiredRetentionMiddleware, schedulerLearningStepsMiddleware, schedulerMaximumIntervalMiddleware,
  schedulerScheduledDaysMiddleware, schedulerStatsMiddleware,
} from 'ts-fsrs/middlewares';
import { FSRS7_DEFAULT_WEIGHTS, FSRS7Model } from 'ts-fsrs/models/fsrs-7';
import type { CardRecord, Hint, PosKey, ReviewLogRecord } from '../domain/types';

export const TARGET_RETENTION = 0.9;
const DAY = 86_400_000;

/**
 * ts-fsrs's DefaultScheduler is async, so the same parts are assembled here to keep this API synchronous.
 * Elapsed time is measured in fractional days: midnight and time zones play no part. No fuzzing middleware.
 */
const scheduler = defineScheduler({ model: FSRS7Model, chrono: dateChrono })
  .use(
    schedulerDesiredRetentionMiddleware, schedulerStatsMiddleware, schedulerScheduledDaysMiddleware,
    schedulerLearningStepsMiddleware, schedulerMaximumIntervalMiddleware,
  )
  .create({
    config: {
      weights: [...FSRS7_DEFAULT_WEIGHTS],
      fractionalDays: true,
      desiredRetention: TARGET_RETENTION,
      enableShortTerm: true,
      // A missed move comes back 10 minutes later; one correct recall moves it on to days.
      learningSteps: ['10m'],
      relearningSteps: ['10m'],
      allowModelOverride: false,
      maximumInterval: 365,
    },
  });

type FsrsCard = ReturnType<typeof scheduler.newCard>;

/** Indexed by FSRS state: new, learning, review, relearning. */
const STATUS = ['new', 'learning', 'review', 'learning'] as const;

/** ts-fsrs rejects the epoch itself as a date. */
const toDate = (ms: number) => new Date(ms || 1);

function pack(card: FsrsCard): Record<string, number> {
  const packed: Record<string, number> = {
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    state: card.state,
    reps: card.reps,
    lapses: card.lapses,
    learningStep: card.learningStep,
    scheduledDays: card.scheduledDays,
    dueAt: card.dueAt.getTime(),
  };
  if (card.lastReviewAt) packed.lastReviewAt = card.lastReviewAt.getTime();
  return packed;
}

/** Throws when a field is missing or out of range. */
function unpack(fsrs: Record<string, number>): FsrsCard {
  const num = (name: string, min: number, max = Number.MAX_SAFE_INTEGER, whole = false): number => {
    const value = fsrs[name];
    if (typeof value !== 'number' || !(value >= min && value <= max) || (whole && !Number.isInteger(value))) {
      throw new Error(`Invalid card data: ${name}`);
    }
    return value;
  };
  const state = num('state', 0, 3, true) as FsrsCard['state'];
  const floor = state === 0 ? 0 : Number.MIN_VALUE;
  return {
    stability: num('stability', floor),
    stabilityFast: num('stabilityFast', floor),
    difficulty: num('difficulty', floor, 10),
    state,
    scheduleStatus: STATUS[state],
    reps: num('reps', 0, undefined, true),
    lapses: num('lapses', 0, undefined, true),
    learningStep: num('learningStep', 0, undefined, true),
    scheduledDays: num('scheduledDays', 0),
    dueAt: toDate(num('dueAt', 0, 8.64e15)),
    lastReviewAt: state === 0 ? null : toDate(num('lastReviewAt', 0, 8.64e15)),
  } as FsrsCard;
}

/** Null when the stored scheduling data can be used, otherwise what is wrong with it. */
export function checkCard(card: CardRecord): string | null {
  try {
    unpack(card.fsrs);
    return card.due === card.fsrs.dueAt ? null : 'Invalid card data: due';
  } catch (error) {
    return error instanceof Error ? error.message : 'Invalid card data';
  }
}

export function newCard(courseId: string, key: PosKey, now: number): CardRecord {
  const fsrs = { ...pack(scheduler.newCard({ now: toDate(now) })), dueAt: now };
  return { id: `${courseId}|${key}`, courseId, key, fsrs, due: now, lapses: 0, createdAt: now };
}

export function applyAttempt(
  card: CardRecord, attempt: { correct: boolean; hint: Hint; playedUci: string }, now: number,
): { card: CardRecord; log: ReviewLogRecord } {
  const recalled = attempt.correct && attempt.hint === 'none';
  const graded = !recalled || card.due <= now;
  const log: ReviewLogRecord = {
    cardId: card.id, courseId: card.courseId, at: now,
    correct: attempt.correct, hint: attempt.hint, playedUci: attempt.playedUci, graded,
  };
  if (!graded) return { card, log };

  const before = unpack(card.fsrs);
  // If the device clock was moved back, treat no time as having passed rather than failing.
  if (before.lastReviewAt && before.lastReviewAt.getTime() > now) before.lastReviewAt = toDate(now);
  const { card: after } = scheduler.review({ card: before, grade: recalled ? Rating.Good : Rating.Again, now: toDate(now) });
  const fsrs = pack(after);
  return { card: { ...card, fsrs, due: fsrs.dueAt!, lapses: card.lapses + (recalled ? 0 : 1) }, log };
}

export function retrievability(card: CardRecord, now: number): number {
  const state = unpack(card.fsrs);
  if (!state.lastReviewAt) return 0;
  return scheduler.model.forgettingCurve(state, Math.max(0, now - state.lastReviewAt.getTime()) / DAY);
}
