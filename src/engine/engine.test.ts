import { describe, expect, it } from 'vitest';
import type { EngineApi } from '../domain/contracts';
import { createCourse, parseStudy } from '../import/index';
import { createEngine, SCAN_NODES } from './api';
import * as api from './index';
import { parseInfo, UciEngine, type Transport } from './uci';
import { verdictFor } from './verdict';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const tick = () => new Promise((resolve) => setTimeout(resolve));

/** Answers the handshake; searches go to `search`, which returns lines to say or null to stay busy. */
function fake(search: (go: string, fen: string) => string[] | null) {
  const sent: string[] = [];
  const state = { connections: 0, terminated: 0, sent, say: (_line: string) => {}, crash: (_e: Error) => {} };
  const connect = (): Transport => {
    state.connections++;
    let listener = (_line: string) => {};
    let fen = '';
    const say = (line: string) => queueMicrotask(() => listener(line));
    state.say = say;
    return {
      send(command) {
        sent.push(command);
        if (command === 'uci') say('uciok');
        if (command === 'isready') say('readyok');
        if (command.startsWith('position fen ')) fen = command.slice(13);
        if (command.startsWith('go')) search(command, fen)?.forEach(say);
        if (command === 'stop') say('bestmove a2a3');
      },
      onLine: (l) => void (listener = l),
      onError: (l) => void (state.crash = l),
      terminate: () => void state.terminated++,
    };
  };
  return { connect, state };
}
const answer = (cp: number, pv: string) => [`info depth 12 multipv 1 score cp ${cp} nodes 9 pv ${pv}`, `bestmove ${pv.split(' ')[0]}`];

it('matches the contract', () => {
  expect(Object.keys(api satisfies EngineApi).sort()).toEqual(['analyse', 'dispose', 'judgeMove', 'scanCourse']);
});

describe('parseInfo', () => {
  it("gives scores from White's side", () => {
    expect(parseInfo('info depth 20 seldepth 30 multipv 2 score cp 35 nodes 1 pv c7c5 g1f3', AFTER_E4)).toEqual({
      rank: 2,
      line: { score: { cp: -35 }, uci: 'c7c5', san: 'c5', pvSan: ['c5', 'Nf3'], depth: 20 },
    });
    expect(parseInfo('info depth 1 score cp 0 pv c7c5', AFTER_E4)!.line.score.cp).toBe(0);
  });
  it('converts mates', () => {
    expect(parseInfo('info depth 5 score mate 2 pv e2e4', START)!.line.score).toEqual({ cp: 99_997, mate: 2 });
    expect(parseInfo('info depth 5 score mate -1 pv e2e4', START)!.line.score).toEqual({ cp: -99_998, mate: -1 });
    expect(parseInfo('info depth 5 score mate 1 pv c7c5', AFTER_E4)!.line.score).toEqual({ cp: -99_999, mate: -1 });
  });
  it('ignores bounds and chatter', () => {
    expect(parseInfo('info depth 5 score cp 90 lowerbound nodes 1 pv e2e4', START)).toBeNull();
    expect(parseInfo('info depth 5 currmove e2e4 currmovenumber 1', START)).toBeNull();
    expect(parseInfo('info string hello', START)).toBeNull();
  });
});

