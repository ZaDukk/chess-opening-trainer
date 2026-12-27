import { answer, expect, importStudy, openLine, test, yourMove } from './helpers';

test('the study lock opens only for earned breaks, and keeps your place', async ({ page, context }) => {
  await page.clock.install();
  const anki = { cardsLeft: 2, cardsPerBreak: 20, breakMinutes: 5, saved: 0, secondsLeft: 0 };
  let running = false;
  await context.route('http://127.0.0.1:8777/**', async (route) => {
    if (!running) return route.abort('connectionrefused');
    if (route.request().url().endsWith('/start') && anki.saved > 0) Object.assign(anki, { saved: anki.saved - 1, secondsLeft: 300 });
    await route.fulfill({ json: anki, headers: { 'access-control-allow-origin': '*' } });
  });
  await importStudy(page);
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Turn on the study lock' }).click();
  await expect(page.getByText("Anki isn't answering.")).toBeVisible(); // never locks you out by surprise
  running = true;
  await page.getByRole('button', { name: 'Turn on the study lock' }).click();
  await expect(page.getByRole('heading', { name: '2 cards to go' })).toBeVisible();

  anki.saved = 1;
  await page.clock.runFor(2100);
  await page.getByRole('button', { name: 'Play for 5 minutes' }).click();
  await expect(page.locator('.break-bar')).toContainText(/[45]:\d\d left/);
  await openLine(page, 'Main line', 'recall');
  anki.secondsLeft = 290;
  await answer(page, 'c7c5');
  await page.clock.runFor(1500);
  await expect(yourMove(page)).toBeVisible();

  // Anki closing doesn't cut a break short; running out does.
  running = false;
  await page.clock.runFor(200_000);
  await expect(yourMove(page)).toBeVisible();
  await page.clock.runFor(95_000);
  await expect(page.locator('.lock')).toBeVisible();
  await expect(yourMove(page)).toBeHidden();
  await page.keyboard.press('h');

  Object.assign(anki, { saved: 1, secondsLeft: 0 });
  running = true;
  await page.clock.runFor(2100);
  await page.getByRole('button', { name: 'Play for 5 minutes' }).click();
  await expect(yourMove(page)).toBeVisible();
  await expect(page.locator('.hint-line')).toHaveCount(0);

  anki.secondsLeft = 0;
  await page.clock.runFor(2100);
  await page.reload();
  await expect(page.locator('.lock')).toBeVisible();
  await page.getByRole('button', { name: 'Turn the lock off' }).click();
  await expect(page.getByRole('button', { name: /Turn off in/ })).toBeDisabled();
  await page.clock.runFor(61_000);
  await page.getByRole('button', { name: 'Turn it off' }).click();
  await expect(page.locator('.train')).toBeVisible();
});
