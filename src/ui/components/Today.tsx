import type { GameState } from '../../learning';
import { plural } from '../lib/chessText';

const DAY_WORD = { done: 'practised', rest: 'rest day', none: 'no practice' };

/** Streak, week and level, from real recalls only. */
export function Today({ game }: { game: GameState }) {
  const share = ((game.xp - game.levelFrom) / (game.levelTo - game.levelFrom)) * 100;
  const now = new Date();
  const letter = (ago: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago).toLocaleDateString(undefined, { weekday: 'narrow' });
  return (
    <section className="today" aria-label="Your progress">
      <div>
        <p className="today-big">{game.streak ? `${plural(game.streak, 'day')} in a row` : 'Start a streak today'}</p>
        <p className="muted">{game.streakWaiting ? 'Answer one move today to keep it.' : 'One missed day a week is forgiven.'}</p>
      </div>
      <ol className="week">
        {game.week.map((d, i) => (
          <li key={i} className={`day day-${d}`}><i aria-hidden="true" /><span aria-hidden="true">{letter(6 - i)}</span><span className="sr">{i === 6 ? 'Today' : `${6 - i} days ago`}: {DAY_WORD[d]}</span></li>
        ))}
      </ol>
      <div className="today-level">
        <p><strong>Level {game.level}</strong> <span className="muted">{game.levelTo - game.xp} XP to level {game.level + 1}</span></p>
        <div className="bar" aria-hidden="true"><i className="bar-done" style={{ width: `${share}%` }} /></div>
        <p className="muted small">{game.xpToday ? `${game.xpToday} XP today.` : 'Recall moves when they are due to earn XP.'}</p>
      </div>
    </section>
  );
}
