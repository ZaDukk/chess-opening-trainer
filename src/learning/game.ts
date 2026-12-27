import type { ReviewLogRecord } from '../domain/types';

/** Only a due move recalled unaided earns XP, so repeating easy moves is worth nothing. */
export const XP_PER_RECALL = 10;
/** One missed day in any seven doesn't break a streak. */
export const REST_EVERY = 7;

export const earnsXp = (log: ReviewLogRecord) => log.graded && log.correct && log.hint === 'none';

/** Reaching level n takes 50 * n * (n - 1) XP: 100 for level 2, 300 for level 3, 600 for level 4. */
export const xpForLevel = (level: number) => 50 * level * (level - 1);

export interface GameState {
  xp: number;
  xpToday: number;
  level: number;
  /** XP at which this level began and the next one starts. */
  levelFrom: number;
  levelTo: number;
  /** Days practised in the current streak. Rest days aren't counted. */
  streak: number;
  /** Nothing answered yet today, but the streak is still alive. */
  streakWaiting: boolean;
  /** Oldest first, ending today. */
  week: ('done' | 'rest' | 'none')[];
}

/** `dayOf` numbers the learner's local days, so daylight saving is the caller's business. */
export function gameState(logs: Iterable<ReviewLogRecord>, now: number, dayOf: (at: number) => number): GameState {
  const today = dayOf(now);
  const active = new Set<number>();
  let xp = 0;
  let xpToday = 0;
  for (const log of logs) {
    if (log.at > now) continue;
    const day = dayOf(log.at);
    active.add(day);
    if (!earnsXp(log)) continue;
    xp += XP_PER_RECALL;
    if (day === today) xpToday += XP_PER_RECALL;
  }

  const rested = new Set<number>();
  let streak = active.has(today) ? 1 : 0;
  let lastRest = Infinity;
  for (let day = today - 1; ; day--) {
    if (active.has(day)) streak++;
    else if (lastRest - day >= REST_EVERY && active.has(day - 1)) {
      rested.add(day);
      lastRest = day;
    } else break;
  }

  let level = 1;
  while (xp >= xpForLevel(level + 1)) level++;
  return {
    xp, xpToday, level, levelFrom: xpForLevel(level), levelTo: xpForLevel(level + 1),
    streak, streakWaiting: streak > 0 && !active.has(today),
    week: Array.from({ length: 7 }, (_, i) => today - 6 + i).map((d) => (active.has(d) ? 'done' : rested.has(d) ? 'rest' : 'none')),
  };
}

/** Clean answers in a row that clear a trouble spot. */
export const CLEAR_AFTER = 3;
const RECENT = 6;

/** Cards missed or hinted recently and not yet put right, worst first. `logs` are oldest first. */
export function troubleSpots(logs: Iterable<ReviewLogRecord>): string[] {
  const byCard = new Map<string, boolean[]>();
  for (const log of logs) byCard.set(log.cardId, [...(byCard.get(log.cardId) ?? []), log.correct && log.hint === 'none']);
  return [...byCard]
    .map(([id, answers]) => ({ id, misses: answers.slice(-RECENT).filter((ok) => !ok).length, fixed: answers.slice(-CLEAR_AFTER).every(Boolean) }))
    .filter((c) => c.misses > 0 && !c.fixed)
    .sort((a, b) => b.misses - a.misses)
    .map((c) => c.id);
}
