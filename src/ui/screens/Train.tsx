import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { extractLines, findForks, type ForkMove, playMove } from '../../chess';
import { drillQueue, recordEffect, survivalQueue, troubleQueue, unlockLine } from '../../db';
import type { SessionEvent, SessionMode, SessionState } from '../../domain/contracts';
import type { Course, Line, LineStep, Shape } from '../../domain/types';
import { reduceSession, startSession, whyPrompts } from '../../learning';
import { Board, type Flash } from '../components/Board';
import { Failed, Loading, MoveBox, Notice, Prose, RecallPips, useKeys, Words } from '../components/bits';
import { OtherReplies } from '../components/Trigger';
import * as I from '../components/icons';
import { announce } from '../lib/announce';
import { colorName, hideMove, moveLabel, nagSymbols, other, pieceHint, plural, whenDue } from '../lib/chessText';
import { chapterName, chapterOf, type CourseData, lineTitle, loadCourseData, pickLine, pickTitle, useCourseData } from '../lib/courseData';
import { bestKey, loadGame, WHY_KEY } from '../lib/game';
import { readLocal, useReducedMotion, writeLocal } from '../lib/prefs';
import { type DrillKind, go, type LearnMode, to } from '../lib/router';
import { sound } from '../lib/sound';
import { asError, useAsync } from '../lib/useAsync';
import { Missing } from './Missing';

const MODE_NAME: Record<SessionMode, string> = { watch: 'Watch', guided: 'With help', recall: 'From memory', drill: 'Drill' };
const LADDER: LearnMode[] = ['watch', 'guided', 'recall'];

/* ---------- Learning one line ---------- */

export function LearnPage({ id, lineId, mode }: { id: string; lineId: string; mode: LearnMode }) {
  const { data, error, loading, reload } = useCourseData(id);
  const [run, setRun] = useState(0);
  // Shown as it stood when the run began; the summary loads its own copy afterwards.
  if (loading) return <Loading what="the line" />;
  if (error) return <Failed error={error} retry={reload} />;
  const line = data?.lines.find((l) => l.id === lineId);
  if (!data || !line) return <Missing what="line" back={data ? to.course(id) : to.home()} />;
  return (
    <Runner
      key={`${lineId}/${mode}/${run}`}
      course={data.course}
      line={line}
      mode={mode}
      autoUntil={mode === 'watch' ? knownPrefix(line, data) : 0}
      renderDone={(result) => <LearnDone data={data} line={line} mode={mode} result={result} again={() => { reload(); setRun((n) => n + 1); }} />}
    />
  );
}

/** Moves already met in a line the learner has started, so watching can move through them quickly. */
function knownPrefix(line: Line, { lines, progress }: CourseData): number {
  if (line.newFrom < 4) return 0;
  const path = (l: Line) => l.steps.slice(0, line.newFrom).map((s) => s.uci).join(' ');
  const seen = lines.some((l) => {
    const stage = progress.get(l.id)?.stage;
    return l.id !== line.id && (stage === 'learning' || stage === 'drilling') && l.startFen === line.startFen && path(l) === path(line);
  });
  return seen ? line.newFrom : 0;
}

interface RunResult {
  clean: boolean;
  missed: number[];
  hinted: number[];
  /** Resolves once the run is saved. */
  saved: Promise<unknown>;
}

