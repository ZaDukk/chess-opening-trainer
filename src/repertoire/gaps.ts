import { playMove } from '../chess';
import type { PosKey } from '../domain/types';
import type { CourseLines } from './conflicts';

export interface Popularity { uci: string; san: string; games: number }
export interface Gap {
  fen: string;
  path: string[];
  uci: string;
  san: string;
  /** Share of games in this repertoire that reach the move, 0 to 1. */
  share: number;
  /** Where to add an answer. */
  courseId: string;
  chapterId: string;
  nodeId: string | null;
}

interface Spot { fen: string; path: string[]; courseId: string; chapterId: string; nodeId: string | null; replies: Set<string> }

/** Below this many games a percentage means little. */
const MIN_GAMES = 50;

/**
 * Opponent moves the repertoire has no answer to, most common first. Looks at the positions met most
 * often until `maxLookups` runs out. Where a line ends is not a gap: only positions with some answer count.
 */
export async function findGaps(
  entries: CourseLines[],
  lookup: (fen: string) => Promise<Popularity[]>,
  opts: { minShare?: number; maxLookups?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<Gap[]> {
  const { minShare = 0.01, maxLookups = 40, onProgress } = opts;
  const spots = new Map<PosKey, Spot>();
  /** From a position with a learner move, the opponent positions that follow each answer. */
  const answers = new Map<PosKey, Set<PosKey>>();
  const reach = new Map<PosKey, number>();
  for (const { course, lines } of entries) {
    for (const line of lines) {
      line.steps.forEach((step, i) => {
        const before = line.steps[i - 1];
        if (step.by === 'learner') {
          const next = answers.get(step.keyBefore) ?? new Set();
          answers.set(step.keyBefore, next);
          const after = line.steps[i + 1];
          if (after) next.add(after.keyBefore);
          if (i === 0 && after) reach.set(after.keyBefore, 1);
          return;
        }
        let spot = spots.get(step.keyBefore);
        if (!spot) {
          spot = { fen: step.fenBefore, path: line.steps.slice(0, i).map((s) => s.san), courseId: course.id, chapterId: line.chapterId, nodeId: before?.nodeId ?? null, replies: new Set() };
          spots.set(step.keyBefore, spot);
        }
        spot.replies.add(step.uci);
        // The opponent's very first move picks the opening, so what follows it counts as every game.
        const next = line.steps[i + 1];
        if (i === 0 && next) reach.set(`first|${next.keyBefore}`, 1);
      });
    }
  }
  for (const [key] of [...reach]) {
    if (!key.startsWith('first|')) continue;
    reach.delete(key);
    for (const next of answers.get(key.slice(6)) ?? []) reach.set(next, 1);
  }

  const gaps = new Map<string, Gap>();
  const done = new Set<PosKey>();
  while (done.size < maxLookups) {
    const waiting = [...reach].filter(([key, share]) => !done.has(key) && share >= minShare && spots.has(key));
    const [next] = waiting.sort((a, b) => b[1] - a[1]);
    if (!next) break;
    onProgress?.(done.size, Math.min(maxLookups, done.size + waiting.length));
    const [key, share] = next;
    done.add(key);
    const spot = spots.get(key)!;
    const moves = await lookup(spot.fen);
    const total = moves.reduce((sum, m) => sum + m.games, 0);
    if (total < MIN_GAMES) continue;
    for (const move of moves) {
      const played = playMove(spot.fen, move.uci);
      if (!played) continue;
      const here = share * (move.games / total);
      // Another move order may lead to a position that is answered.
      if (spot.replies.has(played.uci) || answers.has(played.keyAfter)) {
        for (const after of answers.get(played.keyAfter) ?? []) if (!done.has(after)) reach.set(after, Math.min(1, (reach.get(after) ?? 0) + here));
      } else if (here >= minShare) {
        const { replies: _replies, ...at } = spot;
        gaps.set(`${key}|${played.uci}`, { ...at, uci: played.uci, san: played.san, share: here });
      }
    }
  }
  return [...gaps.values()].sort((a, b) => b.share - a.share);
}
