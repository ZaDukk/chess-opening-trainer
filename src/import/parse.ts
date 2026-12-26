import type { Position } from 'chessops/chess';
import { INITIAL_FEN } from 'chessops/fen';
import { emptyHeaders, PgnParser, startingPosition, type Game, type Node, type PgnNodeData } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import type { ParsedStudy } from '../domain/contracts';
import type { Chapter, ChapterKind, Color, Course, CourseSource, MoveNode, Shape, ShapeColor } from '../domain/types';
import { hash } from '../chess/hash';
import { extractLines, posKey } from '../chess/index';
import { findDeparture } from '../chess/lines';
import { applyMove, fenOf, keyOf } from '../chess/position';
import { ImportError } from './errors';

const DEFAULT_TITLE = 'Imported PGN';
/** Big enough for any real study chapter; still stops hostile input. */
const PARSE_BUDGET = 20_000_000;

const SHAPE_COLORS: Record<string, ShapeColor> = { G: 'green', R: 'red', Y: 'yellow', B: 'blue' };

/** Separates arrows and highlights from the author's words, and drops clocks, evaluations and other commands. */
function readComments(comments: string[] | undefined): { text?: string; shapes: Shape[] } {
  const shapes: Shape[] = [];
  const texts: string[] = [];
  for (const comment of comments ?? []) {
    const text = comment
      .replace(/\[%([a-z]+)\s*([^\]]*)\]/gi, (_all, command: string, args: string) => {
        if (/^c[as]l$/i.test(command)) {
          for (const item of args.split(',')) {
            const m = /^\s*([GRYB])([a-h][1-8])([a-h][1-8])?\s*$/.exec(item);
            if (m?.[1] && m[2]) shapes.push({ orig: m[2], ...(m[3] ? { dest: m[3] } : {}), color: SHAPE_COLORS[m[1]]! });
          }
        }
        return ' ';
      })
      .replace(/[ \t]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .trim();
    if (text) texts.push(text);
  }
  return { ...(texts.length > 0 ? { text: texts.join('\n') } : {}), shapes };
}

interface Skipped {
  illegal: string[];
  nullMoves: number;
}

function convertMoves(parent: Node<PgnNodeData>, pos: Position, parentId: string, skipped: Skipped): MoveNode[] {
  const nodes: MoveNode[] = [];
  for (const child of parent.children) {
    const { san, comments, startingComments, nags } = child.data;
    if (san === '--') {
      skipped.nullMoves++;
      continue;
    }
    const move = parseSan(pos, san);
    if (!move || !('from' in move)) {
      skipped.illegal.push(`${pos.fullmoves}${pos.turn === 'white' ? '.' : '...'} ${san}`);
      continue;
    }
    const after = pos.clone();
    const played = applyMove(after, move);
    const { text, shapes } = readComments([...(startingComments ?? []), ...(comments ?? [])]);
    const id = parentId ? `${parentId} ${played.uci}` : played.uci;
    const children = convertMoves(child, after, id, skipped);

    const twin = nodes.find((n) => n.uci === played.uci);
    if (twin) {
      mergeInto(twin, { id, ...played, ...(text ? { comment: text } : {}), nags: nags ?? [], shapes, children });
      continue;
    }
    nodes.push({ id, ...played, ...(text ? { comment: text } : {}), nags: nags ?? [], shapes, children });
  }
  return nodes;
}

/** Studies sometimes list the same move twice in one position. */
function mergeInto(target: MoveNode, extra: MoveNode): void {
  if (extra.comment && !target.comment?.includes(extra.comment)) target.comment = target.comment ? `${target.comment}\n${extra.comment}` : extra.comment;
  target.nags = [...new Set([...target.nags, ...extra.nags])];
  target.shapes.push(...extra.shapes);
  for (const child of extra.children) {
    const twin = target.children.find((n) => n.uci === child.uci);
    if (twin) mergeInto(twin, child);
    else target.children.push(child);
  }
}

function countPlies(children: MoveNode[]): { main: number; total: number } {
  let main = 0;
  for (let node = children[0]; node; node = node.children[0]) main++;
  const count = (nodes: MoveNode[]): number => nodes.reduce((sum, n) => sum + 1 + count(n.children), 0);
  return { main, total: count(children) };
}

const OPENING_WORDS = /\d\.|#|\b(?:attack|variations?|defen[cs]e|gambit|lines?|mainline|sidelines?|bind|opening|system|trap|part|theme|setups?|sicilian|dragon|chapter|introduction)\b/i;

