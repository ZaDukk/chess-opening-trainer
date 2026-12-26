import type { SessionEffect, SessionEvent, SessionMode, SessionState } from '../domain/contracts';
import type { Hint, Line, LineStep } from '../domain/types';

const isTest = (mode: SessionMode) => mode === 'recall' || mode === 'drill';
const withIndex = (list: number[], i: number) => (list.includes(i) ? list : [...list, i]);

/** Help shown when the learner arrives at a move. */
function openingHint(line: Line, mode: SessionMode, ply: number): Hint {
  if (mode !== 'guided') return 'none';
  return ply >= line.newFrom ? 'arrow' : 'text';
}

/** Moves to `ply` and works out who acts next. Watch mode plays both sides through 'opponent'. */
function goTo(state: SessionState, ply: number): SessionState {
  const { line, mode, autoUntil } = state;
  const step = line.steps[ply];
  const base: SessionState = { ...state, ply, hint: 'none' };
  delete base.wrongUci;
  if (!step) return { ...base, phase: 'done' };
  if (step.by === 'opponent' || mode === 'watch' || ply < autoUntil) return { ...base, phase: 'opponent' };
  return { ...base, phase: 'await', hint: openingHint(line, mode, ply) };
}

export function startSession(line: Line, mode: SessionMode, opts: { autoUntil?: number } = {}): SessionState {
  // Recall has to prove the whole line, so it never skips. Elsewhere the last learner move is always left to play.
  const lastLearner = line.steps.findLastIndex((s) => s.by === 'learner');
  const autoUntil = mode === 'recall' ? 0 : Math.max(0, Math.min(Math.trunc(opts.autoUntil ?? 0) || 0, lastLearner));
  return goTo({ mode, line, ply: 0, phase: 'opponent', hint: 'none', missed: [], hinted: [], autoUntil }, 0);
}

export function reduceSession(state: SessionState, event: SessionEvent): { state: SessionState; effects: SessionEffect[] } {
  const same = { state, effects: [] };
  const { line, mode, phase, ply } = state;

  /** Leaves the current move behind, reporting the end of the run if that was the last one. */
  const moveOn = (nextPly: number, effects: SessionEffect[] = []) => {
    const next = goTo(state, nextPly);
    if (next.phase === 'done') {
      // Watching and guided play give the answers away, so they are never a clean run.
      const clean = isTest(mode) && next.missed.length === 0 && next.hinted.length === 0;
      effects.push({ type: 'finished', lineId: line.id, mode, clean });
    }
    return { state: next, effects };
  };

  switch (event.type) {
    case 'advance': {
      if (phase === 'explain') return moveOn(ply);
      if (phase !== 'opponent') return same;
      const step = line.steps[ply];
      if (mode === 'watch' && step?.by === 'learner' && ply >= state.autoUntil) {
        return { state: { ...state, ply: ply + 1, phase: 'explain' }, effects: [] };
      }
      return moveOn(ply + 1);
    }

    case 'hint': {
      if (phase !== 'await' || state.hint === 'arrow') return same;
      return {
        state: { ...state, hint: state.hint === 'none' ? 'text' : 'arrow', hinted: withIndex(state.hinted, ply) },
        effects: [],
      };
    }

    case 'retry':
      return phase === 'correction' ? { state: goTo(state, ply), effects: [] } : same;

    case 'play': {
      const step = line.steps[ply];
      if (phase !== 'await' || !step) return same;
      const correct = event.uci === step.uci || step.accepted.includes(event.uci);
      const missedBefore = state.missed.includes(ply);
      const effects: SessionEffect[] = [];
      if (isTest(mode) && !missedBefore) {
        effects.push({ type: 'attempt', key: step.keyBefore, correct, hint: state.hint, playedUci: event.uci });
      }
      if (!correct) {
        return { state: { ...state, phase: 'correction', wrongUci: event.uci, missed: withIndex(state.missed, ply) }, effects };
      }
      if (isTest(mode) && !missedBefore) return moveOn(ply + 1, effects);
      return { state: { ...state, ply: ply + 1, phase: 'explain', hint: 'none' }, effects };
    }
  }
}

/** Position to show on the board: after every move played so far. */
export function sessionFen(state: SessionState): string {
  return state.line.steps[state.ply - 1]?.fenAfter ?? state.line.startFen;
}

/** The step the screen is about: the move just played in 'explain', otherwise the one about to be played. */
export function sessionStep(state: SessionState): LineStep | undefined {
  return state.line.steps[state.phase === 'explain' ? state.ply - 1 : state.ply];
}
