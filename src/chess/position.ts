import { Chess, type Position } from 'chessops/chess';
import { chessgroundDests } from 'chessops/compat';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSanAndPlay } from 'chessops/san';
import type { NormalMove } from 'chessops/types';
import { kingCastlesTo, makeSquare, makeUci, parseSquare, parseUci, squareRank } from 'chessops/util';
import type { Color, PosKey } from '../domain/types';

/** Null when the FEN is malformed or describes an impossible position. */
export function loadPosition(fen: string): Position | null {
  return parseFen(fen).chain((setup) => Chess.fromSetup(setup)).unwrap((pos) => pos as Position | null, () => null);
}


export const fenOf = (pos: Position): string => makeFen(pos.toSetup());

/** `toSetup` keeps the en passant square only when the capture is legal. */
export const keyOf = (pos: Position): PosKey => makeFen(pos.toSetup(), { epd: true });

export function posKey(fen: string): PosKey {
  const pos = loadPosition(fen);
  return pos ? keyOf(pos) : fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

export const legalDests = (fen: string): Map<string, string[]> => {
  const pos = loadPosition(fen);
  return pos ? chessgroundDests(pos) : new Map();
};

export const turnOf = (fen: string): Color => (fen.trim().split(/\s+/)[1] === 'b' ? 'black' : 'white');

export const isCheck = (fen: string): boolean => loadPosition(fen)?.isCheck() ?? false;

export interface PlayedMove {
  san: string;
  uci: string;
  fenAfter: string;
  keyAfter: PosKey;
}

/** Plays a legal move on `pos`, changing it. */
export function applyMove(pos: Position, move: NormalMove): PlayedMove {
  let uci = makeUci(move);
  const turn = pos.turn;
  const san = makeSanAndPlay(pos, move);
  if (san.startsWith('O-O')) uci = makeSquare(move.from) + makeSquare(kingCastlesTo(turn, san.startsWith('O-O-O') ? 'a' : 'h'));
  return { san, uci, fenAfter: fenOf(pos), keyAfter: keyOf(pos) };
}

export function playMove(fen: string, uci: string): PlayedMove | null {
  const pos = loadPosition(fen);
  const move = parseUci(uci);
  if (!pos || !move || !('from' in move) || !pos.isLegal(move)) return null;
  return applyMove(pos, move);
}

export function needsPromotion(fen: string, orig: string, dest: string): boolean {
  const pos = loadPosition(fen);
  const from = parseSquare(orig);
  const to = parseSquare(dest);
  if (!pos || from === undefined || to === undefined) return false;
  return pos.board.getRole(from) === 'pawn' && squareRank(to) === (pos.turn === 'white' ? 7 : 0) && pos.dests(from).has(to);
}

