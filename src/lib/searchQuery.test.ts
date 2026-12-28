import { describe, expect, it } from 'vitest';
import { toNote, toNpub } from './nip19';
import { parseSearchQuery } from './searchQuery';

const HEX = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';

describe('parseSearchQuery', () => {
  it('has nothing to do for blank input', () => {
    expect(parseSearchQuery('')).toBeNull();
    expect(parseSearchQuery(' 　')).toBeNull();
  });

  it('searches plain words as full text', () => {
    expect(parseSearchQuery('ビットコイン')).toEqual({ kind: 'text', text: 'ビットコイン' });
    expect(parseSearchQuery('  ラーメン 東京 ')).toEqual({ kind: 'text', text: 'ラーメン 東京' });
  });

  it('keeps a lone hashtag a tag search', () => {
    expect(parseSearchQuery('#Nostr')).toEqual({ kind: 'tag', tag: 'nostr' });
    expect(parseSearchQuery('＃日本語')).toEqual({ kind: 'tag', tag: '日本語' });
  });

  it('searches a hashtag among other words as full text', () => {
    expect(parseSearchQuery('#nostr 日本')).toEqual({ kind: 'text', text: '#nostr 日本' });
    expect(parseSearchQuery('#nostr #zap')).toEqual({ kind: 'text', text: '#nostr #zap' });
    expect(parseSearchQuery('#')).toEqual({ kind: 'text', text: '#' });
  });

  it('recognises a person', () => {
    const npub = toNpub(HEX) ?? '';
    expect(parseSearchQuery(npub)).toEqual({ kind: 'user', user: npub, hex: HEX });
    expect(parseSearchQuery(HEX.toUpperCase())).toEqual({ kind: 'user', user: HEX, hex: HEX });
    expect(parseSearchQuery('jack@example.com')).toEqual({
      kind: 'user',
      user: 'jack@example.com',
      hex: null,
    });
    expect(parseSearchQuery('example.com')).toEqual({
      kind: 'user',
      user: 'example.com',
      hex: null,
    });
  });

  it('does not take every @ for a NIP-05 address', () => {
    expect(parseSearchQuery('@jack')?.kind).toBe('text');
    expect(parseSearchQuery('連絡は jack@example.com まで')?.kind).toBe('text');
  });

  it('recognises a post reference', () => {
    const note = toNote(HEX) ?? '';
    expect(parseSearchQuery(note)).toEqual({ kind: 'post', ref: note });
    expect(parseSearchQuery('note1 の使い方')?.kind).toBe('text');
  });
});
