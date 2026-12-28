import { describe, expect, it, vi } from 'vitest';
import { SEARCH_LIMIT, SEARCH_RELAY, type SearchNotesOptions, searchNotes } from './noteSearch';
import type { QuerySocket } from './replaceableFetch';
import { signTestEvent } from './verifyEvent.test-helpers';

/** A relay whose answers the test writes, one frame at a time. */
class FakeSocket implements QuerySocket {
  sent: unknown[][] = [];
  closed = false;
  #listeners = new Map<string, ((ev: { data?: unknown }) => void)[]>();

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  /** Like the real one, reports the close once however often it is called. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
  addEventListener(type: string, listener: (ev: { data?: unknown }) => void): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }
  emit(type: string, ev: { data?: unknown } = {}): void {
    for (const listener of this.#listeners.get(type) ?? []) listener(ev);
  }
  /** Answer the REQ, under the subscription id it asked with. */
  reply(type: string, ...rest: unknown[]): void {
    this.emit('message', { data: JSON.stringify([type, this.sent[0]?.[1], ...rest]) });
  }
}

function start(text: string, options: SearchNotesOptions = {}) {
  const socket = new FakeSocket();
  const createSocket = vi.fn((_url: string) => socket);
  const result = searchNotes(text, { createSocket, ...options });
  socket.emit('open');
  return { socket, createSocket, result };
}

const note = (content: string, created_at = 1) =>
  signTestEvent({ kind: 1, created_at, content, tags: [] });

describe('searchNotes', () => {
  it('asks the search relay with a NIP-50 filter', async () => {
    const { socket, createSocket, result } = start('ラーメン 東京');
    socket.reply('EOSE');
    await expect(result).resolves.toEqual([]);

    expect(createSocket).toHaveBeenCalledWith(SEARCH_RELAY);
    expect(socket.sent).toEqual([
      ['REQ', expect.any(String), { kinds: [1], search: 'ラーメン 東京', limit: SEARCH_LIMIT }],
    ]);
  });

  it('returns the hits in the order the relay ranked them, and hangs up', async () => {
    const [best, second] = [note('best', 1), note('second', 2)];
    const { socket, result } = start('x');
    socket.reply('EVENT', best);
    socket.reply('EVENT', second);
    socket.reply('EOSE');

    await expect(result).resolves.toEqual([best, second]);
    expect(socket.closed).toBe(true);
  });

  it('drops forgeries and anything that is not a post', async () => {
    const real = note('real');
    const { socket, result } = start('x');
    socket.reply('EVENT', { ...note('signed'), content: 'rewritten' });
    socket.reply('EVENT', signTestEvent({ kind: 0, created_at: 1, content: '{}', tags: [] }));
    socket.reply('EVENT', null);
    socket.reply('EVENT', real);
    socket.reply('EOSE');

    await expect(result).resolves.toEqual([real]);
  });

  it('ignores frames that are not an answer to this search', async () => {
    const { socket, result } = start('x');
    socket.emit('message', { data: 'not json' });
    socket.emit('message', { data: JSON.stringify(['EVENT', 'other', note('other')]) });
    socket.emit('message', { data: JSON.stringify(['EOSE', 'other']) });
    socket.reply('EOSE');

    await expect(result).resolves.toEqual([]);
  });

  it('keeps the hits when the connection drops after the last one', async () => {
    const hit = note('hit');
    const { socket, result } = start('x');
    socket.reply('EVENT', hit);
    socket.reply('EOSE');
    socket.emit('close');

    await expect(result).resolves.toEqual([hit]);
  });

  it.each([
    ['invalid: search is longer than 256 bytes', '長すぎます'],
    ['rate-limited: too many searches', '混み合っています'],
    ['error: index is down', '検索できませんでした'],
  ])('explains a refusal: %s', async (reason, message) => {
    const { socket, result } = start('x');
    socket.reply('CLOSED', reason);

    await expect(result).rejects.toThrow(message);
    expect(socket.closed).toBe(true);
  });

  it('fails when the relay cannot be reached', async () => {
    const { socket, result } = start('x');
    socket.emit('error');
    await expect(result).rejects.toThrow('接続できませんでした');
  });

  it('gives up on a relay that never answers', async () => {
    const { socket, result } = start('x', { timeoutMs: 1 });
    await expect(result).rejects.toThrow('時間内に');
    expect(socket.closed).toBe(true);
  });

  // The relay stops searching once the socket is gone, which frees its slot.
  it('hangs up when abandoned', async () => {
    const controller = new AbortController();
    const { socket, result } = start('x', { signal: controller.signal });
    controller.abort();
    await expect(result).rejects.toThrow();
    expect(socket.closed).toBe(true);
  });
});
