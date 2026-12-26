import { useEffect, useRef, useState } from 'react';
import { findNode, playMove } from '../../chess';
import type { Course, Finding } from '../../domain/types';
import { scanCourse } from '../../engine';
import { findingText, moveLabel, plural, suggestsBetter } from '../lib/chessText';
import { chapterName, chapterOf } from '../lib/courseData';
import { readLocal, writeLocal } from '../lib/prefs';
import { to } from '../lib/router';
import { asError, isAbort } from '../lib/useAsync';
import { Board } from './Board';
import { Notice, Words } from './bits';
import * as I from './icons';

const keyFor = (id: string) => `opening-trainer:findings:${id}`;
export function loadFindings(id: string): Finding[] | undefined {
  try {
    const value: unknown = JSON.parse(readLocal(keyFor(id)) ?? 'null');
    return Array.isArray(value) ? (value as Finding[]) : undefined;
  } catch {
    return undefined;
  }
}
export const saveFindings = (id: string, findings: Finding[] | null) => writeLocal(keyFor(id), findings && JSON.stringify(findings));

/** Runs Stockfish over the moves you're about to learn. Always optional, always cancellable. */
export function EngineCheck({ course, findings, onFindings, onChoose }: {
  course: Course; findings?: Finding[]; onFindings: (f: Finding[]) => void; onChoose?: (finding: Finding) => (() => void) | undefined;
}) {
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [error, setError] = useState<Error>();
  const running = useRef<AbortController>(undefined);
  useEffect(() => () => running.current?.abort(), []);

  const start = async () => {
    const mine = new AbortController();
    running.current = mine;
    setError(undefined);
    setProgress({ done: 0, total: 0 });
    try {
      const found = await scanCourse(course, { signal: mine.signal, onProgress: (done, total) => !mine.signal.aborted && setProgress({ done, total }) });
      if (!mine.signal.aborted) onFindings(found);
    } catch (e) {
      if (!isAbort(e) && !mine.signal.aborted) setError(asError(e));
    } finally {
      if (running.current === mine) setProgress(undefined);
    }
  };
  const cancel = () => {
    running.current?.abort();
    setProgress(undefined);
  };

  return (
    <div className="engine-check">
      {progress ? (
        <div className="scan">
          <label htmlFor="scan">{progress.total ? `Checking move ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : 'Starting Stockfish…'}</label>
          <progress id="scan" max={progress.total || 1} value={progress.total ? progress.done : undefined} />
          <button type="button" className="btn btn-quiet" onClick={cancel}>Cancel</button>
        </div>
      ) : (
        <button type="button" className="btn btn-quiet" onClick={start}><I.Chip />{findings ? 'Check again' : 'Check my moves with Stockfish'}</button>
      )}
      {error && <Notice tone="bad" title="The check stopped."><p>{error.message}</p></Notice>}
      {findings && !progress && (
        <div aria-live="polite">
          {findings.length === 0 ? (
            <Notice tone="good" title="Nothing doubtful in your lines."><p>Only the moves you're learning were checked, not the study's other options.</p></Notice>
          ) : (
            <>
              <p><strong>{plural(findings.length, 'place')} worth a second look.</strong> The engine isn't always right about practical play, so you decide.</p>
              <ul className="findings">
                {findings.map((f) => <FindingRow key={`${f.chapterId}/${f.nodeId}`} course={course} finding={f} choose={onChoose?.(f)} editable={!onChoose} />)}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function FindingRow({ course, finding: f, choose, editable }: { course: Course; finding: Finding; choose?: () => void; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const chapter = chapterOf(course, f.chapterId);
  const node = chapter && findNode(chapter, f.nodeId);
  const played = node && playMove(f.fenBefore, node.uci);
  const better = suggestsBetter(f);
  return (
    <li className={`finding finding-${f.verdict}`}>
      <button type="button" className="finding-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <I.Down />
        <span><b className="san">{moveLabel(f.fenBefore, f.san)}</b> {findingText(f)}</span>
        <small>{chapterName(chapter)}</small>
      </button>
      {open && (
        <div className="finding-body">
          <div className="finding-board">
            <Board fen={f.fenBefore} orientation={course.side} pointer={better ? f.best.uci : undefined} shapes={played ? [{ orig: played.uci.slice(0, 2), dest: played.uci.slice(2, 4), color: better ? 'red' : 'blue' }] : []} />
          </div>
          <div>
            {f.poorPosition && <p>{!better && 'The move itself is fine. '}The position was already worse before it, so to avoid this, change an earlier move.</p>}
            {better && <p>Red is the move you'd learn, {f.san}. Yellow is the engine's, {f.best.san}. The difference is {(f.loss / 100).toFixed(1)} pawns.</p>}
            <Words comment={node?.comment} note={node?.note} />
            {choose && <button type="button" className="btn btn-quiet" onClick={choose}>Choose another move from the study</button>}
            {editable && <a className="btn btn-quiet" href={to.edit(course.id, f.chapterId, f.nodeId.split(' ').slice(0, -1).join(' ') || null)}><I.Pencil />Change it in the line editor</a>}
          </div>
        </div>
      )}
    </li>
  );
}
