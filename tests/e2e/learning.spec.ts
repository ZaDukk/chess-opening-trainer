import {
  ALAPIN_LINE, answer, clickMove, COURSE_ID, expect, importStudy, learnTwoLines, OPEN_LINE, openLine, pastePgn, playLine,
  QUIET_LINE, recallLine, stored, stubLichess, test, yourMove,
} from './helpers';

test.describe.configure({ mode: 'parallel' });

test('first run to the first clean recall', async ({ page }) => {
  await stubLichess(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Use another study or PGN' }).click();
  await importStudy(page);
  await page.locator('.course-next').getByRole('link', { name: 'Learn this line' }).click();

  // Watch: the author's introduction, then each comment beside its own move.
  await expect(page.getByText('We want the long diagonal.')).toBeVisible();
  await page.keyboard.press(' ');
  const said: Record<string, string> = { '1...c5': 'Fights for d4.', '2...g6': 'The bishop belongs on g7.', '3...cxd4': "The study doesn't explain this move.", '4...Bg7': 'Eyes d4 and b2.' };
  for (const [move, words] of Object.entries(said)) {
    await expect(page.getByRole('heading', { name: move })).toBeVisible();
    await expect(page.locator('.panel')).toContainText(words);
    await page.keyboard.press(' ');
  }
  await expect(page.locator('.epilogues')).toContainText('This is the bind.');

  await page.getByRole('button', { name: 'Play it with help' }).click();
  for (const uci of OPEN_LINE) {
    await answer(page, uci);
    const next = page.getByRole('button', { name: /^Next/ });
    if (uci !== 'c5d4') await next.click(); // that move has no comment, so it moves on by itself
  }
  // Watching and playing with help must never count as recall.
  await expect.poll(async () => (await stored(page)).runs.length).toBe(2);
  expect((await stored(page)).logs).toEqual([]);
  expect((await stored(page)).cards).toEqual([]);

  await page.getByRole('button', { name: 'Play it from memory' }).click();
  await playLine(page, OPEN_LINE);
  await expect(page.getByRole('heading', { name: 'Clean run: 1 of 3.' })).toBeVisible();
  const { cards, logs, progress } = await stored(page);
  expect(logs.map((l) => [l.playedUci, l.correct, l.hint, l.graded])).toEqual(OPEN_LINE.map((uci) => [uci, true, 'none', true]));
  expect(cards).toHaveLength(4);
  expect(progress).toMatchObject([{ stage: 'learning', cleanRecalls: 1 }]);
});

test('back-to-back recalls do not count', async ({ page }) => {
  await importStudy(page);
  for (let i = 0; i < 2; i++) await recallLine(page, '2.c3 d5', ALAPIN_LINE);
  await expect(page.locator('.panel.done')).toContainText('too soon');
  expect((await stored(page)).progress).toMatchObject([{ stage: 'learning', cleanRecalls: 1 }]);
});

test('unlock, come back when due, and drill with a mistake and a hint', async ({ page }) => {
  test.slow();
  await page.clock.install({ time: new Date('2027-01-05T10:00:00') });
  await learnTwoLines(page);
  const before = await stored(page);
  expect(before.progress.map((p) => p.stage)).toEqual(['drilling', 'drilling']);
  expect(before.logs.filter((l) => l.graded)).toHaveLength(5); // five positions; the rest was practice

  await page.goto(`/#/course/${COURSE_ID}`);
  await page.reload();
  await page.getByRole('link', { name: 'Drill 5 moves' }).click();
  await expect(page.getByRole('heading', { name: 'Line 1 of 2' })).toBeVisible();

  await answer(page, 'c7c5');
  // Two mistakes in one position are one lapse.
  for (const wrong of ['b8c6', 'h7h6']) {
    await expect(yourMove(page)).toBeVisible();
    await clickMove(page, wrong);
    await expect(page.getByRole('heading', { name: 'The move is 2...g6' })).toBeVisible();
    await expect(page.locator('.panel')).toContainText('The bishop belongs on g7.');
    await page.getByRole('button', { name: /Try that move again/ }).click();
  }
  await answer(page, 'g7g6');
  await page.getByRole('button', { name: /^Next/ }).click();
  await expect(yourMove(page)).toBeVisible();
  await page.keyboard.press('h');
  await expect(page.locator('.hint-line')).toHaveText('Capture with a pawn.');
  await answer(page, 'c5d4');
  await answer(page, 'f8g7');
  await page.getByRole('button', { name: 'Next line' }).click();
  await playLine(page, ALAPIN_LINE);
  await expect(page.locator('.panel.done')).toContainText('2 lines played, 2 moves to keep working on.');

  const after = await stored(page);
  const now = await page.evaluate(() => Date.now());
  expect(after.logs.slice(before.logs.length).map((l) => [l.playedUci, l.correct, l.hint, l.graded])).toEqual([
    ['c7c5', true, 'none', true], ['b8c6', false, 'none', true], ['c5d4', true, 'text', true], ['f8g7', true, 'none', true],
    ['c7c5', true, 'none', false], ['d7d5', true, 'none', true],
  ]);
  const minutes = after.cards.map((c) => (c.due - now) / 60_000);
  expect(minutes.filter((m) => m <= 10)).toHaveLength(2); // the missed and the hinted move
  expect(minutes.filter((m) => m > 6 * 1440)).toHaveLength(3); // the rest wait longer than last time
  expect(after.cards.map((c) => c.lapses).sort()).toEqual([0, 0, 0, 1, 1]);
});

test('a reload in the middle keeps answers and does not count the run', async ({ page }) => {
  await importStudy(page);
  await openLine(page, 'Main line', 'recall');
  await answer(page, 'c7c5');
  await answer(page, 'g7g6');
  await page.reload();
  await expect(yourMove(page)).toBeVisible();
  await expect(page.locator('.scoresheet button')).toHaveCount(1);
  const { logs, progress } = await stored(page);
  expect(logs).toHaveLength(2);
  expect(progress).toEqual([]);
});

test('impatient clicks and keys do no harm', async ({ page }) => {
  await importStudy(page);
  await openLine(page, 'Main line', 'recall');
  await expect(yourMove(page)).toBeVisible();
  await clickMove(page, 'c7c5');
  await clickMove(page, 'g7g6'); // White has not replied yet
  for (const key of [' ', ' ', 'r', 'ArrowRight']) await page.keyboard.press(key);
  await expect(page.locator('.scoresheet button')).toHaveCount(3); // 1.e4 c5 2.Nf3, and nothing more
  await answer(page, 'g7g6');
  await answer(page, 'c5d4');
  await answer(page, 'f8g7');
  await expect(page.getByRole('heading', { name: 'Clean run: 1 of 3.' })).toBeVisible();
  expect((await stored(page)).logs).toHaveLength(4);
});

test('promotion asks for a piece and checks it', async ({ page }) => {
  await pastePgn(page, `[Event "Corner"]
[StudyName "Corner"]
[ChapterName "Corner"]
[Orientation "black"]

1. e4 d5 2. exd5 c6 3. dxc6 Nf6 4. cxb7 Qc7 5. Nf3 e5 6. Nc3 e4 7. d3 exf3 8. Be3 fxg2 9. Qd2 gxh1=N *
`);
  await page.getByRole('button', { name: 'Add the course' }).click();
  await page.getByRole('link', { name: 'I know it already' }).click();
  for (const uci of ['d7d5', 'c7c6', 'g8f6', 'd8c7', 'e7e5', 'e5e4', 'e4f3', 'f3g2']) await answer(page, uci);
  await expect(yourMove(page)).toBeVisible();
  await clickMove(page, 'g2h1');
  const picker = page.getByRole('dialog', { name: 'Promote to' });
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape'); // changing your mind is not a mistake
  await expect(picker).toBeHidden();
  await clickMove(page, 'g2h1');
  await page.getByRole('button', { name: 'knight' }).click();
  await expect(page.getByRole('heading', { name: 'Clean run: 1 of 3.' })).toBeVisible();
  expect((await stored(page)).logs.at(-1)).toMatchObject({ playedUci: 'g2h1n', correct: true });
});

test('a test never shows the answer, and has no engine', async ({ page }) => {
  await importStudy(page);
  await openLine(page, '2.c3 d5', 'recall');
  await answer(page, 'c7c5');
  await expect(yourMove(page)).toBeVisible();
  const html = await page.evaluate(() => document.title + location.href + document.body.outerHTML);
  expect(html).not.toMatch(/2\.c3 d5|\bd5\b(?!<\/coord>)|Hit it at once|big centre/);
  await expect(page.getByText(/stockfish|engine/i)).toHaveCount(0);
  expect(page.workers()).toHaveLength(0);
});

test('castling by moving the king onto the rook is correct', async ({ page }) => {
  await importStudy(page);
  await openLine(page, 'Main line', 'recall');
  await page.goto(`/#/course/${COURSE_ID}`);
  await page.locator('summary', { hasText: 'Quiet lines' }).click();
  await page.locator('.trail-chapter').filter({ has: page.locator('summary', { hasText: 'Quiet lines' }) }).locator('.stop button').click();
  await page.getByRole('link', { name: 'I know it already' }).click();
  for (const uci of QUIET_LINE.slice(0, 3)) await answer(page, uci);
  await expect(yourMove(page)).toBeVisible();
  await clickMove(page, 'e8h8');
  await expect(page.getByRole('heading', { name: 'Clean run: 1 of 3.' })).toBeVisible({ timeout: 2000 });
});

test("the author's arrows stay hidden at the start of a test", async ({ page }) => {
  await importStudy(page);
  await openLine(page, 'Main line', 'recall');
  await page.waitForTimeout(150);
  const arrows = page.locator('.train-board .cg-shapes line, .train-board .cg-shapes circle');
  await expect(yourMove(page)).toBeVisible();
  expect(await arrows.count()).toBe(0);
  // The same arrows do show while learning, so the check above means something.
  await openLine(page, 'Main line', 'watch');
  await expect(arrows).not.toHaveCount(0);
});

test('the button before a recall does not name the answer', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-05T10:00:00') });
  await importStudy(page);
  await recallLine(page, '2.c3 d5', ALAPIN_LINE);
  await page.clock.fastForward(11 * 60_000);
  await page.goto('/#/');
  await page.reload();
  await expect(page.locator('.lead h1')).toContainText('Recall');
  await expect(page.locator('.lead h1')).not.toContainText('d5', { timeout: 500 });
});

test("a chapter's introduction shows even when its first moves were seen before", async ({ page }) => {
  await importStudy(page, `[Event "S: One"]
[StudyName "S"]
[ChapterName "One"]
[Orientation "black"]

1. e4 c5 2. Nf3 g6 *

[Event "S: Two"]
[StudyName "S"]
[ChapterName "Two"]
[Orientation "black"]

{ Why this chapter matters. } 1. e4 c5 2. c3 d5 *
`);
  await openLine(page, '2.c3 d5', 'watch');
  await expect(page.getByText('Why this chapter matters.')).toBeVisible();
});
