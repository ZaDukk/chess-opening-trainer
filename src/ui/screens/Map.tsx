import { useMemo, useState } from 'react';
import { type Branch, buildTree } from '../../chess';
import type { LineProgress } from '../../domain/types';
import { Board } from '../components/Board';
import { Failed, Loading, PageHead, stageText, StageMedal } from '../components/bits';
import * as I from '../components/icons';
import { colorName, moveLabel, other, plural, START_FEN } from '../lib/chessText';
import { chapterName, chapterOf, type CourseData, useCourseData } from '../lib/courseData';
import { to } from '../lib/router';
import { Missing } from './Missing';

export function MapPage({ id }: { id: string }) {
  const { data, error, loading, reload } = useCourseData(id);
  if (loading) return <Loading what="the map" />;
  if (error) return <Failed error={error} retry={reload} />;
  if (!data) return <Missing what="course" />;
  return <MapView data={data} />;
}

const learned = (b: Branch, progress: Map<string, LineProgress>) => b.lines.filter((l) => progress.get(l.id)?.stage === 'drilling').length;
const started = (b: Branch, progress: Map<string, LineProgress>) => b.lines.filter((l) => progress.get(l.id)?.stage === 'learning').length;

const run = (b: Branch) =>
  b.steps.map((s, i) => (i === 0 || s.fenBefore.split(' ')[1] === 'w' ? moveLabel(s.fenBefore, s.san) : s.san)).join(' ');

function MapView({ data }: { data: CourseData }) {
  const { course, lines, progress } = data;
  const tree = useMemo(() => buildTree(lines), [lines]);
  const [picked, setPicked] = useState<Branch | undefined>(tree[0]);
  const last = picked?.steps.at(-1);
  const next = picked?.children ?? [];
  const chapters = [...new Set(picked?.lines.map((l) => l.chapterId))].map((c) => chapterName(chapterOf(course, c)));
  return (
    <div className="map-page">
      <PageHead back={to.course(course.id)} backLabel={course.title} title="Variation map">
        <p className="muted">Every line in one tree. It splits wherever {colorName(other(course.side))} has a choice. Pick a branch to see it on the board.</p>
      </PageHead>
      <div className="course-body">
        <ul className="map">{tree.map((b, i) => <Node key={i} branch={b} depth={0} progress={progress} picked={picked} onPick={setPicked} />)}</ul>
        <aside className="course-aside map-aside" aria-label="Selected branch">
          <Board still fen={last?.fenAfter ?? START_FEN} lastMove={last?.uci} orientation={course.side} />
          {picked && (
            <div className="line-detail">
              <h2 className="san">{run(picked)}</h2>
              <p className="muted">{learned(picked, progress)} of {plural(picked.lines.length, 'line')} learned. {chapters.slice(0, 3).join(', ')}{chapters.length > 3 ? ` and ${chapters.length - 3} more` : ''}</p>
              {next.length > 1 && next[0]!.steps[0]!.by === 'opponent' && (
                <p>{colorName(other(course.side))} now chooses between {next.map((c) => moveLabel(c.steps[0]!.fenBefore, c.steps[0]!.san)).join(', ')}.</p>
              )}
              {picked.line && <><p>{stageText(progress.get(picked.line.id))}</p><a className="btn btn-main" href={to.learn(course.id, picked.line.id, 'watch')}>Watch this line</a></>}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function Node({ branch, depth, progress, picked, onPick }: { branch: Branch; depth: number; progress: Map<string, LineProgress>; picked?: Branch; onPick: (b: Branch) => void }) {
  const [open, setOpen] = useState(depth < 3);
  const total = branch.lines.length;
  const done = learned(branch, progress);
  const part = started(branch, progress);
  const folds = branch.children.length > 0;
  return (
    <li>
      <div className={`map-node ${picked === branch ? 'on' : ''}`}>
        {folds ? (
          <button type="button" className="map-fold" aria-expanded={open} aria-label={`${open ? 'Fold' : 'Unfold'} ${run(branch)}`} onClick={() => setOpen(!open)}>{open ? <I.Down /> : <I.Forward />}</button>
        ) : <StageMedal progress={branch.line && progress.get(branch.line.id)} />}
        <button type="button" className="map-label" aria-pressed={picked === branch} onClick={() => onPick(branch)}>
          <span className="san">{run(branch)}</span>
          {folds && (
            <span className="map-share">
              <span className="bar" aria-hidden="true"><i className="bar-done" style={{ width: `${(done / total) * 100}%` }} /><i className="bar-learning" style={{ width: `${(part / total) * 100}%` }} /></span>
              {done} of {total}
            </span>
          )}
        </button>
      </div>
      {folds && open && <ul>{branch.children.map((c, i) => <Node key={i} branch={c} depth={depth + 1} progress={progress} picked={picked} onPick={onPick} />)}</ul>}
    </li>
  );
}
