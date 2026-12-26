import { useState } from 'react';
import { deleteCourse, unlockLine, updateCourse } from '../../db';
import type { Chapter, Finding, Line } from '../../domain/types';
import { Board } from '../components/Board';
import { Confirm, Failed, Loading, Notice, PageHead, stageText, StageMedal } from '../components/bits';
import { EngineCheck, loadFindings, saveFindings } from '../components/EngineCheck';
import * as I from '../components/icons';
import { colorName, moveLabel, plural, whenDue } from '../lib/chessText';
import { chapterName, chapterOf, type CourseData, isTrainable, lineTitle, nextAction, useCourseData, withIncluded } from '../lib/courseData';
import { useMedia } from '../lib/prefs';
import { go, to } from '../lib/router';
import { asError } from '../lib/useAsync';
import { CourseBar, GoButton } from './Home';
import { Missing } from './Missing';

export function CoursePage({ id }: { id: string }) {
  const { data, error, loading, reload } = useCourseData(id);
  if (loading) return <Loading what="the course" />;
  if (error) return <Failed error={error} retry={reload} />;
  if (!data) return <Missing what="course" />;
  return <CourseView data={data} reload={reload} />;
}

function CourseView({ data, reload }: { data: CourseData; reload: () => void }) {
  const { course, lines, progress, stats } = data;
  const now = Date.now();
  const action = nextAction(data, now);
  const wide = useMedia('(min-width: 960px)');
  const [picked, setPicked] = useState<string>();
  const [findings, setFindings] = useState<Finding[] | undefined>(() => loadFindings(course.id));
  const [removing, setRemoving] = useState(false);
  const [failed, setFailed] = useState<Error>();
  const suggested = action?.line ?? lines.find((l) => progress.get(l.id)?.stage !== 'drilling') ?? lines[0];
  // On a wide screen something is always shown beside the path; on a phone it opens in place.
  const selected = lines.find((l) => l.id === picked) ?? (wide ? suggested : undefined);

  const active = course.chapters.filter((c) => lines.some((l) => l.chapterId === c.id));
  const idle = course.chapters.filter((c) => !active.includes(c));
  const [openFirst] = useState(suggested?.chapterId);

  const attempt = async (work: () => Promise<unknown>) => {
    try {
      setFailed(undefined);
      await work();
      reload();
    } catch (e) {
      setFailed(asError(e));
    }
  };
  const include = (chapterId: string, on: boolean) =>
    attempt(() => updateCourse(course.id, (latest) => ({ ...latest, chapters: withIncluded(latest.chapters, { [chapterId]: on }) })));
  const detail = selected && <LineDetail data={data} line={selected} />;

  return (
    <div className="course">
      <PageHead back={to.home()} backLabel="Home" title={course.title}>
        <p className="byline">
          You play {colorName(course.side)}.
          {course.source.authors.length > 0 && <> Study by {course.source.authors.join(', ')}.</>}
          {course.source.url && <> <a href={course.source.url} target="_blank" rel="noreferrer">Open on Lichess</a></>}
        </p>
      </PageHead>
      {failed && <Notice tone="bad" title="That wasn't saved."><p>{failed.message}</p></Notice>}

      <div className="course-next">
        <div>
          <h2>{action?.title ?? 'All caught up'}</h2>
          <p className="muted">
            {stats.dueNow > 0
              ? 'Play these before learning anything new.'
              : action?.line
                ? chapterName(chapterOf(course, action.line.chapterId))
                : stats.nextDue ? `Next moves due ${whenDue(stats.nextDue, now)}.` : 'Add a chapter below to get lines to learn.'}
          </p>
        </div>
        {action && <GoButton action={action} courseId={course.id} />}
        <CourseBar stats={stats} />
      </div>

      <div className="course-body">
        <div className="trail">
          {active.map((c) => {
            const mine = lines.filter((l) => l.chapterId === c.id);
            const learned = mine.filter((l) => progress.get(l.id)?.stage === 'drilling').length;
            return (
              <details key={c.id} className="trail-chapter" open={c.id === openFirst}>
                <summary>
                  <I.Down />
                  <h2>{chapterName(c)}</h2>
                  <span>{learned} of {mine.length} learned</span>
                </summary>
                <ol>
                  {mine.map((l) => {
                    const p = progress.get(l.id);
                    const on = selected?.id === l.id;
                    return (
                      <li key={l.id} className={`stop stop-${p?.stage ?? 'locked'} ${on ? 'on' : ''}`}>
                        <button
                          type="button"
                          aria-expanded={wide ? undefined : on}
                          aria-pressed={wide ? on : undefined}
                          onClick={() => setPicked(on && !wide ? undefined : l.id)}
                        >
                          <StageMedal progress={p} />
                          <span className="stop-name san">{lineTitle(l)}</span>
                          <span className="stop-stage">{stageText(p)}</span>
                        </button>
                        {on && !wide && detail}
                      </li>
                    );
                  })}
                </ol>
                <p className="trail-tools">
                  <a href={to.edit(course.id, c.id)}><I.Pencil />Read or edit this chapter</a>
                  <button type="button" className="link" onClick={() => include(c.id, false)}><I.Park />Park it</button>
                </p>
              </details>
            );
          })}
          {active.length === 0 && <Notice title="No lines yet."><p>Add a chapter below, or change which moves you learn.</p></Notice>}
          {idle.length > 0 && <IdleChapters courseId={course.id} chapters={idle} onInclude={include} />}
        </div>
        {wide && <aside className="course-aside" aria-label="Selected line">{detail}</aside>}
      </div>

      <section className="course-tools">
        <h2>Adjust the course</h2>
        <p><a className="btn btn-quiet" href={to.choices(course.id)}>Change which moves you learn</a></p>
        <h3>Engine check</h3>
        <EngineCheck
          course={course}
          findings={findings}
          onFindings={(f) => {
            setFindings(f);
            saveFindings(course.id, f);
          }}
        />
        <h3>Remove</h3>
        <button type="button" className="btn btn-quiet" onClick={() => setRemoving(true)}><I.Trash />Delete this course</button>
      </section>
      {removing && (
        <Confirm
          title="Delete this course?"
          body={`“${course.title}” and all your progress in it will be gone. A backup from settings is the only way back.`}
          yes="Delete"
          onNo={() => setRemoving(false)}
          onYes={async () => {
            setRemoving(false);
            try {
              await deleteCourse(course.id);
              saveFindings(course.id, null);
              go(to.home());
            } catch (e) {
              setFailed(asError(e));
            }
          }}
        />
      )}
    </div>
  );
}

