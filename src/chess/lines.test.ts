import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ChessApi } from '../domain/contracts';
import type { Course } from '../domain/types';
import { createCourse, parseStudy } from '../import/index';
import { isDiscouraged } from './discouraged';
import * as api from './index';

const { findDecisions, extractLines, addMove, setComment, removeMove, findNode } = api satisfies ChessApi;

const course = (...moves: string[]): Course =>
  createCourse(parseStudy(moves.map((m, i) => `[ChapterName "C${i}"]\n[Orientation "black"]\n\n${m} *`).join('\n\n'), { type: 'lichess', studyId: 'testtest' }), 'black');
const sans = (c: Course) => extractLines(c).map((l) => l.steps.map((s) => s.san).join(' '));

describe('isDiscouraged', () => {
  const check = (san: string, comment: string, nags: number[] = []) => isDiscouraged({ san, comment, nags }, 'black');
  it.each([2, 4, 6])('trusts NAG %i', (nag) => expect(check('a6', '', [nag])).toBe(true));
  it.each([
    ['Rac8', 'Rac8, the more "normal" looking move, is a big inaccuracy here.'],
    ['a5', 'I think this line is strong for white, which is why I do not recommend it as black.'],
    ['Be6', 'Often played, but I would not recommend this.'],
    ['Nc6', '5...Nc6 seems natural. It is a mistake, because Black must recapture with the bishop.'],
    ['Qxd4', 'This move loses to Bxc6.'],
    ['Nc4', 'Not recommended! Very messy.'],
    ['e5', 'Mistake! See the next chapter.'],
    ['h6', "Don't play this."],
  ])('hears advice against %s: %s', (san, comment) => expect(check(san, comment)).toBe(true));
  it.each([
    ['e5', 'I recommend e5, setting up a bind.'],
    ['Rfc8', 'Instead Rac8 would be a big mistake.'],
    ['Rfc8', 'Rac8 is a mistake.'],
    ['d6', 'Not a blunder in any way, but practically worse.'],
    ['Nxe5', "White's last move was a mistake."],
    ['Nxe5', 'This is a mistake by White, so take it.'],
    ['Bg7', 'It is a mistake to castle too early.'],
    ['Bg7', 'Taking back with the pawn is not recommended.'],
    ['b5', 'This loses a pawn but gives strong pressure.'],
    ['b5', 'This looks like a mistake, but it works.'],
    ['Bg7', 'A common mistake is to push the h-pawn.'],
    ['f5', 'If White takes, it is a blunder.'],
    ['c5', 'White has a bad bishop and weak dark squares.'],
    ['c5', ''],
  ])('leaves %s alone: %s', (san, comment) => expect(check(san, comment)).toBe(false));
});

