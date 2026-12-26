import { useEffect, useMemo, useRef, useState } from 'react';
import { addMove, findNode, playMove, posKey, removeMove, setNote, turnOf } from '../../chess';
import { updateCourse } from '../../db';
import type { Chapter, Course, EngineLine, MoveNode, MoveVerdict } from '../../domain/types';
import { analyse, dispose, judgeMove } from '../../engine';
import { Board } from '../components/Board';
import { Confirm, Failed, Loading, MoveBox, Notice, PageHead, useKeys, Words } from '../components/bits';
import * as I from '../components/icons';
import { announce } from '../lib/announce';
import { moveLabel, moveNumber, nagSymbols, pvText, scoreText, scoreWords, verdictText } from '../lib/chessText';
import { chapterName, useCourseData } from '../lib/courseData';
import { go, to } from '../lib/router';
import { asError, isAbort } from '../lib/useAsync';
import { Missing } from './Missing';

export function EditorPage({ id, chapterId, nodeId }: { id: string; chapterId: string; nodeId: string | null }) {
  const { data, error, loading, reload } = useCourseData(id);
  const [edited, setEdited] = useState<Course>();
  if (loading) return <Loading what="the chapter" />;
  if (error) return <Failed error={error} retry={reload} />;
  const course = edited ?? data?.course;
  const chapter = course?.chapters.find((c) => c.id === chapterId);
  if (!course || !chapter) return <Missing what="chapter" back={data ? to.course(id) : to.home()} />;
  return (
    <Editor
      course={course}
      chapter={chapter}
      nodeId={nodeId && findNode(chapter, nodeId) ? nodeId : null}
      onSave={async (edit) => setEdited(await updateCourse(id, edit))}
    />
  );
}

const parentOf = (id: string) => id.split(' ').slice(0, -1).join(' ') || null;
/** What adding a move of yours does to the lines you learn. */
type Use = 'instead' | 'also' | 'no';

