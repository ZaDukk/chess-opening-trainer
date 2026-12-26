import { type BrowserContext, expect, type Page, test as base } from '@playwright/test';

/** Written for these tests. Black repertoire, two chapters, three lines. */
export const STUDY_PGN = `[Event "Pocket Dragon: Open lines"]
[Result "*"]
[Annotator "https://lichess.org/@/tester"]
[StudyName "Pocket Dragon"]
[ChapterName "Open lines"]
[ChapterURL "https://lichess.org/study/abcd1234/chapOpen"]
[Orientation "black"]

{ We want the long diagonal. [%cal Gc7c5] } 1. e4 c5 { Fights for d4. } 2. Nf3 { [%cal Gg7g6] } (2. c3 { He wants a big centre. } 2... d5 { Hit it at once. }) 2... g6 { The bishop belongs on g7. } 3. d4 cxd4 4. Nxd4 Bg7 { Eyes d4 and b2. } 5. c4 { This is the bind. } *


[Event "Pocket Dragon: Quiet lines"]
[Result "*"]
[Annotator "https://lichess.org/@/tester"]
[StudyName "Pocket Dragon"]
[ChapterName "Quiet lines"]
[ChapterURL "https://lichess.org/study/abcd1234/chapQuie"]
[Orientation "black"]

1. d4 Nf6 2. Nf3 g6 3. Bf4 Bg7 4. e3 O-O { Safe first. } *
`;
export const COURSE_ID = 'lichess-abcd1234-black';
export const OPEN_LINE = ['c7c5', 'g7g6', 'c5d4', 'f8g7'];
export const ALAPIN_LINE = ['c7c5', 'd7d5'];
export const QUIET_LINE = ['g8f6', 'g7g6', 'f8g7', 'e8g8'];

/** Every test fails if the page throws, or contacts anything but this app and the stubbed Lichess export. */
export const test = base.extend<{ watched: void }>({
  watched: [
    async ({ context }, use) => {
      const problems: string[] = [];
      await context.route(
        (url) => url.hostname !== 'localhost',
        async (route) => {
          problems.push(`Unexpected request: ${route.request().url()}`);
          await route.abort();
        },
      );
      context.on('weberror', (e) => problems.push(`Page error: ${e.error().message}`));
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function stubLichess(target: Page | BrowserContext, answer: { status?: number; body?: string } | 'offline' = {}) {
  const seen: string[] = [];
  await target.route('https://lichess.org/api/study/**', async (route) => {
    seen.push(route.request().url());
    if (answer === 'offline') return route.abort('internetdisconnected');
    await route.fulfill({
      status: answer.status ?? 200,
      contentType: 'application/x-chess-pgn',
      headers: { 'access-control-allow-origin': '*' },
      body: answer.body ?? STUDY_PGN,
    });
  });
  return seen;
}

/** Imports through the screens a learner uses and ends on the course page. */
export async function importStudy(page: Page, pgn = STUDY_PGN) {
  await stubLichess(page, { body: pgn });
  await page.goto('/#/import');
  await page.getByLabel('Lichess study link, or a PGN').fill('https://lichess.org/study/abcd1234');
  await page.getByRole('button', { name: 'Get the study' }).click();
  await page.getByRole('button', { name: /Add the course|Update the course/ }).click();
  await expect(page.locator('.course-next')).toBeVisible();
}

export async function pastePgn(page: Page, pgn: string) {
  await page.goto('/#/import');
  await page.getByLabel('Lichess study link, or a PGN').fill(pgn);
  await page.getByRole('button', { name: 'Get the study' }).click();
}

/** Clicks two squares on the board, as a learner would. */
export async function clickMove(page: Page, uci: string) {
  const board = page.locator('.train-board cg-board, .editor-board cg-board');
  const box = (await board.boundingBox())!;
  const flipped = (await page.locator('.cg-wrap.orientation-black').count()) > 0;
  const at = (square: string) => {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    const [x, y] = flipped ? [7 - file, rank] : [file, 7 - rank];
    return [box.x + ((x + 0.5) * box.width) / 8, box.y + ((y + 0.5) * box.height) / 8] as const;
  };
  await page.mouse.click(...at(uci.slice(0, 2)));
  await page.mouse.click(...at(uci.slice(2, 4)));
}

export const yourMove = (page: Page) => page.getByRole('heading', { name: 'Your move', exact: true });

/** Plays one correct move in training once it is the learner's turn, and waits until it has been taken. */
export async function answer(page: Page, uci: string) {
  await expect(yourMove(page)).toBeVisible();
  const moves = page.locator('.scoresheet button');
  const before = await moves.count();
  await clickMove(page, uci);
  await expect.poll(() => moves.count()).toBeGreaterThan(before);
}

/** Plays a whole recall or drill line without mistakes. */
export async function playLine(page: Page, moves: string[]) {
  for (const uci of moves) await answer(page, uci);
  await expect(page.locator('.panel.done')).toBeVisible();
}

export interface Stored {
  courses: { id: string }[];
  cards: { key: string; due: number; lapses: number; fsrs: Record<string, number> }[];
  logs: { cardId: string; at: number; correct: boolean; hint: string; playedUci: string; graded: boolean }[];
  progress: { lineId: string; stage: string; cleanRecalls: number }[];
  runs: { lineId: string; mode: string; clean: boolean; counted: boolean }[];
}
/** What is really in the browser's database. */
export const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Stored>((resolve, reject) => {
        const open = indexedDB.open('opening-trainer');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const names = ['courses', 'cards', 'logs', 'progress', 'runs'];
          const tx = open.result.transaction(names);
          const out: Record<string, unknown> = {};
          for (const name of names) tx.objectStore(name).getAll().onsuccess = (e) => (out[name] = (e.target as IDBRequest).result);
          tx.oncomplete = () => {
            open.result.close();
            resolve(out as unknown as Stored);
          };
        };
      }),
  );

/** Opens a line from the course page by its name there, unlocking it if need be. */
export async function openLine(page: Page, name: string, mode: 'watch' | 'guided' | 'recall') {
  await page.goto(`/#/course/${COURSE_ID}`);
  const stop = page.locator('.stop button', { hasText: name });
  await expect(stop.first()).toBeAttached();
  await stop.first().evaluate((el) => el.closest('details')!.setAttribute('open', ''));
  await stop.first().click();
  const detail = page.locator('.line-detail');
  const locked = detail.getByRole('button', { name: 'Unlock anyway' });
  if (await locked.isVisible()) await locked.click();
  else await detail.locator('a[href*="/line/"]').first().click();
  await expect(page.locator('.train')).toBeVisible();
  const url = page.url().replace(/(watch|guided|recall)$/, mode);
  if (url !== page.url()) await page.goto(url);
  await expect(page.locator(`.train.mode-${mode}`)).toBeVisible();
}

export async function recallLine(page: Page, name: string, moves: string[]) {
  await openLine(page, name, 'recall');
  await playLine(page, moves);
  // The result is only worded once the run is saved.
  await expect(page.locator('.panel.done h2')).toHaveText(/Clean run|Line learned|Still got it/);
}

/** Two unlocked lines with all of their moves due. Needs `page.clock.install()` first. */
export async function learnTwoLines(page: Page) {
  await importStudy(page);
  for (let round = 0; round < 3; round++) {
    await recallLine(page, 'Main line', OPEN_LINE);
    await recallLine(page, '2.c3 d5', ALAPIN_LINE);
  }
  await page.clock.fastForward(6 * 86_400_000);
}
