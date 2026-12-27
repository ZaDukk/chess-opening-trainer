# Opening Trainer

Web app that turns an annotated Lichess study into a learn-then-drill course. Local-first: no server, no accounts.
Plan: `docs/PLAN.md`. Progress and next items: `docs/COMMIT_PLAN.md`. Evidence behind the learning design: `docs/RESEARCH.md`.

## Commands
`npm run dev` · `npm run typecheck` · `npm test` · `npm run build` · `npm run e2e` (needs a build first)

## Layout and ownership
| Path | Owner (`.claude/agents/`) | Purpose |
|---|---|---|
| `src/domain/` | integrator | Data model (`types.ts`) and the API each area exports (`contracts.ts`) |
| `src/import/`, `src/chess/`, `src/engine/` | chess-import | Study import, move tree, Stockfish |
| `src/learning/`, `src/db/` | learning-engine | Sessions, FSRS, unlocking, storage |
| `src/repertoire/` | repertoire | Clashes between courses, gaps, Lichess sign-in |
| `src/ui/`, `src/main.tsx` | ui-game | Everything on screen |
| `anki-addon/` | integrator | Anki add-on that grants breaks; the trainer's side is `StudyLock` |
| `tests/e2e/` | reviewer | Browser tests |

Import other areas only through their `index.ts`. Contract changes go through the integrator.

## Rules
- **Never invent chess explanations.** Show the author's words, or say the study has none.
- **Never commit studies or books.** They belong to their authors. `tests/fixtures/` holds only PGN we wrote ourselves.
- **Agents don't commit.** Finish by naming the commit-plan items you completed and a suggested message; the orchestrator commits.
- Convert only books the learner has a legitimate copy of; results stay in the ignored `books/` folder.
- Respect a study owner's export setting. If Lichess refuses, say why; don't work around it.
- A hinted answer is not a recall. The engine is never visible during recall or drill.
- Chapter order (`learningPath`) only sorts lines. It must never change which lines exist, their ids or their moves.
- `src/learning/` stays pure: no I/O, no `Date.now()`; the clock is a parameter.
- Cards are keyed by position (`posKey`), never by chapter path, so transpositions and re-imports keep progress.
- chessground and chessops are GPL, so this project is GPL-3.0-or-later.
