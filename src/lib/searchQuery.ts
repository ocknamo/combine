/**
 * What the search box was given, decided by its shape alone.
 *
 * DOM-free like `postRef.ts`, so the rules can be tested without the view.
 */
import { toHexPubkey } from './nip19';
import { normalizePostRef } from './postRef';

export type SearchQuery =
  /** A place, not a result: it has its own page. */
  | { kind: 'post'; ref: string }
  /** `hex` is `null` when only the profile element can resolve it (NIP-05). */
  | { kind: 'user'; user: string; hex: string | null }
  | { kind: 'tag'; tag: string }
  /** Anything else goes to the full-text relay (`noteSearch.ts`). */
  | { kind: 'text'; text: string };

/** Hash path of a search, or of the empty search view. Paired with `parseRoute`. */
export function searchPath(text: string): string {
  return text ? `/search/${encodeURIComponent(text)}` : '/search';
}

/** `null` when there is nothing to search for. */
export function parseSearchQuery(input: string): SearchQuery | null {
  const value = input.trim();
  if (!value) return null;

  // Bare hex is left to the pubkey branch below, which is what it has always
  // meant here. Something that only looks like a reference falls through.
  if (/^(note1|nevent1|naddr1)/i.test(value)) {
    const ref = normalizePostRef(value);
    if (ref) return { kind: 'post', ref };
  }
  if (/^(npub1|nprofile1)\S+$/i.test(value)) {
    return { kind: 'user', user: value, hex: toHexPubkey(value) };
  }
  if (/^[0-9a-f]{64}$/i.test(value)) {
    return { kind: 'user', user: value.toLowerCase(), hex: value.toLowerCase() };
  }
  // NIP-05: `name@domain`, or the bare domain that stands for `_@domain`.
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || /^[\w.-]+\.[a-z]{2,}$/i.test(value)) {
    return { kind: 'user', user: value, hex: null };
  }
  // One tag alone. Several, or a tag among words, is a full-text query.
  if (/^[#＃][^\s#＃]+$/.test(value)) {
    return { kind: 'tag', tag: value.slice(1).toLowerCase() };
  }
  return { kind: 'text', text: value };
}
