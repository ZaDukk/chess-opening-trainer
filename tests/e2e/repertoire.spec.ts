import { expect, importStudy, pastePgn, stored, test } from './helpers';

const BOOK = `[Event "Book"]
[StudyName "Book"]
[ChapterName "Book"]
[Orientation "black"]

1. e4 c5 2. c3 g6 { The book prefers this. } 3. d4 cxd4 *
`;

test('a clash between two courses can be settled and undone', async ({ page }) => {
  await importStudy(page);
  await pastePgn(page, BOOK);
  await page.getByRole('button', { name: 'Add the course' }).click();
  await expect(page.locator('.course-next')).toBeVisible();
  const before = await stored(page);
  await page.goto('/#/');
  await page.getByRole('link', { name: 'Repertoire', exact: true }).click();
  await expect(page.locator('.clash')).toHaveCount(1);
  await expect(page.locator('.clash')).toContainText('The book prefers this.');
  await expect(page.locator('.clash')).toContainText('Hit it at once.');
  await page.getByRole('button', { name: 'Learn 2...g6' }).click();
  await expect(page.locator('.clash')).toHaveCount(0);
  await page.getByText('1 clash settled').click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.clash')).toHaveCount(1);
  expect((await stored(page)).courses).toEqual(before.courses);
});

test('signs in to Lichess and lists gaps by how common they are', async ({ page, context }) => {
  await importStudy(page);
  let challenge = '';
  await context.route('https://lichess.org/oauth**', async (route) => {
    const asked = new URL(route.request().url()).searchParams;
    expect(asked.get('scope')).toBeNull();
    challenge = asked.get('code_challenge')!;
    await route.fulfill({ status: 302, headers: { location: `${asked.get('redirect_uri')}?code=abc&state=${asked.get('state')}` } });
  });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization' };
  await context.route('https://lichess.org/api/token', async (route) => {
    const sent = new URLSearchParams(route.request().postData()!);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sent.get('code_verifier')!));
    expect(Buffer.from(digest).toString('base64url')).toBe(challenge);
    await route.fulfill({ json: { token_type: 'Bearer', access_token: 'tok', expires_in: 1000 }, headers: cors });
  });
  await context.route('https://explorer.lichess.org/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    expect(route.request().headers()['authorization']).toBe('Bearer tok');
    const fen = new URL(route.request().url()).searchParams.get('fen')!;
    const game = (uci: string, san: string, n: number) => ({ uci, san, white: n, draws: 0, black: 0 });
    const moves = fen.startsWith('rnbqkbnr/pp1ppppp/8/2p5/4P3/8') ? [game('g1f3', 'Nf3', 500), game('b1c3', 'Nc3', 250), game('c2c3', 'c3', 250)] : [];
    await route.fulfill({ json: { white: 0, draws: 0, black: 0, moves }, headers: cors });
  });
  await page.goto('/#/repertoire');
  await page.getByRole('button', { name: 'Sign in with Lichess' }).click();
  await page.getByRole('button', { name: 'Find gaps' }).click();
  await expect(page.locator('.rep-gaps li')).toHaveCount(1);
  await expect(page.locator('.rep-gaps li')).toContainText('2.Nc3');
  await expect(page.locator('.rep-gaps li')).toContainText('1 game in 4');
  expect(page.url()).not.toContain('code=');
  await page.getByRole('link', { name: 'Add an answer' }).click();
  await expect(page.getByRole('heading', { name: '1...c5' })).toBeVisible();
});
