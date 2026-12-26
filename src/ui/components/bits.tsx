import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { LineProgress, LineStage } from '../../domain/types';
import { parseTypedMove } from '../lib/chessText';
import * as I from './icons';

/** The author's words: paragraphs kept, moves picked out so the eye can find them. */
const MOVE = /((?:\d{1,3}\.(?:\.\.)?\s?)?(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|(?<![A-Za-z0-9-])[a-h][1-8])(?:=[QRBN])?[+#]?[!?]{0,2})(?![A-Za-z0-9])/g;
export function Prose({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n+/).map((para, i) => (
        <p key={i}>{para.split(MOVE).map((bit, j) => (j % 2 ? <b key={j} className="san">{bit}</b> : bit))}</p>
      ))}
    </>
  );
}

/** The author's words first, then the learner's own, marked as theirs. Never blends the two. */
export function Words({ comment, note, silent = "The study doesn't explain this move." }: { comment?: string; note?: string; silent?: string | null }) {
  return (
    <>
      {comment ? <div className="prose"><Prose text={comment} /></div> : silent && <p className="muted">{silent}</p>}
      {note && (
        <div className="prose prose-mine">
          <p className="mine-tag"><I.Pencil />Your note</p>
          <Prose text={note} />
        </div>
      )}
    </>
  );
}

const STAGE_TEXT: Record<LineStage, string> = { locked: 'Locked', available: 'Ready to learn', learning: 'Learning', drilling: 'In your drill pool' };
export function stageText(p: LineProgress | undefined): string {
  const stage = p?.stage ?? 'locked';
  return stage === 'learning' ? `Learning, ${p?.cleanRecalls ?? 0} of 3 recalls` : STAGE_TEXT[stage];
}

/** Shape carries the stage; colour only backs it up. */
export function StageMedal({ progress, size = 'md' }: { progress: LineProgress | undefined; size?: 'md' | 'lg' }) {
  const stage = progress?.stage ?? 'locked';
  const recalls = progress?.cleanRecalls ?? 0;
  return (
    <span className={`medal medal-${stage} medal-${size}`} aria-hidden="true">
      {stage === 'locked' && <I.Lock />}
      {stage === 'available' && <I.Play />}
      {stage === 'learning' && <RecallPips count={recalls} />}
      {stage === 'drilling' && <I.Check />}
    </span>
  );
}
export function RecallPips({ count, fresh = false }: { count: number; fresh?: boolean }) {
  return (
    <span className="pips">
      {[0, 1, 2].map((i) => (
        <i key={i} className={`${i < count ? 'on' : ''} ${fresh && i === count - 1 ? 'fresh' : ''}`} />
      ))}
    </span>
  );
}

export function Notice({ tone = 'info', title, children }: { tone?: 'info' | 'bad' | 'good'; title?: string; children?: ReactNode }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'bad' ? 'alert' : undefined}>
      {tone === 'bad' ? <I.Flag /> : tone === 'good' ? <I.Check /> : <I.Bulb />}
      <div>
        {title && <strong>{title}</strong>}
        {children}
      </div>
    </div>
  );
}

export const Loading = ({ what }: { what: string }) => <p className="loading" role="status">Loading {what}…</p>;

export function Failed({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <Notice tone="bad" title="That didn't load.">
      <p>{error.message}</p>
      {retry && <button type="button" className="btn btn-quiet" onClick={retry}>Try again</button>}
    </Notice>
  );
}

export function PageHead({ back, backLabel, title, children }: { back: string; backLabel: string; title: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <a className="back" href={back}><I.Back />{backLabel}</a>
      <h1 tabIndex={-1}>{title}</h1>
      {children}
    </header>
  );
}

/** Enter a move by typing. Enter on an empty box presses the main button. */
export function MoveBox({ fen, onMove, onEmpty, disabled }: { fen: string; onMove: (uci: string) => void; onEmpty?: () => void; disabled?: boolean }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'm' || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);
  return (
    <form
      className="movebox"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return onEmpty?.();
        if (disabled) return;
        const uci = parseTypedMove(fen, text);
        if (!uci) return setProblem(`“${text.trim()}” isn't a legal move here.`);
        setText('');
        setProblem('');
        onMove(uci);
      }}
    >
      <label htmlFor="movebox">Type a move <kbd>M</kbd></label>
      <input
        id="movebox"
        ref={input}
        value={text}
        placeholder="e.g. Nf6"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-describedby="movebox-problem"
        onChange={(e) => {
          setText(e.target.value);
          setProblem('');
        }}
        onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
      />
      <span id="movebox-problem" className="movebox-problem" role="alert">{problem}</span>
    </form>
  );
}

export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable);

/** Screen-wide keys. Ignored while typing, with modifiers, or on a control that already uses the key. */
export function useKeys(handlers: Record<string, (() => void) | undefined>) {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if ((e.key === ' ' || e.key === 'Enter') && e.target instanceof HTMLElement && e.target.closest('button, a, summary, [role="dialog"]')) return;
      const run = latest.current[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!run) return;
      e.preventDefault();
      if (!e.repeat) run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function Confirm({ title, body, yes, onYes, onNo }: { title: string; body: string; yes: string; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className="confirm" onClose={onNo} aria-labelledby="confirm-title">
      <h2 id="confirm-title">{title}</h2>
      <p>{body}</p>
      <div className="row">
        <button type="button" className="btn btn-quiet" onClick={onNo}>Cancel</button>
        <button type="button" className="btn btn-danger" onClick={onYes}>{yes}</button>
      </div>
    </dialog>
  );
}
