import type { CardRecord, Line, LineProgress, PosKey } from '../domain/types';

/** Shorter prefixes are played in full: skipping them saves little and loses the run-up. */
export const MIN_SKIP_PLIES = 6;

export const isDue = (card: CardRecord, now: number) => card.due <= now;

export function learnerKeys(line: Line): PosKey[] {
  return [...new Set(line.steps.filter((s) => s.by === 'learner').map((s) => s.keyBefore))];
}

/** What can be drilled: learned lines, and the learned start of lines that have since grown. */
export function drillableLines(lines: Line[], progress: Map<string, LineProgress>): Line[] {
  return lines.flatMap((line) => {
    const p = progress.get(line.id);
    if (p?.stage === 'drilling') return line;
    if (!p?.knownUntil) return [];
    const { epilogues: _notYet, ...rest } = line;
    return { ...rest, steps: line.steps.slice(0, p.knownUntil) };
  });
}

/** Cards that belong to the drill pool, i.e. to at least one drillable line. */
export function drillCards(lines: Line[], progress: Map<string, LineProgress>, cards: Map<PosKey, CardRecord>): Map<PosKey, CardRecord> {
  const pool = new Map<PosKey, CardRecord>();
  for (const line of drillableLines(lines, progress)) {
    for (const key of learnerKeys(line)) {
      const card = cards.get(key);
      if (card) pool.set(key, card);
    }
  }
  return pool;
}

export function buildDrillQueue(
  lines: Line[], progress: Map<string, LineProgress>, cards: Map<PosKey, CardRecord>, now: number, max = 10,
): { line: Line; autoUntil: number }[] {
  const due = [...drillCards(lines, progress, cards)].filter(([, card]) => isDue(card, now)).map(([key]) => key);
  return coverKeys(drillableLines(lines, progress), new Set(due), max);
}

/** Every drillable line once, in random order. `random` returns 0 to 1, like Math.random. */
export function survivalOrder(lines: Line[], random: () => number): { line: Line; autoUntil: number }[] {
  const order = [...lines];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order.map((line) => ({ line, autoUntil: skipTo(line, new Set(line.steps.slice(line.newFrom).map((s) => s.keyBefore))) }));
}

/** Fewest lines that ask every position in `due`. */
export function coverKeys(lines: Line[], due: Set<PosKey>, max = 10): { line: Line; autoUntil: number }[] {
  const candidates = lines.map((line) => ({ line, keys: learnerKeys(line).filter((key) => due.has(key)) }));

  // Greedy cover. Without transpositions this is the minimum; ties go to course order.
  const uncovered = new Set(due);
  const picked: typeof candidates = [];
  while (uncovered.size > 0 && picked.length < max) {
    let best: (typeof candidates)[number] | undefined;
    let bestCount = 0;
    for (const c of candidates) {
      const count = c.keys.filter((key) => uncovered.has(key)).length;
      if (count > bestCount) [best, bestCount] = [c, count];
    }
    if (!best) break;
    picked.push(best);
    for (const key of best.keys) uncovered.delete(key);
  }

  // With transpositions an early pick can end up fully covered by later ones.
  for (let i = picked.length - 1; i >= 0; i--) {
    const others = new Set(picked.flatMap((p, j) => (j === i ? [] : p.keys)));
    if (picked[i]!.keys.every((key) => others.has(key))) picked.splice(i, 1);
  }

  return interleave(picked.map((p) => p.line)).map((line) => ({ line, autoUntil: skipTo(line, due) }));
}

/** Always takes from the fullest chapter that isn't the one just used, which avoids neighbours whenever possible. */
function interleave(lines: Line[]): Line[] {
  const byChapter = new Map<string, Line[]>();
  for (const line of lines) byChapter.set(line.chapterId, [...(byChapter.get(line.chapterId) ?? []), line]);
  const result: Line[] = [];
  while (result.length < lines.length) {
    const last = result.at(-1)?.chapterId;
    const waiting = [...byChapter].filter(([, rest]) => rest.length > 0);
    const others = waiting.filter(([id]) => id !== last);
    const [, from] = (others.length > 0 ? others : waiting).reduce((a, b) => (b[1].length > a[1].length ? b : a));
    result.push(from.shift()!);
  }
  return result;
}

/** Where the learner takes over: the opponent move just before the first due position. */
function skipTo(line: Line, due: Set<PosKey>): number {
  const firstDue = line.steps.findIndex((s) => s.by === 'learner' && due.has(s.keyBefore));
  const runUp = line.steps.findLastIndex((s, i) => i < firstDue && s.by === 'opponent');
  return runUp >= MIN_SKIP_PLIES ? runUp : 0;
}
