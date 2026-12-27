import type { Popularity } from './gaps';

/** Sign-in for Lichess's opening statistics. Asks for no permissions: the token can only prove who you are. */
const HOST = 'https://lichess.org';
const EXPLORER = 'https://explorer.lichess.org/lichess';
const CLIENT = 'chess-opening-trainer';
const TOKEN = 'opening-trainer:lichess';
const PENDING = 'opening-trainer:lichess-login';

export const BANDS = { club: { label: '1000 to 1600', ratings: '1000,1200,1400' }, strong: { label: '1600 to 2000', ratings: '1600,1800' }, expert: { label: '2000 and up', ratings: '2000,2200,2500' } } as const;
export type Band = keyof typeof BANDS;

export class ExplorerError extends Error {
  override name = 'ExplorerError';
  constructor(message: string, readonly signedOut = false) {
    super(message);
  }
}

const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
const redirectUri = () => `${location.origin}${location.pathname}`;

function token(): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(TOKEN) ?? 'null') as { token: string; until: number } | null;
    return saved && saved.until > Date.now() ? saved.token : null;
  } catch {
    return null;
  }
}
export const isLoggedIn = () => token() !== null;

/** Leaves for Lichess, which sends the learner back here. */
export async function beginLogin(): Promise<void> {
  const verifier = random();
  const state = random();
  sessionStorage.setItem(PENDING, JSON.stringify({ verifier, state }));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const query = new URLSearchParams({
    response_type: 'code', client_id: CLIENT, redirect_uri: redirectUri(), code_challenge_method: 'S256', code_challenge: challenge, state,
  });
  location.assign(`${HOST}/oauth?${query}`);
}

/** `params` is the query Lichess sent back. */
export async function finishLogin(params: URLSearchParams): Promise<void> {
  const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') as { verifier: string; state: string } | null;
  sessionStorage.removeItem(PENDING);
  if (!pending || params.get('state') !== pending.state) throw new ExplorerError("That sign-in didn't start here. Please try again.");
  const code = params.get('code');
  if (!code) throw new ExplorerError('Lichess sign-in was cancelled.');
  const response = await fetch(`${HOST}/api/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: pending.verifier, redirect_uri: redirectUri(), client_id: CLIENT }),
  });
  if (!response.ok) throw new ExplorerError("Lichess didn't accept the sign-in. Please try again.");
  const body = (await response.json()) as { access_token: string; expires_in: number };
  localStorage.setItem(TOKEN, JSON.stringify({ token: body.access_token, until: Date.now() + body.expires_in * 1000 }));
}

/** Forgets the token here and cancels it at Lichess. */
export async function logout(): Promise<void> {
  const current = token();
  localStorage.removeItem(TOKEN);
  if (current) await fetch(`${HOST}/api/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${current}` } }).catch(() => {});
}

export async function popularMoves(fen: string, band: Band, signal?: AbortSignal): Promise<Popularity[]> {
  const current = token();
  if (!current) throw new ExplorerError('Sign in to Lichess first.', true);
  const query = new URLSearchParams({ variant: 'standard', fen, speeds: 'blitz,rapid,classical', ratings: BANDS[band].ratings, moves: '20', topGames: '0', recentGames: '0' });
  let response: Response;
  try {
    response = await fetch(`${EXPLORER}?${query}`, { headers: { Authorization: `Bearer ${current}` }, ...(signal ? { signal } : {}) });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ExplorerError("Lichess couldn't be reached. Check your connection.");
  }
  if (response.status === 401) {
    localStorage.removeItem(TOKEN);
    throw new ExplorerError('Your Lichess sign-in has ended. Please sign in again.', true);
  }
  if (response.status === 429) throw new ExplorerError('Lichess asked us to slow down. Wait a minute, then try again.');
  if (!response.ok) throw new ExplorerError(`Lichess answered with an error (${response.status}).`);
  const body = (await response.json()) as { moves: { uci: string; san: string; white: number; draws: number; black: number }[] };
  return body.moves.map((m) => ({ uci: m.uci, san: m.san, games: m.white + m.draws + m.black }));
}
