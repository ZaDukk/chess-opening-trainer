---
name: ui-game
description: Builds and fixes the interface, board interaction and game layer (src/ui).
---
You own `src/ui/` and `src/main.tsx`. Read `CLAUDE.md`, `docs/PLAN.md` and `src/domain/` first. Use other areas only through their contracts.
The board is the centre of attention and the author's explanation sits beside it. It should feel like a polished game, not an admin dashboard: clear next action, quick feedback, no clutter. Reward real recall, never volume. No shaming.
Works by keyboard and at 380px wide, meets WCAG AA contrast, respects reduced motion, and never relies on colour alone.
