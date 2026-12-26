import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Key } from '@lichess-org/chessground/types';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isCheck, legalDests, needsPromotion, turnOf } from '../../chess';
import type { Color, Shape } from '../../domain/types';
import { describePosition } from '../lib/chessText';
import { useReducedMotion } from '../lib/prefs';

export interface Flash {
  square: string;
  kind: 'good' | 'bad';
  /** Change it to replay the animation. */
  id: number;
}

interface Props {
  fen: string;
  orientation: Color;
  /** UCI of the move that led here. */
  lastMove?: string;
  shapes?: Shape[];
  /** Arrow drawn in the app's accent, for hints and corrections. */
  pointer?: string;
  onMove?: (uci: string) => void;
  flash?: Flash;
  /** Small, silent, non-interactive. */
  still?: boolean;
  label?: string;
}

const squaresOf = (uci: string | undefined): Key[] | undefined => (uci ? [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key] : undefined);

export function squareStyle(square: string, orientation: Color) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const x = orientation === 'white' ? file : 7 - file;
  const y = orientation === 'white' ? 7 - rank : rank;
  return { left: `${x * 12.5}%`, top: `${y * 12.5}%` };
}

export function Board({ fen, orientation, lastMove, shapes = [], pointer, onMove, flash, still = false, label }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<Api>(undefined);
  const reduced = useReducedMotion();
  const [promotion, setPromotion] = useState<{ orig: string; dest: string; fen: string }>();
  // Bumped after each user move so the board returns to `fen` even when the parent rejects the move.
  const [sync, setSync] = useState(0);
  const latest = useRef({ fen, onMove });
  useLayoutEffect(() => {
    latest.current = { fen, onMove };
  });

  useLayoutEffect(() => {
    const cg = Chessground(host.current!, {
      viewOnly: still,
      coordinates: !still,
      drawable: { enabled: !still, brushes: { accent: { key: 'accent', color: '#ffb300', opacity: 1, lineWidth: 12 } } as never },
      premovable: { enabled: false },
      movable: {
        free: false,
        events: {
          after: (orig, dest) => {
            const { fen: before, onMove: send } = latest.current;
            if (needsPromotion(before, orig, dest)) setPromotion({ orig, dest, fen: before });
            else {
              send?.(orig + dest);
              setSync((n) => n + 1);
            }
          },
        },
      },
    });
    api.current = cg;
    return () => cg.destroy();
  }, [still]);

  const shapeKey = JSON.stringify(shapes) + (pointer ?? '');
  const movable = Boolean(onMove);
  useLayoutEffect(() => {
    api.current?.set({
      fen,
      orientation,
      turnColor: turnOf(fen),
      check: isCheck(fen),
      lastMove: squaresOf(lastMove),
      animation: { enabled: !reduced && !still, duration: 220 },
      movable: { color: movable ? turnOf(fen) : undefined, dests: (movable ? legalDests(fen) : new Map()) as Map<Key, Key[]> },
      drawable: {
        autoShapes: [
          ...shapes.map((s) => ({ orig: s.orig as Key, dest: s.dest as Key | undefined, brush: s.color })),
          ...(pointer ? [{ orig: pointer.slice(0, 2) as Key, dest: pointer.slice(2, 4) as Key, brush: 'accent' }] : []),
        ],
      },
    });
    // shapeKey covers `shapes` and `pointer`.
  }, [fen, orientation, lastMove, shapeKey, movable, reduced, still, sync]);

  const promoting = promotion?.fen === fen ? promotion : undefined;
  const closePromotion = (role?: string) => {
    setPromotion(undefined);
    if (role && promoting) onMove?.(promoting.orig + promoting.dest + role);
    setSync((n) => n + 1);
  };

  return (
    <div className={`board ${still ? 'board-still' : ''}`}>
      <div ref={host} className="cg-host" role="img" aria-label={label ?? describePosition(fen)} />
      {flash && <span key={flash.id} className={`flash flash-${flash.kind}`} style={squareStyle(flash.square, orientation)} />}
      {promoting && <PromotionPicker square={promoting.dest} color={turnOf(fen)} orientation={orientation} onPick={closePromotion} />}
    </div>
  );
}

const ROLES = [['q', 'queen'], ['n', 'knight'], ['r', 'rook'], ['b', 'bishop']] as const;

function PromotionPicker({ square, color, orientation, onPick }: { square: string; color: Color; orientation: Color; onPick: (role?: string) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const { left } = squareStyle(square, orientation);
  const fromTop = color === orientation;
  return (
    <div
      className="promotion"
      role="dialog"
      aria-label="Promote to"
      onClick={() => onPick()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onPick();
      }}
    >
      {ROLES.map(([letter, role], i) => (
        <button
          key={role}
          ref={i === 0 ? first : undefined}
          type="button"
          aria-label={role}
          style={{ left, [fromTop ? 'top' : 'bottom']: `${i * 12.5}%` }}
          onClick={(e) => {
            e.stopPropagation();
            onPick(letter);
          }}
        >
          <PieceArt role={role} color={color} />
        </button>
      ))}
    </div>
  );
}

/** Chessground's piece art is keyed to its own <piece> tag, which React would warn about. */
export const PieceArt = ({ role, color }: { role: string; color: Color }) => (
  <span className="piece-art cg-wrap" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<piece class="${role} ${color}"></piece>` }} />
);
