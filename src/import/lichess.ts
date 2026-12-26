import type { StudyRef } from '../domain/contracts';
import { ImportError } from './errors';

const LINK = /(?:^|[\s/(<"'])(?:[a-z-]+\.)?lichess\.org\/(?:api\/)?study\/(?:embed\/)?([a-z0-9]{8})(?:\/([a-z0-9]{8}))?(?![a-z0-9])/i;
const BARE = /^([a-z0-9]{8})(?:\/([a-z0-9]{8}))?\/?$/i;

export function parseStudyRef(input: string): StudyRef | null {
  const text = input.trim();
  const match = LINK.exec(text) ?? BARE.exec(text);
  if (!match?.[1]) return null;
  return match[2] ? { studyId: match[1], chapterId: match[2] } : { studyId: match[1] };
}

/** One request only: if the owner has limited export, that is respected. Aborting rejects with the abort reason. */
export async function fetchStudyPgn(ref: StudyRef, signal?: AbortSignal): Promise<string> {
  const path = ref.chapterId ? `${ref.studyId}/${ref.chapterId}` : ref.studyId;
  let response: Response;
  let body: string;
  try {
    response = await fetch(`https://lichess.org/api/study/${path}.pgn?orientation=true`, signal ? { signal } : {});
    body = response.ok ? await response.text() : '';
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new ImportError('network', "Couldn't reach Lichess. Check your connection and try again.", { cause });
  }
  switch (response.status) {
    case 401:
    case 403:
      throw new ImportError(
        'restricted',
        "Lichess won't export this study: it's private, or its owner has limited who can export it. You can ask the owner to allow it, clone the study on Lichess if they permit that and import your copy, or paste a PGN you already have.",
      );
    case 404:
      throw new ImportError('not-found', "Lichess has no study at that link. Check that it's complete and that the study hasn't been deleted.");
    case 429:
      throw new ImportError('rate-limited', 'Lichess is asking us to slow down. Wait a minute, then try again.');
  }
  if (!response.ok) throw new ImportError('network', `Lichess had a problem (error ${response.status}). Try again in a few minutes.`);
  if (!body.trim()) throw new ImportError('bad-pgn', 'Lichess returned an empty study.');
  return body;
}
