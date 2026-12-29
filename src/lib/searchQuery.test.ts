import { describe, expect, it } from 'vitest';
import { toNote, toNpub } from './nip19';
import { parseSearchQuery } from './searchQuery';

const HEX = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';
const NPUB = toNpub(HEX) ?? '';
const NOTE = toNote(HEX) ?? '';

describe('parseSearchQuery', () => {
  it('has nothing to do for blank input', () => {
    expect(parseSearchQuery(' 　')).toBeNull();
  });

  it.each([
    [NOTE, { kind: 'post', ref: NOTE }],
    [NPUB, { kind: 'user', user: NPUB, hex: HEX }],
    [HEX.toUpperCase(), { kind: 'user', user: HEX, hex: HEX }],
    ['jack@example.com', { kind: 'user', user: 'jack@example.com', hex: null }],
    ['#Nostr', { kind: 'tag', tag: 'nostr' }],
    ['＃日本語', { kind: 'tag', tag: '日本語' }],
    ['  ラーメン 東京 ', { kind: 'text', text: 'ラーメン 東京' }],
  ])('reads %s', (input, expected) => {
    expect(parseSearchQuery(input)).toEqual(expected);
  });

  it.each([
    'Node.js',
    '@jack',
    '連絡は jack@example.com まで',
    '#nostr 日本',
    '#nostr #zap',
    'note1 の使い方',
  ])('searches for the words in %s', (input) => {
    expect(parseSearchQuery(input)).toEqual({ kind: 'text', text: input });
  });
});
