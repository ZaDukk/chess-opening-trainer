import { useEffect, useMemo, useState } from 'react';
import { extractLines, findDecisions, posKey } from '../../chess';
import { getCourse, requestPersistence, saveCourse } from '../../db';
import type { Chapter, Color, Course, Finding, PosKey } from '../../domain/types';
import { PieceArt } from '../components/Board';
import { Loading, Notice, PageHead } from '../components/bits';
import { Decisions } from '../components/Decisions';
import { EngineCheck, saveFindings } from '../components/EngineCheck';
import * as I from '../components/icons';
import { colorName, EXAMPLE_URL, plural } from '../lib/chessText';
import { chapterName, isTrainable, withIncluded } from '../lib/courseData';
import { cancelImport, clearDraft, courseFor, restoreDraft, setDraftCourse, startImport, useImporter } from '../lib/importer';
import { go, to } from '../lib/router';
import { asError, useAsync } from '../lib/useAsync';

const ERROR_TITLE: Record<string, string> = {
  'bad-link': "That link doesn't look right.",
  restricted: "The study's owner has restricted export.",
  'not-found': 'No study there.',
  'rate-limited': 'Lichess needs a breather.',
  network: "Couldn't reach Lichess.",
  'bad-pgn': "That PGN can't be read.",
};
const codeOf = (e: Error) => ('code' in e ? String(e.code) : '');

export function ImportPage() {
  const { loading, error } = useImporter();
  const [text, setText] = useState('');
  const code = error && codeOf(error);
  return (
    <div className="narrow">
      <PageHead back={to.home()} backLabel="Home" title="Add a study" />
      {loading ? (
        <div className="fetching" role="status">
          <span className="fetching-mark" aria-hidden="true"><i /><i /><i /><i /></span>
          <p>Getting the study from Lichess. Large ones take a few seconds.</p>
          <button type="button" className="btn btn-quiet" onClick={cancelImport}>Cancel</button>
        </div>
      ) : (
        <form className="import-form" onSubmit={(e) => { e.preventDefault(); void startImport(text); }}>
          {error && (
            <Notice tone="bad" title={ERROR_TITLE[code ?? ''] ?? "That didn't work."}>
              <p>{error.message}</p>
            </Notice>
          )}
          <label htmlFor="study">Lichess study link, or a PGN</label>
          <textarea id="study" rows={5} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} placeholder="https://lichess.org/study/…" />
          <div className="row">
            <button type="submit" className="btn btn-main" disabled={!text.trim()}>Get the study</button>
            <label className="btn btn-quiet file">
              <I.Upload />Upload a PGN file
              <input
                type="file"
                accept=".pgn,.txt,application/x-chess-pgn"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) await startImport(await file.text());
                }}
              />
            </label>
          </div>
          <p className="example">
            No study in mind? <button type="button" className="link" onClick={() => startImport(EXAMPLE_URL)}>Hyper-Accelerated Dragon Repertoire</button> by FM Mr_Penings covers Black against 1.e4.
          </p>
        </form>
      )}
    </div>
  );
}

export function ReviewPage() {
  const { draft } = useImporter();
  const [restored, setRestored] = useState(Boolean(draft));
  useEffect(() => {
    if (restored) return;
    void restoreDraft().then((found) => (found ? setRestored(true) : go(to.import(), true)));
  }, [restored]);
  if (!draft) return <Loading what="the study" />;
  return <Review study={draft.study} course={draft.course} />;
}

