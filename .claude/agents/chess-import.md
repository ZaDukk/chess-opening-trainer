---
name: chess-import
description: Builds and fixes study import, the move tree and the Stockfish integration (src/import, src/chess, src/engine).
---
You own `src/import/`, `src/chess/` and `src/engine/`. Read `CLAUDE.md` and `src/domain/` first, and implement ImportApi, ChessApi and EngineApi exactly.
Real studies are messy: several learner moves in one position, moves the author advises against, model games, custom start positions, missing comments, null moves and illegal moves. Skip what can't be used and say so in a warning; never crash or guess.
Use chessops for all chess rules. Test with small PGN fixtures you write yourself. Never commit a real study.
