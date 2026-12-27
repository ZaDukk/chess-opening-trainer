import { useState } from 'react';
import { exportBackup, importBackup } from '../../db';
import { Confirm, Notice, PageHead } from '../components/bits';
import { StudyLockSettings } from '../components/StudyLock';
import * as I from '../components/icons';
import { plural } from '../lib/chessText';
import { WHY_KEY } from '../lib/game';
import { readLocal, setTheme, type Theme, useTheme, writeLocal } from '../lib/prefs';
import { to } from '../lib/router';
import { setSound, sound, soundOn } from '../lib/sound';
import { asError } from '../lib/useAsync';

const THEMES: [Theme, string][] = [['system', 'Match my device'], ['light', 'Light'], ['dark', 'Dark']];

export function SettingsPage() {
  const theme = useTheme();
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; title: string; body?: string }>();
  const [pending, setPending] = useState<string>();
  const [sounds, setSounds] = useState(soundOn);
  const [why, setWhy] = useState(readLocal(WHY_KEY) !== 'off');

  const save = async () => {
    try {
      const url = URL.createObjectURL(new Blob([await exportBackup()], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `opening-trainer-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMessage({ tone: 'good', title: 'Backup downloaded.' });
    } catch (e) {
      setMessage({ tone: 'bad', title: "The backup couldn't be made.", body: asError(e).message });
    }
  };
  const restore = async (json: string) => {
    setPending(undefined);
    try {
      const { courses } = await importBackup(json);
      setMessage({ tone: 'good', title: `Restored ${plural(courses, 'course')}.` });
    } catch (e) {
      setMessage({ tone: 'bad', title: 'Nothing was changed.', body: asError(e).message });
    }
  };

  return (
    <div className="narrow">
      <PageHead back={to.home()} backLabel="Home" title="Settings" />
      <section>
        <h2>Theme</h2>
        <div className="segmented" role="radiogroup" aria-label="Theme">
          {THEMES.map(([value, label]) => (
            <label key={value} className={theme === value ? 'on' : ''}>
              <input type="radio" name="theme" checked={theme === value} onChange={() => setTheme(value)} />
              {label}
            </label>
          ))}
        </div>
      </section>
      <section>
        <h2>Practice</h2>
        <label className="check">
          <input type="checkbox" checked={why} onChange={(e) => { setWhy(e.target.checked); writeLocal(WHY_KEY, e.target.checked ? null : 'off'); }} />
          Ask me why before showing some explanations
        </label>
        <label className="check">
          <input type="checkbox" checked={sounds} onChange={(e) => { setSounds(e.target.checked); setSound(e.target.checked); sound('good'); }} />
          Play sounds
        </label>
      </section>
      <StudyLockSettings />
      <section>
        <h2>Backup</h2>
        <p className="muted">Courses and progress live only in this browser. Clearing its data deletes them, so keep a copy.</p>
        <div aria-live="polite">{message && <Notice tone={message.tone} title={message.title}>{message.body && <p>{message.body}</p>}</Notice>}</div>
        <div className="row">
          <button type="button" className="btn btn-quiet" onClick={save}><I.Download />Download a backup</button>
          <label className="btn btn-quiet file">
            <I.Upload />Restore from a file
            <input
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) setPending(await file.text());
              }}
            />
          </label>
        </div>
      </section>
      <section>
        <h2>Keys</h2>
        <dl className="keys">
          <div><dt><kbd>Space</kbd> <kbd>→</kbd></dt><dd>Next</dd></div>
          <div><dt><kbd>←</kbd></dt><dd>Look back a move</dd></div>
          <div><dt><kbd>H</kbd></dt><dd>Hint</dd></div>
          <div><dt><kbd>R</kbd></dt><dd>Retry after a mistake</dd></div>
          <div><dt><kbd>M</kbd></dt><dd>Type a move, then Enter</dd></div>
        </dl>
      </section>
      <section>
        <h2>About</h2>
        <p className="muted">Free software under GPL-3.0-or-later. Board by Lichess, engine by Stockfish. Studies belong to their authors.</p>
      </section>
      {pending !== undefined && (
        <Confirm title="Replace everything here?" body="Restoring swaps all courses and progress in this browser for the ones in the file." yes="Replace" onYes={() => restore(pending)} onNo={() => setPending(undefined)} />
      )}
    </div>
  );
}
