import { useMemo, useState } from 'react';
import { findDecisions } from '../../chess';
import type { Course, Decision, PosKey } from '../../domain/types';
import { moveLabel, nagSymbols, numberedPath } from '../lib/chessText';
import { Board } from './Board';
import { Prose } from './bits';
import * as I from './icons';

const picksOf = (course: Course, d: Decision) => {
  const chosen = (course.choices[d.key] ?? []).filter((uci) => d.options.some((o) => o.uci === uci));
  return chosen.length ? chosen : [d.suggested];
};

/** One position at a time: the moves the study gives you, and which of them you want to learn. */
export function Decisions({ course, onChange, focusKey, onFocus }: {
  course: Course; onChange: (choices: Course['choices']) => void; focusKey?: PosKey; onFocus?: (key: PosKey) => void;
}) {
  const decisions = useMemo(() => findDecisions(course), [course]);
  const [own, setOwn] = useState<PosKey>();
  const key = focusKey ?? own;
  const index = Math.max(0, decisions.findIndex((d) => d.key === key));
  const d = decisions[index];
  if (!d) return <p className="muted">The study gives you one move in every position, so there's nothing to choose.</p>;

  const move = (by: number) => {
    const next = decisions[index + by]?.key;
    if (!next) return;
    setOwn(next);
    onFocus?.(next);
  };
  const picks = picksOf(course, d);
  const save = (next: string[]) => {
    const { [d.key]: _old, ...rest } = course.choices;
    onChange(next.length === 1 && next[0] === d.suggested ? rest : { ...rest, [d.key]: next });
  };

  return (
    <div className="decide">
      <div className="decide-board">
        <Board
          fen={d.fen}
          orientation={course.side}
          pointer={picks[0]}
          shapes={d.options.filter((o) => o.uci !== picks[0]).map((o) => ({ orig: o.uci.slice(0, 2), dest: o.uci.slice(2, 4), color: o.discouraged ? 'red' as const : 'blue' as const }))}
        />
      </div>
      <div className="decide-side">
        <div className="decide-nav">
          <button type="button" className="btn btn-icon" onClick={() => move(-1)} disabled={index === 0} aria-label="Previous choice"><I.Back /></button>
          <span aria-live="polite">Choice {index + 1} of {decisions.length}</span>
          <button type="button" className="btn btn-icon" onClick={() => move(1)} disabled={index === decisions.length - 1} aria-label="Next choice"><I.Forward /></button>
        </div>
        <p className="decide-path">{d.path.length ? numberedPath(d.path, d.fen) : 'Starting position'}</p>
        <fieldset className="options">
          <legend>Which move do you want to learn?</legend>
          {d.options.map((o) => {
            const main = picks[0] === o.uci;
            const also = !main && picks.includes(o.uci);
            return (
              <div key={o.uci} className={`option ${main ? 'on' : ''}`}>
                <label>
                  <input type="radio" name={`choice-${d.key}`} checked={main} onChange={() => save([o.uci])} />
                  <b className="san">{moveLabel(d.fen, o.san)}{nagSymbols(o.nags).map((n) => n.symbol).join(' ')}</b>
                  {o.uci === d.suggested && <span className="tag">Suggested</span>}
                  {o.discouraged && <span className="tag tag-bad"><I.Flag />Author advises against</span>}
                </label>
                {o.comment && <div className="prose"><Prose text={o.comment} /></div>}
                {!main && (
                  <label className="also">
                    <input type="checkbox" checked={also} onChange={() => save(also ? picks.filter((p) => p !== o.uci) : [...picks, o.uci])} />
                    Learn this one as well
                  </label>
                )}
              </div>
            );
          })}
        </fieldset>
      </div>
    </div>
  );
}
