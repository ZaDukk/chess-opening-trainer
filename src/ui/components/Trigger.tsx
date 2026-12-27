import { chapterTrigger, type ForkMove } from '../../chess';
import type { Course, Line, PosKey } from '../../domain/types';
import { colorName, moveLabel, other } from '../lib/chessText';
import { chapterName, chapterOf } from '../lib/courseData';

const list = (moves: ForkMove[]) =>
  moves.map((m, i) => (
    <span key={m.uci}>{i > 0 && (i === moves.length - 1 ? ' or ' : ', ')}<b className="san">{moveLabel(m.fenBefore, m.san)}</b></span>
  ));

/** The opponent's other moves, grouped by the chapter that answers them. */
function byChapter(course: Course, moves: ForkMove[]) {
  const groups = new Map<string, ForkMove[]>();
  for (const m of moves) groups.set(m.chapterIds[0]!, [...(groups.get(m.chapterIds[0]!) ?? []), m]);
  return [...groups].map(([id, group]) => ({ id, name: chapterName(chapterOf(course, id)), moves: group }));
}

/** Says which opponent move leads to this chapter rather than its neighbours. */
export function TriggerNote({ course, lines, forks, chapterId }: { course: Course; lines: Line[]; forks: Map<PosKey, ForkMove[]>; chapterId: string }) {
  const trigger = chapterTrigger(lines, forks, chapterId);
  if (!trigger) return null;
  const them = colorName(other(course.side));
  const last = trigger.before.at(-1);
  return (
    <div className="trigger">
      <p>Play this when {them} chooses {list(trigger.moves)}{last && <> after {moveLabel(last.fenBefore, last.san)}</>}.</p>
      <ul>
        {byChapter(course, trigger.others).map((g) => <li key={g.id}>{list(g.moves)} <span aria-hidden="true">→</span><span className="sr">leads to</span> {g.name}</li>)}
      </ul>
    </div>
  );
}

/** While learning: what else the opponent could have played here, and where it is answered. */
export function OtherReplies({ course, options, played }: { course: Course; options: ForkMove[] | undefined; played: string }) {
  const others = options?.filter((m) => m.uci !== played) ?? [];
  const current = options?.find((m) => m.uci === played);
  if (others.length === 0) return null;
  return (
    <div className="trigger">
      <p>{colorName(other(course.side))} chooses here. Other moves you learn to answer:</p>
      <ul>
        {byChapter(course, others).map((g) => (
          <li key={g.id}>{list(g.moves)} <span className="muted">({current?.chapterIds.includes(g.id) ? 'also in this chapter' : g.name})</span></li>
        ))}
      </ul>
    </div>
  );
}