function LearnDone({ data, line, mode, result, again }: { data: CourseData; line: Line; mode: LearnMode; result: RunResult; again: () => void }) {
  const { course } = data;
  const after = useAsync(async () => {
    await result.saved;
    return loadCourseData(course.id);
  }, `${line.id}/${mode}`);

  if (mode !== 'recall') {
    const next = mode === 'watch' ? 'guided' : 'recall';
    return (
      <DoneCard
        title={mode === 'watch' ? "That's the whole line." : 'You played it through.'}
        body={mode === 'watch' ? 'Now play your side. Arrows help on moves that are new.' : 'Now try it with no help. Three clean runs, spaced out, put it in your drill pool.'}
        primary={{ label: mode === 'watch' ? 'Play it with help' : 'Play it from memory', run: () => go(to.learn(course.id, line.id, next)) }}
        secondary={[{ label: mode === 'watch' ? 'Watch again' : 'Go through it again', run: again }]}
      />
    );
  }

  if (after.error) return <Failed error={after.error} />;
  if (!after.data) return <Loading what="your result" />;
  const before = data.progress.get(line.id);
  const now = after.data.progress.get(line.id);
  const was = before?.cleanRecalls ?? 0;
  const count = now?.cleanRecalls ?? 0;
  const counted = count > was;
  const unlocked = now?.stage === 'drilling' && before?.stage !== 'drilling';
  const pick = pickLine(after.data.lines, after.data.progress, Date.now(), line.id);
  const toCourse = { label: 'Back to the course', run: () => go(to.course(course.id)) };
  const another = pick && {
    label: pickTitle(pick, course),
    run: async () => {
      if (pick.unlock) await unlockLine(course.id, pick.line.id);
      go(to.learn(course.id, pick.line.id, pick.mode));
    },
  };

  if (!result.clean) {
    return (
      <DoneCard
        title="Finished, with some help."
        body={`${missSummary(result)} A run counts when every move is right first time without a hint.`}
        pips={count}
        review={{ line, steps: [...result.missed, ...result.hinted] }}
        primary={{ label: 'Try again from memory', run: again }}
        secondary={another ? [another, toCourse] : [toCourse]}
      />
    );
  }
  return (
    <DoneCard
      win
      title={unlocked ? 'Line learned.' : before?.stage === 'drilling' ? 'Still got it.' : counted ? `Clean run: ${count} of 3.` : 'Clean run.'}
      body={
        unlocked
          ? 'It joins your drill pool, and its moves come back just before you would forget them.'
          : before?.stage === 'drilling'
            ? 'This line is already in your drill pool.'
            : counted
              ? 'Do a different line before you come back to this one. The gap is what makes it stick.'
              : "It came too soon after your last clean run to count. Do another line first, or come back in ten minutes."
      }
      pips={before?.stage === 'drilling' ? undefined : count}
      freshPip={counted}
      primary={another ?? toCourse}
      secondary={another ? [toCourse] : [{ label: 'Play it again', run: again }]}
    />
  );
}

const missSummary = ({ missed, hinted }: Pick<RunResult, 'missed' | 'hinted'>) =>
  [missed.length && `${plural(missed.length, 'move')} missed`, hinted.length && `${plural(hinted.length, 'hint')} used`].filter(Boolean).join(', ') + '.';

/* ---------- Drilling due moves ---------- */

const LIVES = 3;
const KIND_NAME: Record<DrillKind, string> = { due: 'Drill', survival: 'Survival', trouble: 'Trouble spots' };
const QUEUE = { due: drillQueue, survival: survivalQueue, trouble: troubleQueue };

export function DrillPage({ id, kind }: { id: string; kind: DrillKind }) {
  const [round, setRound] = useState(0);
  const { data, error, loading, reload } = useAsync(async () => {
    const [course, queue, game] = await Promise.all([loadCourseData(id), QUEUE[kind](id), loadGame()]);
    return course && { ...course, queue, xp: game.xp };
  }, `${id}/${round}`);
  const [index, setIndex] = useState(0);
  const [totals, setTotals] = useState({ missed: 0, lines: 0, right: 0 });
  if (loading) return <Loading what="your drill" />;
  if (error) return <Failed error={error} retry={reload} />;
  if (!data) return <Missing what="course" back={to.home()} />;
  const item = data.queue[index];
  if (!item) return kind === 'due' ? <NothingDue data={data} /> : <NothingExtra data={data} kind={kind} />;
  const lives = LIVES - totals.missed;
  const last = index === data.queue.length - 1;
  return (
    <Runner
      key={`${round}/${index}`}
      course={data.course}
      line={item.line}
      mode="drill"
      autoUntil={item.autoUntil}
      tally={kind === 'survival' ? `${plural(totals.right, 'move')} right, ${lives === 1 ? '1 life' : `${lives} lives`} left` : `Line ${index + 1} of ${data.queue.length}`}
      tag={KIND_NAME[kind]}
      renderDone={(result) => {
        const missed = totals.missed + result.missed.length + result.hinted.filter((i) => !result.missed.includes(i)).length;
        const wrong = missed - totals.missed;
        const right = totals.right + item.line.steps.filter((s, i) => s.by === 'learner' && i >= item.autoUntil).length - wrong;
        const review = { line: item.line, steps: [...result.missed, ...result.hinted] };
        if (last || (kind === 'survival' && missed >= LIVES)) {
          return (
            <DrillDone
              id={id}
              kind={kind}
              xpBefore={data.xp}
              right={right}
              saved={result.saved}
              missed={missed}
              lines={totals.lines + 1}
              review={review}
              another={() => {
                setIndex(0);
                setTotals({ missed: 0, lines: 0, right: 0 });
                setRound((n) => n + 1);
              }}
            />
          );
        }
        return (
          <DoneCard
            win={result.clean}
            title={result.clean ? 'All correct.' : 'Line finished.'}
            body={result.clean ? 'Every move from memory.' : `${missSummary(result)} Those moves will come back sooner.`}
            review={review}
            primary={{
              label: 'Next line',
              run: () => {
                setTotals({ missed, lines: totals.lines + 1, right });
                setIndex(index + 1);
              },
            }}
            secondary={[{ label: 'Stop here', run: () => go(to.course(id)) }]}
          />
        );
      }}
    />
  );
}

