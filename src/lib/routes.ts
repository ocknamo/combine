/**
 * The app's URL vocabulary, kept apart from the router itself.
 *
 * `router.svelte.ts` reads `location` and subscribes to `hashchange` at module
 * scope, so importing it from a test would throw — the suite runs in node with
 * no DOM. Parsing is the part worth testing, so it lives here where a test can
 * reach it.
 */

export type RouteName =
  | 'home'
  | 'search'
  | 'compose'
  | 'notifications'
  | 'profile'
  | 'profile-edit'
  | 'user'
  | 'post';

export interface Route {
  name: RouteName;
  /**
   * Identifier for the `user` route (npub / hex) and the `post` route; what was
   * searched for, on the `search` route.
   */
  param?: string;
}

/** A hand-edited URL can hold a stray `%`, which must not keep the app from starting. */
function decodeParam(param: string): string {
  try {
    return decodeURIComponent(param);
  } catch {
    return param;
  }
}

/**
 * Read a route out of a location hash (with or without the leading `#`).
 *
 * Only two segments are recognised, so an identifier must not contain a `/` —
 * hex and bech32 never do, and a search is percent-encoded. Anything
 * unrecognised, and a `user` or `post` with no parameter, falls back to home.
 */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const [head, param] = path.split('/');
  switch (head) {
    case 'search':
      return param ? { name: 'search', param: decodeParam(param) } : { name: 'search' };
    case 'compose':
      return { name: 'compose' };
    case 'notifications':
      return { name: 'notifications' };
    case 'profile':
      return param === 'edit' ? { name: 'profile-edit' } : { name: 'profile' };
    case 'user':
      return param ? { name: 'user', param: decodeParam(param) } : { name: 'home' };
    case 'post':
      return param ? { name: 'post', param: decodeParam(param) } : { name: 'home' };
    default:
      return { name: 'home' };
  }
}
