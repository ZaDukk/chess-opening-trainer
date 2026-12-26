import { expect, it } from 'vitest';
import { isCheck, legalDests, needsPromotion, playMove, posKey, turnOf } from './position';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const CASTLE = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';

it('keeps the en passant square only when the capture is legal', () => {
  expect(playMove(START, 'e2e4')!.keyAfter).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -');
  expect(posKey('rnbqkbnr/pppp1ppp/8/8/3Pp3/8/PPP1PPPP/RNBQKBNR b KQkq d3 0 3')).toMatch(/ d3$/);
  expect(posKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')).toMatch(/ -$/);
});
it('gives transpositions one key', () => {
  const play = (moves: string[]) => moves.reduce((fen, uci) => playMove(fen, uci)!.fenAfter, START);
  expect(posKey(play(['e2e4', 'c7c5', 'g1f3']))).toBe(posKey(play(['g1f3', 'c7c5', 'e2e4'])));
});
it('accepts both castling forms', () => {
  for (const uci of ['e1g1', 'e1h1']) expect(playMove(CASTLE, uci)).toMatchObject({ san: 'O-O', uci: 'e1g1' });
  for (const uci of ['e1c1', 'e1a1']) expect(playMove(CASTLE, uci)).toMatchObject({ san: 'O-O-O', uci: 'e1c1' });
  expect(legalDests(CASTLE).get('e1')).toEqual(expect.arrayContaining(['g1', 'c1']));
});
it('handles promotion, check and turn', () => {
  const fen = '8/P6k/8/8/8/8/8/K7 w - - 0 1';
  expect(needsPromotion(fen, 'a7', 'a8')).toBe(true);
  expect(needsPromotion(fen, 'a1', 'a2')).toBe(false);
  expect(playMove(fen, 'a7a8')).toBeNull();
  expect(playMove(fen, 'a7a8n')).toMatchObject({ san: 'a8=N', uci: 'a7a8n' });
  expect(isCheck('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1')).toBe(true);
  expect(turnOf(fen)).toBe('white');
});
it('does not throw on bad input', () => {
  expect(playMove('nonsense', 'e2e4')).toBeNull();
  expect(playMove(START, 'e2e5')).toBeNull();
  expect(playMove(START, 'zz')).toBeNull();
  expect(legalDests('nonsense').size).toBe(0);
});
