import type { ReviewLogRecord } from '../domain/types';

export interface DailySummary {
  /** First answers given today, practice included. */
  answered: number;
  /** Correct without a hint. */
  recalled: number;
  /** Correct, unaided, and due at the time: the ones worth rewarding, because they can't be farmed. */
  recalledWhenDue: number;
  /** Wrong or hinted. */
  missed: number;
  /** Different positions answered. */
  positions: number;
  /** recalled / answered; undefined on a day with no answers. */
  accuracy?: number;
}

/** Start of the learner's day. `tzOffsetMinutes` is `new Date().getTimezoneOffset()`. */
export function dayStart(now: number, tzOffsetMinutes: number): number {
  const offset = tzOffsetMinutes * 60_000;
  return Math.floor((now - offset) / 86_400_000) * 86_400_000 + offset;
}

export function dailySummary(logs: Iterable<ReviewLogRecord>, now: number, tzOffsetMinutes: number): DailySummary {
  const start = dayStart(now, tzOffsetMinutes);
  const today = [...logs].filter((log) => log.at >= start && log.at <= now);
  const recalled = today.filter((log) => log.correct && log.hint === 'none');
  const summary: DailySummary = {
    answered: today.length,
    recalled: recalled.length,
    recalledWhenDue: recalled.filter((log) => log.graded).length,
    missed: today.length - recalled.length,
    positions: new Set(today.map((log) => log.cardId)).size,
  };
  if (today.length > 0) summary.accuracy = recalled.length / today.length;
  return summary;
}
