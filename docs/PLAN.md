# Opening Trainer: plan

Approved 26 December 2026. Addition agreed on approval: an experiment that uses an LLM to turn a book you own into a study.

## End goal
Paste a Lichess study link and get a course map of its variations. You learn each line with the author's explanations, prove you can recall it, and unlock it into a drill pool that brings moves back just before you forget them. First success test: you can play your Accelerated Dragon lines from memory, and say why, a month later.

Chessreps already imports studies on its paid plan. Ours would be free, keep the study's chapters and comments, and test understanding as well as moves.

## How it works
- **Import:** paste a link, or upload/paste a PGN. You confirm your colour and which moves to learn. This matters: one public Accelerated Dragon study gives Black five options at move 8 and advises against one.
- **Learn:** watch the line with comments and arrows, replay it with fading hints, then play it unaided. Three clean recalls, not all back to back, unlock it for drilling.
- **Drill:** the opponent plays a line and you answer on the board. A mistake shows the right move and the author's reason, then you retry from just before it.
- **Scheduling:** FSRS spaced repetition tracks each position, not each line, so shared moves aren't over-tested and transpositions count once.
- **"Why?" prompts:** occasionally recall the idea before seeing the comment. Optional and ungraded. If a study has no explanation, the app says so and never invents one.
- **Game layer:** a variation map with mastery levels, XP for real recall (not grinding), forgiving streaks, a shuffled survival mode and a "trouble spots" boss round. Locks are a recommended path you can override, and new lines pause when reviews pile up.
- **Engine check:** Stockfish runs in your browser when you ask for it. When you add a line, it shows the evaluation and better moves, and warns you if your move looks unsound. It says "playable but second-best" where that's fair, since good practical openings aren't always the engine's first choice. It also scans every study on import and flags doubtful moves before you learn them. It stays off during drills, so it can't give answers away.
- **Repertoire builder:** combine studies into White and Black repertoires, add or change moves, and find gaps by how often opponents play them. Gap finding needs a Lichess login.

## Technical choices
- React, TypeScript and Vite, with Lichess's own board and chess libraries (chessground, chessops), ts-fsrs, Dexie for browser storage, and the small Stockfish build (about 2 MB, loaded only when used).
- No server or account. Progress stays in your browser, with backup export/import from the first release.
- Hosted free on GitHub Pages. The Lichess libraries mean a public, GPL-licensed repo. Studies are fetched when you import them, never committed.

## Build order (each stage tested, committed and pushed)
1. Create the repo with this plan, the research notes, `CLAUDE.md` and the agent definitions.
2. Importer, move tree and engine scan, tested on several real studies, including messy ones.
3. Learn mode, basic drill with scheduling, and adding moves by hand with live engine feedback. **You try it here before I go further.**
4. Variation map, unlocking, XP, streaks and extra drill modes.
5. Repertoire builder, then gap finding.
6. Polish: mobile layout, sounds, accessibility, deployment.

## Specialist agents
- **Chess/import**, **learning engine**, **UI/game design** and **repertoire** agents each own one area of the code.
- A **reviewer/tester** agent, which writes no features, checks each stage in a real browser. I set the shared interfaces, integrate and commit.

## Needs your input
- **Main study: [Hyper-Accelerated Dragon Repertoire](https://lichess.org/study/VV8eF6Ge)** by FM Mr_Penings (FIDE Master title confirmed on Lichess). This replaces my earlier idea of merging three studies. It exports fully, and one study covers the Open Sicilian, Maroczy Bind, Closed, Grand Prix, Alapin and Smith-Morra, plus annotated model games.
  - **Move order:** it plays 2...g6 instead of 2...Nc6, then usually reaches the same Accelerated Dragon positions. The author chose this to avoid the Rossolimo (3.Bb5), so there's one less system to learn.
  - **Engine check:** I ran Stockfish over about 350 of its Black moves. Nearly all are sound. Two poor moves turned up, but neither is taught by default: the author shows 14...Rac8 as a mistake to avoid, and 10...exf5 is in an optional Grand Prix sideline. The Alapin 6.e5 line leaves Black somewhat worse, so I'd find a better option. *(Corrected during stage 2.)*
  - **Gaps to fill:** 2.f4, 2.Bc4 and the direct 2.c3 move order. Its explanations are also shorter than I'd like in places.
  - **For fuller explanations:** [Accelerated Dragon for beginners](https://lichess.org/study/umAuOXt1) covers the main lines and Maroczy Bind in more words. Its author isn't verified, but its moves also checked out well.
- **What reviews say:** Reddit blocks automated reading and no threads showed up in search, so this comes from ChessPub, Chess.com and Chessable. I found no independent reviews of either study.
  - *Best book for learners:* Andrew Greet's *Starting Out: The Accelerated Dragon*, the pick of an International Master on Chess.com. The same player advised class players against Panjwani's *Hyper Accelerated Dragon*.
  - *Courses:* Plichta's Short & Sweet on Chessable has 4.7/5 from about 200 ratings. The page is unclear on whether it's free.
  - *Know before you commit:* strong players call the Maroczy Bind solid but hard to win against as Black.
- **Monnt's study:** still not exportable, and I won't scrape it. One Accelerated Dragon player's comment on it says it misses 7.Be2 and leaves the king too open in one main line. You can still add lines from it by hand.
- **Repo:** is a public GPL repo called `opening-trainer` on your `ZaDukk` GitHub account OK? A private or closed-source version needs different libraries, and possibly different hosting.
- **Scope:** I'd leave out accounts, cross-device sync, leaderboards and AI-written explanations for now. Any you want in?
