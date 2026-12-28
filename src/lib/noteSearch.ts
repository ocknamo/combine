/**
 * Full-text search of posts over NIP-50.
 *
 * Asked of the relay directly: nostr-cache implements no `search`, and drops
 * the key while keeping the filter — which would answer with every post.
 */
import type { QuerySocket } from './replaceableFetch';
import type { SignedEvent } from './verifyEvent';

/**
 * nomi (https://github.com/ocknamo/nomi). Not in `DEFAULT_RELAYS`: it refuses
 * any filter without `search`, so no other view could read from it.
 */
export const SEARCH_RELAY = 'wss://search.ocknamo.com';

/**
 * The relay's own cap (NIP-11 `max_limit`), taken whole because there is no
 * next page: hits come by relevance, which `until` cannot continue.
 */
export const SEARCH_LIMIT = 100;

/** Above the relay's own bounds: 3s waiting for a slot, then 10s searching. */
const SEARCH_TIMEOUT_MS = 15_000;

export interface SearchNotesOptions {
  /** Abandons the search. The relay runs only two at a time per visitor. */
  signal?: AbortSignal;
  createSocket?: (url: string) => QuerySocket;
  timeoutMs?: number;
}

const GENERIC_FAILURE = '検索できませんでした。しばらくしてからもう一度お試しください。';

/** What to tell the user about a `CLOSED` reason. */
function describeRefusal(reason: unknown): string {
  if (typeof reason !== 'string') return GENERIC_FAILURE;
  if (/longer than/.test(reason)) return '検索語が長すぎます。短くしてください。';
  if (/^rate-limited/.test(reason)) {
    return '混み合っています。少し待ってからもう一度お試しください。';
  }
  return GENERIC_FAILURE;
}

/**
 * Posts matching `text`, most relevant first, signatures checked.
 *
 * Rejects with a message fit to show the user.
 */
export function searchNotes(
  text: string,
  options: SearchNotesOptions = {}
): Promise<SignedEvent[]> {
  const {
    signal,
    createSocket = (url) => new WebSocket(url) as unknown as QuerySocket,
    timeoutMs = SEARCH_TIMEOUT_MS,
  } = options;

  return new Promise<SignedEvent[]>((resolve, reject) => {
    signal?.throwIfAborted();
    const socket = createSocket(SEARCH_RELAY);
    const subId = 'search';
    const hits: unknown[] = [];
    // From EOSE on, losing the connection no longer costs any results.
    let complete = false;

    const release = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      socket.close();
    };
    // Settling again after either outcome is a no-op, so callers need not check.
    const fail = (message: string) => {
      reject(new Error(message));
      release();
    };
    const onAbort = () => fail('検索を中止しました。');
    signal?.addEventListener('abort', onAbort);
    // Left running until the checker below has loaded, so that cannot hang it.
    const timer = setTimeout(
      () => fail('時間内に結果が返りませんでした。もう一度お試しください。'),
      timeoutMs
    );

    const finish = async () => {
      complete = true;
      try {
        // On demand, like `replaceableFetch.ts`: most visits never search.
        const { verifyEvent } = await import('./verifyEvent');
        resolve(hits.filter(verifyEvent).filter((event) => event.kind === 1));
        release();
      } catch {
        fail(GENERIC_FAILURE);
      }
    };

    socket.addEventListener('open', () => {
      const filter = { kinds: [1], search: text, limit: SEARCH_LIMIT };
      socket.send(JSON.stringify(['REQ', subId, filter]));
    });
    socket.addEventListener('message', ({ data }) => {
      let frame: unknown;
      try {
        frame = JSON.parse(String(data));
      } catch {
        return;
      }
      if (!Array.isArray(frame) || frame[1] !== subId) return;
      if (frame[0] === 'EVENT' && hits.length < SEARCH_LIMIT) hits.push(frame[2]);
      else if (frame[0] === 'EOSE') void finish();
      else if (frame[0] === 'CLOSED') fail(describeRefusal(frame[2]));
    });
    const onLost = () => {
      if (!complete) fail('検索リレーに接続できませんでした。');
    };
    socket.addEventListener('error', onLost);
    socket.addEventListener('close', onLost);
  });
}
