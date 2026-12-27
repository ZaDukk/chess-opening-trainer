import { useEffect, useState } from 'react';
import { playMove } from '../../chess';
import { listCourses, unlockLine } from '../../db';
import { Board } from '../components/Board';
import { Failed, Loading } from '../components/bits';
import * as I from '../components/icons';
import { colorName, EXAMPLE_URL, plural, START_FEN, whenDue } from '../lib/chessText';
import { Today } from '../components/Today';
import { loadGame } from '../lib/game';
import { chapterName, chapterOf, type CourseData, type NextAction, nextAction, withProgress } from '../lib/courseData';
import { useReducedMotion } from '../lib/prefs';
import { go, to } from '../lib/router';
import { useAsync } from '../lib/useAsync';

export function HomePage() {
  const { data, error, loading, reload } = useAsync(async () => {
    const [courses, game] = await Promise.all([listCourses().then((all) => Promise.all(all.map(withProgress))), loadGame()]);
    return { courses, game };
  }, 'home');
  if (loading) return <Loading what="your courses" />;
  if (error) return <Failed error={error} retry={reload} />;
  // Whatever is due comes first; otherwise the course most recently added.
  const [lead, ...rest] = [...(data?.courses ?? [])].sort((a, b) => b.stats.dueNow - a.stats.dueNow || b.course.importedAt - a.course.importedAt);
  if (!lead) return <FirstRun />;

  const now = Date.now();
  return (
    <>
      <Lead data={lead} now={now} />
      {data && <Today game={data.game} />}
      <section className="shelf" aria-label={rest.length ? 'Other courses' : 'More'}>
        {rest.map((d) => <CourseRow key={d.course.id} data={d} now={now} />)}
        <a className="shelf-add" href={to.import()}><I.Plus />Add another study</a>
      </section>
    </>
  );
}

/** Follows the next action, opening its line first if it's still locked. */
export function GoButton({ action, courseId, className = 'btn btn-main btn-big' }: { action: NextAction; courseId: string; className?: string }) {
  return (
    <a
      className={className}
      href={action.href}
      onClick={async (e) => {
        if (!action.unlockId) return;
        e.preventDefault();
        await unlockLine(courseId, action.unlockId);
        go(action.href);
      }}
    >
      {action.cta}
    </a>
  );
}

/** How far through the course: solid for lines in the drill pool, hatched for lines being learned. */
export function CourseBar({ stats }: { stats: CourseData['stats'] }) {
  const share = (n: number) => `${stats.lines ? (n / stats.lines) * 100 : 0}%`;
  return (
    <div className="course-bar">
      <div className="bar" aria-hidden="true">
        <i className="bar-done" style={{ width: share(stats.drilling) }} />
        <i className="bar-learning" style={{ width: share(stats.learning) }} />
      </div>
      <p>
        <strong>{stats.drilling}</strong> of {plural(stats.lines, 'line')} learned{stats.learning ? `, ${stats.learning} in progress` : ''}
      </p>
    </div>
  );
}

const idle = (data: CourseData, now: number) => (data.stats.nextDue ? `Nothing due. Next moves ${whenDue(data.stats.nextDue, now)}.` : 'No lines to train yet.');

function Lead({ data, now }: { data: CourseData; now: number }) {
  const { course, stats, lines } = data;
  const action = nextAction(data, now);
  const line = action?.line ?? lines.find((l) => data.progress.get(l.id)?.stage === 'drilling') ?? lines[0];
  // Where the next line leaves familiar ground; a chapter's first line shows where it is heading instead.
  const fen = line && (line.newFrom ? line.steps[line.newFrom]?.fenBefore : line.steps.at(-1)?.fenAfter);
  return (
    <section className="lead">
      <div className="lead-board"><Board still fen={fen ?? START_FEN} orientation={course.side} /></div>
      <div className="lead-text">
        <a className="lead-course" href={to.course(course.id)}>{course.title}<I.Forward /></a>
        <h1 tabIndex={-1}>{action?.title ?? 'All caught up'}</h1>
        <p className="lead-sub">
          {stats.dueNow > 0 ? 'Play them from memory before they fade.' : action?.line ? chapterName(chapterOf(course, action.line.chapterId)) : idle(data, now)}
        </p>
        <div className="row">
          {action ? <GoButton action={action} courseId={course.id} /> : <a className="btn btn-main btn-big" href={to.course(course.id)}>Open the course</a>}
          {action && <a className="btn btn-quiet" href={to.course(course.id)}>See all lines</a>}
        </div>
        <CourseBar stats={stats} />
      </div>
    </section>
  );
}

function CourseRow({ data, now }: { data: CourseData; now: number }) {
  const { course, stats } = data;
  const action = nextAction(data, now);
  return (
    <article className="course-row">
      <div>
        <h2><a href={to.course(course.id)}>{course.title}</a></h2>
        <p className="muted">You play {colorName(course.side)}. {action ? action.title : idle(data, now)}</p>
      </div>
      <CourseBar stats={stats} />
      {action && <GoButton action={action} courseId={course.id} className="btn btn-quiet" />}
    </article>
  );
}

/* ---------- Before there are any courses ---------- */

const DEMO = ['e2e4', 'c7c5', 'g1f3', 'g7g6', 'd2d4', 'c5d4', 'f3d4', 'b8c6', 'c2c4', 'f8g7'];

function demoPositions() {
  const all: { fen: string; uci?: string }[] = [{ fen: START_FEN }];
  for (const uci of DEMO) {
    const next = playMove(all.at(-1)!.fen, uci);
    if (next) all.push({ fen: next.fenAfter, uci });
  }
  return all;
}

function FirstRun() {
  const reduced = useReducedMotion();
  const [positions] = useState(demoPositions);
  const last = positions.length - 1;
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (reduced || at >= last) return;
    const timer = setTimeout(() => setAt(at + 1), 750);
    return () => clearTimeout(timer);
  }, [at, last, reduced]);
  const shown = positions[reduced ? last : at]!;
  return (
    <section className="lead first-run">
      <div className="lead-board"><Board fen={shown.fen} lastMove={shown.uci} orientation="black" label="The Accelerated Dragon, played out from Black's side" /></div>
      <div className="lead-text">
        <h1 tabIndex={-1}>Learn an opening by playing it</h1>
        <p className="lead-sub">Bring a Lichess study. You see each line with the author's reasons, then play it from memory until it sticks.</p>
        <div className="first-run-actions">
          <button
            type="button"
            className="btn btn-main btn-big"
            onClick={async () => {
              const { startImport } = await import('../lib/importer');
              go(to.import());
              void startImport(EXAMPLE_URL);
            }}
          >
            Start with the Hyper-Accelerated Dragon
          </button>
          <p className="muted">A repertoire for Black against 1.e4, from a <a href={EXAMPLE_URL} target="_blank" rel="noreferrer">Lichess study by FM Mr_Penings</a>.</p>
          <a className="btn btn-quiet" href={to.import()}>Use another study or PGN</a>
        </div>
        <p className="muted small">Already have a backup? <a href={to.settings()}>Restore it in settings</a>.</p>
      </div>
    </section>
  );
}
