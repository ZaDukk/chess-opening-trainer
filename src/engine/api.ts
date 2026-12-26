import type { EngineApi } from '../domain/contracts';
import type { Finding, LineStep, MoveVerdict } from '../domain/types';
import { extractLines, playMove, turnOf } from '../chess/index';
import { UciEngine, type Transport } from './uci';
import { judge, THRESHOLDS } from './verdict';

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
      for (const line of extractLines(course))
        for (const step of line.steps) {
          const key = `${step.keyBefore}|${step.uci}`;
          if (step.by === 'learner' && !moves.has(key)) moves.set(key, { chapterId: line.chapterId, step });
        }

      const findings: Finding[] = [];
      let done = 0;
      onProgress?.(done, moves.size);
      for (const { chapterId, step } of moves.values()) {
        const check = (nodes: number) => judgeMove(step.fenBefore, step.uci, { nodes, ...(signal ? { signal } : {}) });
        if ((await check(SCAN_NODES.quick)).loss >= SUSPECT_LOSS) {
          const result = await check(SCAN_NODES.deep);
          if (result.verdict === 'doubtful' || result.verdict === 'bad')
            findings.push({ ...result, chapterId, nodeId: step.nodeId, fenBefore: step.fenBefore, san: step.san });
        }
        onProgress?.(++done, moves.size);
      }
      return findings;
    },

    dispose: () => engine.dispose(),
  };
}
