import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportError } from './errors';
import { fetchStudyPgn, parseStudyRef } from './lichess';

describe('parseStudyRef', () => {
  it.each([
    ['https://lichess.org/study/d8vKHXnC/WHepNOuz', 'd8vKHXnC', 'WHepNOuz'],
    ['lichess.org/study/d8vKHXnC', 'd8vKHXnC', undefined],
    ['https://fr.lichess.org/study/d8vKHXnC/WHepNOuz#12', 'd8vKHXnC', 'WHepNOuz'],
    ['https://lichess.org/study/embed/d8vKHXnC/WHepNOuz?theme=brown', 'd8vKHXnC', 'WHepNOuz'],
    ['https://lichess.org/api/study/d8vKHXnC.pgn', 'd8vKHXnC', undefined],
    ['  look: https://lichess.org/study/d8vKHXnC/ ', 'd8vKHXnC', undefined],
    ['d8vKHXnC', 'd8vKHXnC', undefined],
    ['d8vKHXnC/WHepNOuz', 'd8vKHXnC', 'WHepNOuz'],
  ])('reads %s', (input, studyId, chapterId) => {
    expect(parseStudyRef(input)).toEqual(chapterId ? { studyId, chapterId } : { studyId });
  });
  it.each(['', 'hello', 'https://lichess.org/d8vKHXnC', 'https://lichess.org/study/by/someone', 'https://notlichess.org/study/d8vKHXnC', 'https://lichess.org.evil.com/study/d8vKHXnC', 'd8vKHXnC9'])(
    'rejects "%s"',
    (input) => expect(parseStudyRef(input)).toBeNull(),
  );
});

describe('fetchStudyPgn', () => {
  afterEach(() => vi.unstubAllGlobals());
  const respond = (status: number, body = '') => {
    const fetch = vi.fn(async (_url: string) => new Response(body, { status }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('asks for the orientation', async () => {
    const fetch = respond(200, '1. e4 *');
    await expect(fetchStudyPgn({ studyId: 'abcd1234', chapterId: 'chapMain' })).resolves.toBe('1. e4 *');
    expect(fetch.mock.calls[0]![0]).toBe('https://lichess.org/api/study/abcd1234/chapMain.pgn?orientation=true');
  });
  it.each([
    [401, 'restricted'],
    [403, 'restricted'],
    [404, 'not-found'],
    [429, 'rate-limited'],
    [500, 'network'],
    [200, 'bad-pgn'],
  ])('maps %i to %s after a single request', async (status, code) => {
    const fetch = respond(status);
    const error = await fetchStudyPgn({ studyId: 'abcd1234' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ImportError);
    expect(error).toMatchObject({ name: 'ImportError', code });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('reports being offline', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(fetchStudyPgn({ studyId: 'abcd1234' })).rejects.toMatchObject({ code: 'network' });
  });
  it('passes on an abort', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => Promise.reject(init.signal!.reason));
    await expect(fetchStudyPgn({ studyId: 'abcd1234' }, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
  });
});