function DrillDone({ id, kind, xpBefore, right, saved, missed, lines, review, another }: { id: string; kind: DrillKind; xpBefore: number; right: number; saved: Promise<unknown>; missed: number; lines: number; review: Review; another: () => void }) {
  const after = useAsync(async () => {
    await saved;
    const [course, game] = await Promise.all([loadCourseData(id), loadGame()]);
    return course && { ...course, game };
  }, id);
  const [best] = useState(() => Number(readLocal(bestKey(id))) || 0);
  useEffect(() => {
    if (kind === 'survival' && right > best) writeLocal(bestKey(id), String(right));
  }, [kind, right, best, id]);
  if (after.error) return <Failed error={after.error} />;
  if (!after.data) return <Loading what="your result" />;
  const earned = after.data.game.xp - xpBefore;
  const gained = earned > 0 ? `+${earned} XP.` : '';
  const { dueNow, nextDue } = after.data.stats;
  const back = { label: 'Back to the course', run: () => go(to.course(id)) };
  if (kind !== 'due') {
    const survived = kind === 'survival' && missed < LIVES;
    return (
      <DoneCard
        win={kind === 'survival' ? survived || right > best : missed === 0}
        title={kind === 'trouble' ? 'Trouble spots done.' : survived ? 'You survived every line.' : right > best && best > 0 ? 'New best.' : 'Out of lives.'}
        body={[
          kind === 'survival' ? `${plural(right, 'move')} right.${right <= best ? ` Your best is ${best}.` : ''}` : 'A position leaves this list after three clean answers in a row.',
          gained,
        ].join(' ')}
        review={review}
        primary={{ label: 'Go again', run: another }}
        secondary={[back]}
      />
    );
  }
  return (
    <DoneCard
      win={missed === 0}
      title={missed === 0 ? 'Drill done, no mistakes.' : 'Drill done.'}
      body={[
        `${plural(lines, 'line')} played${missed ? `, ${plural(missed, 'move')} to keep working on` : ''}.`,
        dueNow > 0 ? `${plural(dueNow, 'move')} still due.` : nextDue ? `Next moves due ${whenDue(nextDue, Date.now())}.` : '',
        gained,
      ].join(' ')}
      review={review}
      primary={dueNow > 0 ? { label: `Drill ${plural(dueNow, 'move')}`, run: another } : back}
      secondary={dueNow > 0 ? [back] : []}
    />
  );
}

function NothingExtra({ data, kind }: { data: CourseData; kind: DrillKind }) {
  return (
    <section className="empty">
      <h1 tabIndex={-1}>{kind === 'trouble' && data.stats.drilling > 0 ? 'No trouble spots' : 'Nothing to play yet'}</h1>
      <p>{kind === 'trouble' && data.stats.drilling > 0 ? 'Moves you miss in a drill turn up here until you get them right three times in a row.' : 'Lines join in after three clean recalls.'}</p>
      <a className="btn btn-main" href={to.course(data.course.id)}>Back to the course</a>
    </section>
  );
}

