<script lang="ts">
import { postPath } from '../postRef';
import { router } from '../router.svelte';
import { parseSearchQuery, type SearchQuery } from '../searchQuery';
import NoteSearchResults from './NoteSearchResults.svelte';
import ProfileCard from './ProfileCard.svelte';
import TimelineEmbed from './TimelineEmbed.svelte';

let query = $state('');
let result = $state<Exclude<SearchQuery, { kind: 'post' }> | null>(null);

function search(event: SubmitEvent) {
  event.preventDefault();
  const parsed = parseSearchQuery(query);
  // Its own page, so it can be linked to and come back from.
  if (parsed?.kind === 'post') {
    router.go(postPath(parsed.ref));
    return;
  }
  result = parsed;
}
</script>

<section>
  <form onsubmit={search}>
    <input
      type="search"
      bind:value={query}
      placeholder="キーワード、#タグ、npub、note1、NIP-05 で検索"
      aria-label="検索"
    />
    <button type="submit" class="primary">検索</button>
  </form>

  {#if result}
    {#if result.kind === 'tag'}
      <h2>#{result.tag}</h2>
      <TimelineEmbed filters={[{ kinds: [1], '#t': [result.tag], limit: 30 }]} />
    {:else if result.kind === 'text'}
      <h2>「{result.text}」の検索結果</h2>
      <!-- Every submit is a new object, so repeating a failed search retries it. -->
      {#key result}
        <NoteSearchResults text={result.text} />
      {/key}
    {:else}
      <!-- Keyed on the person, not on the bound `query`: typing the next
           search must not disturb the result on screen. -->
      <ProfileCard user={result.user} display="card" />
      {#if result.hex}
        <h2>投稿</h2>
        <TimelineEmbed filters={[{ kinds: [1], authors: [result.hex], limit: 30 }]} />
      {/if}
    {/if}
  {:else}
    <p class="empty">
      キーワードで投稿を全文検索します（空白で区切ると、すべての語を含む投稿）。<br />
      #ハッシュタグ、npub / nprofile / note1 / nevent1 / naddr1 / NIP-05 アドレスも入力できます。
    </p>
  {/if}
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  form {
    display: flex;
    gap: 0.5rem;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
    position: sticky;
    top: 3.1rem;
    background: var(--bg);
  }

  h2 {
    font-size: 1rem;
    margin: 0.5rem 1rem 0;
    color: var(--gold-strong);
    overflow-wrap: anywhere;
  }
</style>
