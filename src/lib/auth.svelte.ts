import {
  NosskeyIframeClient,
  NosskeyIframeError,
  type NostrEvent,
  type RelayMap,
} from 'nosskey-iframe';
import { DEFAULT_RELAYS, readRelaysFrom, writeRelaysFrom } from './relays';

const NOSSKEY_IFRAME_URL = 'https://nosskey.app/#/iframe';
const STORAGE_KEY = 'combine:pubkey';

function storedPubkey(): string | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(STORAGE_KEY);
}

/**
 * Login state backed by the Nosskey signing iframe (passkey based NIP-07).
 *
 * The iframe is mounted once into an overlay; nosskey-iframe toggles the
 * iframe's own visibility when user consent is needed, and a MutationObserver
 * mirrors that onto the overlay.
 *
 * The overlay is a modal `<dialog>` because the zap dialog (`zap.ts`) is one:
 * anything else would sit behind it, inert, with the consent out of reach.
 */
class AuthStore {
  pubkey = $state<string | null>(storedPubkey());
  busy = $state(false);
  error = $state<string | null>(null);
  /** True when the user has no passkey yet and must onboard at nosskey.app. */
  needsOnboarding = $state(false);
  /**
   * Relays the views should read from. Starts at {@link DEFAULT_RELAYS} and is
   * replaced with the signed-in user's relays (NIP-07 `getRelays()`) on login.
   */
  relays = $state<string[]>(DEFAULT_RELAYS);

  #client: NosskeyIframeClient | null = null;
  #observer: MutationObserver | null = null;
  #reconciling = false;

  constructor() {
    // Re-check the signing session whenever the user returns to this tab, so an
    // account switch (or logout) performed at nosskey.app is reflected here
    // without a full page reload. See {@link reconcileSession}.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.#onVisibilityChange);
    }
  }

  get loggedIn(): boolean {
    return this.pubkey !== null;
  }

  #getClient(): NosskeyIframeClient {
    if (this.#client) return this.#client;
    const overlay = document.createElement('dialog');
    overlay.className = 'nosskey-overlay';
    document.body.appendChild(overlay);
    const client = new NosskeyIframeClient({
      iframeUrl: NOSSKEY_IFRAME_URL,
      container: overlay,
      theme: 'neutral-light',
      lang: 'auto',
    });
    const mirror = () => {
      const visible = client.iframe.style.display !== 'none';
      if (visible && !overlay.open) overlay.showModal();
      else if (!visible && overlay.open) overlay.close();
    };
    // Only an answer inside the iframe settles the request, so Esc and Android's
    // back must not dismiss it. Browsers let a second Esc past `cancel`; hence `close`.
    overlay.addEventListener('cancel', (event) => event.preventDefault());
    overlay.addEventListener('close', mirror);
    this.#observer = new MutationObserver(mirror);
    this.#observer.observe(client.iframe, { attributes: true, attributeFilter: ['style'] });
    this.#client = client;
    return client;
  }

  async login(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = null;
    this.needsOnboarding = false;
    try {
      const client = this.#getClient();
      await client.ready();
      const pubkey = await client.getPublicKey();
      this.pubkey = pubkey;
      localStorage.setItem(STORAGE_KEY, pubkey);
      // Relay discovery is best-effort and must not block the login result.
      void this.refreshRelays();
    } catch (err) {
      if (err instanceof NosskeyIframeError && err.code === 'NO_KEY') {
        this.needsOnboarding = true;
        this.error = 'パスキーが見つかりません。nosskey.app でパスキーを作成してください。';
      } else if (err instanceof NosskeyIframeError && err.code === 'USER_REJECTED') {
        this.error = 'リクエストが拒否されました。';
      } else {
        this.error = err instanceof Error ? err.message : String(err);
      }
    } finally {
      this.busy = false;
    }
  }

  logout(): void {
    this.pubkey = null;
    this.error = null;
    this.needsOnboarding = false;
    this.relays = DEFAULT_RELAYS;
    localStorage.removeItem(STORAGE_KEY);
  }

  /**
   * Load the signed-in user's relays from the Nosskey iframe (`getRelays()`).
   * Best-effort: keeps the current relays on failure and never prompts the
   * user. Safe to call on startup for a restored session.
   */
  async refreshRelays(): Promise<void> {
    if (!this.pubkey) return;
    try {
      const client = this.#getClient();
      await client.ready();
      this.relays = readRelaysFrom(await client.getRelays());
    } catch {
      // Relay discovery is best-effort; keep whatever relays we already have.
    }
  }

  /**
   * Relays to publish to, read on demand rather than kept in state like
   * {@link relays}: nothing renders from it, and the one caller is a fallback
   * (see `repost.ts`). Best-effort — a failure falls back to the defaults so
   * the publish still has somewhere to go.
   */
  async getWriteRelays(): Promise<string[]> {
    try {
      const client = this.#getClient();
      await client.ready();
      return writeRelaysFrom(await client.getRelays());
    } catch {
      return DEFAULT_RELAYS;
    }
  }

  /**
   * The signed-in user's relay map, straight from the Nosskey iframe (NIP-07
   * `getRelays()`), for the `window.nostr` shim to hand on unchanged.
   *
   * {@link refreshRelays} is the app's own reader and narrows this to the read
   * relays; a NIP-07 caller wants the read/write flags intact. Errors propagate
   * here — a caller asking directly should see the failure.
   */
  async getRelayMap(): Promise<RelayMap> {
    const client = this.#getClient();
    await client.ready();
    return client.getRelays();
  }

  #onVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') void this.reconcileSession();
  };

  /**
   * Re-check which account nosskey.app is signed in as and reconcile it with the
   * local session:
   *  - adopts the new pubkey if the account was switched elsewhere,
   *  - logs out if nosskey.app reports no key (signed out elsewhere).
   *
   * **署名 iframe は作り直さない。** Storage Access のグラントはドキュメント単位
   * なので、作り直すと許可をゼロからやり直すことになり、タブを切り替えるたびに
   * 許可モーダルが出る（iOS Safari で実測）。iframe 側の host が、リクエストを
   * 受ける直前にストレージから current アカウントを読み直すため、生かしたまま
   * でも別タブでの切り替えを拾える。ログアウトも同じ経路で伝わる（読み直しの
   * 結果が空なら iframe 側も current を手放し、NO_KEY が返る）。
   *
   * Best-effort and silent: transient errors keep the current session, and it
   * does nothing while signed out (a fresh {@link login} handles that case).
   */
  async reconcileSession(): Promise<void> {
    if (!this.loggedIn || this.busy || this.#reconciling) return;
    this.#reconciling = true;
    try {
      const client = this.#getClient();
      await client.ready();
      const pubkey = await client.getPublicKey();
      if (pubkey !== this.pubkey) {
        this.pubkey = pubkey;
        localStorage.setItem(STORAGE_KEY, pubkey);
        this.error = null;
        this.needsOnboarding = false;
        void this.refreshRelays();
      }
    } catch (err) {
      // NO_KEY means the user signed out at nosskey.app; drop our session too.
      // Other errors (timeout, network) are transient — keep what we have.
      if (err instanceof NosskeyIframeError && err.code === 'NO_KEY') {
        this.logout();
      }
    } finally {
      this.#reconciling = false;
    }
  }

  /** Sign an event via the Nosskey iframe (shows its consent dialog). */
  async signEvent(event: NostrEvent): Promise<NostrEvent> {
    const client = this.#getClient();
    await client.ready();
    return client.signEvent(event);
  }
}

export const auth = new AuthStore();
