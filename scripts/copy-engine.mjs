// Copies the small single-threaded Stockfish build (GPL-3.0) into public/ so it is only fetched when used.
import { copyFileSync, mkdirSync } from 'node:fs';
const from = 'node_modules/stockfish/bin/';
mkdirSync('public/engine', { recursive: true });
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) copyFileSync(from + f, 'public/engine/' + f);
