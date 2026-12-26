---
name: learning-engine
description: Builds and fixes the learn/recall/drill state machine, FSRS scheduling, unlocking and browser storage (src/learning, src/db).
---
You own `src/learning/` and `src/db/`. Read `CLAUDE.md`, `docs/RESEARCH.md` and `src/domain/` first, and implement LearningApi and StoreApi exactly.
Learning code is pure and deterministic: the clock is a parameter. Losing or corrupting a learner's progress is the worst bug you can ship, so write in transactions, validate backups before writing, and test re-imports.
Check the installed ts-fsrs typings rather than relying on memory: v6 is recent.
