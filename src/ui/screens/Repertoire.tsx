import { useEffect, useMemo, useRef, useState } from 'react';
import { extractLines } from '../../chess';
import { listCourses, updateCourse } from '../../db';
import type { Color, Course } from '../../domain/types';
import {
  type Band, BANDS, beginLogin, type Conflict, ExplorerError, findConflicts, findGaps, finishLogin, type Gap, isLoggedIn, logout, popularMoves, resolveConflict, restorePosition,
} from '../../repertoire';
import { Board } from '../components/Board';
import { Failed, Loading, Notice, PageHead, Words } from '../components/bits';
import * as I from '../components/icons';
import { colorName, moveLabel, other, plural } from '../lib/chessText';
import { takeLoginReply } from '../lib/login';
import { to } from '../lib/router';
import { asError, useAsync } from '../lib/useAsync';

export function RepertoirePage() {
  const { data, error, loading, reload } = useAsync(listCourses, 'repertoire');
  const [signedIn, setSignedIn] = useState(isLoggedIn);
  const [problem, setProblem] = useState<Error>();
  useEffect(() => {
    const reply = takeLoginReply();
    if (reply) finishLogin(reply).then(() => setSignedIn(true), (e) => setProblem(asError(e)));
  }, []);
  if (loading) return <Loading what="your repertoire" />;
  if (error) return <Failed error={error} retry={reload} />;
  const signIn = { signedIn, setSignedIn, problem };
  const sides = (['black', 'white'] as const).filter((s) => data?.some((c) => c.side === s));
  return (
    <div className="review-page">
      <PageHead back={to.home()} backLabel="Home" title="Repertoire">
        <p className="muted">All your courses together: where they disagree, and what they leave out.</p>
      </PageHead>
      {sides.length === 0 && <Notice title="No courses yet."><p><a href={to.import()}>Add a study</a> to start your repertoire.</p></Notice>}
      {sides.map((side) => <Side key={side} side={side} courses={data!.filter((c) => c.side === side)} reload={reload} signIn={signIn} />)}
    </div>
  );
}

