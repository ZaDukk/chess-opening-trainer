import type { Color, EngineLine, EngineScore, MoveVerdict, Verdict } from '../domain/types';

/**
 * The only place these are set. Centipawns lost against the engine's best move.
 * Loose on purpose: sound practical openings are often not the first choice.
 */
export const THRESHOLDS = {
  good: 30,
  playable: 80,
  doubtful: 150,
  /** A move that keeps at least this much for the mover is never 'bad'. */
  stillWinning: 100,
} as const;

/** At or below this, from the learner's side, a line has left them clearly worse. */
export const POOR_POSITION = -100;

/** Beyond this both moves are simply winning (or losing), so the gap means nothing. */
const DECIDED = 1000;

export const forMover = (score: EngineScore, mover: Color): number => (mover === 'white' ? score.cp : -score.cp);

export function verdictFor(loss: number, scoreForMover: number): Verdict {
  if (loss < THRESHOLDS.good) return 'good';
  if (loss < THRESHOLDS.playable) return 'playable';
  if (loss < THRESHOLDS.doubtful || scoreForMover >= THRESHOLDS.stillWinning) return 'doubtful';
  return 'bad';
}

export function judge(best: EngineLine, played: EngineScore, mover: Color): MoveVerdict {
  const clamp = (cp: number) => Math.max(-DECIDED, Math.min(DECIDED, cp));
  const scoreForMover = forMover(played, mover);
  const loss = Math.max(0, clamp(forMover(best.score, mover)) - clamp(scoreForMover));
  return { verdict: verdictFor(loss, scoreForMover), loss, scoreForMover, best };
}