function Editor({ course, chapter, nodeId, onSave }: { course: Course; chapter: Chapter; nodeId: string | null; onSave: (edit: (latest: Course) => Course) => Promise<void> }) {
  const node = nodeId ? findNode(chapter, nodeId) : null;
  const parentId = nodeId && parentOf(nodeId);
  const fen = node?.fenAfter ?? chapter.startFen;
  const children = node?.children ?? chapter.children;
  const [pending, setPending] = useState<{ from: string | null; uci: string; san: string; fenAfter: string }>();
  const [draftNote, setDraftNote] = useState('');
  const [use, setUse] = useState<Use>('instead');
  const [writing, setWriting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [failed, setFailed] = useState<Error>();
  const [engineOn, setEngineOn] = useState(false);
  useEffect(() => () => dispose(), []);

  const adding = pending?.from === nodeId ? pending : undefined;
  const mine = turnOf(fen) === course.side;
  const goTo = (id: string | null) => {
    setPending(undefined);
    setWriting(false);
    go(to.edit(course.id, chapter.id, id), true);
  };
  const save = async (edit: (latest: Course) => Course, then?: () => void) => {
    try {
      await onSave(edit);
      setFailed(undefined);
      then?.();
    } catch (e) {
      setFailed(asError(e));
    }
  };
  const play = (uci: string) => {
    const move = playMove(fen, uci);
    if (!move) return;
    const known = children.find((c) => c.uci === move.uci);
    if (known) return goTo(known.id);
    setPending({ from: nodeId, uci: move.uci, san: move.san, fenAfter: move.fenAfter });
    setDraftNote('');
    setUse('instead');
    announce(`${move.san} is not in this chapter yet. Add it or take it back.`);
  };
  const confirmAdd = () => {
    if (!adding) return;
    const newId = nodeId ? `${nodeId} ${adding.uci}` : adding.uci;
    const key = posKey(fen);
    const chosen = course.choices[key] ?? [];
    const current = chosen.length ? chosen : children[0] ? [children[0].uci] : [];
    const choice = !mine || (use === 'no' && children[0]) ? {} : { [key]: use === 'also' ? [...current.filter((u) => u !== adding.uci), adding.uci] : [adding.uci] };
    void save(
      (latest) => {
        const { course: added } = addMove(latest, chapter.id, nodeId, adding.uci, draftNote.trim() || undefined);
        return { ...added, choices: { ...added.choices, ...choice } };
      },
      () => goTo(newId),
    );
  };
  const first = children[0];
  const back = () => {
    if (adding) setPending(undefined);
    else if (nodeId) goTo(parentId || null);
  };
  const forward = () => {
    if (!adding && first) goTo(first.id);
  };
  useKeys({ ArrowLeft: back, ArrowRight: forward, ' ': forward });

  const shownFen = adding?.fenAfter ?? fen;
  const fenBefore = (parentId && findNode(chapter, parentId)?.fenAfter) || chapter.startFen;
  const ownMove = Boolean(node?.userAdded);
  const text = node ? node.comment : chapter.intro;

  return (
    <div className="editor">
      <PageHead back={to.course(course.id)} backLabel={course.title} title={chapterName(chapter)} />
      {failed && <Notice tone="bad" title="That wasn't saved."><p>{failed.message}</p></Notice>}
      <div className="editor-body">
        <div className="editor-board">
          <Board fen={shownFen} orientation={course.side} lastMove={adding?.uci ?? node?.uci} shapes={adding ? [] : (node?.shapes ?? chapter.introShapes)} onMove={adding ? undefined : play} />
          <div className="stepper">
            <button type="button" className="btn btn-icon" aria-label="To the start" onClick={() => goTo(null)} disabled={!nodeId}><I.ToStart /></button>
            <button type="button" className="btn btn-icon" aria-label="Back a move" onClick={back} disabled={!nodeId && !adding}><I.Back /></button>
            <button type="button" className="btn btn-icon" aria-label="Forward a move" onClick={forward} disabled={!first || Boolean(adding)}><I.Forward /></button>
            <button type="button" className="btn btn-icon" aria-label="To the end of this line" onClick={() => goTo(lastOf(node, chapter))} disabled={!first || Boolean(adding)}><I.ToEnd /></button>
          </div>
          <MoveBox fen={fen} onMove={play} disabled={Boolean(adding)} />
        </div>

        <div className="editor-side">
          {adding ? (
            <section className="panel">
              <p className="eyebrow">New move</p>
              <h2>{moveLabel(fen, adding.san)}</h2>
              {engineOn && <Verdict fen={fen} uci={adding.uci} san={adding.san} />}
              {mine && first && (
                <fieldset className="use">
                  <legend>What should you learn here?</legend>
                  {([['instead', `${adding.san} instead`], ['also', `${adding.san} as well`], ['no', 'Keep my lines as they are']] as const).map(([value, label]) => (
                    <label key={value}><input type="radio" name="use" checked={use === value} onChange={() => setUse(value)} />{label}</label>
                  ))}
                </fieldset>
              )}
              {!mine && <p className="muted">Your opponent plays this one. Add your reply next, or there's nothing to train.</p>}
              <label htmlFor="new-note">Your note <small>optional</small></label>
              <textarea id="new-note" rows={3} value={draftNote} onChange={(e) => setDraftNote(e.target.value)} placeholder="Why this move?" />
              <div className="row">
                <button type="button" className="btn btn-main" onClick={confirmAdd}>Add {adding.san}</button>
                <button type="button" className="btn btn-quiet" onClick={() => setPending(undefined)}>Take it back</button>
              </div>
            </section>
          ) : (
            <section className="panel">
              <p className="eyebrow">{!node ? 'Starting position' : ownMove ? 'Your move, added by you' : 'From the study'}</p>
              <h2>
                {node ? moveLabel(fenBefore, node.san) : chapterName(chapter)}
                {node && nagSymbols(node.nags).map((n) => <span key={n.symbol} title={n.meaning}> {n.symbol}</span>)}
              </h2>
              {writing && node ? (
                <NoteForm key={node.id} node={node} onCancel={() => setWriting(false)} onSave={(t) => save((latest) => setNote(latest, chapter.id, node.id, t), () => setWriting(false))} />
              ) : (
                <>
                  <Words
                    comment={text}
                    note={node?.note}
                    silent={!node ? 'Play a move on the board to step in, or to add your own.' : !ownMove ? undefined : node.note ? null : 'No note yet.'}
                  />
                  {node && (
                    <div className="row">
                      <button type="button" className="btn btn-quiet" onClick={() => setWriting(true)}><I.Pencil />{node.note ? 'Edit your note' : 'Write a note'}</button>
                      {ownMove && <button type="button" className="btn btn-quiet" onClick={() => setRemoving(true)}><I.Trash />Remove</button>}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          <section className="engine">
            <label className="switch">
              <input type="checkbox" role="switch" checked={engineOn} onChange={(e) => setEngineOn(e.target.checked)} />
              <span aria-hidden="true" />Stockfish
            </label>
            {engineOn && <Analysis fen={shownFen} />}
          </section>

          <Tree chapter={chapter} at={nodeId} onPick={goTo} />
        </div>
      </div>
      {removing && node && (
        <Confirm
          title={`Remove ${node.san}?`}
          body={node.children.length ? 'The moves after it go too.' : 'You can add it again later.'}
          yes="Remove"
          onNo={() => setRemoving(false)}
          onYes={() => {
            setRemoving(false);
            void save((latest) => removeMove(latest, chapter.id, node.id), () => goTo(parentId || null));
          }}
        />
      )}
    </div>
  );
}

function lastOf(node: MoveNode | null, chapter: Chapter): string | null {
  let at = node ?? chapter.children[0];
  while (at?.children[0]) at = at.children[0];
  return at?.id ?? null;
}

function NoteForm({ node, onSave, onCancel }: { node: MoveNode; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(node.note ?? '');
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(text);
      }}
    >
      <label htmlFor="note">Your note</label>
      <textarea id="note" ref={box} rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row">
        <button type="submit" className="btn btn-main" disabled={!node.note && !text.trim()}>Save note</button>
        <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/* ---------- Engine: only ever used here and in the import check ---------- */

function useEngine<T>(key: string, run: (signal: AbortSignal) => Promise<T>) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: Error }>();
  useEffect(() => {
    const abort = new AbortController();
    // A short wait, so stepping quickly through moves doesn't start a search for each.
    const timer = setTimeout(() => {
      run(abort.signal).then(
        (data) => !abort.signal.aborted && setResult({ key, data }),
        (e) => !abort.signal.aborted && !isAbort(e) && setResult({ key, error: asError(e) }),
      );
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
    // `key` stands in for everything `run` closes over.
  }, [key]);
  return result?.key === key ? result : undefined;
}

function Analysis({ fen }: { fen: string }) {
  const result = useEngine<EngineLine[]>(fen, (signal) => analyse(fen, { multiPv: 3, signal }));
  if (result?.error) return <Notice tone="bad" title="The engine stopped."><p>{result.error.message}</p></Notice>;
  if (!result?.data) return <p className="muted" role="status">Thinking…</p>;
  const [top] = result.data;
  if (!top) return <p className="muted">The game is over here.</p>;
  return (
    <>
      <p className="eval"><b>{scoreText(top.score)}</b> {scoreWords(top.score)}</p>
      <ol className="pvs">
        {result.data.map((l) => <li key={l.uci}><b>{scoreText(l.score)}</b><span className="san">{pvText(fen, l)}</span></li>)}
      </ol>
    </>
  );
}

function Verdict({ fen, uci, san }: { fen: string; uci: string; san: string }) {
  const result = useEngine<MoveVerdict>(`${fen}|${uci}`, (signal) => judgeMove(fen, uci, { signal }));
  if (result?.error) return <Notice tone="bad" title="The engine couldn't judge this move."><p>{result.error.message}</p></Notice>;
  if (!result?.data) return <p className="muted" role="status">Checking {san}…</p>;
  const v = result.data;
  return (
    <p className={`verdict verdict-${v.verdict}`} role="status">
      {v.verdict === 'good' ? <I.Check /> : v.verdict === 'playable' ? <I.Chip /> : <I.Flag />}
      {verdictText(v, san)}
    </p>
  );
}

/* ---------- Move tree ---------- */

interface Row { node: MoveNode; fenBefore: string; numbered: boolean }
type Part = { type: 'run'; rows: Row[] } | { type: 'side'; node: MoveNode; fenBefore: string };

function Tree({ chapter, at, onPick }: { chapter: Chapter; at: string | null; onPick: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const now = el?.querySelector<HTMLElement>('[aria-current]');
    if (el && now) el.scrollTop = now.offsetTop - el.clientHeight / 2;
  }, [at]);
  return (
    <div className="tree" ref={box} role="group" aria-label="Moves in this chapter">
      <Branch nodes={chapter.children} fenBefore={chapter.startFen} at={at} onPick={onPick} />
    </div>
  );
}

/** Main line in a run; side lines indented beneath the move they replace. */
function Branch({ nodes, fenBefore, at, onPick }: { nodes: MoveNode[]; fenBefore: string; at: string | null; onPick: (id: string) => void }) {
  const parts = useMemo(() => {
    const out: Part[] = [];
    let run: Row[] = [];
    let children = nodes;
    let before = fenBefore;
    let numbered = true;
    while (children[0]) {
      const [main, ...others] = children as [MoveNode, ...MoveNode[]];
      run.push({ node: main, fenBefore: before, numbered });
      numbered = false;
      if (others.length) {
        out.push({ type: 'run', rows: run });
        for (const node of others) out.push({ type: 'side', node, fenBefore: before });
        run = [];
        numbered = true;
      }
      before = main.fenAfter;
      children = main.children;
    }
    if (run.length) out.push({ type: 'run', rows: run });
    return out;
  }, [nodes, fenBefore]);

  return parts.map((part, i) =>
    part.type === 'run' ? (
      <p key={i} className="tree-run">
        {part.rows.map(({ node, fenBefore: before, numbered }) => (
          <button key={node.id} type="button" className={node.userAdded ? 'mine' : ''} aria-current={node.id === at ? 'true' : undefined} onClick={() => onPick(node.id)}>
            {(numbered || turnOf(before) === 'white') && <small>{moveNumber(before)}</small>}
            {node.san}
            {(node.comment || node.note) && <i className="dot"><span className="sr"> (has a comment)</span></i>}
          </button>
        ))}
      </p>
    ) : (
      <div key={part.node.id} className="tree-side">
        <Branch nodes={[part.node]} fenBefore={part.fenBefore} at={at} onPick={onPick} />
      </div>
    ),
  );
}