function looksLikePlayers(name: string): boolean {
  const sides = name.split(/\s+(?:-|–|—|vs?\.?)\s+/i);
  return sides.length === 2 && sides.every((s) => s.trim().length > 1) && !OPENING_WORDS.test(name);
}

function classify(headers: Map<string, string>, name: string, startFen: string, children: MoveNode[]): ChapterKind {
  if (posKey(startFen) !== posKey(INITIAL_FEN) || /^practice$/i.test(headers.get('ChapterMode') ?? '')) return 'exercise';
  if (children.length === 0) return 'text';
  if (['1-0', '0-1', '1/2-1/2'].includes(headers.get('Result') ?? '')) return 'game';
  const { main, total } = countPlies(children);
  // Played on well past any opening, with few alternatives.
  if (looksLikePlayers(name) && main >= 40 && main >= total * 0.6) return 'game';
  return 'theory';
}

const clean = (value: string | undefined): string | undefined => (value && !/^\?*$/.test(value.trim()) ? value.trim() : undefined);

function chapterName(headers: Map<string, string>, index: number): string {
  const explicit = clean(headers.get('ChapterName'));
  if (explicit) return explicit;
  const white = clean(headers.get('White'));
  const black = clean(headers.get('Black'));
  if (white && black) return `${white} - ${black}`;
  const event = clean(headers.get('Event'));
  return event?.split(': ').slice(1).join(': ') || event || `Chapter ${index + 1}`;
}

const STUDY_URL = /lichess\.org\/study\/([a-z0-9]{8})\/([a-z0-9]{8})/i;

