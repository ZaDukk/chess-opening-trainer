import {
  ALAPIN_LINE, answer, clickMove, COURSE_ID, expect, importStudy, OPEN_LINE, openLine, pastePgn, recallLine, stored, STUDY_PGN,
  stubLichess, test, yourMove,
} from './helpers';

test.describe.configure({ mode: 'parallel' });

const REFUSALS = [
  { name: 'restricted', answer: { status: 403 }, says: 'restricted export' },
  { name: 'missing', answer: { status: 404 }, says: 'No study there' },
  { name: 'rate limited', answer: { status: 429 }, says: 'Wait a minute' },
  { name: 'offline', answer: 'offline', says: 'Check your connection' },
  { name: 'not a PGN', answer: { body: 'hello' }, says: "can't be read" },
] as const;
for (const { name, answer: reply, says } of REFUSALS) {
  test(`import explains itself: ${name}`, async ({ page }) => {
    const requests = await stubLichess(page, reply);
    await page.goto('/#/import');
    const box = page.getByLabel('Lichess study link, or a PGN');
    await box.fill('https://lichess.org/study/abcd1234');
    await page.getByRole('button', { name: 'Get the study' }).click();
    await expect(page.getByRole('alert')).toContainText(says);
    await expect(box).toHaveValue('https://lichess.org/study/abcd1234');
    expect(requests).toHaveLength(1); // no retries, no way round
  });
}

test('re-importing brings in new text and keeps progress', async ({ page }) => {
  await importStudy(page);
  await recallLine(page, '2.c3 d5', ALAPIN_LINE);
  const before = await stored(page);
  await page.unrouteAll();
  await importStudy(page, STUDY_PGN.replace('Hit it at once.', 'Strike now.'));
  const after = await stored(page);
  expect(JSON.stringify(after.courses)).toContain('Strike now.');
  expect(after.cards).toEqual(before.cards);
  expect(after.progress).toEqual(before.progress);
});

test('a backup restores into a clean browser, and a damaged one changes nothing', async ({ page, browser }) => {
  await importStudy(page);
  await recallLine(page, '2.c3 d5', ALAPIN_LINE);
  const original = await stored(page);
  await page.goto('/#/settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download a backup' }).click();
  const chunks: Buffer[] = [];
  for await (const chunk of await (await download).createReadStream()) chunks.push(chunk as Buffer);
  const good = Buffer.concat(chunks).toString();

  const clean = await browser.newContext({ baseURL: 'http://localhost:4173' });
  const other = await clean.newPage();
  await other.goto('/#/settings');
  const restore = async (json: string) => {
    await other.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(json) });
    await other.getByRole('button', { name: 'Replace' }).click();
  };
  await restore(good);
  await expect(other.getByText('Restored 1 course.')).toBeVisible();
  expect(await stored(other)).toEqual(original);

  const broken = JSON.parse(good) as { cards: { due: unknown }[] };
  broken.cards[0]!.due = null;
  for (const bad of ['{nope', '{}', good.slice(0, -40), JSON.stringify(broken)]) {
    await restore(bad);
    await expect(other.locator('.notice-bad')).toContainText('Nothing was changed.');
    expect(await stored(other)).toEqual(original);
  }
  await clean.close();
});

test('Stockfish checks a course from the production build', async ({ page }) => {
  test.slow();
  await importStudy(page);
  await page.getByRole('button', { name: 'Check my moves with Stockfish' }).click();
  await expect(page.locator('.engine-check .notice, .findings')).toBeVisible({ timeout: 60_000 });
});

test('phone width: nothing spills over and a line can be played', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 780 });
  const spill = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await importStudy(page);
  expect(await spill()).toBe(0);
  await recallLine(page, 'Main line', OPEN_LINE);
  expect(await spill()).toBe(0);
});

