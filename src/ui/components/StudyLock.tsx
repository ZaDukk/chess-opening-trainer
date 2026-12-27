import { type ReactNode, useEffect, useRef, useState } from 'react';
import { plural } from '../lib/chessText';
import { askAnki, setLock, useBreaks, useLockOn } from '../lib/studyLock';
import { Notice } from './bits';
import { Lock } from './icons';

/** Long enough to think better of it. */
const OFF_WAIT = 60;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Covers the app until Anki grants a break. What's underneath stays as it was, so a line resumes next break. */
export function StudyLock({ children }: { children: ReactNode }) {
  const on = useLockOn();
  const { breaks, secondsLeft, start } = useBreaks(on);
  const locked = on && secondsLeft === 0;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!locked) return;
    panel.current?.focus();
    // Training listens for keys on the whole window; none may reach it from here.
    const hold = (e: KeyboardEvent) => e.stopPropagation();
    window.addEventListener('keydown', hold, true);
    return () => window.removeEventListener('keydown', hold, true);
  }, [locked]);
  const share = breaks ? ((breaks.cardsPerBreak - breaks.cardsLeft) / breaks.cardsPerBreak) * 100 : 0;
  return (
    <>
      {on && !locked && <p className={`break-bar ${secondsLeft <= 60 ? 'ending' : ''}`} role="timer">Chess break: <strong>{clock(secondsLeft)}</strong> left</p>}
      <div className={locked ? 'held' : undefined} inert={locked}>{children}</div>
      {locked && (
        <main className="lock" ref={panel} tabIndex={-1} aria-label="Study lock">
          <Lock />
          {breaks === undefined ? <h1>Checking Anki…</h1> : breaks === null ? (
            <>
              <h1>Open Anki to earn a break</h1>
              <p>The trainer opens once Anki is running with the Chess Breaks add-on.</p>
            </>
          ) : breaks.saved > 0 ? (
            <>
              <h1>You've earned a break</h1>
              <button type="button" className="btn btn-main btn-big" onClick={start}>Play for {plural(breaks.breakMinutes, 'minute')}</button>
              {breaks.saved > 1 && <p>You have {breaks.saved} saved.</p>}
            </>
          ) : (
            <>
              <h1>{plural(breaks.cardsLeft, 'card')} to go</h1>
              <div className="bar" aria-hidden="true"><i className="bar-done" style={{ width: `${share}%` }} /></div>
              <p>Then you get {plural(breaks.breakMinutes, 'minute')} of chess.</p>
            </>
          )}
          <TurnOff />
        </main>
      )}
    </>
  );
}

function TurnOff() {
  const [left, setLeft] = useState<number>();
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  if (left === undefined) return <button type="button" className="link" onClick={() => setLeft(OFF_WAIT)}>Turn the lock off</button>;
  return (
    <div className="row">
      <button type="button" className="btn btn-quiet" onClick={() => setLeft(undefined)}>Keep it on</button>
      <button type="button" className="btn btn-quiet" disabled={left > 0} onClick={() => setLock(false)}>{left > 0 ? `Turn off in ${left}s` : 'Turn it off'}</button>
    </div>
  );
}

export function StudyLockSettings() {
  const on = useLockOn();
  const [problem, setProblem] = useState(false);
  return (
    <section>
      <h2>Study lock</h2>
      <p className="muted">Answer cards in Anki to earn short breaks here. Outside a break the trainer stays shut.</p>
      {problem && <Notice tone="bad" title="Anki isn't answering."><p>Open Anki with the Chess Breaks add-on installed, then try again.</p></Notice>}
      {on ? <TurnOff /> : (
        <p><button type="button" className="btn btn-quiet" onClick={() => askAnki().then(() => { setProblem(false); setLock(true); }, () => setProblem(true))}>Turn on the study lock</button></p>
      )}
    </section>
  );
}