function parseGames(pgn: string): { games: Game<PgnNodeData>[]; truncated: boolean } {
  const games: Game<PgnNodeData>[] = [];
  let truncated = false;
  new PgnParser(
    (game, err) => {
      games.push(game);
      if (err) truncated = true;
    },
    emptyHeaders,
    PARSE_BUDGET,
  ).parse(pgn);
  return { games, truncated };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function countBranches(children: MoveNode[], turn: Color, extra: Record<Color, number>): void {
  if (children.length > 1) extra[turn] += children.length - 1;
  for (const node of children) countBranches(node.children, turn === 'white' ? 'black' : 'white', extra);
}

/** Orientation decides, unless every chapter has Lichess's default and the opponent clearly gets most of the options. */
function suggestSide(theory: { chapter: Chapter; oriented: boolean }[]): { side: Color; inferred: boolean } {
  const black = theory.filter((t) => t.oriented && t.chapter.orientation === 'black').length;
  if (black > 0) return { side: black * 2 >= theory.length ? 'black' : 'white', inferred: false };
  const extra: Record<Color, number> = { white: 0, black: 0 };
  for (const { chapter } of theory) countBranches(chapter.children, 'white', extra);
  const inferred = extra.white >= 5 && extra.white >= 2 * extra.black;
  return { side: inferred ? 'black' : 'white', inferred };
}

export function parseStudy(pgn: string, source: Omit<CourseSource, 'authors'>): ParsedStudy {
  const { games, truncated } = parseGames(pgn);
  const warnings: string[] = [];
  const parsed: { chapter: Chapter; oriented: boolean }[] = [];
  const authors = new Set<string>();
  const ids = new Set<string>();
  let title: string | undefined;

  for (const [index, game] of games.entries()) {
    const { headers } = game;
    const name = chapterName(headers, index);
    const start = startingPosition(headers).unwrap(
      (pos) => (pos.rules === 'chess' ? pos : null),
      () => null,
    );
    if (!start) {
      warnings.push(`"${name}" was left out: it uses another chess variant or an impossible starting position.`);
      continue;
    }
    const skipped: Skipped = { illegal: [], nullMoves: 0 };
    const children = convertMoves(game.moves, start, '', skipped);
    const { text: intro, shapes: introShapes } = readComments(game.comments);
    // Text outside any game, or the tail of one broken by a blank line.
    if (headers.size === 0 && children.length === 0) {
      if (skipped.illegal.length > 0) warnings.push(`Some moves outside any chapter couldn't be read (first: ${skipped.illegal[0]}).`);
      continue;
    }
    if (skipped.illegal.length > 0)
      warnings.push(`"${name}": ${plural(skipped.illegal.length, 'illegal move')} skipped, with anything after ${skipped.illegal.length === 1 ? 'it' : 'them'} (first: ${skipped.illegal[0]}).`);
    if (skipped.nullMoves > 0) warnings.push(`"${name}": ${plural(skipped.nullMoves, 'null move')} (a pass) skipped, with anything after.`);

    const studyName = clean(headers.get('StudyName'));
    title ??= studyName;
    const annotator = clean(headers.get('Annotator'))?.replace(/^https?:\/\/lichess\.org\/@\//i, '');
    if (annotator) authors.add(annotator);

    const url = headers.get('ChapterURL') ?? (STUDY_URL.test(headers.get('Site') ?? '') ? headers.get('Site') : undefined);
    const startFen = fenOf(start);
    const baseId = STUDY_URL.exec(url ?? '')?.[2] ?? hash(name);
    let id = baseId;
    for (let n = 2; ids.has(id); n++) id = `${baseId}-${n}`;
    ids.add(id);

    const kind = classify(headers, name, startFen, children);
    const orientation = headers.get('Orientation')?.toLowerCase();
    parsed.push({
      oriented: orientation === 'white' || orientation === 'black',
      chapter: {
        id,
        name,
        kind,
        included: kind === 'theory',
        orientation: orientation === 'black' ? 'black' : 'white',
        startFen,
        startKey: keyOf(start),
        ...(intro ? { intro } : {}),
        introShapes,
        children,
        ...(url ? { url } : {}),
      },
    });
  }

  if (parsed.length === 0) throw new ImportError('bad-pgn', "This doesn't look like a PGN: no chess moves or chapters were found.");
  if (truncated) warnings.push('The PGN is too large to read in full; the last chapters may be missing.');

  const theory = parsed.filter((p) => p.chapter.kind === 'theory');
  const { side, inferred } = suggestSide(theory);
  for (const p of parsed) if (!p.oriented) p.chapter.orientation = side;
  const chapters = parsed.map((p) => p.chapter);

  if (theory.length === 0) warnings.push('No chapter has opening lines to train: they are all games, exercises or text.');
  if (inferred && theory.some((t) => t.oriented)) warnings.push('The board is set for White, but most of the options are White moves, so this looks like a repertoire for Black. Check your colour.');
  const facingAway = theory.filter((t) => t.chapter.orientation !== side);
  if (!inferred && facingAway.length > 0) warnings.push(`${plural(facingAway.length, 'chapter')} of lines ${facingAway.length === 1 ? 'is' : 'are'} shown from the other side: ${facingAway.map((t) => `"${t.chapter.name}"`).join(', ')}. Leave out any that aren't for ${side === 'white' ? 'White' : 'Black'}.`);

  const event = clean(games[0]?.headers.get('Event'));
  const study: ParsedStudy = {
    title: title ?? event?.split(': ')[0] ?? DEFAULT_TITLE,
    source: { ...source, authors: [...authors] },
    suggestedSide: side,
    chapters,
    warnings,
  };
  if (theory.length > 0) warnUntrained(study);
  return study;
}

/** Chapters that give no lines of their own under the default choices, so the gap isn't a surprise. */
function warnUntrained(study: ParsedStudy): void {
  const course = createCourse(study, study.suggestedSide);
  const withLines = new Set(extractLines(course).map((l) => l.chapterId));
  const unused = study.chapters.filter((c) => c.included && !withLines.has(c.id));
  const max = 5;
  for (const chapter of unused.slice(0, max)) {
    const departure = findDeparture(course, chapter);
    study.warnings.push(
      departure
        ? `"${chapter.name}" isn't in the lines yet: it plays ${departure.played}${departure.trained ? `, but the course learns ${departure.trained}` : ', which the author advises against'}. Pick ${departure.played} under moves to learn if you want it.`
        : `"${chapter.name}" adds no lines of its own: other chapters already cover its moves.`,
    );
  }
  if (unused.length > max) study.warnings.push(`${unused.length - max} more chapters add no lines for the same reasons. This study may cover several openings: pick the chapters and moves you want.`);
}

const allMoves = (nodes: MoveNode[]): string => nodes.map((n) => `${n.uci}(${allMoves(n.children)})`).join('');

/**
 * The id depends on the study and side, so importing a newer version updates the same course.
 * An untitled PGN has nothing else to go by, so only the very same moves count as the same course.
 */
export function createCourse(study: ParsedStudy, side: Color): Course {
  const { source, title } = study;
  const identity = source.studyId
    ? `lichess-${source.studyId}`
    : `pgn-${hash([title, ...source.authors, ...(title === DEFAULT_TITLE ? study.chapters.map((c) => `${c.name}:${allMoves(c.children)}`) : [])].join('|'))}`;
  return { id: `${identity}-${side}`, title, source, side, importedAt: Date.now(), chapters: study.chapters, choices: {} };
}
