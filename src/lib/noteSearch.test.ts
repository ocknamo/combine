import { describe, expect, it } from 'vitest';
import { SEARCH_LIMIT, type SearchNotesOptions, searchNotes } from './noteSearch';
import type { QuerySocket } from './replaceableFetch';
import { signTestEvent } from './verifyEvent.test-helpers';

/** A relay whose answers the test writes. */
class FakeSocket implements QuerySocket {
  sent: string[] = [];
  closed = false;
  #listeners = new Map<string, (ev: { data?: unknown }) => void>();

  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
  addEventListener(type: string, listener: (ev: { data?: unknown }) => void): void {
    this.#listeners.set(type, listener);
  }
  emit(type: string, data?: unknown): void {
    this.#listeners.get(type)?.({ data: JSON.stringify(data) });
  }
}

function start(options: SearchNotesOptions = {}, text = 'ラーメン 東京') {
  const socket = new FakeSocket();
  const result = searchNotes(text, { createSocket: () => socket, ...options });
  socket.emit('open');
  return { socket, result };
}

const event = (kind: number, content: string) =>
  signTestEvent({ kind, created_at: 1, content, tags: [] });

describe('searchNotes', () => {
  it('asks with a NIP-50 filter and returns the hits', async () => {
    const hits = [event(1, 'best'), event(1, 'second')];
    const { socket, result } = start();
    for (const hit of hits) socket.emit('message', ['EVENT', 'search', hit]);
    socket.emit('message', ['EOSE', 'search']);

    await expect(result).resolves.toEqual(hits);
    expect(socket.sent.map((frame) => JSON.parse(frame))).toEqual([
      [
        'REQ',
        'search',
        { kinds: [1], search: 'ラーメン 東京 protocol:nostr', limit: SEARCH_LIMIT },
      ],
    ]);
    expect(socket.closed).toBe(true);
  });

  it.each([
    'protocol:activitypub 猫',
    '猫 bridged:true',
  ])('leaves bridged posts to a query that mentions them: %s', async (text) => {
    const { socket, result } = start({}, text);
    socket.emit('message', ['EOSE', 'search']);
    await result;
    expect(JSON.parse(socket.sent[0])[2].search).toBe(text);
  });

  it('drops forgeries and anything that is not a post', async () => {
    const real = event(1, 'real');
    const { socket, result } = start();
    for (const hit of [{ ...event(1, 'signed'), content: 'rewritten' }, event(0, '{}'), real]) {
      socket.emit('message', ['EVENT', 'search', hit]);
    }
    socket.emit('message', ['EOSE', 'search']);

    await expect(result).resolves.toEqual([real]);
  });

  it('tells a query that is too long from other refusals', async () => {
    const long = start();
    long.socket.emit('message', ['CLOSED', 'search', 'invalid: search is longer than 256 bytes']);
    await expect(long.result).rejects.toThrow('長すぎます');

    const busy = start();
    busy.socket.emit('message', ['CLOSED', 'search', 'rate-limited: too many searches']);
    await expect(busy.result).rejects.toThrow('検索できませんでした');
  });

  // Hanging up also stops the relay's work; it runs only two searches per visitor.
  it('hangs up on an error, a timeout and an abort', async () => {
    const lost = start();
    lost.socket.emit('error');
    const slow = start({ timeoutMs: 1 });
    const controller = new AbortController();
    const abandoned = start({ signal: controller.signal });
    controller.abort();

    await Promise.all(
      [lost, slow, abandoned].map(async ({ socket, result }) => {
        await expect(result).rejects.toThrow('検索できませんでした');
        expect(socket.closed).toBe(true);
      })
    );
  });
});