const pathText = (path: string[]) => path.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}.${san}` : san)).join(' ');

interface SignIn { signedIn: boolean; setSignedIn: (on: boolean) => void; problem?: Error }

function Side({ side, courses, reload, signIn }: { side: Color; courses: Course[]; reload: () => void; signIn: SignIn }) {
  const entries = useMemo(() => courses.map((course) => ({ course, lines: extractLines(course) })), [courses]);
  const conflicts = useMemo(() => findConflicts(entries), [entries]);
  const [failed, setFailed] = useState<Error>();
  const save = async (edits: [string, (c: Course) => Course][]) => {
    try {
      setFailed(undefined);
      for (const [id, edit] of edits) await updateCourse(id, edit);
      reload();
    } catch (e) {
      setFailed(asError(e));
    }
  };
  const settle = (conflict: Conflict, uci: string) =>
    save(courses.filter((c) => resolveConflict(c, conflict, uci) !== c).map((c) => [c.id, (latest) => resolveConflict(latest, conflict, uci)]));
  const title = (id: string) => courses.find((c) => c.id === id)?.title ?? '';
  const skipped = courses.flatMap((c) => (c.skipped ?? []).map((key) => ({ course: c, key })));
  return (
    <section className="rep-side">
      <h2>You as {colorName(side)}</h2>
      <ul className="rep-courses">
        {entries.map(({ course, lines }) => <li key={course.id}><a href={to.course(course.id)}>{course.title}</a> <span className="muted">{plural(lines.length, 'line')}</span></li>)}
      </ul>
      {failed && <Notice tone="bad" title="That wasn't saved."><p>{failed.message}</p></Notice>}

      <h3>Clashes</h3>
      {conflicts.length === 0 ? (
        <p className="muted">{courses.length > 1 ? 'Your courses agree everywhere they overlap.' : 'Add a second course for this colour and any clashes show up here.'}</p>
      ) : (
        <>
          <p className="muted">{plural(conflicts.length, 'position')} where your courses teach different moves. Pick one to learn: the other course stops at that point, and nothing is deleted.</p>
          {conflicts.map((c) => (
            <article key={c.key} className="decide">
              <div className="decide-board"><Board still fen={c.fen} orientation={side} /></div>
              <div className="clash">
                <p className="san">{pathText(c.path)}</p>
                {c.options.map((o) => (
                  <div key={o.uci} className="clash-option">
                    <button type="button" className="btn btn-quiet" onClick={() => settle(c, o.uci)}>Learn {moveLabel(c.fen, o.san)}</button>
                    <p className="muted">{o.courseIds.map(title).join(', ')}</p>
                    <Words comment={o.comment} />
                  </div>
                ))}
              </div>
            </article>
          ))}
        </>
      )}
      {skipped.length > 0 && (
        <details className="warnings">
          <summary><I.Down />{plural(skipped.length, 'clash', 'clashes')} settled</summary>
          <ul className="rep-settled">
            {skipped.map(({ course, key }) => (
              <li key={`${course.id}|${key}`}>
                <div className="mini-board"><Board still fen={`${key} 0 1`} orientation={side} /></div>
                <p>{course.title} stops here.</p>
                <button type="button" className="btn btn-quiet btn-small" onClick={() => save([[course.id, (latest) => restorePosition(latest, key)]])}>Undo</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Gaps side={side} entries={entries} title={title} {...signIn} />
    </section>
  );
}

function Gaps({ side, entries, title, signedIn, setSignedIn, problem }: SignIn & { side: Color; entries: Parameters<typeof findGaps>[0]; title: (id: string) => string }) {
  const [band, setBand] = useState<Band>('club');
  const [gaps, setGaps] = useState<Gap[]>();
  const [progress, setProgress] = useState<[number, number]>();
  const [failed, setFailed] = useState<Error>();
  const stop = useRef<AbortController>(undefined);
  useEffect(() => () => stop.current?.abort(), []);

  const search = async () => {
    stop.current = new AbortController();
    const { signal } = stop.current;
    setFailed(undefined);
    setGaps(undefined);
    setProgress([0, 1]);
    try {
      setGaps(await findGaps(entries, (fen) => popularMoves(fen, band, signal), { onProgress: (done, total) => setProgress([done, total]) }));
    } catch (e) {
      if (signal.aborted) return;
      setFailed(asError(e));
      if (e instanceof ExplorerError && e.signedOut) setSignedIn(false);
    } finally {
      if (!signal.aborted) setProgress(undefined);
    }
  };
  const them = colorName(other(side));
  return (
    <>
      <h3>Gaps</h3>
      <p className="muted">Moves {them} often plays that you have no answer to, from real Lichess games.</p>
      {(failed ?? problem) && <Notice tone="bad" title="That didn't work."><p>{(failed ?? problem)!.message}</p></Notice>}
      {!signedIn ? (
        <>
          <p className="muted">Lichess only shares these statistics with signed-in players. The app asks for no access to your account, and sends Lichess only the positions it looks up.</p>
          <p><button type="button" className="btn btn-quiet" onClick={() => beginLogin().catch((e) => setFailed(asError(e)))}>Sign in with Lichess</button></p>
        </>
      ) : (
        <div className="row">
          <label className="band">Opponents rated{' '}
            <select value={band} disabled={Boolean(progress)} onChange={(e) => setBand(e.target.value as Band)}>
              {(Object.keys(BANDS) as Band[]).map((b) => <option key={b} value={b}>{BANDS[b].label}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-quiet" disabled={Boolean(progress)} onClick={search}>{progress ? `Looking… ${progress[0]} of ${progress[1]}` : 'Find gaps'}</button>
          <button type="button" className="link" onClick={() => { setSignedIn(false); void logout(); }}>Sign out</button>
        </div>
      )}
      {gaps?.length === 0 && <Notice tone="good" title="No common gaps."><p>Every move met in at least 1 game in 100 has an answer.</p></Notice>}
      {gaps && gaps.length > 0 && (
        <ol className="rep-gaps">
          {gaps.map((g) => (
            <li key={`${g.fen}|${g.uci}`}>
              <div>
                <p><b className="san">{moveLabel(g.fen, g.san)}</b> <span className="muted">after {pathText(g.path)}</span></p>
                <p className="muted">About 1 game in {Math.max(1, Math.round(1 / g.share))}. {title(g.courseId)}</p>
              </div>
              <a className="btn btn-quiet btn-small" href={to.edit(g.courseId, g.chapterId, g.nodeId)}>Add an answer</a>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
