import { describe, expect, it } from 'vitest';
import { createCourse, parseStudy } from '../import';
import { buildTree, chapterTrigger, extractLines, findForks, learningPath, moveChapter } from './index';

const chapter = (id: string, moves: string) => `[Event "S: ${id}"]
[StudyName "S"]
[ChapterName "${id}"]
[ChapterURL "https://lichess.org/study/abcd1234/${id}"]
[Orientation "black"]

${moves} *
`;
const PGN = [
  chapter('closedA1', '1. e4 c5 2. Nc3 g6 3. g3 Bg7 4. Bg2 Nc6 5. d3 d6 6. Be3 e5 7. Qd2 Be6'),
  chapter('closedB2', '1. e4 c5 2. Nc3 g6 3. g3 Bg7 4. Bg2 Nc6 5. d3 d6 6. Nge2 (6. Nh3 h5) 6... e5 7. O-O Nge7'),
  chapter('openCCC3', '1. e4 c5 2. Nf3 g6 (2... d6) 3. d4 cxd4 4. Nxd4 Nc6'),
  chapter('openDDD4', '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6'),
].join('\n\n');
const course = createCourse(parseStudy(PGN, { type: 'lichess', studyId: 'abcd1234' }), 'black');
const ids = course.chapters.map((c) => c.id);
const sorted = (c: typeof course) => extractLines(c).map((l) => `${l.id} ${l.chapterId}`).sort();

describe('learning path', () => {
  it('follows the study until the learner changes it', () => {
    expect(learningPath(course)).toEqual([{ title: '', chapterIds: ids }]);
  });

  it('any order keeps exactly the same lines, moves and chapters', () => {
    const reversed = { ...course, sections: [{ title: 'Mine', chapterIds: [...ids].reverse() }] };
    expect(sorted(reversed)).toEqual(sorted(course));
    const steps = (c: typeof course) => new Map(extractLines(c).map((l) => [l.id, l.steps]));
    expect(steps(reversed)).toEqual(steps(course));
    expect(extractLines(reversed)[0]!.chapterId).toBe('openCCC3');
    expect(extractLines(reversed).filter((l) => l.newFrom === 0)).toHaveLength(1);
  });

  it('keeps chapters added later, and ignores ones that are gone', () => {
    const path = learningPath({ ...course, sections: [{ title: 'Mine', chapterIds: ['gone', ids[2]!] }] });
    expect(path).toEqual([{ title: 'Mine', chapterIds: [ids[2]] }, { title: 'More chapters', chapterIds: [ids[0], ids[1], ids[3]] }]);
  });

  it('moves a chapter past the ones on screen and across sections', () => {
    const order = (c: typeof course) => learningPath(c).map((s) => s.chapterIds);
    const two = { ...course, sections: [{ title: 'A', chapterIds: [ids[0]!, ids[1]!] }, { title: 'B', chapterIds: [ids[2]!, ids[3]!] }] };
    expect(order(moveChapter(two, ids[1]!, -1, ids))).toEqual([[ids[1], ids[0]], [ids[2], ids[3]]]);
    expect(order(moveChapter(two, ids[1]!, 1, ids))).toEqual([[ids[0]], [ids[1], ids[2], ids[3]]]);
    expect(moveChapter(two, ids[0]!, -1, ids)).toBe(two);
    // The hidden chapter in between is stepped over.
    expect(order(moveChapter(course, ids[0]!, 1, [ids[0]!, ids[2]!]))).toEqual([[ids[1], ids[2], ids[0], ids[3]]]);
  });
});

describe('forks', () => {
  const lines = extractLines(course);
  it('finds the opponent move that decides between two chapters', () => {
    const forks = findForks(lines);
    const a = chapterTrigger(lines, forks, ids[0]!)!;
    expect(a.before.at(-1)!.san).toBe('d6');
    expect(a.moves.map((m) => m.san)).toEqual(['Be3']);
    expect(a.others.map((m) => [m.san, m.chapterIds])).toEqual([['Nge2', [ids[1]]], ['Nh3', [ids[1]]]]);
    expect(chapterTrigger(lines, forks, ids[1]!)!.moves.map((m) => m.san)).toEqual(['Nge2', 'Nh3']);
  });

  it('folds the course into a tree that holds every line once', () => {
    const [root, ...more] = buildTree(lines);
    expect(more).toEqual([]);
    expect(root!.steps.map((s) => s.san)).toEqual(['e4', 'c5']);
    expect(root!.children.map((c) => c.steps[0]!.san)).toEqual(['Nc3', 'Nf3']);
    const ends: string[] = [];
    const visit = (b: typeof root) => { if (b!.line) ends.push(b!.line.id); b!.children.forEach(visit); };
    visit(root);
    expect(ends.sort()).toEqual(lines.map((l) => l.id).sort());
  });
});
