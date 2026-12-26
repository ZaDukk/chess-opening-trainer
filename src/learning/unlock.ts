import type { Line, LineProgress } from '../domain/types';

export const RECALLS_TO_UNLOCK = 3;
export const RECALL_GAP_MS = 10 * 60_000;

/** Whether a clean recall now would count. Exported so the UI can tell the learner to try another line first. */
export function recallCounts(progress: LineProgress, now: number, otherLineSince: boolean): boolean {
  return progress.lastCleanAt === undefined || otherLineSince || now - progress.lastCleanAt >= RECALL_GAP_MS;
}

export function applyRecall(progress: LineProgress, clean: boolean, now: number, otherLineSince: boolean): LineProgress {
  if (progress.stage === 'drilling') return progress;
  const started: LineProgress = { ...progress, stage: 'learning' };
  if (!clean || !recallCounts(progress, now, otherLineSince)) return started;
  const cleanRecalls = Math.min(RECALLS_TO_UNLOCK, progress.cleanRecalls + 1);
  const counted: LineProgress = { ...started, cleanRecalls, lastCleanAt: now };
  return cleanRecalls < RECALLS_TO_UNLOCK ? counted : { ...counted, stage: 'drilling', unlockedAt: now };
}

export function computeStages(lines: Line[], progress: Map<string, LineProgress>): Map<string, LineProgress> {
  const result = new Map<string, LineProgress>();
  const chaptersWithNext = new Set<string>();
  for (const line of lines) {
    const p = progress.get(line.id) ?? { lineId: line.id, courseId: line.courseId, stage: 'locked', cleanRecalls: 0 };
    const isNext = p.stage !== 'drilling' && !chaptersWithNext.has(line.chapterId);
    if (isNext) chaptersWithNext.add(line.chapterId);
    const started = p.stage === 'learning' || p.stage === 'drilling';
    // unlockedAt on a line that isn't drilling means the learner overrode the lock.
    result.set(line.id, started ? p : { ...p, stage: isNext || p.unlockedAt !== undefined ? 'available' : 'locked' });
  }
  return result;
}

/** Opens a line for learning. It still has to be recalled before it joins the drill pool. */
export function unlockAnyway(progress: LineProgress, now: number): LineProgress {
  if (progress.stage === 'learning' || progress.stage === 'drilling') return progress;
  return { ...progress, stage: 'available', unlockedAt: progress.unlockedAt ?? now };
}
