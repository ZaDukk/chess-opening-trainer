import type { Transport } from './uci';

/** The page needs its WebAssembly file beside it; see scripts/copy-engine.mjs. */
export function connectWorker(): Transport {
  const worker = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`);
  return {
    send: (command) => worker.postMessage(command),
    onLine: (listener) =>
      worker.addEventListener('message', (event: MessageEvent<unknown>) => {
        if (typeof event.data === 'string') for (const line of event.data.split('\n')) listener(line);
      }),
    onError: (listener) => worker.addEventListener('error', (event) => listener(new Error(`Stockfish couldn't run${event.message ? `: ${event.message}` : ''}`))),
    terminate: () => worker.terminate(),
  };
}
