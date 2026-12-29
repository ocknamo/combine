import { beforeEach, describe, expect, it, vi } from 'vitest';

const ME = 'c'.repeat(64);
const ID = 'a'.repeat(64);
const AUTHOR = 'b'.repeat(64);

const auth = {
  pubkey: null as string | null,
  signEvent: vi.fn(async (event: Record<string, unknown>) => ({ ...event, sig: 'signed' })),
};
const show = vi.fn();
const openZapDialog = vi.fn();

vi.mock('./auth.svelte', () => ({ auth }));
vi.mock('./toast.svelte', () => ({ toast: { show } }));
vi.mock('anyzap', () => ({ openZapDialog }));

const { toNevent, toNpub } = await import('./nip19');
const { zapPost, zapUser } = await import('./zap');

beforeEach(() => {
  vi.clearAllMocks();
  auth.pubkey = ME;
});

describe('zapPost', () => {
  it('names the post with its author and hands over the event of the card', async () => {
    const event = { id: ID, pubkey: AUTHOR, kind: 1 };
    await zapPost({ id: ID, pubkey: AUTHOR, kind: 1 }, event);

    expect(openZapDialog).toHaveBeenCalledWith(
      expect.objectContaining({ target: toNevent(ID, { author: AUTHOR }), event })
    );
  });

  it('passes on a reference that is not a hex id as it came', async () => {
    await zapPost({ id: 'note1abc', pubkey: null, kind: 1 });

    expect(openZapDialog).toHaveBeenCalledWith(expect.objectContaining({ target: 'note1abc' }));
  });

  it('signs with the account combine is logged in as', async () => {
    await zapPost({ id: ID, pubkey: AUTHOR, kind: 1 });
    const { signer } = openZapDialog.mock.calls[0][0];
    const request = { kind: 9734, content: '', tags: [], created_at: 1700000000 };

    expect(signer.pubkey).toBe(ME);
    expect(await signer.signEvent(request)).toEqual({ ...request, pubkey: ME, sig: 'signed' });
  });

  it('asks for a login instead of opening when there is none', async () => {
    auth.pubkey = null;
    await zapPost({ id: ID, pubkey: AUTHOR, kind: 1 });

    expect(openZapDialog).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith('Zap するにはログインが必要です。', 'error');
  });

  it('says so when the dialog refuses the target', async () => {
    openZapDialog.mockImplementationOnce(() => {
      throw new Error('Unsupported identifier');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await zapPost({ id: 'nope', pubkey: null, kind: 1 });

    expect(show).toHaveBeenCalledWith('Zap の画面を開けませんでした', 'error');
  });
});

describe('zapUser', () => {
  it('names the person by npub', async () => {
    await zapUser(AUTHOR);

    expect(openZapDialog).toHaveBeenCalledWith(
      expect.objectContaining({ target: toNpub(AUTHOR), event: undefined })
    );
  });
});
