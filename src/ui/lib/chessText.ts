import { legalDests, needsPromotion, playMove, turnOf } from '../../chess';
import type { Color, EngineLine, EngineScore, Finding, MoveVerdict } from '../../domain/types';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const EXAMPLE_URL = 'https://lichess.org/study/VV8eF6Ge';
export const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');
export const colorName = (c: Color) => (c === 'white' ? 'White' : 'Black');

/** "9. f3" or "9...d5", from the position the move is played in. */
export function moveNumber(fenBefore: string): string {
  const fields = fenBefore.split(' ');
  return `${fields[5] ?? '1'}${fields[1] === 'b' ? '...' : '.'}`;
}
export const moveLabel = (fenBefore: string, san: string) => `${moveNumber(fenBefore)}${san}`;

/** Move numbers for a run of SAN moves from the initial position or any other. */
export function numberedLine(sans: string[], startFen = START_FEN): string {
  const fields = startFen.split(' ');
  let n = Number(fields[5] ?? 1);
  let white = fields[1] !== 'b';
  return sans
    .map((san, i) => {
      const prefix = white ? `${n}.` : i === 0 ? `${n}...` : '';
      if (!white) n += 1;
      white = !white;
      return prefix + san;
    })
    .join(' ');
}

/** The same, when only the position the moves lead to is known. */
export function numberedPath(sans: string[], endFen: string): string {
  const fields = endFen.split(' ');
  const start = (Number(fields[5] ?? 1) - 1) * 2 + (fields[1] === 'b' ? 1 : 0) - sans.length;
  return numberedLine(sans, `- ${start % 2 ? 'b' : 'w'} - - 0 ${Math.floor(start / 2) + 1}`);
}

const NAGS: Record<number, [string, string]> = {
  1: ['!', 'good move'], 2: ['?', 'mistake'], 3: ['!!', 'brilliant move'], 4: ['??', 'blunder'], 5: ['!?', 'interesting move'], 6: ['?!', 'dubious move'],
  7: ['□', 'only move'], 10: ['=', 'equal'], 13: ['∞', 'unclear'], 14: ['⩲', 'White is slightly better'], 15: ['⩱', 'Black is slightly better'],
  16: ['±', 'White is better'], 17: ['∓', 'Black is better'], 18: ['+−', 'White is winning'], 19: ['−+', 'Black is winning'],
  22: ['⨀', 'zugzwang'], 32: ['↑↑', 'development'], 36: ['↑', 'initiative'], 40: ['→', 'attack'], 132: ['⇆', 'counterplay'], 146: ['N', 'novelty'],
};
export const nagSymbols = (nags: number[]) => nags.flatMap((n) => (NAGS[n] ? [{ symbol: NAGS[n][0], meaning: NAGS[n][1] }] : []));