function NothingDue({ data }: { data: CourseData }) {
  const { stats, course } = data;
  return (
    <section className="empty">
      <h1 tabIndex={-1}>Nothing to drill right now</h1>
      <p>
        {stats.drilling === 0
          ? 'Lines join the drill pool after three clean recalls.'
          : stats.nextDue
            ? `Your next moves are due ${whenDue(stats.nextDue, Date.now())}. Waiting is part of the method.`
            : 'Your next moves are not due yet.'}
      </p>
      <a className="btn btn-main" href={to.course(course.id)}>Back to the course</a>
    </section>
  );
}

/* ---------- The board and what surrounds it ---------- */

interface RunnerProps {
  course: Course;
  line: Line;
  mode: SessionMode;
  autoUntil: number;
  tally?: string;
  tag?: string;
  renderDone: (result: RunResult) => React.ReactNode;
}

function Runner({ course, line, mode, autoUntil, tally, tag = 'Drill', renderDone }: RunnerProps) {
  const testing = mode === 'recall' || mode === 'drill';
  const chapter = chapterOf(course, line.chapterId);
  const reduced = useReducedMotion();
  const [state, setState] = useState(() => startSession(line, mode, { autoUntil }));
  const live = useRef(state);
  const saved = useRef<Promise<unknown>>(Promise.resolve());
  const [saveError, setSaveError] = useState<Error>();
  const [begun, setBegun] = useState(() => !(mode === 'watch' && chapter?.intro && extractLines(course).find((l) => l.chapterId === line.chapterId)?.id === line.id));
  const [look, setLook] = useState<number | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash>();
  const [alternative, setAlternative] = useState<string>();
  /** In a correction the wrong move stays on the board for a moment before the right one replaces it. */
  const [reveal, setReveal] = useState(false);

  const send = useCallback(
    (event: SessionEvent) => {
      const before = live.current;
      const { state: next, effects } = reduceSession(before, event);
      if (next === before) return;
      live.current = next;
      setState(next);
      for (const effect of effects) {
        // Kept in order: the 'finished' record depends on the attempts before it.
        saved.current = saved.current.then(() => recordEffect(course.id, effect));
        saved.current.catch((e) => setSaveError(asError(e)));
      }
      say(before, next, event);
      if (next.phase === 'done') sound('done');
      else if (event.type === 'play') sound(next.phase === 'correction' ? 'bad' : 'good');
      else if (event.type === 'advance' && next.ply > before.ply) sound('move');
    },
    [course.id],
  );

  const forks = useMemo(() => (testing ? new Map<string, ForkMove[]>() : findForks(extractLines(course))), [course, testing]);
  const prompts = useMemo(() => (mode === 'guided' && readLocal(WHY_KEY) !== 'off' ? whyPrompts(line) : []), [mode, line]);
  const [answered, setAnswered] = useState<number[]>([]);

  const { ply, phase, hint } = state;
  const steps = line.steps;
  const step = steps[ply];
  const played = steps[ply - 1];
  const side = course.side;

  const play = (played: string) => {
    if (phase !== 'await' || !step) return;
    // Castling can arrive as king-takes-rook; the study always has the king's two-square move.
    const uci = playMove(step.fenBefore, played)?.uci ?? played;
    setLook(null);
    const right = uci === step.uci || step.accepted.includes(uci);
    setReveal(false);
    setAlternative(right && uci !== step.uci ? playMove(step.fenBefore, uci)?.san : undefined);
    setFlash({ square: uci.slice(2, 4), kind: right ? 'good' : 'bad', id: Date.now() });
    send({ type: 'play', uci });
  };

  // Moves that play themselves: the opponent's, known openings, and moves with nothing to read.
  const holdForReading = mode === 'watch' && phase === 'opponent' && ply > autoUntil && played?.by === 'opponent' && hasWords(played);
  const paused = look !== null || !begun;
  useEffect(() => {
    if (paused) return;
    let delay: number | undefined;
    if (phase === 'opponent' && !holdForReading) delay = ply < autoUntil ? 240 : ply === 0 ? 700 : 550;
    if (phase === 'explain' && mode === 'guided' && !hasWords(played)) delay = 900;
    if (delay === undefined) return;
    const timer = setTimeout(() => send({ type: 'advance' }), delay);
    return () => clearTimeout(timer);
  }, [ply, phase, paused, holdForReading, autoUntil, mode, played, send]);

  useEffect(() => {
    if (phase !== 'correction' || reveal) return;
    const timer = setTimeout(() => {
      setReveal(true);
      setFlash(undefined);
    }, 1000);
    return () => clearTimeout(timer);
  }, [phase, reveal]);

  const needsNext = holdForReading || phase === 'explain';
  const asking = phase === 'explain' && prompts.includes(ply - 1) && !answered.includes(ply - 1);
  const next = () => {
    if (look !== null) return setLook(look + 1 >= ply ? null : look + 1);
    if (!begun) return setBegun(true);
    if (phase === 'correction') return retry();
    if (asking) return setAnswered([...answered, ply - 1]);
    if (needsNext) send({ type: 'advance' });
  };
  const retry = () => {
    if (phase !== 'correction') return;
    setFlash(undefined);
    send({ type: 'retry' });
  };
  const askHint = () => phase === 'await' && look === null && hint !== 'arrow' && send({ type: 'hint' });
  const lookBack = () => {
    const from = look ?? ply;
    if (from > 0) setLook(from - 1);
  };
  useKeys({ ' ': next, ArrowRight: next, ArrowLeft: lookBack, h: askHint, r: retry });

  /* What the board shows. `look` counts the moves already on the board. */
  const view = useMemo((): { fen: string; last?: string; shapes: Shape[]; pointer?: string } => {
    const shown = look === null && line.epilogues?.find((e) => e.nodeId === reply);
    if (shown) return { fen: shown.fenAfter, last: shown.uci, shapes: [] };
    if (look !== null) {
      const at = steps[look - 1];
      return { fen: at?.fenAfter ?? line.startFen, last: at?.uci, shapes: at?.shapes ?? [] };
    }
    if (phase === 'correction' && step && state.wrongUci) {
      if (reveal) return { fen: step.fenAfter, last: step.uci, shapes: step.shapes };
      const wrong = playMove(step.fenBefore, state.wrongUci);
      return { fen: wrong?.fenAfter ?? step.fenBefore, last: state.wrongUci, shapes: [] };
    }
    const now = { fen: played?.fenAfter ?? line.startFen, last: played?.uci };
    if (ply === 0) return { ...now, shapes: testing ? [] : (chapter?.introShapes ?? []) };
    // The author's arrows often point at the answer, so a test hides them until the run is over.
    if (phase === 'await') {
      return { ...now, shapes: testing || hint === 'arrow' ? [] : (played?.shapes ?? []), pointer: hint === 'arrow' ? step?.uci : undefined };
    }
    return { ...now, shapes: testing && phase === 'opponent' ? [] : (played?.shapes ?? []) };
  }, [look, phase, reveal, state.wrongUci, ply, hint, steps, step, played, line, reply, chapter, testing]);

  const done = phase === 'done';
  const boardFen = view.fen;
  const canMove = phase === 'await' && look === null;

  return (
    <div className={`train mode-${mode}`}>
      <header className="train-head">
        <a className="back" href={to.course(course.id)} aria-label="Leave and go back to the course"><I.Cross /></a>
        <div className="train-title">
          {/* A line is named after its moves, so its name waits until the test is over. */}
          <h1 tabIndex={-1}>{done || !testing ? lineTitle(line) : mode === 'drill' ? tally : chapterName(chapter)}</h1>
          <p>{done || !testing ? chapterName(chapter) : mode === 'drill' ? 'Any of your lines' : 'From memory'}</p>
        </div>
        {mode === 'drill' ? (
          <span className="mode-tag">{tag}</span>
        ) : (
          <ol className="ladder" aria-label="Steps for this line">
            {LADDER.map((m) => (
              <li key={m} className={m === mode ? 'on' : LADDER.indexOf(m) < LADDER.indexOf(mode as LearnMode) ? 'past' : ''}>
                <a href={to.learn(course.id, line.id, m)} aria-current={m === mode ? 'step' : undefined}>{MODE_NAME[m]}</a>
              </li>
            ))}
          </ol>
        )}
      </header>
      <Track state={state} />
      <div className="train-board">
        <Board fen={boardFen} orientation={side} lastMove={view.last} shapes={view.shapes} pointer={view.pointer} onMove={canMove ? play : undefined} flash={reduced && flash?.kind === 'good' ? undefined : flash} />
      </div>

      <div className="train-side">
        {saveError && <Notice tone="bad" title="This run isn't being saved."><p>{saveError.message}</p></Notice>}
        {look !== null ? (
          <Panel eyebrow={look === 0 ? 'Starting position' : 'Looking back'} title={look ? moveLabel(steps[look - 1]!.fenBefore, steps[look - 1]!.san) : 'Start'}>
            <Explanation step={steps[look - 1]} hidden={testing && !done && steps[look - 1]?.by === 'opponent'} />
          </Panel>
        ) : done ? (
          renderDone({ clean: testing && !state.missed.length && !state.hinted.length, missed: state.missed, hinted: state.hinted, saved: saved.current })
        ) : !begun ? (
          <Panel eyebrow="About this chapter" title={chapterName(chapter)}>
            <div className="prose"><Prose text={chapter?.intro ?? ''} /></div>
          </Panel>
        ) : (
          <>
            <Coach state={state} side={side} testing={testing} alternative={alternative} reveal={reveal} asking={asking} />
            {!testing && played?.by === 'opponent' && (phase === 'await' || phase === 'opponent') && ply > autoUntil && <OtherReplies course={course} options={forks.get(played.keyBefore)} played={played.uci} />}
          </>
        )}

        {done && look === null && <Epilogues line={line} side={side} open={reply} onOpen={setReply} />}
        <div className="controls">
          {(look !== null || !begun || needsNext) && !done && (
            <button type="button" className="btn btn-main" onClick={next}>
              {look !== null ? 'Forward' : !begun ? 'Start the line' : asking ? 'Show the reason' : 'Next'} <kbd>Space</kbd>
            </button>
          )}
          {look !== null && done && <button type="button" className="btn btn-main" onClick={() => setLook(null)}>Back to the result</button>}
          {look === null && phase === 'correction' && (
            <button type="button" className="btn btn-main" onClick={retry}>Try that move again <kbd>R</kbd></button>
          )}
          {look === null && phase === 'await' && hint !== 'arrow' && (
            <button type="button" className="btn btn-quiet" onClick={askHint}>
              <I.Bulb />{hint === 'none' ? 'Hint' : 'Show the move'} <kbd>H</kbd>
            </button>
          )}
        </div>
        {!done && mode !== 'watch' && <MoveBox fen={step?.fenBefore ?? line.startFen} onMove={play} onEmpty={next} disabled={!canMove} />}
        <Scoresheet line={line} shown={done ? steps.length : ply} at={look ?? ply} missed={state.missed} onPick={(n) => setLook(n === ply ? null : n)} />
      </div>
    </div>
  );
}

