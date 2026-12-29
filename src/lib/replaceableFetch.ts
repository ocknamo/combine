/**
 * Reading one person's replaceable event (kind 0, kind 3) straight off the
 * upstream relays.
 *
 * What comes back is the base of an event that replaces it, so it cannot come
 * through the in-page cache: nostr-cache decides for itself how long it serves a
 * stored one, and an hour-old base would undo whatever was changed elsewhere
 * since. The cache intercepts exactly one URL in `globalThis.WebSocket`, so
 * dialling the upstreams by name goes around it. Writes still go through it
 * (`publishOwn.ts`) — only their base is fetched around it.
 */

/** The minimum of the WebSocket API this needs, so a test can stand one in. */
export interface QuerySocket {
  send(data: string): void;
  close(): void;
  addEventListener(
    type: 'open' | 'message' | 'error' | 'close',
    listener: (ev: { data?: unknown }) => void
  ): void;
}

export interface FetchReplaceableOptions {
  createSocket?: (url: string) => QuerySocket;
  /** How long one relay gets to answer, connection included. */
  timeoutMs?: number;
  /** Whether a relay's event is the author's own. Only a test replaces it. */
  verify?: (event: unknown) => boolean;
}

export interface FetchReplaceableResult<T> {
  /** The newest event any relay held, or `null` when none held one. */
  event: T | null;
  /**
   * Relays that reached EOSE, or were cut off after sending a genuine event — the
   * ones whose silence *means* something. One in here has said it holds none or
   * shown what it holds; one that timed out has said nothing at all.
   * Telling those apart is what separates "never set" from overwriting the
   * event of someone whose relays were briefly unreachable.
   */
  answered: string[];
  /**
   * Relays that failed, timed out, closed before answering, or sent only
   * forgeries — and every relay, when the signature checker would not load.
   */
  failed: { relay: string; reason: string }[];
}

/** What a kind needs to be read: how to vet one event, and how to pick among several. */
export interface ReplaceableKind<T> {
  kind: number;
  /** A relay's event read as this person's, or `null`. A relay may answer with anything. */
  parse(value: unknown, pubkey: string): T | null;
  pickLatest(events: (T | null)[]): T | null;
}

const FETCH_TIMEOUT_MS = 6000;

/** Only so a relay that streams forever cannot hold the caller hostage. */
const MAX_EVENTS_PER_RELAY = 10;

/** This person's event out of one incoming frame, or `null` — signature checked. */
export function readReplaceableEvent<T>(
  data: unknown,
  subId: string,
  pubkey: string,
  parse: ReplaceableKind<T>['parse'],
  verify: (event: unknown) => boolean
): T | null {
  const read = readFrame(data, subId, pubkey, parse);
  return read && verify(read.raw) ? read.event : null;
}

/** The frame's event, shape-checked but not yet signature-checked. */
function readFrame<T>(
  data: unknown,
  subId: string,
  pubkey: string,
  parse: ReplaceableKind<T>['parse']
): { event: T; raw: unknown } | null {
  if (typeof data !== 'string') return null;
  let frame: unknown;
  try {
    frame = JSON.parse(data);
  } catch {
    return null;
  }
  if (!Array.isArray(frame) || frame[0] !== 'EVENT' || frame[1] !== subId) return null;
  const event = parse(frame[2], pubkey);
  return event === null ? null : { event, raw: frame[2] };
}

/** Whether a frame is the end of stored events for this subscription. */
export function isEose(data: unknown, subId: string): boolean {
  if (typeof data !== 'string') return false;
  try {
    const frame: unknown = JSON.parse(data);
    return Array.isArray(frame) && frame[0] === 'EOSE' && frame[1] === subId;
  } catch {
    return false;
  }
}

interface RelayAnswer<T> {
  relay: string;
  event: T | null;
  /** Reached EOSE — see {@link FetchReplaceableResult.answered}. */
  answered: boolean;
  reason: string;
}

