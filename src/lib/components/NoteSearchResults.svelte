<script lang="ts">
/**
 * Full-text hits, drawn by the same timeline as every other list.
 *
 * The timeline cannot search, so it is handed the ids of hits already put in
 * its cache: old posts are often gone from the upstreams it would ask.
 */
import { cacheRelay } from '../cacheRelay.svelte';
import { SEARCH_LIMIT, searchNotes } from '../noteSearch';
import TimelineEmbed from './TimelineEmbed.svelte';

let { text }: { text: string } = $props();

let ids = $state<string[] | null>(null);
let error = $state<string | null>(null);

$effect(() => {
  // Not before the relay the hits are stored through is known.
  if (!cacheRelay.resolved) return;
  const controller = new AbortController();
  const { signal } = controller;
  ids = null;
  error = null;
  searchNotes(text, { signal })
    .then(async (notes) => {
      await cacheRelay.seed(notes);
      if (!signal.aborted) ids = notes.map((note) => note.id);
    })
    .catch((err: unknown) => {
      if (!signal.aborted) error = err instanceof Error ? err.message : String(err);
    });
  return () => controller.abort();
});
</script>

{#if error}
  <p class="empty" role="alert">{error}</p>
{:else if !ids}
  <p class="empty" role="status">検索中…</p>
{:else if ids.length === 0}
  <p class="empty" role="status">見つかりませんでした。語を短くすると見つかることがあります。</p>
{:else}
  {#if ids.length >= SEARCH_LIMIT}
    <!-- The timeline sorts by date, so say what was left out. -->
    <p class="note">関連度の高い {SEARCH_LIMIT} 件を新しい順に並べています。語を足すと絞り込めます。</p>
  {/if}
  <TimelineEmbed filters={[{ kinds: [1], ids, limit: ids.length }]} />
{/if}

<style>
  .note {
    margin: 0 1rem;
    font-size: 0.85rem;
    color: var(--text-muted);
  }
</style>
