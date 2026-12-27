import type { Line, LineStep, PosKey } from '../domain/types';

/** A move the opponent can pick, and the chapters that answer it. */
export interface ForkMove { uci: string; san: string; fenBefore: string; chapterIds: string[] }

/** Every position where the opponent has more than one move in the course. */
export function findForks(lines: Line[]): Map<PosKey, ForkMove[]> {
  const all = new Map<PosKey, ForkMove[]>();
  for (const line of lines) {
    for (const step of line.steps) {
      if (step.by !== 'opponent') continue;
      const moves = all.get(step.keyBefore) ?? [];
      if (!all.has(step.keyBefore)) all.set(step.keyBefore, moves);
      const known = moves.find((m) => m.uci === step.uci);
      if (!known) moves.push({ uci: step.uci, san: step.san, fenBefore: step.fenBefore, chapterIds: [line.chapterId] });
      else if (!known.chapterIds.includes(line.chapterId)) known.chapterIds.push(line.chapterId);
    }
  }
  for (const [key, moves] of all) if (moves.length < 2) all.delete(key);
  return all;
}

export interface Trigger {
  /** Moves both this chapter and its neighbours share. */
  before: LineStep[];
  /** The opponent's moves that lead into this chapter. */
  moves: ForkMove[];
  /** The opponent's other moves at that moment, answered elsewhere. */
  others: ForkMove[];
}

/** The last moment the opponent decides between this chapter and another one. */
export function chapterTrigger(lines: Line[], forks: Map<PosKey, ForkMove[]>, chapterId: string): Trigger | null {
  const mine = lines.filter((l) => l.chapterId === chapterId);
  const [first] = mine;
  if (!first) return null;
  let shared = 0;
  while (mine.every((l) => l.startFen === first.startFen && l.steps[shared] && l.steps[shared]!.uci === first.steps[shared]!.uci)) shared++;
  for (let i = shared; i >= 0; i--) {
    const step = first.steps[i];
    if (step?.by !== 'opponent' || !mine.every((l) => l.steps[i])) continue;
    const played = new Set(mine.map((l) => l.steps[i]!.uci));
    const options = forks.get(step.keyBefore) ?? [];
    const others = options.filter((m) => !played.has(m.uci));
    if (others.length > 0) return { before: first.steps.slice(0, i), moves: options.filter((m) => played.has(m.uci)), others };
  }
  return null;
}

export interface Branch {
  /** Moves played before the next choice. */
  steps: LineStep[];
  children: Branch[];
  /** Set when a line ends here. */
  line?: Line;
  /** Every line that passes through. */
  lines: Line[];
}

/** The course as a tree, with stretches that have no choice folded into one branch. */
export function buildTree(lines: Line[]): Branch[] {
  const grow = (group: Line[], from: number): Branch => {
    const first = group[0]!;
    let to = from + 1;
    while (group.every((l) => l.steps[to]?.uci === first.steps[to]?.uci) && first.steps[to]) to++;
    const branch: Branch = { steps: first.steps.slice(from, to), lines: group, children: split(group.filter((l) => l.steps.length > to), to) };
    const ends = group.find((l) => l.steps.length === to);
    if (ends) branch.line = ends;
    return branch;
  };
  const split = (group: Line[], at: number): Branch[] => {
    const groups = new Map<string, Line[]>();
    for (const line of group) {
      const key = `${at === 0 ? line.startFen : ''}|${line.steps[at]!.uci}`;
      groups.set(key, [...(groups.get(key) ?? []), line]);
    }
    return [...groups.values()].map((g) => grow(g, at));
  };
  return split(lines, 0);
}
