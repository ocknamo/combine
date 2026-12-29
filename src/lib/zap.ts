/**
 * Zaps (NIP-57), through anyzap's dialog: it finds who gets paid, fetches the
 * invoice from their wallet and shows it. combine names what to zap and signs.
 *
 * The dialog talks to relays itself, around the in-page cache: a receipt goes to
 * the relays the recipient reads from, so that is where it has to be awaited.
 */
import type { SignedEvent } from 'anyzap';
import { auth } from './auth.svelte';
import { toNevent, toNpub } from './nip19';
import type { PostTarget } from './postRef';
import { toast } from './toast.svelte';

/** `--gold` in `app.css`; the dialog takes only a literal hex. */
const BUTTON_COLOR = '#a08433';

async function openZap(target: string, event?: unknown): Promise<void> {
  const pubkey = auth.pubkey;
  if (!pubkey) {
    toast.show('Zap するにはログインが必要です。', 'error');
    return;
  }

  try {
    // On demand: it is larger than combine's own code, and most visits never zap.
    const { openZapDialog } = await import('anyzap');
    openZapDialog({
      target,
      // Checked by the dialog, which ignores one that is not the target.
      event: event as SignedEvent | undefined,
      lang: 'ja',
      color: BUTTON_COLOR,
      // Also turns off the dialog's own login, which would be a second account.
      signer: {
        pubkey,
        signEvent: async (request) => (await auth.signEvent({ ...request, pubkey })) as SignedEvent,
      },
    });
  } catch (err) {
    console.error('[combine] zap dialog failed:', err);
    toast.show('Zap の画面を開けませんでした', 'error');
  }
}

/**
 * Zap a post. `event` is the card's own, which saves looking the post up: one
 * the dialog cannot find on its relays cannot be zapped.
 */
export function zapPost(target: PostTarget, event?: unknown): Promise<void> {
  // The author leads the dialog to the relays they write to, for when the card
  // is a notification and `event` is not the post.
  return openZap(toNevent(target.id, { author: target.pubkey }) ?? target.id, event);
}

export function zapUser(hexPubkey: string): Promise<void> {
  return openZap(toNpub(hexPubkey) ?? hexPubkey);
}