/** Spoken result of each event, for screen readers. */
function say(before: SessionState, next: SessionState, event: SessionEvent) {
  const mover = before.line.steps[before.ply];
  const yours = next.phase === 'await' ? ' Your move.' : '';
  if (event.type === 'play' && mover) {
    if (next.phase === 'correction') {
      const wrong = playMove(mover.fenBefore, event.uci)?.san ?? event.uci;
      announce(`Not this time. You played ${wrong}. The move is ${mover.san}.`);
    } else announce(`Correct, ${mover.san}.${next.phase === 'done' ? ' Line finished.' : ''}`);
  } else if (event.type === 'advance' && before.phase === 'opponent' && mover) {
    announce(`${mover.by === 'opponent' ? 'Opponent' : 'You'} played ${mover.san}.${yours}`);
  } else if (event.type === 'retry') announce('Back before the mistake. Your move.');
  else if (event.type === 'hint' && mover) announce(next.hint === 'arrow' ? `The move is ${mover.san}.` : `Hint: ${pieceHint(mover.san)}`);
  else if (next.phase === 'done') announce('Line finished.');
}

/** One notch per move of yours: the run at a glance. */
function Track({ state }: { state: SessionState }) {
  const mine = state.line.steps.flatMap((s, i) => (s.by === 'learner' ? [i] : []));
  const passed = mine.filter((i) => i < state.ply).length;
  return (
    <div className="track" role="progressbar" aria-label="Your moves" aria-valuemin={0} aria-valuemax={mine.length} aria-valuenow={passed} aria-valuetext={`${passed} of ${mine.length} moves`}>
      {mine.map((i, n) => {
        const kind = state.missed.includes(i) ? 'miss' : state.hinted.includes(i) ? 'help' : i < state.ply ? 'ok' : '';
        return <i key={i} style={{ '--n': n } as React.CSSProperties} className={`${kind} ${i === state.ply ? 'now' : ''}`} />;
      })}
    </div>
  );
}

