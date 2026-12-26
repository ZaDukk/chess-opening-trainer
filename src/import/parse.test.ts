import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ImportApi } from '../domain/contracts';
import * as api from './index';

const { parseStudy, createCourse, ImportError } = api satisfies ImportApi;
const pgn = readFileSync('tests/fixtures/mini-repertoire.pgn', 'utf8');
const source = { type: 'lichess', studyId: 'abcd1234' } as const;
const chapter = (name: string, text = pgn) => parseStudy(text, source).chapters.find((c) => c.name === name)!;

describe('parseStudy', () => {
  it('reads headers and classifies chapters', () => {
    const study = parseStudy(pgn, source);
    expect(study).toMatchObject({ title: 'Tiny Dragon', suggestedSide: 'black', source: { ...source, authors: ['tester'] } });
    expect(study.chapters.map((c) => [c.id, c.kind, c.included])).toEqual([
      ['chapWelc', 'text', false],
      ['chapMain', 'theory', true],
      ['chapOrdr', 'theory', true],
      ['chapMess', 'theory', true],
      ['chapExer', 'exercise', false],
      ['chapGame', 'game', false],
    ]);
  });

  it('keeps comments, arrows and annotations, and strips clocks', () => {
    const main = chapter('Main line');
    expect(main.intro).toBe('We aim for the long diagonal.\nSecond part.');
    expect(main.introShapes).toEqual([{ orig: 'g7', color: 'green' }]);
    const e4 = main.children[0]!;
    expect(e4.comment).toBeUndefined();
    expect(e4.children[0]).toMatchObject({
      id: 'e2e4 c7c5',
      comment: 'Fights for d4.',
      shapes: [
        { orig: 'c5', dest: 'd4', color: 'green' },
        { orig: 'b8', dest: 'c6', color: 'red' },
      ],
    });
    expect(e4.children[0]!.children[0]!.children[0]!.nags).toEqual([1]);
  });

  it('attaches a comment written before a variation to its first move', () => {
    const [c] = parseStudy('[Event "x"]\n\n1. e4 ({ Before. } 1. d4 { After. }) 1... e5 *', { type: 'pgn' }).chapters;
    expect(c!.children[1]).toMatchObject({ san: 'd4', comment: 'Before.\nAfter.' });
  });

  it('skips illegal and null moves with a warning, and merges repeated ones', () => {
    const g6 = chapter('Messy').children[0]!.children[0]!;
    expect(g6.children.map((n) => n.san)).toEqual(['d4']);
    expect(g6.children[0]!.comment).toBe('Twin.');
    expect(g6.children[0]!.children[0]!.children.map((n) => n.san)).toEqual(['e4']);
    const { warnings } = parseStudy(pgn, source);
    expect(warnings).toContainEqual(expect.stringContaining('"Messy": 1 illegal move skipped, with anything after it (first: 2. Ke4)'));
    expect(warnings).toContainEqual(expect.stringContaining('1 null move'));
  });

  it('explains why a chapter gives no lines', () => {
    const text = '[Event "A"]\n[ChapterName "One"]\n[Orientation "black"]\n\n1. e4 c5 2. Nf3 d6 *\n\n[Event "A"]\n[ChapterName "Two"]\n[Orientation "black"]\n\n1. e4 e5 2. Nf3 Nc6 *';
    expect(parseStudy(text, { type: 'pgn' }).warnings).toEqual([expect.stringContaining('"Two" isn\'t in the lines yet: it plays 1... e5, but the course learns 1... c5')]);
  });

  it('leaves out variants and impossible positions', () => {
    const text = `[Event "A"]\n[Variant "Atomic"]\n\n1. e4 *\n\n[Event "B"]\n[FEN "8/8/8/8/8/8/8/8 w - - 0 1"]\n\n*\n\n${pgn}`;
    const study = parseStudy(text, source);
    expect(study.chapters).toHaveLength(6);
    expect(study.warnings.filter((w) => w.includes('left out'))).toHaveLength(2);
  });

  it('spots an unfinished model game by its players', () => {
    const moves = Array.from({ length: 11 }, (_, i) => `${2 * i + 1}. Nf3 Nf6 ${2 * i + 2}. Ng1 Ng8`).join(' ');
    expect(chapter('Alpha - Beta', `[ChapterName "Alpha - Beta"]\n\n${moves} *`).kind).toBe('game');
    expect(chapter('Dragon - Yugoslav Attack', `[ChapterName "Dragon - Yugoslav Attack"]\n\n${moves} *`).kind).toBe('theory');
  });

  it('suggests Black when only White has choices and the orientation is the default', () => {
    const text = '[ChapterName "All"]\n[Orientation "white"]\n\n1. e4 (1. d4 g6) (1. c4 g6) (1. Nf3 g6) (1. b3 g6) (1. g3 g6) 1... g6 *';
    const study = parseStudy(text, { type: 'pgn' });
    expect(study.suggestedSide).toBe('black');
    expect(study.warnings).toContainEqual(expect.stringContaining('Check your colour'));
  });

  it.each(['', 'just some prose', '<!DOCTYPE html><html><body>no</body></html>'])('rejects %j', (text) => {
    expect(() => parseStudy(text, { type: 'pgn' })).toThrow(ImportError);
  });
});

it('gives a course the same id for a newer version, and different ones per side', () => {
  const newer = parseStudy(pgn.replace('5. Be3', '5. Nc3 Nf6 6. Be3'), source);
  const id = createCourse(parseStudy(pgn, source), 'black').id;
  expect(createCourse(newer, 'black').id).toBe(id);
  expect(createCourse(newer, 'white').id).not.toBe(id);
});