test('switching to a move never learned does not mark it learned', async ({ page }) => {
  await pastePgn(page, `[Event "Fork"]
[StudyName "Fork"]
[ChapterName "Fork"]
[Orientation "black"]

1. e4 c5 2. Nf3 g6 (2... d6 { Also fine. }) *
`);
  await page.getByRole('button', { name: 'Add the course' }).click();
  await page.getByRole('link', { name: 'I know it already' }).click();
  await answer(page, 'c7c5');
  await answer(page, 'g7g6');
  await page.getByRole('button', { name: 'Back to the course' }).click();
  await page.getByRole('link', { name: 'Change which moves you learn' }).click();
  await page.locator('.option', { hasText: 'd6' }).getByRole('radio').click();
  await expect.poll(async () => JSON.stringify((await stored(page)).courses)).toContain('d7d6"]');
  await page.locator('a.back').click();
  await expect(page.locator('.stop-stage')).toBeVisible();
  await expect(page.locator('.stop-stage')).not.toHaveText('In your drill pool', { timeout: 500 });
});

test('adding a move to a learned line keeps its known moves in the drill pool', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-05T10:00:00') });
  await importStudy(page);
  for (let i = 0; i < 3; i++) {
    await recallLine(page, '2.c3 d5', ALAPIN_LINE);
    await page.clock.fastForward(11 * 60_000);
  }
  await page.goto(`/#/course/${COURSE_ID}/edit/chapOpen/${encodeURIComponent('e2e4 c7c5 c2c3 d7d5')}`);
  await expect(page.getByRole('heading', { name: '2...d5' })).toBeVisible();
  for (const [uci, san] of [['e4d5', 'exd5'], ['d8d5', 'Qxd5']] as const) {
    await clickMove(page, uci);
    await page.getByRole('button', { name: `Add ${san}` }).click();
    await expect(page.locator('.panel')).toContainText('Your move, added by you');
  }
  await page.clock.fastForward(30 * 86_400_000);
  await page.goto(`/#/course/${COURSE_ID}`);
  await page.reload();
  await expect(page.locator('.course-next h2')).toContainText('due', { timeout: 1000 });
});

test('two different PGNs without headers become two courses', async ({ page }) => {
  for (const pgn of ['1. e4 c5 2. Nf3 g6 *', '1. e4 e5 2. Nf3 Nc6 *']) {
    await pastePgn(page, pgn);
    await page.getByRole('button', { name: /Add the course|Update the course/ }).click();
    await expect(page.locator('.course-next')).toBeVisible();
  }
  expect((await stored(page)).courses).toHaveLength(2);
});

test('tablet width: the explanation is not hidden behind the buttons', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await importStudy(page);
  await openLine(page, 'Main line', 'watch');
  await page.keyboard.press(' ');
  await expect(page.getByRole('heading', { name: '1...c5' })).toBeVisible();
  const words = (await page.getByText('Fights for d4.').boundingBox())!;
  const buttons = (await page.locator('.controls').boundingBox())!;
  expect(words.y + words.height).toBeLessThanOrEqual(buttons.y);
});

test('the board answers to typed moves and keeps focus sensible', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await importStudy(page);
  await openLine(page, '2.c3 d5', 'recall');
  for (const move of ['c5', 'd5']) {
    await expect(yourMove(page)).toBeVisible();
    await page.getByLabel(/Type a move/).fill(move);
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.panel.done .btn-main')).toBeFocused();
  await expect(page.locator('.sr[aria-live=polite]')).toContainText('Line finished.');
});

test('an out-of-date tab does not undo changes made in another', async ({ page, context }) => {
  await importStudy(page);
  const other = await context.newPage();
  await other.goto(`/#/course/${COURSE_ID}`);
  await expect(other.locator('.course-next')).toBeVisible();

  await page.goto(`/#/course/${COURSE_ID}/edit/chapOpen/${encodeURIComponent('e2e4 c7c5')}`);
  await page.getByRole('button', { name: 'Write a note' }).click();
  await page.locator('.panel textarea').fill('My own words');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByText('My own words')).toBeVisible();

  await other.getByRole('button', { name: 'Park it' }).first().click();
  await expect.poll(async () => JSON.stringify((await stored(page)).courses)).toContain('"included":false');
  expect(JSON.stringify((await stored(page)).courses)).toContain('My own words');
});