function Panel({ eyebrow, title, tone, children }: { eyebrow: string; title: string; tone?: 'good' | 'bad'; children?: React.ReactNode }) {
  return (
    <section className={`panel ${tone ? `panel-${tone}` : ''}`}>
      <p className="eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const hasWords = (s: LineStep | undefined) => Boolean(s?.comment || s?.note);
const masked = (text: string | undefined, answer: LineStep) => text && hideMove(text, answer.san);

function Explanation({ step, hidden }: { step?: LineStep; hidden?: boolean }) {
  if (!step) return null;
  if (hidden) return hasWords(step) ? <p className="muted">What's written about this move is hidden until the run is over.</p> : null;
  return (
    <>
      {nagSymbols(step.nags).map((n) => <p key={n.symbol} className="nag"><b>{n.symbol}</b> {n.meaning}</p>)}
      <Words comment={step.comment} note={step.note} />
    </>
  );
}

function Coach({ state, side, testing, alternative, reveal, asking }: { state: SessionState; asking: boolean; side: Course['side']; testing: boolean; alternative?: string; reveal: boolean }) {
  const { line, ply, phase, mode, hint } = state;
  const step = line.steps[ply];
  const played = line.steps[ply - 1];
  const them = colorName(other(side));
  const alt = alternative && played?.by === 'learner' && (
    <p className="muted">{alternative} is right too. This line goes on with {played.san}.</p>
  );

  if (phase === 'correction' && step) {
    const wrong = state.wrongUci ? playMove(step.fenBefore, state.wrongUci)?.san : undefined;
    return (
      <Panel eyebrow={`You played ${wrong ?? 'another move'}`} title={reveal ? `The move is ${moveLabel(step.fenBefore, step.san)}` : 'Not this one'} tone="bad">
        {reveal && <Explanation step={step} />}
      </Panel>
    );
  }
  if (phase === 'explain' && played) {
    return (
      <Panel eyebrow={mode === 'watch' ? 'Your move' : 'Correct'} title={moveLabel(played.fenBefore, played.san)} tone={mode === 'watch' ? undefined : 'good'}>
        {alt}
        {asking ? <p><strong>Why this move?</strong> Say the idea to yourself, then check it against the author's.</p> : <Explanation step={played} />}
      </Panel>
    );
  }
  if (phase === 'await' && step) {
    const opening = played ? `${them} played ${moveLabel(played.fenBefore, played.san)}` : `You are ${colorName(side)}`;
    return (
      <Panel eyebrow={opening} title="Your move">
        {!testing && played?.by === 'opponent' && <Words comment={masked(played.comment, step)} note={masked(played.note, step)} silent={null} />}
        {hint === 'text' && <HintText step={step} />}
        {hint === 'arrow' && <p className="hint-line"><I.Bulb />Play {step.san}.</p>}
        {hint === 'none' && testing && state.missed.includes(ply) && <p className="muted">You've just seen it. Play it on the board.</p>}
      </Panel>
    );
  }
  // The opponent is about to move.
  if (ply < state.autoUntil) return <Panel eyebrow="You know this part" title="Catching up…" />;
  if (played?.by === 'learner') {
    return (
      <Panel eyebrow={testing ? 'Correct' : 'Your move'} title={moveLabel(played.fenBefore, played.san)} tone={testing ? 'good' : undefined}>
        {alt}
      </Panel>
    );
  }
  if (played) {
    return (
      <Panel eyebrow={`${them} plays`} title={moveLabel(played.fenBefore, played.san)}>
        {!testing && hasWords(played) && <Explanation step={played} />}
      </Panel>
    );
  }
  return <Panel eyebrow={`You are ${colorName(side)}`} title={testing ? 'Play it from memory' : 'Here we go'} />;
}

function HintText({ step }: { step: LineStep }) {
  return (
    <div className="hint-text">
      <p className="hint-line"><I.Bulb />{pieceHint(step.san)}</p>
      <Words comment={masked(step.comment, step)} note={masked(step.note, step)} silent={null} />
    </div>
  );
}

/** What is said about the opponent's replies once your last move is played: often the verdict on the line. */
function Epilogues({ line, side, open, onOpen }: { line: Line; side: Course['side']; open: string | null; onOpen: (id: string | null) => void }) {
  if (!line.epilogues?.length) return null;
  const from = line.steps.at(-1)?.fenAfter ?? line.startFen;
  return (
    <section className="epilogues">
      <h3>If {colorName(other(side))} plays on</h3>
      <ul>
        {line.epilogues.map((e) => (
          <li key={e.nodeId}>
            <button type="button" className="san" aria-pressed={open === e.nodeId} onClick={() => onOpen(open === e.nodeId ? null : e.nodeId)}>
              {moveLabel(from, e.san)}<span className="sr"> on the board</span>
            </button>
            <Words comment={e.comment} note={e.note} silent={null} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Scoresheet({ line, shown, at, missed, onPick }: { line: Line; shown: number; at: number; missed: number[]; onPick: (n: number) => void }) {
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = box.current;
    const current = el?.querySelector<HTMLElement>('[aria-current]');
    if (el && current) el.scrollTo({ top: current.offsetTop - el.clientHeight / 2, left: current.offsetLeft - el.clientWidth / 2 });
  }, [at, shown]);
  if (!shown) return null;
  const rows: { no: string; cells: (number | null)[] }[] = [];
  line.steps.slice(0, shown).forEach((s, i) => {
    const fields = s.fenBefore.split(' ');
    const white = fields[1] !== 'b';
    if (white) rows.push({ no: fields[5] ?? '', cells: [i] });
    else if (rows.length) rows.at(-1)!.cells.push(i);
    else rows.push({ no: fields[5] ?? '', cells: [null, i] });
  });
  return (
    <ol className="scoresheet" aria-label="Moves so far" ref={box}>
      {rows.map((row) => (
        <li key={row.no}>
          <span className="no">{row.no}</span>
          {row.cells.map((i, c) =>
            i === null ? <span key={c} className="gap">…</span> : (
              <button key={c} type="button" className={missed.includes(i) ? 'missed' : ''} aria-current={at === i + 1 ? 'true' : undefined} onClick={() => onPick(i + 1)}>
                {line.steps[i]!.san}{missed.includes(i) && <span className="sr"> (missed)</span>}
              </button>
            ),
          )}
        </li>
      ))}
    </ol>
  );
}

/* ---------- End of a run ---------- */

interface Action { label: string; run: () => void }
interface Review { line: Line; steps: number[] }

function DoneCard({ title, body, win, pips, freshPip, review, primary, secondary }: {
  title: string; body: string; win?: boolean; pips?: number; freshPip?: boolean; review?: Review; primary: Action; secondary: Action[];
}) {
  const main = useRef<HTMLButtonElement>(null);
  // Focus lands on the next step, so Enter or Space carries on.
  useEffect(() => main.current?.focus({ preventScroll: true }), []);
  const steps = [...new Set(review?.steps)].sort((a, b) => a - b).map((i) => review!.line.steps[i]!);
  return (
    <section className={`panel done ${win ? 'done-win' : ''}`}>
      {pips !== undefined && <div className="done-pips" role="img" aria-label={`${pips} of 3 clean recalls`}><RecallPips count={pips} fresh={freshPip} /></div>}
      <h2>{title}</h2>
      <p>{body}</p>
      <div className="done-actions">
        <button type="button" ref={main} className="btn btn-main" onClick={primary.run}>{primary.label}</button>
        {secondary.map((a) => <button key={a.label} type="button" className="btn btn-quiet" onClick={a.run}>{a.label}</button>)}
      </div>
      {steps.length > 0 && (
        <details className="review" open>
          <summary><I.Down />Moves to look at</summary>
          <ul>
            {steps.map((s) => (
              <li key={s.nodeId}>
                <b className="san">{moveLabel(s.fenBefore, s.san)}</b>
                <Words comment={s.comment} note={s.note} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

