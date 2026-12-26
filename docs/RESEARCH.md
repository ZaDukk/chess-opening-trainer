# Research notes

Gathered December 2026. "Abstract" means only the abstract was read. No controlled study of opening trainers was found, so applying these findings to openings is our inference.

## Learning
| Finding | Strength | Design rule |
|---|---|---|
| [Retrieval beats restudy](https://pubmed.ncbi.nlm.nih.gov/25150680/): g=0.50, and 0.73 with feedback | Strong | Play the move on the board; every error shows the right move and reason, then a retry |
| [Three correct recalls, then spaced relearning](https://pubmed.ncbi.nlm.nih.gov/21707204/) (abstract) | Good | Three clean recalls unlock a line; not back to back (our addition) |
| [Spacing](https://pubmed.ncbi.nlm.nih.gov/16719566/) (abstract) | Strong | Expanding intervals; practice before a card is due doesn't stretch them |
| [FSRS predicts recall better than SM-2](https://expertium.github.io/Benchmark.html) | Good, on Anki data | FSRS, 90% target retention, raw logs kept |
| Position cards or line cards | No direct evidence | Schedule positions, present them as lines |
| [Interleaving](https://pubmed.ncbi.nlm.nih.gov/31556629/): g=0.42 (abstract) | Moderate | Block while learning, mix while drilling |
| [Self-explanation prompts](https://doi.org/10.1007/s10648-018-9434-x): g=0.55 (abstract) | Moderate to strong | Optional, ungraded "why?" prompts |
| [Fading help](https://doi.org/10.1016/j.learninstruc.2025.102142) (abstract) | Strong | Watch, arrow, text hint, unaided |
| [Gamification](https://doi.org/10.1007/s10648-019-09498-w): small, mixed effects (abstract) | Mixed | Reward recall, not volume; forgiving streaks; no leaderboard; locks can be overridden |

## Similar tools
- [Chessreps](https://www.chessreps.com/compare/chessreps-vs-lichess) trains imported studies (paid), scheduling whole lines.
- [Chessable](https://support.chess.com/en/articles/10319267-when-will-the-variations-be-ready-for-my-review) schedules per move; a common complaint is review overload.
- [Chessbook](https://chessbook.com) tracks positions and finds gaps by how often moves are played.
- Our gap: free, keeps a study's chapters and comments, and engine-checks what it teaches.

## Lichess
- `GET /api/study/{id}.pgn` works from the browser (CORS `*`). Owners can restrict export, which returns a 403 that says "private". Send one request at a time; after a 429, wait a minute.
- The opening explorer now needs a login.

## Accelerated Dragon sources
The main study is [Hyper-Accelerated Dragon Repertoire](https://lichess.org/study/VV8eF6Ge) by FM Mr_Penings. It was engine-checked with Stockfish 19 lite over about 350 Black moves; the few problems are listed in the plan. Reddit could not be read automatically.
