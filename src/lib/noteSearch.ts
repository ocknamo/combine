/**
 * Full-text search of posts over NIP-50.
 *
 * Asks the relay directly: nostr-cache drops `search` but keeps the rest of the
 * filter, which would answer with every post.
 */
import { loadVerifier, type QuerySocket } from './replaceableFetch';

/** nomi. Refuses a filter without `search`, so it is no use to the other views. */
export const SEARCH_RELAY = 'wss://search.ocknamo.com';

/** The relay's cap. There is no next page: `until` cannot continue a relevance order. */
export const SEARCH_LIMIT = 100;

/** The relay allows itself 13s: 3 queueing, 10 searching. */
const SEARCH_TIMEOUT_MS = 15_000;

export interface SearchNotesOptions {
  signal?: AbortSignal;
  createSocket?: (url: string) => QuerySocket;
  timeoutMs?: number;
}

/**
 * Leaves out posts bridged in from other networks (NIP-48), which can fill most
 * of the results — unless the query itself says what to do about them.
 */
function withoutBridged(text: string): string {
  return /(^|\s)(protocol|bridged):\S/.test(text) ? text : `${text} protocol:nostr`;
}

/** Up to {@link SEARCH_LIMIT} genuine posts. Rejects with a message to show the user. */
export async function searchNotes(
  text: string,
  {
    signal,
    createSocket = (url) => new WebSocket(url) as unknown as QuerySocket,
    timeoutMs = SEARCH_TIMEOUT_MS,
  }: SearchNotesOptions = {}
): Promise<{ id: string; kind: number }[]> {
  const failure = new Error('検索できませんでした。しばらくしてからもう一度お試しください。');
  const socket = createSocket(SEARCH_RELAY);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hits = await new Promise<{ id: string; kind: number }[]>((resolve, reject) => {
    const events: { id: string; kind: number }[] = [];
    const fail = () => reject(failure);
    timer = setTimeout(fail, timeoutMs);
    signal?.addEventListener('abort', fail);
    socket.addEventListener('error', fail);
    socket.addEventListener('close', fail);
    socket.addEventListener('open', () => {
      const filter = { kinds: [1], search: withoutBridged(text), limit: SEARCH_LIMIT };
      socket.send(JSON.stringify(['REQ', 'search', filter]));
    });
    socket.addEventListener('message', ({ data }) => {
      const [type, , body] = JSON.parse(String(data));
      if (type === 'EVENT') events.push(body);
      else if (type === 'EOSE') resolve(events);
      else if (type === 'CLOSED') {
        // The one refusal the user can do something about.
        reject(
          /longer than/.test(body) ? new Error('検索語が長すぎます。短くしてください。') : failure
        );
      }
    });
  }).finally(() => {
    clearTimeout(timer);
    socket.close();
  });

  const verify = await loadVerifier(timeoutMs);
  if (!verify) throw failure;
  // The cache these go into would let another kind replace a profile or a list.
  return hits.filter((event) => verify(event) && event.kind === 1);
}