function LineDetail({ data, line }: { data: CourseData; line: Line }) {
  const { course, progress } = data;
  const p = progress.get(line.id);
  const stage = p?.stage ?? 'locked';
  const at = line.steps.at(-1)!;
  const mine = line.steps.filter((s) => s.by === 'learner').length;
  const learn = (mode: 'watch' | 'guided' | 'recall') => to.learn(course.id, line.id, mode);
  return (
    <div className="line-detail">
      <Board still fen={at.fenAfter} lastMove={at.uci} orientation={course.side} />
      <div className="line-detail-head">
        <StageMedal progress={p} />
        <div>
          <h3 className="san">{lineTitle(line)}</h3>
          <p>{stageText(p)}</p>
        </div>
      </div>
      <p className="muted">{plural(mine, 'move')} to remember, ending with {moveLabel(at.fenBefore, at.san)}.</p>
      {stage === 'locked' && (
        <>
          <p className="muted">This opens when the line before it is learned. You can skip ahead if you like.</p>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={async () => {
              await unlockLine(course.id, line.id);
              go(learn('watch'));
            }}
          >
            <I.Lock />Unlock anyway
          </button>
        </>
      )}
      {stage === 'available' && (
        <div className="row"><a className="btn btn-main" href={learn('watch')}>Learn this line</a><a className="btn btn-quiet" href={learn('recall')}>I know it already</a></div>
      )}
      {stage === 'learning' && (
        <div className="row"><a className="btn btn-main" href={learn('recall')}>Play it from memory</a><a className="btn btn-quiet" href={learn('guided')}>With help</a><a className="btn btn-quiet" href={learn('watch')}>Watch</a></div>
      )}
      {stage === 'drilling' && (
        <div className="row"><a className="btn btn-quiet" href={learn('recall')}>Practise it now</a><a className="btn btn-quiet" href={learn('watch')}>Watch again</a></div>
      )}
      <a className="with-icon" href={to.edit(course.id, line.chapterId, at.nodeId)}><I.Pencil />Open in the line editor</a>
    </div>
  );
}

const WHY: Record<Chapter['kind'], string> = { theory: '', game: 'Example game, to read', exercise: 'Exercise', text: 'Text, to read' };

function IdleChapters({ courseId, chapters, onInclude }: { courseId: string; chapters: Chapter[]; onInclude: (id: string, on: boolean) => void }) {
  return (
    <section className="idle">
      <h2>Not being trained</h2>
      <ul>
        {chapters.map((c) => (
          <li key={c.id}>
            <span>{chapterName(c)}</span>
            <small>{[WHY[c.kind], isTrainable(c) && (c.included ? 'Covered by other chapters, or not chosen' : 'Parked')].filter(Boolean).join('. ')}</small>
            <a href={to.edit(courseId, c.id)}>Read</a>
            {isTrainable(c) && !c.included && <button type="button" className="btn btn-quiet btn-small" onClick={() => onInclude(c.id, true)}><I.Plus />Add</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
