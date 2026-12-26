import type { EngineApi } from '../domain/contracts';
import type { Finding, LineStep, MoveVerdict } from '../domain/types';
import { extractLines, playMove, turnOf } from '../chess/index';
import { UciEngine, type Transport } from './uci';
import { judge, POOR_POSITION, THRESHOLDS } from './verdict';

/** Quick look at every move, then a proper one at anything suspicious: shallow checks give false alarms. */
export const SCAN_NODES = { quick: 100_000, deep: 1_500_000 } as const;
/** Lower than the 'doubtful' line, because a quick look can miss some of the damage. */
const SUSPECT_LOSS = THRESHOLDS.playable - 30;

export function createEngine(connect: () => Transport): EngineApi {
  const engine = new UciEngine(connect);

  const judgeMove = async (fen: string, uci: string, opts: { nodes?: number; signal?: AbortSignal } = {}): Promise<MoveVerdict> => {
    const played = playMove(fen, uci);
    if (!played) throw new Error(`Illegal move: ${uci}`);
    const [best] = await engine.analyse(fen, opts);
    if (!best) throw new Error('The engine gave no evaluation');
    const own = best.uci === played.uci ? best : (await engine.analyse(fen, { ...opts, searchMoves: [played.uci] }))[0];
    if (!own) throw new Error('The engine gave no evaluation');
    return judge(best, own.score, turnOf(fen));
  };

  return {
    analyse: (fen, opts) => engine.analyse(fen, opts),
    judgeMove,

    async scanCourse(course, { onProgress, signal } = {}) {
      const moves = new Map<string, { chapterId: string; step: LineStep }>();
      const lines = extractLines(course);
      for (const line of lines)
        for (const step of line.steps) {
          const key = `${step.keyBefore}|${step.uci}`;
          if (step.by === 'learner' && !moves.has(key)) moves.set(key, { chapterId: line.chapterId, step });
        }

      const findings: Finding[] = [];
      const poor = new Map<string, Finding>();
      let done = 0;
      onProgress?.(done, moves.size);
      for (const [key, { chapterId, step }] of moves) {
        const check = (nodes: number) => judgeMove(step.fenBefore, step.uci, { nodes, ...(signal ? { signal } : {}) });
        const quick = await check(SCAN_NODES.quick);
        if (quick.loss >= SUSPECT_LOSS || quick.scoreForMover <= POOR_POSITION + 30) {
          const result = await check(SCAN_NODES.deep);
          const finding: Finding = { ...result, chapterId, nodeId: step.nodeId, fenBefore: step.fenBefore, san: step.san };
          if (result.verdict === 'doubtful' || result.verdict === 'bad') findings.push(finding);
          else if (result.scoreForMover <= POOR_POSITION) poor.set(key, { ...finding, poorPosition: true });
        }
        onProgress?.(++done, moves.size);
      }

      // One warning per stretch: a position stays bad for several moves, and a flagged move already explains what follows.
      const flagged = new Set(findings.map((f) => f.fenBefore));
      const starts = new Set<string>();
      for (const line of lines) {
        let warned = false;
        for (const step of line.steps) {
          if (step.by !== 'learner') continue;
          const key = `${step.keyBefore}|${step.uci}`;
          if (flagged.has(step.fenBefore)) warned = true;
          else if (!poor.has(key)) continue;
          else if (!warned) {
            starts.add(key);
            warned = true;
          }
        }
      }
      for (const key of starts) findings.push(poor.get(key)!);
      return findings;
    },

    dispose: () => engine.dispose(),
  };
}