describe('UciEngine', () => {
  it('runs one search at a time on one connection', async () => {
    const { connect, state } = fake((_go, fen) => answer(20, fen === START ? 'e2e4' : 'c7c5'));
    const engine = new UciEngine(connect);
    const results = await Promise.all([engine.analyse(START, { multiPv: 2 }), engine.analyse(AFTER_E4, { nodes: 5 })]);
    expect(results.map((r) => r[0]!.san)).toEqual(['e4', 'c5']);
    expect(state.connections).toBe(1);
    expect(state.sent).toEqual([
      'uci', 'isready',
      'setoption name MultiPV value 2', `position fen ${START}`, 'go nodes 300000',
      'setoption name MultiPV value 1', `position fen ${AFTER_E4}`, 'go nodes 5',
    ]);
  });

  it('stops a running search, and its late bestmove is not mistaken for the next answer', async () => {
    const { connect, state } = fake((go) => (go === 'go nodes 1' ? null : answer(20, 'e2e4')));
    const engine = new UciEngine(connect);
    const controller = new AbortController();
    const first = engine.analyse(START, { nodes: 1, signal: controller.signal });
    const second = engine.analyse(START, { nodes: 2 });
    await tick();
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect((await second)[0]!.uci).toBe('e2e4');
    expect(state.sent.filter((c) => c === 'stop')).toHaveLength(1);
  });

  it('drops a waiting search without disturbing the running one', async () => {
    const { connect, state } = fake((go) => (go === 'go nodes 1' ? null : answer(20, 'e2e4')));
    const engine = new UciEngine(connect);
    const controller = new AbortController();
    const first = engine.analyse(START, { nodes: 1 });
    const second = engine.analyse(START, { nodes: 2, signal: controller.signal });
    await tick();
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    answer(5, 'd2d4').forEach(state.say);
    expect((await first)[0]!.uci).toBe('d2d4');
    expect(state.sent).not.toContain('stop');
    await expect(engine.analyse(START, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('starts afresh after a crash or dispose', async () => {
    const { connect, state } = fake((go) => (go === 'go nodes 1' ? null : answer(20, 'e2e4')));
    const engine = new UciEngine(connect);
    const crashed = engine.analyse(START, { nodes: 1 });
    await tick();
    state.crash(new Error('boom'));
    await expect(crashed).rejects.toThrow('boom');
    const closed = engine.analyse(START, { nodes: 1 });
    await tick();
    engine.dispose();
    await expect(closed).rejects.toMatchObject({ name: 'AbortError' });
    await expect(engine.analyse(START, { nodes: 2 })).resolves.toHaveLength(1);
    expect(state).toMatchObject({ connections: 3, terminated: 2 });
  });

  it('has nothing to say about a finished game', async () => {
    const { connect, state } = fake(() => null);
    await expect(new UciEngine(connect).analyse('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')).resolves.toEqual([]);
    expect(state.connections).toBe(0);
  });
});

describe('verdicts', () => {
  it.each([
    [0, 0, 'good'],
    [29, 0, 'good'],
    [30, 0, 'playable'],
    [79, -60, 'playable'],
    [80, 0, 'doubtful'],
    [149, 0, 'doubtful'],
    [150, 99, 'bad'],
    [400, 100, 'doubtful'],
  ])('loss %i leaving %i is %s', (loss, score, verdict) => expect(verdictFor(loss, score)).toBe(verdict));

  it("judges from the mover's side", async () => {
    const { connect } = fake((go) => (go.includes('searchmoves') ? answer(-120, 'f7f6') : answer(-30, 'c7c5')));
    await expect(createEngine(connect).judgeMove(AFTER_E4, 'f7f6')).resolves.toMatchObject({ verdict: 'doubtful', loss: 90, scoreForMover: -120, best: { san: 'c5', score: { cp: 30 } } });
  });
  it('does not punish a slower win', async () => {
    const { connect } = fake((go) => (go.includes('searchmoves') ? answer(1500, 'd2d4') : ['info depth 9 score mate 4 pv e2e4', 'bestmove e2e4']));
    await expect(createEngine(connect).judgeMove(START, 'd2d4')).resolves.toMatchObject({ verdict: 'good', loss: 0 });
  });
});

it('scans quickly, then rechecks suspects deeper and drops false alarms', async () => {
  expect(SCAN_NODES.deep).toBeGreaterThanOrEqual(10 * SCAN_NODES.quick);
  const course = createCourse(parseStudy('[ChapterName "A"]\n[Orientation "black"]\n\n1. e4 f6 (1... c5) 2. d4 a6 3. c4 h6 *', { type: 'pgn' }), 'black');
  const searches: string[] = [];
  const { connect } = fake((go, fen) => {
    searches.push(go);
    const move = /searchmoves (\S+)/.exec(go)?.[1];
    if (!move) return answer(0, fen === AFTER_E4 ? 'c7c5' : 'e7e6');
    const deep = go.includes(`nodes ${SCAN_NODES.deep}`);
    if (move === 'f7f6') return answer(-200, move); // bad at any depth
    return answer(move === 'a7a6' && !deep ? -100 : -10, move); // a6 only looks bad at first
  });
  const progress: number[][] = [];
  const findings = await createEngine(connect).scanCourse(course, { onProgress: (...p) => progress.push(p) });
  expect(findings).toEqual([expect.objectContaining({ san: 'f6', verdict: 'bad', loss: 200, chapterId: course.chapters[0]!.id, nodeId: 'e2e4 f7f6' })]);
  expect(progress).toEqual([[0, 3], [1, 3], [2, 3], [3, 3]]);
  expect(searches.filter((s) => s.includes(`nodes ${SCAN_NODES.deep}`))).toHaveLength(4);
});

it('warns once where a line leaves the learner worse without a poor move', async () => {
  const course = createCourse(parseStudy('[ChapterName "A"]\n[Orientation "black"]\n\n1. e4 c5 2. d4 a6 3. c4 h6 *', { type: 'pgn' }), 'black');
  const { connect } = fake((_go, fen) => (fen === AFTER_E4 ? answer(-20, 'c7c5') : answer(-130, fen.includes('2PPP3') ? 'h7h6' : 'a7a6')));
  const findings = await createEngine(connect).scanCourse(course);
  expect(findings).toEqual([expect.objectContaining({ san: 'a6', verdict: 'good', scoreForMover: -130, poorPosition: true })]);
});
