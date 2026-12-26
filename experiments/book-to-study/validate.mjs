// Checks an extracted move tree against the source text. Reports problems; never repairs them.
// Usage: node validate.mjs <extraction.json> <source.txt> <out.pgn> <report.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chessops/chess';
import { parseFen, makeFen } from 'chessops/fen';
import { parseSan, makeSan, makeSanAndPlay } from 'chessops/san';
import { ChildNode, Node, defaultHeaders, makePgn, parsePgn, startingPosition } from 'chessops/pgn';
import { makeSquare, squareFile, squareRank } from 'chessops/util';

const NAGS = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 };
const FILE_NAMES = [['QR', 'R'], ['QKt', 'Kt'], ['QB', 'B'], ['Q'], ['K'], ['KB', 'B'], ['KKt', 'Kt'], ['KR', 'R']];
const ROLES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
const LETTER = { pawn: 'P', knight: 'Kt', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' };

/** Whitespace, including line breaks, becomes one space. Nothing else changes. */
const norm = (s) => s.replace(/\s+/g, ' ').trim();
/** For reading notation only: also closes gaps such as "Q- Q5" and "Q R-Q1". */
const tight = (s) => norm(s).replace(/- /g, '-').replace(/\b(Q|K) (?=(R|Kt|B|P)\b)/g, '$1');

/** Old names of a square as seen by one side, e.g. e5 for White: K5. */
function squareNames(sq, side) {
  const rank = side === 'white' ? squareRank(sq) + 1 : 8 - squareRank(sq);
  return FILE_NAMES[squareFile(sq)].map((f) => f + rank);
}
/** Old names of a unit, e.g. the b-pawn: P, KtP, QKtP. */
function unitNames(role, sq) {
  const base = LETTER[role];
  if (role === 'king' || role === 'queen') return [base];
  if (role === 'pawn') return [base, ...FILE_NAMES[squareFile(sq)].map((f) => f + base)];
  // QKt is the knight that started on the queen's side. The current file stands in for that history.
  return [base, (squareFile(sq) < 4 ? 'Q' : 'K') + base];
}

/** Every legal move that the printed old-notation move could mean. */
function descriptiveMatches(pos, printed) {
  const text = tight(printed).replace(/[!?.]+$/, '').replace(/ ?(e\.p\.?|e\.p|ch)$/, '');
  const out = [];
  const add = (move) => { if (pos.isLegal(move)) out.push(makeSan(pos, move)); };
  if (/^castles/i.test(text)) {
    for (const san of ['O-O', 'O-O-O']) { const m = parseSan(pos, san); if (m) out.push(san); }
    return out;
  }
  for (const [from, dests] of pos.allDests()) {
    const piece = pos.board.get(from);
    for (const to of dests) {
      if (piece.role === 'king' && pos.board.get(to)?.color === piece.color) continue;
      const ep = piece.role === 'pawn' && squareFile(from) !== squareFile(to) && !pos.board.has(to);
      const victim = ep ? 'pawn' : pos.board.get(to)?.role;
      const movers = unitNames(piece.role, from);
      const forms = victim
        ? movers.flatMap((m) => unitNames(victim, to).map((v) => `${m}x${v}`))
        : movers.flatMap((m) => squareNames(to, pos.turn).map((s) => `${m}-${s}`));
      if (forms.includes(text)) add({ from, to });
    }
  }
  return out;
}

const SQ = (name) => name.charCodeAt(0) - 97 + 8 * (Number(name[1]) - 1);
/** Moves and squares named in an explanation, in modern notation. */
const TOKEN = /O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|\b[a-h][1-8]\b/g;
function tokenInQuote(token, quote) {
  if (quote.includes(token)) return true;
  if (token.startsWith('O-O')) return /castl/i.test(quote);
  const sq = SQ(token.slice(-2));
  const names = [...new Set([...squareNames(sq, 'white'), ...squareNames(sq, 'black')])];
  const role = ROLES[token[0]] ?? 'pawn';
  const words = quote.match(/[A-Za-z]+(?:-[A-Za-z]+\d|x[A-Za-z]+|\d)/g) ?? [];
  if (token.includes('x')) return words.some((w) => new RegExp(`${LETTER[role]}x`).test(w));
  if (ROLES[token[0]]) return words.some((w) => names.some((n) => w.endsWith(`${LETTER[role]}-${n}`)));
  return words.some((w) => names.some((n) => w === n || w.endsWith(`P-${n}`)));
}

export function validate(doc, sourceText) {
  const source = norm(sourceText);
  const problems = [];
  const fail = (id, check, detail) => problems.push({ id, check, detail });
  const nodes = new Map();
  const root = new Node();
  const start = Chess.fromSetup(parseFen(doc.startFen).unwrap()).unwrap();
  nodes.set(null, { pos: start, pgn: root, ok: true });
  const stats = { extracted: doc.moves.length, clear: 0, unclear: 0, legal: 0, illegal: 0, unreachable: 0, notationUnique: 0, notationAmbiguous: 0, notationMismatch: 0, quotes: 0, quotesFailed: 0, explanations: 0, explanationTokens: 0, explanationTokensFailed: 0, exported: 0, unprintedMoves: 0 };
  const seen = new Set();

  for (const m of doc.moves) {
    if (seen.has(m.id)) fail(m.id, 'structure', 'duplicate id');
    seen.add(m.id);
    m.status === 'clear' ? stats.clear++ : stats.unclear++;
    let sound = true;

    for (const field of ['moveQuote', 'whyQuote']) {
      const q = m[field];
      if (q === null) continue;
      stats.quotes++;
      if (!source.includes(norm(q))) { stats.quotesFailed++; sound = false; fail(m.id, 'quote', `${field} not in source: ${q}`); }
    }
    if (!tight(m.moveQuote).includes(tight(m.printed))) { stats.unprintedMoves++; fail(m.id, 'printed', `"${m.printed}" is not in its own quote`); }
    let commentOk = true;
    if (m.explanation) {
      stats.explanations++;
      if (!m.whyQuote) { commentOk = false; fail(m.id, 'explanation', 'no supporting quote'); }
      for (const t of m.explanation.match(TOKEN) ?? []) {
        stats.explanationTokens++;
        if (!tokenInQuote(t, tight(m.whyQuote ?? ''))) { stats.explanationTokensFailed++; commentOk = false; fail(m.id, 'explanation', `"${t}" is not in the supporting quote`); }
      }
    }

    const parent = nodes.get(m.parent);
    if (!parent) { stats.unreachable++; fail(m.id, 'structure', `parent ${m.parent} missing or failed`); continue; }
    const move = parseSan(parent.pos, m.san);
    if (!move) { stats.illegal++; fail(m.id, 'legal', `${m.san} is illegal in ${makeFen(parent.pos.toSetup())}`); continue; }
    stats.legal++;
    const meanings = descriptiveMatches(parent.pos, m.printed);
    const pos = parent.pos.clone();
    const san = makeSanAndPlay(pos, move);
    if (san.replace(/[+#]$/, '') !== m.san.replace(/[+#]$/, '')) fail(m.id, 'san', `written ${m.san}, standard form ${san}`);
    if (!meanings.some((s) => s === san)) { sound = false; stats.notationMismatch++; fail(m.id, 'notation', `"${m.printed}" can mean ${meanings.join(', ') || 'nothing legal'}, not ${san}`); }
    else if (meanings.length > 1) { stats.notationAmbiguous++; fail(m.id, 'ambiguous', `"${m.printed}" can mean ${meanings.join(', ')}; ${san} was chosen`); }
    else stats.notationUnique++;

    const entry = { pos, pgn: null, ok: parent.ok && sound && m.status === 'clear' };
    if (entry.ok) {
      const data = { san };
      if (m.explanation && commentOk) data.comments = [m.explanation];
      if (m.nag) data.nags = [NAGS[m.nag]];
      entry.pgn = new ChildNode(data);
      parent.pgn.children.push(entry.pgn);
      stats.exported++;
    }
    nodes.set(m.id, entry);
  }
  const headers = defaultHeaders();
  headers.set('Event', 'Ruy Lopez (converter sample)');
  headers.set('Annotator', 'Edward Lasker, Chess Strategy (1915)');
  headers.set('Result', '*');
  return { stats, problems, pgn: makePgn({ headers, moves: root }) };
}

/** Reads the PGN back and counts moves, so the export is tested and not assumed. */
export function countPgnMoves(pgn) {
  const games = parsePgn(pgn);
  let count = 0;
  const walk = (node, pos) => {
    for (const child of node.children) {
      const next = pos.clone();
      const move = parseSan(next, child.data.san);
      if (!move) throw new Error(`exported PGN has an illegal move: ${child.data.san}`);
      next.play(move);
      count++;
      walk(child, next);
    }
  };
  for (const g of games) walk(g.moves, startingPosition(g.headers).unwrap());
  return { games: games.length, moves: count };
}

const [, script, input, sourcePath, outPgn, outReport] = process.argv;
if (script?.endsWith('validate.mjs')) {
  if (!outReport) { console.error('Usage: node validate.mjs <extraction.json> <source.txt> <out.pgn> <report.json>'); process.exit(2); }
  const result = validate(JSON.parse(readFileSync(input, 'utf8')), readFileSync(sourcePath, 'utf8'));
  const reread = countPgnMoves(result.pgn);
  if (reread.moves !== result.stats.exported) throw new Error(`PGN holds ${reread.moves} moves, expected ${result.stats.exported}`);
  writeFileSync(outPgn, result.pgn);
  writeFileSync(outReport, JSON.stringify({ stats: result.stats, reread, problems: result.problems }, null, 2) + '\n');
  console.log(JSON.stringify(result.stats, null, 1));
  for (const p of result.problems) console.log(`${p.check.padEnd(12)}${p.id.padEnd(5)}${p.detail}`);
}