/** Ask one relay for the event and resolve with what it said. */
function queryRelay<T>(
  relay: string,
  pubkey: string,
  spec: ReplaceableKind<T>,
  createSocket: (url: string) => QuerySocket,
  timeoutMs: number,
  verify: (event: unknown) => boolean
): Promise<RelayAnswer<T>> {
  return new Promise((resolve) => {
    let socket: QuerySocket;
    try {
      socket = createSocket(relay);
    } catch (err) {
      resolve({
        relay,
        event: null,
        answered: false,
        reason: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const subId = `kind${spec.kind}-${Math.random().toString(36).slice(2, 10)}`;
    let best: T | null = null;
    let seen = 0;
    let settled = false;

    const finish = (answered: boolean, reason: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (answered) socket.send(JSON.stringify(['CLOSE', subId]));
        socket.close();
      } catch {
        // Already closing or closed.
      }
      resolve({ relay, event: best, answered, reason });
    };
    const timer = setTimeout(() => finish(false, 'タイムアウト'), timeoutMs);

    socket.addEventListener('open', () => {
      try {
        // No `limit: 1`: a relay that keeps an older one could answer with
        // that. Take everything and let `pickLatest` decide.
        socket.send(JSON.stringify(['REQ', subId, { kinds: [spec.kind], authors: [pubkey] }]));
      } catch (err) {
        finish(false, err instanceof Error ? err.message : String(err));
      }
    });
    socket.addEventListener('message', (ev) => {
      if (settled) return;
      const read = readFrame(ev.data, subId, pubkey, spec.parse);
      if (read) {
        // Counted before the signature check: each check costs a hash and a
        // curve operation, and a relay can send forgeries without end.
        seen += 1;
        if (verify(read.raw)) best = spec.pickLatest([best, read.event]);
        // Cut off with nothing genuine, the relay has not said it holds none.
        if (seen >= MAX_EVENTS_PER_RELAY)
          finish(best !== null, '署名の正しくないイベントが続きました');
        return;
      }
      if (isEose(ev.data, subId)) finish(true, '');
    });
    socket.addEventListener('error', () => finish(false, '接続できませんでした'));
    socket.addEventListener('close', () => finish(false, '接続が閉じられました'));
  });
}

/**
 * Loaded on demand, not at startup: only a follow, a profile edit or a search needs it.
 * `undefined` when the chunk will not load (stale after a deploy, or offline) or
 * takes longer than a relay is given, so the caller always gets an answer.
 */
export async function loadVerifier(
  timeoutMs: number
): Promise<((event: unknown) => boolean) | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      import('./verifyEvent').then((m) => m.verifyEvent),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), timeoutMs);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask every relay for one person's event of a replaceable kind.
 *
 * Never rejects, like `publishEvent`: a relay that is down is an outcome for
 * the caller to weigh — "none anywhere" and "nobody answered" look the same in
 * `event` and are opposite in consequence.
 */
export async function fetchReplaceable<T>(
  spec: ReplaceableKind<T>,
  pubkey: string,
  relays: string[],
  options: FetchReplaceableOptions = {}
): Promise<FetchReplaceableResult<T>> {
  const createSocket =
    options.createSocket ?? ((url: string) => new WebSocket(url) as unknown as QuerySocket);
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  if (relays.length === 0) return { event: null, answered: [], failed: [] };

  const verify = options.verify ?? (await loadVerifier(timeoutMs));
  if (!verify) {
    // Nothing could be checked, so no relay's answer counts.
    const reason = '署名を確認できませんでした';
    return { event: null, answered: [], failed: relays.map((relay) => ({ relay, reason })) };
  }

  const answers = await Promise.all(
    relays.map((relay) => queryRelay(relay, pubkey, spec, createSocket, timeoutMs, verify))
  );

  return {
    event: spec.pickLatest(answers.map((a) => a.event)),
    answered: answers.filter((a) => a.answered).map((a) => a.relay),
    failed: answers.filter((a) => !a.answered).map((a) => ({ relay: a.relay, reason: a.reason })),
  };
}
