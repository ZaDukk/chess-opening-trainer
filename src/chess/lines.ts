import type { Chapter, Course, Decision, Line, LineStep, MoveNode, PosKey } from '../domain/types';
import { isDiscouraged } from './discouraged';
import { hash } from './hash';
import { learningPath } from './path';
import { turnOf } from './position';

interface Option {
  node: MoveNode;
  /** Everything the author says about the move, across chapters. */
  comments: string[];
  discouraged: boolean;
}
interface LearnerPosition {
  fen: string;
  path: string[];
  /** By UCI, in the order the author gives them across the whole course. */
  options: Map<string, Option>;
}

const trainedChapters = (course: Course): Chapter[] => course.chapters.filter((c) => c.included && (c.kind === 'theory' || c.kind === 'exercise'));

/** Every learner position in the trained chapters, merged so transpositions share one entry. */
function indexPositions(course: Course): Map<PosKey, LearnerPosition> {
  const positions = new Map<PosKey, LearnerPosition>();
  const visit = (children: MoveNode[], fen: string, key: PosKey, path: string[]) => {
    if (children.length > 0 && turnOf(fen) === course.side) {
      let position = positions.get(key);
      if (!position) positions.set(key, (position = { fen, path, options: new Map() }));
      for (const node of children) {
        const discouraged = isDiscouraged(node, course.side);
        let option = position.options.get(node.uci);
        if (!option) position.options.set(node.uci, (option = { node, comments: [], discouraged }));
        option.discouraged ||= discouraged;
        if (node.comment && !option.comments.includes(node.comment)) option.comments.push(node.comment);
      }
    }
    for (const node of children) visit(node.children, node.fenAfter, node.keyAfter, [...path, node.san]);
  };
  for (const chapter of trainedChapters(course)) visit(chapter.children, chapter.startFen, chapter.startKey, []);
  return positions;
}

/** Moves to train, preferred first. Empty when the author advises against everything shown. */
function trainedMoves(course: Course, key: PosKey, position: LearnerPosition): string[] {
  if (course.skipped?.includes(key)) return [];
  const chosen = (course.choices[key] ?? []).filter((uci) => position.options.has(uci));
  if (chosen.length > 0) return [...new Set(chosen)];
  for (const [uci, option] of position.options) if (!option.discouraged) return [uci];
  return [];
}

interface Path {
  chapter: Chapter;
  steps: LineStep[];
  /** False when the line stops early because the study's next move isn't the one being trained. */
  complete: boolean;
}

/** Walks the trained part of the course. `onLearnerTurn` sees each learner position reached. */
function walkTrained(
  course: Course,
  positions: Map<PosKey, LearnerPosition>,
  onLine: (path: Path) => void,
  onLearnerTurn?: (key: PosKey, position: LearnerPosition) => void,
): void {
  for (const chapter of trainedChapters(course)) {
    const visit = (children: MoveNode[], fenBefore: string, keyBefore: PosKey, steps: LineStep[]) => {
      const learner = turnOf(fenBefore) === course.side;
      const position = learner ? positions.get(keyBefore) : undefined;
      let accepted: string[] = [];
      let next = children;
      if (position) {
        if (!course.skipped?.includes(keyBefore)) onLearnerTurn?.(keyBefore, position);
        accepted = trainedMoves(course, keyBefore, position);
        next = accepted.flatMap((uci) => children.find((n) => n.uci === uci) ?? []);
      }
      if (next.length === 0) return onLine({ chapter, steps, complete: children.length === 0 });
      for (const node of next) {
        // The same move may be explained in another chapter, so a learner sees every reason given.
        const elsewhere = position?.options.get(node.uci)?.comments ?? [];
        const comment = [...new Set([...(node.comment ? [node.comment] : []), ...elsewhere])].join('\n\n');
        const step: LineStep = {
          nodeId: node.id,
          fenBefore,
          keyBefore,
          fenAfter: node.fenAfter,
          san: node.san,
          uci: node.uci,
          by: learner ? 'learner' : 'opponent',
          shapes: node.shapes,
          nags: node.nags,
          accepted,
        };
        if (comment) step.comment = comment;
        if (node.note) step.note = node.note;
        visit(node.children, node.fenAfter, node.keyAfter, [...steps, step]);
      }
    };
    visit(chapter.children, chapter.startFen, chapter.startKey, []);
  }
}

export function findDecisions(course: Course): Decision[] {
  const positions = indexPositions(course);
  const decisions = new Map<PosKey, Decision>();
  walkTrained(course, positions, () => {}, (key, position) => {
    if (position.options.size < 2 || decisions.has(key)) return;
    const options = [...position.options].map(([uci, { node, comments, discouraged }]) => ({
      uci,
      san: node.san,
      ...(comments.length > 0 ? { comment: comments.join('\n\n') } : {}),
      nags: node.nags,
      discouraged,
    }));
    const suggested = options.find((o) => !o.discouraged) ?? options[0]!;
    decisions.set(key, { key, fen: position.fen, path: position.path, options, suggested: suggested.uci });
  });
  return [...decisions.values()];
}

