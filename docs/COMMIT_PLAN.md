# Commit plan

A rough route, kept by the orchestrator (the main session). Tick items as they land. Order within a stage can change; stage gates can't.

## How we work
- One item = one commit that type-checks and passes tests. Split anything that mixes areas.
- Agents share one working tree, so **they don't commit**. Each finishes by naming the items it completed and suggesting a message. The orchestrator checks, commits and pushes.
- Agents may propose new items in their report. Contract changes (`src/domain/`) come first, in their own commit.
- Fixes found in review get their own commits.
- Keep usage down without lowering quality: the orchestrator does small fixes itself, at most two building agents run at once, and the reviewer tests each piece as it lands and checks only what changed.
- Models: Sonnet only for very simple, low-risk work that tests or a glance can confirm (copy, simple styling, routine tests). Opus for everything else, and always for scheduling, saved progress, chess logic, design and reviews. If unsure, Opus.
- Never commit studies, books, or anything made from them.

## Stage 1: Foundations
- [x] Project setup, plan, research, contracts, agents *(orchestrator)*
- [x] Book-to-study experiment on an out-of-copyright book *(orchestrator)*

## Stage 2: Import *(chess-import)*
- [x] Position keys, legal moves, promotions
- [x] Study link parsing, download and clear errors for restricted studies
- [x] PGN to course: comments, arrows, variations, chapter types
- [x] Decisions and line extraction
- [x] Stockfish: analysis, move verdicts, whole-course scan
- [x] Contract: keep the author's closing comment when a line ends on an opponent move *(orchestrator, chess-import)*
- [x] Contract: scan also reports trained positions that are poor for the learner, not just poor moves *(orchestrator, chess-import)*
- [x] Allow training chapters that start from a set position *(chess-import)*
- [x] Keep the learner's notes apart from the author's comments *(orchestrator, chess-import)*

## Stage 3: Learn and drill
- [x] Sessions, FSRS scheduling, unlocking, storage, backups *(learning-engine)*
- [x] App shell, home and settings *(ui-game)*
- [x] Import and review screens *(ui-game)*
- [x] Course page *(ui-game)*
- [x] Training screen *(ui-game)*
- [x] Line editor with engine check *(ui-game)*
- [x] Browser tests and stage report, including Stockfish from the production build and a live import *(reviewer)*
- [x] Fixes from review *(orchestrator)*
- [x] CI: type-check, unit tests, build, browser tests *(orchestrator)*

**Gate passed 27 December 2026.** Feedback: unclear when to play one chapter rather than another, and chapters needed a learning order.
- [x] Signposts: which opponent move leads to which chapter *(orchestrator)*
- [x] Learning order in sections, changeable, never touching progress *(orchestrator)*

## Stage 4: Game layer
- [x] XP and forgiving-streak rules, from review logs *(learning-engine)*
- [x] Survival mode and trouble-spots queue *(learning-engine)*
- [x] Visual variation map *(ui-game)*
- [x] XP, streak and daily summary screens *(ui-game)*
- [x] Survival and trouble-spots screens *(ui-game)*
- [x] "Why?" prompts *(learning-engine, ui-game)*
- [ ] Review and fixes *(reviewer)*

- [ ] Store engine findings in the database, so backups include them *(learning-engine)*

## Stage 5: Repertoire
- [x] Repertoire model: merge courses by position, report conflicts *(repertoire)*
- [x] Repertoire screens *(ui-game)*
- [x] Lichess login and opening explorer client *(repertoire)*
- [x] Gap finder by how often moves are played *(repertoire)*
- [ ] Fill the main study's gaps: 2.f4, 2.Bc4, direct 2.c3, a better Alapin line *(repertoire, engine-checked)*
- [ ] Review and fixes *(reviewer)*

## Stage 6: Polish and release
- [ ] Mobile and accessibility pass *(ui-game)*
- [x] Sounds *(ui-game)*
- [ ] Offline support *(ui-game)*
- [ ] GitHub Pages deployment *(orchestrator)*
- [ ] Final review *(reviewer)*

## Side track: books
- [ ] Command-line converter for books the learner has a legitimate copy of. Waiting on a source file and the user's OK for API costs.
