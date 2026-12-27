# Opening Trainer

Turn an annotated Lichess study into a course you learn, then drill until you remember it.

**Status: early development.** See the [plan](docs/PLAN.md) and the [research](docs/RESEARCH.md) behind it.

```
npm install     # Node 24 or later
npm run dev
```

Your courses and progress stay in your browser. Studies belong to their authors and are fetched only when you import them.

## Study lock for Anki
`anki-addon/chess_breaks` is an Anki add-on that lets you earn short breaks on the trainer by answering cards. Build it with `npm run addon`, then in Anki choose Tools > Add-ons > Install from file and pick `anki-addon/chess_breaks.ankiaddon`. Restart Anki, then turn on the study lock in the trainer's settings.

Licensed under GPL-3.0-or-later. Built with chessground and chessops from Lichess, and Stockfish.
