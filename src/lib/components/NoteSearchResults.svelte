<script lang="ts">
/**
 * The timeline cannot search, so it is handed the ids of hits already put in its
 * cache: the upstreams it would otherwise ask hold only a few of them.
 */
import { cacheRelay } from '../cacheRelay.svelte';
import { SEARCH_LIMIT, searchNotes } from '../noteSearch';
import TimelineEmbed from './TimelineEmbed.svelte';

let { text }: { text: string } = $props();

let ids = $state<string[] | null>(null);
let error = $state<string | null>(null);

$effect(() => {
  // The hits are stored through the relay, so there has to be one.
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
  <p class="empty" role="status">
    見つかりませんでした。語を短くするか、bridged:true を足して他の SNS からの転送も含めると見つかることがあります。
  </p>
{:else}
  <TimelineEmbed filters={[{ kinds: [1], ids, limit: ids.length }]} />
  {#if ids.length === SEARCH_LIMIT}
    <p class="empty">関連度の高い {SEARCH_LIMIT} 件までを新しい順に並べています。語を足すと絞り込めます。</p>
  {/if}
{/if}
