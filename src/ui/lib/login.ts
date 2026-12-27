import { to } from './router';

let reply: URLSearchParams | undefined;

/** Lichess returns to the bare address with ?code=...; move that out of the address bar and open the repertoire. */
export function catchLoginReply() {
  const params = new URLSearchParams(location.search);
  if (!params.has('state') || !(params.has('code') || params.has('error'))) return;
  reply = params;
  history.replaceState(null, '', `${location.pathname}${to.repertoire()}`);
}

/** Usable once: the code expires after the first try. */
export function takeLoginReply(): URLSearchParams | undefined {
  const taken = reply;
  reply = undefined;
  return taken;
}
