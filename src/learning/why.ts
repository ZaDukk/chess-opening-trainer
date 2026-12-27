import type { Line } from '../domain/types';

/** Shorter comments rarely hold a reason worth recalling. */
const MIN_REASON = 30;

/**
 * Steps where the learner is asked for the idea before reading it: new moves of theirs that the author
 * explains, at most two a line so it stays occasional.
 */
export function whyPrompts(line: Line): number[] {
  const explained = line.steps.flatMap((s, i) => (s.by === 'learner' && i >= line.newFrom && (s.comment?.length ?? 0) >= MIN_REASON ? [i] : []));
  return explained.length <= 2 ? explained : [explained[0]!, explained.at(-1)!];
}