function Review({ study, course }: { study: Parameters<typeof setDraftCourse>[0]; course: Course }) {
  const [findings, setFindings] = useState<Finding[]>();
  const [focus, setFocus] = useState<PosKey>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Error>();
  const existing = useAsync(() => getCourse(course.id), course.id).data;
  const decisions = useMemo(() => findDecisions(course), [course]);
  const lines = useMemo(() => extractLines(course), [course]);

  const change = (next: Course) => {
    setFindings(undefined);
    setDraftCourse(study, next);
  };
  const pickSide = async (side: Color) => {
    try {
      change(await courseFor(study, side));
    } catch (e) {
      setError(asError(e));
    }
  };
  const toggle = (id: string, included: boolean) => change({ ...course, chapters: withIncluded(course.chapters, { [id]: included }) });

  const add = async () => {
    setSaving(true);
    try {
      await saveCourse(course);
      void requestPersistence();
      if (findings) saveFindings(course.id, findings);
      clearDraft();
      go(to.course(course.id));
    } catch (e) {
      setError(asError(e));
      setSaving(false);
    }
  };

  return (
    <div className="review-page">
      <PageHead back={to.import()} backLabel="Another study" title={course.title}>
        {course.source.authors.length > 0 && <p className="byline">Study by {course.source.authors.join(', ')}</p>}
      </PageHead>
      {existing && <Notice title="You already have this course."><p>Adding it again brings in the author's changes. Your progress, picks, notes and added moves stay.</p></Notice>}
      {study.warnings.length > 0 && (
        <Notice title="Worth knowing about this study">
          <ul className="notes">{study.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </Notice>
      )}

      <section>
        <h2>Which side are you learning?</h2>
        <div className="sides" role="radiogroup" aria-label="Side">
          {(['white', 'black'] as const).map((side) => (
            <label key={side} className={course.side === side ? 'on' : ''}>
              <input type="radio" name="side" checked={course.side === side} onChange={() => pickSide(side)} />
              <span className="side-king"><PieceArt role="king" color={side} /></span>
              <span>
                {colorName(side)}
                {study.suggestedSide === side && <small>Suggested by the study</small>}
              </span>
            </label>
          ))}
        </div>
      </section>

      <section>
        <h2>Chapters</h2>
        <p className="muted">Parked chapters stay in the course to read or add later. They aren't trained. Exercises start from a set position and are parked unless you add them.</p>
        <ChapterPicker chapters={course.chapters} count={(id) => lines.filter((l) => l.chapterId === id).length} onToggle={toggle} />
      </section>

      <section id="choices">
        <h2>Moves to learn</h2>
        {decisions.length > 0 && <p className="muted">In {plural(decisions.length, 'position')} the study gives you more than one move. A sensible one is already picked, so you can skip this and change it later.</p>}
        <Decisions course={course} focusKey={focus} onFocus={setFocus} onChange={(choices) => change({ ...course, choices })} />
      </section>

      <section>
        <h2>Engine check <small>optional</small></h2>
        <p className="muted">Stockfish looks for doubtful moves before you learn them. It runs in your browser and takes a few minutes for a big study.</p>
        <EngineCheck
          course={course}
          findings={findings}
          onFindings={setFindings}
          onChoose={(f) => {
            const key = posKey(f.fenBefore);
            if (!decisions.some((d) => d.key === key)) return undefined;
            return () => {
              setFocus(key);
              document.getElementById('choices')?.scrollIntoView();
            };
          }}
        />
      </section>

      <div className="sticky-bar">
        {error && <Notice tone="bad" title="The course wasn't saved."><p>{error.message}</p></Notice>}
        <p><strong>{plural(lines.length, 'line')}</strong> as {colorName(course.side)}</p>
        <button type="button" className="btn btn-main" disabled={saving || lines.length === 0} onClick={add}>{existing ? 'Update the course' : 'Add the course'}</button>
      </div>
    </div>
  );
}

const KIND: Record<Chapter['kind'], string> = { theory: 'theory', game: 'example game', exercise: 'exercise', text: 'text only' };

function ChapterPicker({ chapters, count, onToggle }: { chapters: Chapter[]; count: (id: string) => number; onToggle: (id: string, on: boolean) => void }) {
  const toRead = chapters.filter((c) => !isTrainable(c));
  return (
    <>
      <ul className="chapter-picker">
        {chapters.filter(isTrainable).map((c) => (
          <li key={c.id}>
            <label>
              <input type="checkbox" checked={c.included} onChange={(e) => onToggle(c.id, e.target.checked)} />
              <span>{chapterName(c)}</span>
              <small>{!c.included ? (c.kind === 'exercise' ? 'Exercise, parked' : 'Parked') : count(c.id) ? plural(count(c.id), 'line') : 'No lines of its own'}</small>
            </label>
          </li>
        ))}
      </ul>
      {toRead.length > 0 && (
        <details className="warnings">
          <summary><I.Down />{plural(toRead.length, 'more chapter')} to read, not train</summary>
          <ul>{toRead.map((c) => <li key={c.id}>{chapterName(c)} <small>({KIND[c.kind]})</small></li>)}</ul>
        </details>
      )}
    </>
  );
}