/** Reads what someone typed ("nf3", "exd5", "e8=q", "g1f3") as a legal move. */
export function parseTypedMove(fen: string, text: string): string | null {
  const clean = (s: string) => s.replace(/[+#x=\-\s.!?]/g, '').replace(/0/g, 'O');
  const wanted = clean(text);
  if (!wanted) return null;
  const moves: { uci: string; san: string }[] = [];
  for (const [orig, dests] of legalDests(fen)) {
    for (const dest of dests) {
      const suffixes = needsPromotion(fen, orig, dest) ? ['q', 'n', 'r', 'b'] : [''];
      for (const suffix of suffixes) {
        const move = playMove(fen, orig + dest + suffix);
        if (move && !moves.some((m) => m.uci === move.uci)) moves.push({ uci: move.uci, san: clean(move.san) });
      }
    }
  }
  const exact = moves.find((m) => m.san === wanted || m.uci === wanted.toLowerCase());
  if (exact) return exact.uci;
  const loose = moves.filter((m) => m.san.toLowerCase() === wanted.toLowerCase());
  return loose.length === 1 ? loose[0]!.uci : null;
}

const PIECES: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
/** A nudge that is true of any move, used when the study gives no reason to show. */
export function pieceHint(san: string): string {
  if (san.startsWith('O-O')) return 'Castle.';
  const piece = PIECES[san[0] ?? ''];
  const capture = san.includes('x');
  return piece ? `${capture ? 'Capture with' : 'Move'} a ${piece}.`.replace('a king', 'the king') : capture ? 'Capture with a pawn.' : 'Push a pawn.';
}

/** Blanks the answer out of the author's text so it can serve as a hint. */
export function hideMove(text: string, san: string): string {
  const bare = san.replace(/[+#]/g, '');
  const escaped = bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])[+#]?`, 'g'), '•••');
}

export function scoreText(score: EngineScore): string {
  if (score.mate !== undefined) return score.mate === 0 ? '#' : `${score.mate > 0 ? '+' : '−'}M${Math.abs(score.mate)}`;
  const pawns = score.cp / 100;
  return `${pawns > 0 ? '+' : pawns < 0 ? '−' : ''}${Math.abs(pawns).toFixed(1)}`;
}
export function scoreWords(score: EngineScore): string {
  const side = score.cp >= 0 ? 'White' : 'Black';
  const size = Math.abs(score.cp);
  if (score.mate !== undefined) return `${side} has a forced mate`;
  if (size < 35) return 'About equal';
  if (size < 90) return `${side} is slightly better`;
  if (size < 200) return `${side} is clearly better`;
  return `${side} is winning`;
}
export function verdictText(v: MoveVerdict, san: string): string {
  const best = v.best.san;
  const isBest = best === san;
  switch (v.verdict) {
    case 'good':
      return isBest ? `Good. ${san} is the engine's first choice.` : `Good. ${san} is about as strong as ${best}, the engine's first choice.`;
    case 'playable':
      return isBest ? `Playable. ${san} is the engine's first choice here.` : `Playable, but ${best} is stronger.`;
    case 'doubtful':
      return isBest ? `Difficult position: ${san} is the best move, but you stand worse.` : `Doubtful. ${best} is clearly better.`;
    case 'bad':
      return isBest ? `Bad position: ${san} is the best move, but you are in trouble.` : `Unsound. Play ${best} instead.`;
  }
}
/** One line for a scan result. A sound move in a line that has already gone wrong isn't blamed for it. */
export function findingText(f: Finding): string {
  if (!f.poorPosition) return verdictText(f, f.san);
  const side = colorName(turnOf(f.fenBefore));
  // Mates are stored as scores near 100000; as pawns they'd be nonsense.
  const state = f.scoreForMover < -90_000 ? `${side} is being mated here` : `${side} is clearly worse here (${scoreText({ cp: f.scoreForMover })})`;
  return `${state}${suggestsBetter(f) ? `, though ${f.best.san} is a little better` : ''}.`;
}
/** Whether it's worth naming another move at all. */
export const suggestsBetter = (f: Finding) => f.best.san !== f.san && (!f.poorPosition || f.verdict !== 'good');
export const pvText = (fen: string, line: EngineLine, max = 6) => numberedLine(line.pvSan.slice(0, max), fen);

const ROLE: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
/** Spoken form of a position for people who can't see the board. */
export function describePosition(fen: string): string {
  const found: Record<Color, string[]> = { white: [], black: [] };
  (fen.split(' ')[0] ?? '').split('/').forEach((row, r) => {
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) file += Number(ch);
      else {
        const color: Color = ch === ch.toUpperCase() ? 'white' : 'black';
        found[color].push(`${ROLE[ch.toLowerCase()]} ${'abcdefgh'[file]}${8 - r}`);
        file += 1;
      }
    }
  });
  return `${colorName(turnOf(fen))} to move. White: ${found.white.join(', ')}. Black: ${found.black.join(', ')}.`;
}

export function whenDue(due: number, now: number): string {
  const minutes = Math.max(1, Math.round((due - now) / 60_000));
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