describe('extractLines and findDecisions', () => {
  it('ends on a learner move, main line first, marking what is new', () => {
    const lines = extractLines(course('1. e4 c5 2. Nf3 (2. Nc3 Nc6 3. g3) 2... d6 3. d4'));
    expect(lines.map((l) => [l.name, l.newFrom, l.steps.at(-1)!.san])).toEqual([
      ['1. e4 c5', 0, 'd6'],
      ['2. Nc3 Nc6', 2, 'Nc6'],
    ]);
    expect(lines[0]!.steps.map((s) => s.by)).toEqual(['opponent', 'learner', 'opponent', 'learner']);
  });

  it('asks for one move per position across chapters, including by transposition', () => {
    const c = course('1. e4 c5 2. Nf3 d6 3. d4 cxd4', '1. Nf3 c5 2. e4 Nc6 3. Bb5 g6');
    expect(sans(c)).toEqual(['e4 c5 Nf3 d6 d4 cxd4', 'Nf3 c5']);
    const [decision] = findDecisions(c);
    expect(decision).toMatchObject({ path: ['e4', 'c5', 'Nf3'], suggested: 'd7d6', options: [{ san: 'd6' }, { san: 'Nc6' }] });
    expect(sans({ ...c, choices: { [decision!.key]: ['b8c6'] } })).toEqual(['e4 c5', 'Nf3 c5 e4 Nc6 Bb5 g6']);
  });

  it('accepts and teaches every chosen move, preferred first', () => {
    const c = course('1. e4 c5 (1... e5 2. Nf3 Nc6) 2. Nf3 d6');
    const both = { ...c, choices: { [findDecisions(c)[0]!.key]: ['e7e5', 'c7c5'] } };
    expect(sans(both)).toEqual(['e4 e5 Nf3 Nc6', 'e4 c5 Nf3 d6']);
    expect(extractLines(both)[1]!.steps[1]!.accepted).toEqual(['e7e5', 'c7c5']);
  });

  it('leaves out discouraged moves and everything under them unless chosen', () => {
    const c = course('1. e4 h6? (1... c5 2. Nf3 d6) 2. d4 g6 (2... a6 3. c4 b6)');
    expect(sans(c)).toEqual(['e4 c5 Nf3 d6']);
    const decisions = findDecisions(c);
    expect(decisions).toHaveLength(1); // nothing from under 1... h6
    expect(decisions[0]!.options.map((o) => o.discouraged)).toEqual([true, false]);
    expect(sans({ ...c, choices: { [decisions[0]!.key]: ['h7h6'] } })).toEqual(['e4 h6 d4 g6']);
  });

  it('stops where every move shown is discouraged', () => {
    expect(sans(course('1. e4 c5 2. Nf3 h6? 3. d4'))).toEqual(['e4 c5']);
  });

  it('ignores a choice that no longer exists', () => {
    const c = course('1. e4 c5 (1... e5)');
    expect(sans({ ...c, choices: { [findDecisions(c)[0]!.key]: ['a7a6'] } })).toEqual(['e4 c5']);
  });

  it('shows reasons given for the same move in other chapters', () => {
    const lines = extractLines(course('1. e4 c5 { First. } 2. Nf3 d6', '1. e4 c5 { Second. } 2. c3 d5'));
    expect(lines.map((l) => l.steps[1]!.comment)).toEqual(['First.\n\nSecond.', 'Second.\n\nFirst.']);
  });

  it('gives distinct names and stable ids', () => {
    const lines = extractLines(course('1. e4 c5 2. Nf3 (2. Nc3 Nc6 3. g3 g6) (2. c3 Nc6 3. d4 cxd4) 2... d6'));
    expect(new Set(lines.map((l) => l.name)).size).toBe(3);
    const later = extractLines(course('1. e4 c5 2. Nf3 (2. b3 b6) (2. Nc3 { New words. } 2... Nc6 3. g3 g6) (2. c3 Nc6 3. d4 cxd4) 2... d6'));
    for (const line of lines) expect(later.map((l) => l.id)).toContain(line.id);
  });

  it('works on the fixture study', () => {
    const c = createCourse(parseStudy(readFileSync('tests/fixtures/mini-repertoire.pgn', 'utf8'), { type: 'lichess', studyId: 'abcd1234' }), 'black');
    expect(sans(c)[0]).toBe('e4 c5 Nf3 g6 d4 cxd4 Nxd4 Bg7');
    expect(findDecisions(c)[0]!.options.map((o) => [o.san, o.discouraged])).toEqual([
      ['g6', false],
      ['h6', true],
      ['a6', true],
      ['d6', false],
    ]);
    for (const line of extractLines(c)) expect(line.steps.at(-1)!.by).toBe('learner');
  });
});

describe('editing', () => {
  const c = course('1. e4 c5 2. Nf3 d6');
  const id = c.chapters[0]!.id;
  const node = (x: Course, nodeId: string) => findNode(x.chapters[0]!, nodeId);

  it('adds a move without changing the original', () => {
    const { course: next, nodeId } = addMove(c, id, 'e2e4 c7c5', 'b1c3', ' Closed. ');
    expect(nodeId).toBe('e2e4 c7c5 b1c3');
    expect(node(next, nodeId)).toMatchObject({ san: 'Nc3', comment: 'Closed.', userAdded: true });
    expect(node(c, nodeId)).toBeNull();
    expect(addMove(c, id, null, 'd2d4').nodeId).toBe('d2d4');
  });
  it('only updates the comment of a move that exists', () => {
    const { course: next } = addMove(c, id, null, 'e2e4', 'Mine');
    expect(node(next, 'e2e4')).toMatchObject({ comment: 'Mine', userAdded: true });
    expect(node(next, 'e2e4')!.children).toHaveLength(1);
    expect(addMove(c, id, null, 'e2e4').course).toBe(c);
  });
  it('rejects illegal moves and unknown places', () => {
    expect(() => addMove(c, id, null, 'e2e5')).toThrow('Illegal');
    expect(() => addMove(c, 'nope', null, 'e2e4')).toThrow('No chapter');
    expect(() => removeMove(c, id, 'a2a3')).toThrow('No move');
  });
  it('clears a comment and removes a branch', () => {
    const noted = setComment(c, id, 'e2e4 c7c5', 'Hi');
    expect(node(noted, 'e2e4 c7c5')!.comment).toBe('Hi');
    expect(node(setComment(noted, id, 'e2e4 c7c5', ' '), 'e2e4 c7c5')).not.toHaveProperty('comment');
    expect(node(removeMove(c, id, 'e2e4 c7c5 g1f3'), 'e2e4 c7c5')!.children).toEqual([]);
  });
});