/**
 * Where the chapter's own main line first plays a move that isn't being trained,
 * e.g. { played: '7... Qa5', trained: '7... O-O' }. Null when it never does.
 */
export function findDeparture(course: Course, chapter: Chapter): { played: string; trained?: string } | null {
  const positions = indexPositions(course);
  let fen = chapter.startFen;
  let key = chapter.startKey;
  for (let node = chapter.children[0]; node; node = node.children[0]) {
    const position = positions.get(key);
    if (position) {
      const trained = trainedMoves(course, key, position);
      if (!trained.includes(node.uci)) {
        const instead = trained[0] && position.options.get(trained[0])?.node.san;
        return { played: numbered(fen, node.san), ...(instead ? { trained: numbered(fen, instead) } : {}) };
      }
    }
    fen = node.fenAfter;
    key = node.keyAfter;
  }
  return null;
}

const numbered = (fenBefore: string, san: string) => `${fenBefore.split(' ')[5] ?? '1'}${turnOf(fenBefore) === 'white' ? '.' : '...'} ${san}`;

const stepKey = (step: LineStep) => `${step.keyBefore}|${step.uci}`;

function label(steps: LineStep[], from: number, to: number): string {
  return steps
    .slice(from, to)
    .map((step, i) => (i === 0 || turnOf(step.fenBefore) === 'white' ? numbered(step.fenBefore, step.san) : step.san))
    .join(' ');
}

/** Starts where the line leaves what came before, and grows until no other line in the chapter shares the name. */
function nameLine(steps: LineStep[], newFrom: number, taken: Set<string>): string {
  let end = steps[newFrom]?.by === 'opponent' ? newFrom + 2 : newFrom + 1;
  let name = label(steps, newFrom, end);
  while (taken.has(name) && end < steps.length) {
    end = Math.min(end + 2, steps.length);
    name = label(steps, newFrom, end);
  }
  const base = name;
  for (let n = 2; taken.has(name); n++) name = `${base} (${n})`;
  return name;
}

export function extractLines(course: Course): Line[] {
  const paths: (Path & { moves: string })[] = [];
  const epilogues = new Map<string, NonNullable<Line['epilogues']>>();
  walkTrained(course, indexPositions(course), ({ chapter, steps, complete }) => {
    const end = steps.findLastIndex((s) => s.by === 'learner') + 1;
    if (end === 0) return;
    const kept = steps.slice(0, end);
    const moves = `${chapter.startKey}|${kept.map((s) => s.uci).join(' ')}`;
    const last = steps[end];
    if (last && (last.comment || last.note)) {
      const said = epilogues.get(moves) ?? [];
      if (!said.some((e) => e.uci === last.uci && e.comment === last.comment && e.note === last.note)) {
        const { nodeId, san, uci, fenAfter, comment, note } = last;
        epilogues.set(moves, [...said, { nodeId, san, uci, fenAfter, ...(comment ? { comment } : {}), ...(note ? { note } : {}) }]);
      }
    }
    paths.push({ chapter, steps: kept, complete: complete && end === steps.length, moves });
  });

  // A line cut short that another line continues would only be a stub.
  const prefixes = new Set<string>();
  for (const { moves } of paths) for (let i = moves.lastIndexOf(' '); i > moves.indexOf('|'); i = moves.lastIndexOf(' ', i - 1)) prefixes.add(moves.slice(0, i));

  // Which lines exist, and which chapter owns them, always follows the study, so reordering never costs progress.
  const known = new Set<string>();
  const chosen = paths.filter(({ steps, complete, moves }) => {
    if ((!complete && prefixes.has(moves)) || steps.every((s) => known.has(stepKey(s)))) return false;
    for (const step of steps) known.add(stepKey(step));
    return true;
  });
  const place = new Map(learningPath(course).flatMap((s) => s.chapterIds).map((id, i) => [id, i]));
  chosen.sort((a, b) => place.get(a.chapter.id)! - place.get(b.chapter.id)!);

  const seen = new Set<string>();
  const names = new Map<string, Set<string>>();
  const lines: Line[] = [];
  for (const { chapter, steps, moves } of chosen) {
    const firstNew = steps.findIndex((s) => !seen.has(stepKey(s)));
    // In another order a line can be covered by those before it. It is then told apart by its last move.
    const newFrom = firstNew === -1 ? steps.length - 1 : firstNew;
    for (const step of steps) seen.add(stepKey(step));
    let taken = names.get(chapter.id);
    if (!taken) names.set(chapter.id, (taken = new Set()));
    const name = nameLine(steps, newFrom, taken);
    taken.add(name);
    const closing = epilogues.get(moves);
    lines.push({
      id: hash(`${course.id}|${moves}`),
      courseId: course.id,
      chapterId: chapter.id,
      name,
      startFen: chapter.startFen,
      steps,
      newFrom,
      ...(closing ? { epilogues: closing } : {}),
    });
  }
  return lines;
}
