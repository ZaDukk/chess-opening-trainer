import type { EngineLine, EngineScore } from '../domain/types';
import { legalDests, playMove, turnOf } from '../chess/index';

/** One running engine process. Lets the protocol be tested without a worker. */
export interface Transport {
  send(command: string): void;
  onLine(listener: (line: string) => void): void;
  onError(listener: (error: Error) => void): void;
  terminate(): void;
}

export interface AnalyseOptions {
  nodes?: number;
  multiPv?: number;
  signal?: AbortSignal;
  /** Only consider these moves. */
  searchMoves?: string[];
}

export const DEFAULT_NODES = 300_000;

interface Job {
  fen: string;
  nodes: number;
  multiPv: number;
  searchMoves: string[];
  /** Latest exact line for each MultiPV rank. */
  lines: Map<number, EngineLine>;
  /** Aborted while running: the engine still owes a bestmove. */
  settled: boolean;
  finish(lines: EngineLine[]): void;
  fail(error: unknown): void;
}

/** Null for lines without a usable score, including lower and upper bounds. */
export function parseInfo(line: string, fen: string): { rank: number; line: EngineLine } | null {
  if (!line.startsWith('info ') || /\b(?:lowerbound|upperbound)\b/.test(line)) return null;
  const score = /\bscore (cp|mate) (-?\d+)/.exec(line);
  const pv = / pv (.+)$/.exec(line)?.[1]?.trim().split(/\s+/);
  if (!score?.[1] || !pv?.[0]) return null;

  const pvSan: string[] = [];
  let uci = '';
  let current = fen;
  for (const move of pv) {
    const played = playMove(current, move);
    if (!played) break;
    uci ||= played.uci;
    pvSan.push(played.san);
    current = played.fenAfter;
  }
  if (!pvSan[0]) return null;

  return {
    rank: Number(/\bmultipv (\d+)/.exec(line)?.[1] ?? 1),
    line: { score: toWhite(score[1], Number(score[2]), fen), uci, san: pvSan[0], pvSan, depth: Number(/\bdepth (\d+)/.exec(line)?.[1] ?? 0) },
  };
}

/** UCI scores are from the side to move. */
function toWhite(kind: string, value: number, fen: string): EngineScore {
  const sign = turnOf(fen) === 'white' ? 1 : -1;
  if (kind === 'cp') return { cp: value * sign + 0 };
  const plies = value > 0 ? 2 * value - 1 : -2 * value;
  return { cp: (value > 0 ? 1 : -1) * (100_000 - plies) * sign, mate: value * sign };
}

const abortError = (message = 'The analysis was cancelled') => new DOMException(message, 'AbortError');

/** Runs one search at a time; the rest wait their turn. */
export class UciEngine {
  private readonly queue: Job[] = [];
  private running: Job | null = null;
  private transport: Transport | null = null;
  private ready = false;
  private multiPv = 1;

  constructor(private readonly connect: () => Transport) {}

  analyse(fen: string, { nodes = DEFAULT_NODES, multiPv = 1, signal, searchMoves = [] }: AnalyseOptions = {}): Promise<EngineLine[]> {
    if (signal?.aborted) return Promise.reject(abortError());
    // Checkmate, stalemate or an unusable position: nothing to search.
    if (legalDests(fen).size === 0) return Promise.resolve([]);
    return new Promise((resolve, reject) => {
      const onAbort = () => this.cancel(job);
      const settle = () => {
        job.settled = true;
        signal?.removeEventListener('abort', onAbort);
      };
      const job: Job = {
        fen,
        nodes,
        multiPv,
        searchMoves,
        lines: new Map(),
        settled: false,
        finish: (lines) => {
          if (job.settled) return;
          settle();
          resolve(lines);
        },
        fail: (error) => {
          if (job.settled) return;
          settle();
          reject(error);
        },
      };
      signal?.addEventListener('abort', onAbort);
      this.queue.push(job);
      this.next();
    });
  }

  dispose(): void {
    this.shutDown(abortError('The engine was closed'));
  }

  private cancel(job: Job): void {
    const waiting = this.queue.indexOf(job);
    if (waiting >= 0) this.queue.splice(waiting, 1);
    else if (job === this.running) this.transport?.send('stop'); // the next search starts once bestmove arrives
    job.fail(abortError());
  }

  private next(): void {
    if (this.running || this.queue.length === 0) return;
    if (!this.transport) return this.start();
    if (!this.ready) return;
    const job = this.queue.shift()!;
    this.running = job;
    if (job.multiPv !== this.multiPv) {
      this.multiPv = job.multiPv;
      this.transport.send(`setoption name MultiPV value ${job.multiPv}`);
    }
    this.transport.send(`position fen ${job.fen}`);
    this.transport.send(`go nodes ${job.nodes}${job.searchMoves.length > 0 ? ` searchmoves ${job.searchMoves.join(' ')}` : ''}`);
  }

  private start(): void {
    let transport: Transport;
    try {
      transport = this.connect();
    } catch (error) {
      return this.shutDown(error);
    }
    this.transport = transport;
    // Ignore anything a replaced engine still has to say.
    transport.onLine((line) => transport === this.transport && this.receive(line.trim()));
    transport.onError((error) => transport === this.transport && this.shutDown(error));
    transport.send('uci');
  }

  private receive(line: string): void {
    if (line === 'uciok') this.transport?.send('isready');
    else if (line === 'readyok') {
      this.ready = true;
      this.next();
    } else if (line.startsWith('bestmove')) {
      const job = this.running;
      this.running = null;
      if (job) {
        if (job.lines.size > 0) job.finish([...job.lines].sort(([a], [b]) => a - b).map(([, found]) => found));
        else job.fail(new Error('The engine gave no evaluation'));
      }
      this.next();
    } else if (this.running && !this.running.settled) {
      const info = parseInfo(line, this.running.fen);
      if (info) this.running.lines.set(info.rank, info.line);
    }
  }

  /** The next request starts a fresh engine. */
  private shutDown(reason: unknown): void {
    const jobs = this.running ? [this.running, ...this.queue] : [...this.queue];
    this.transport?.terminate();
    this.transport = null;
    this.running = null;
    this.ready = false;
    this.multiPv = 1;
    this.queue.length = 0;
    for (const job of jobs) job.fail(reason);
  }
}
