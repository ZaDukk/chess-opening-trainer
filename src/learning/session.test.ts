import { describe, expect, it } from 'vitest';
import type { LearningApi, SessionEffect, SessionEvent, SessionState } from '../domain/contracts';
import * as learning from './index';
import { makeLine } from './testkit';

const api: LearningApi = learning;
const { startSession, reduceSession } = api;

function run(state: SessionState, ...events: (SessionEvent | SessionEvent['type'] | `play ${string}`)[]) {
  const effects: SessionEffect[] = [];
  for (const e of events) {
    const event = typeof e !== 'string' ? e : e.startsWith('play ') ? { type: 'play', uci: e.slice(5) } : { type: e };
    const next = reduceSession(state, event as SessionEvent);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}
const line = makeLine('a b c d', { newFrom: 2 });

describe('sessions', () => {
  it('watch stops at each learner move and emits no attempts', () => {
    const phases: string[] = [];
    let state = startSession(line, 'watch');
    let effects: SessionEffect[] = [];
    while (state.phase !== 'done') {
      phases.push(`${state.phase}${state.ply}`);
      const next = reduceSession(state, { type: 'advance' });
      state = next.state;
      effects = effects.concat(next.effects);
    }
    expect(phases).toEqual(['opponent0', 'opponent1', 'explain2', 'opponent2', 'opponent3', 'explain4']);
    expect(effects).toEqual([{ type: 'finished', lineId: line.id, mode: 'watch', clean: false }]);
  });

  it('guided fades from arrow to text on moves already shown, and emits no attempts', () => {
    const first = run(startSession(line, 'guided'), 'advance');
    expect(first.state).toMatchObject({ phase: 'await', ply: 1, hint: 'text' });
    const second = run(first.state, 'play b', 'advance', 'advance');
    expect(second.state).toMatchObject({ phase: 'await', ply: 3, hint: 'arrow' });
    const end = run(second.state, 'play x', 'retry', 'play d', 'advance');
    expect(end.state.phase).toBe('done');
    expect([...first.effects, ...second.effects, ...end.effects].map((e) => e.type)).toEqual(['finished']);
  });

  it('a clean recall skips explain and finishes once', () => {
    const { state, effects } = run(startSession(line, 'recall'), 'advance', 'play b', 'advance', 'play d', 'advance', 'play d');
    expect(state.phase).toBe('done');
    expect(state.ply).toBe(4);
    expect(effects).toEqual([
      { type: 'attempt', key: 'start/a', correct: true, hint: 'none', playedUci: 'b' },
      { type: 'attempt', key: 'start/a/b/c', correct: true, hint: 'none', playedUci: 'd' },
      { type: 'finished', lineId: line.id, mode: 'recall', clean: true },
    ]);
  });

  it('records a hint followed by the correct move, and the run is not clean', () => {
    const { effects, state } = run(startSession(line, 'recall'), 'advance', 'hint', 'hint', 'hint', 'play b', 'advance', 'play d');
    expect(state.hinted).toEqual([1]);
    expect(effects[0]).toMatchObject({ correct: true, hint: 'arrow' });
    expect(effects.at(-1)).toMatchObject({ type: 'finished', clean: false });
  });

  it('repeated wrong moves emit one attempt, then explain once corrected', () => {
    const wrong = run(startSession(line, 'drill'), 'advance', 'play x', 'play b', 'advance');
    expect(wrong.state).toMatchObject({ phase: 'correction', ply: 1, wrongUci: 'x' });
    const again = run(wrong.state, 'retry', 'play y', 'retry', 'play b');
    expect(again.state).toMatchObject({ phase: 'explain', ply: 2, missed: [1] });
    expect(again.state.wrongUci).toBeUndefined();
    const end = run(again.state, 'advance', 'advance', 'play d');
    expect([...wrong.effects, ...again.effects, ...end.effects]).toEqual([
      { type: 'attempt', key: 'start/a', correct: false, hint: 'none', playedUci: 'x' },
      { type: 'attempt', key: 'start/a/b/c', correct: true, hint: 'none', playedUci: 'd' },
      { type: 'finished', lineId: line.id, mode: 'drill', clean: false },
    ]);
  });

  it('accepts alternatives and stays on the line', () => {
    const alt = makeLine('a b c d');
    alt.steps[1]!.accepted = ['b', 'q'];
    const { state, effects } = run(startSession(alt, 'recall'), 'advance', 'play q');
    expect(state).toMatchObject({ phase: 'opponent', ply: 2, missed: [] });
    expect(effects).toEqual([{ type: 'attempt', key: 'start/a', correct: true, hint: 'none', playedUci: 'q' }]);
  });

  it('auto-plays up to autoUntil without attempts, but never the last learner move', () => {
    const { state, effects } = run(startSession(line, 'drill', { autoUntil: 2 }), 'advance', 'advance', 'advance');
    expect(state).toMatchObject({ phase: 'await', ply: 3 });
    expect(effects).toEqual([]);
    expect(startSession(line, 'drill', { autoUntil: 99 }).autoUntil).toBe(3);
    expect(startSession(line, 'recall', { autoUntil: 2 }).autoUntil).toBe(0);
  });

  it('handles a line of length 1', () => {
    const one = makeLine('a');
    one.steps[0]!.by = 'learner';
    one.steps[0]!.accepted = ['a'];
    const recall = run(startSession(one, 'recall'), 'play a');
    expect(recall.state.phase).toBe('done');
    expect(recall.effects.map((e) => e.type)).toEqual(['attempt', 'finished']);
    expect(run(startSession(one, 'watch'), 'advance', 'advance').state.phase).toBe('done');
  });

  it('ignores events that make no sense', () => {
    const start = startSession(line, 'recall');
    expect(run(start, 'play b', 'hint', 'retry').state).toBe(start);
    const waiting = run(start, 'advance').state;
    expect(run(waiting, 'advance', 'retry').state).toBe(waiting);
  });

  it('says which board and step to show', () => {
    const missed = run(startSession(line, 'recall'), 'advance', 'play x').state;
    expect(learning.sessionFen(missed)).toBe('start/a');
    expect(learning.sessionStep(missed)?.uci).toBe('b');
    const explained = run(missed, 'retry', 'play b').state;
    expect(learning.sessionFen(explained)).toBe('start/a/b');
    expect(learning.sessionStep(explained)?.uci).toBe('b');
  });
});
