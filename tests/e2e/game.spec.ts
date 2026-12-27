import { answer, clickMove, COURSE_ID, expect, importStudy, learnTwoLines, openLine, pastePgn, stored, test, yourMove } from './helpers';

const part = (id: string, name: string, moves: string) => `[Event "Forks: ${name}"]
[StudyName "Forks"]
[ChapterName "${name}"]
[ChapterURL "https://lichess.org/study/abcd1234/${id}"]
[Orientation "black"]

${moves} *
`;
const FORKS = [
  part('chapOne1', 'Bishop first', '1. e4 c5 2. Nc3 g6 3. g3 Bg7 4. Be2 Nc6'),
  part('chapTwo2', 'Knight first', '1. e4 c5 2. Nc3 g6 3. g3 Bg7 4. Nge2 d6'),
].join('\n\n');

test('signposts say which opponent move leads to which chapter', async ({ page }) => {
  await importStudy(page, FORKS);
  await page.locator('summary', { hasText: 'Knight first' }).click();
  const note = page.locator('.trail-chapter').filter({ has: page.locator('summary', { hasText: 'Knight first' }) }).locator('.trigger');
  await expect(note).toContainText('Play this when White chooses 4.Nge2 after 3...Bg7.');
  await expect(note).toContainText('Bishop first');
});

test('the order can change without touching progress', async ({ page }) => {
  await page.clock.install();
  await importStudy(page);
  await learnTwoLines(page);
  await page.goto(`/#/course/${COURSE_ID}`);
  const before = await stored(page);
  await page.getByRole('button', { name: 'Change the order' }).click();
  await page.getByRole('button', { name: 'Move Quiet lines up' }).click();
  await expect(page.locator('.arrange').first()).toContainText('Quiet lines');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await expect(page.locator('.trail-chapter').first()).toContainText('Quiet lines');
  const after = await stored(page);
  expect({ ...after, courses: 0 }).toEqual({ ...before, courses: 0 });
  await page.getByRole('button', { name: 'Change the order' }).click();
  await page.getByRole('button', { name: "Back to the study's order" }).click();
  await expect(page.locator('.arrange').first()).toContainText('Open lines');
});

test('the map shows every line and leads into training', async ({ page }) => {
  await importStudy(page);
  await page.getByRole('link', { name: 'Variation map' }).click();
  await expect(page.locator('.map .medal')).toHaveCount(3);
  await page.locator('.map-label', { hasText: '2.c3 d5' }).click();
  await page.getByRole('link', { name: 'Watch this line' }).click();
  await expect(page.locator('.train')).toBeVisible();
});

test('survival ends after three mistakes, and they become trouble spots', async ({ page }) => {
  await page.clock.install();
  await importStudy(page);
  await learnTwoLines(page);
  await page.goto(`/#/course/${COURSE_ID}/drill/survival`);
  await expect(page.locator('.train-title h1')).toContainText('3 lives left');
  const again = page.getByRole('button', { name: 'Go again' });
  const next = page.getByRole('button', { name: 'Next line' });
  for (let turn = 0; turn < 8 && !(await again.isVisible()); turn++) {
    await expect(yourMove(page).or(again).or(next)).toBeVisible();
    if (await next.isVisible()) {
      await next.click();
      continue;
    }
    if (await again.isVisible()) break;
    await page.keyboard.press('h');
    await page.keyboard.press('h');
    const hint = page.locator('.hint-line');
    const san = /Play (.*)\./.exec(await hint.innerText())![1]!;
    const box = page.getByLabel(/Type a move/);
    await box.fill(san);
    await box.press('Enter');
    await expect(hint).toHaveCount(0);
    if (await box.isVisible()) await box.blur();
  }
  await expect(page.locator('.panel.done h2')).toHaveText('Out of lives.');
  await page.goto(`/#/course/${COURSE_ID}/drill/trouble`);
  await expect(page.locator('.mode-tag')).toHaveText('Trouble spots');
  await expect(yourMove(page)).toBeVisible();
});

test('practice with help asks why before giving the reason', async ({ page }) => {
  await pastePgn(page, `[Event "W"]\n[StudyName "W"]\n[ChapterName "W"]\n[Orientation "black"]\n\n1. e4 c5 { It fights for the d4 square from the side. } 2. Nf3 g6 *\n`);
  await page.getByRole('button', { name: 'Add the course' }).click();
  await openLine(page, 'Main line', 'guided');
  await expect(yourMove(page)).toBeVisible();
  await clickMove(page, 'c7c5');
  await expect(page.getByText('Why this move?')).toBeVisible();
  await expect(page.getByText('It fights for the d4 square')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show the reason' }).click();
  await expect(page.getByText('It fights for the d4 square')).toBeVisible();
});

test('real recalls earn XP and start a streak', async ({ page }) => {
  await importStudy(page);
  await expect(page.locator('.course-next')).toBeVisible();
  await openLine(page, '2.c3 d5', 'recall');
  await answer(page, 'c7c5');
  await answer(page, 'd7d5');
  await expect(page.locator('.panel.done')).toBeVisible();
  await page.goto('/#/');
  await expect(page.locator('.today')).toContainText('1 day in a row');
  await expect(page.locator('.today')).toContainText('20 XP today');
});
