<!--
  左側欄的「搜尋」分頁（規格書 F-UI-6，Ctrl+Shift+F）：搜尋所有筆記的檔名與內容。
  輸入停 150ms 後才搜尋（中文輸入法選字中不搜尋），結果顯示筆記名稱與符合的片段，關鍵字反白。
  點片段：開啟那篇並跳到那一行；Ctrl＋點擊或中鍵在新分頁開啟。搜尋邏輯見 index/search.ts；這個元件不呼叫 Drive。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { Search, X } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { isEmptyQuery, parseQuery, type SearchResult, searchNotes, segments } from '../index/search';
  import type { NoteMeta } from '../index/parse';
  import { folderOf, stripMd, type VaultFile } from '../vault/resolve';

  let {
    files,
    contents,
    metas,
    query = $bindable(''),
    focusToken,
    onopen,
  }: {
    files: readonly VaultFile[];
    /** 筆記內容；還在讀取時是 null */
    contents: ReadonlyMap<string, string> | null;
    metas: ReadonlyMap<string, { meta: NoteMeta }>;
    /** 搜尋文字（切換筆記時由上層保留） */
    query?: string;
    /** 每次按 Ctrl+Shift+F 會變，用來把焦點移到搜尋框 */
    focusToken: number;
    onopen: (file: VaultFile, line: number | null, newTab: boolean) => void;
  } = $props();

  let input = $state<HTMLInputElement | null>(null);
  let composing = $state(false);
  /** 實際用來搜尋的文字（打字停一下才更新） */
  let active = $state('');
  let timer: ReturnType<typeof setTimeout> | null = null;

  onMount(() => {
    active = query;
    return () => {
      if (timer) clearTimeout(timer);
    };
  });

  $effect(() => {
    void focusToken;
    input?.focus();
    input?.select();
  });

  $effect(() => {
    const value = query;
    if (composing) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => (active = value), 150);
  });

  const parsed = $derived(parseQuery(active));
  const results: SearchResult[] = $derived(contents ? searchNotes(parsed, files, contents, metas) : []);

  function click(event: MouseEvent, file: VaultFile, line: number | null) {
    onopen(file, line, event.ctrlKey || event.metaKey);
  }

  function aux(event: MouseEvent, file: VaultFile, line: number | null) {
    if (event.button !== 1) return;
    event.preventDefault();
    onopen(file, line, true);
  }
</script>

<div class="pane">
  <label class="search-box">
    <Search size={16} strokeWidth={1.75} aria-hidden="true" />
    <input
      bind:this={input}
      bind:value={query}
      placeholder={t('搜尋所有筆記')}
      aria-label={t('搜尋所有筆記')}
      spellcheck="false"
      autocomplete="off"
      oncompositionstart={() => (composing = true)}
      oncompositionend={() => (composing = false)}
      onkeydown={(event) => {
        if (event.key === 'Escape' && !event.isComposing) query = '';
      }}
    />
    {#if query}
      <button type="button" class="clear" aria-label={t('清除搜尋文字')} title={t('清除')} onclick={() => ((query = ''), input?.focus())}>
        <X size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    {/if}
  </label>
  <p class="hint">{t('可以用')} <code>{t('tag:#標籤')}</code>{t('、')}<code>{t('path:資料夾')}</code>{t('、')}<code>{t('"完整詞組"')}</code></p>

  <div class="results" aria-live="polite">
    {#if isEmptyQuery(parsed)}
      <!-- 沒有輸入：不顯示結果 -->
    {:else if !contents}
      <p class="status">{t('正在讀取筆記內容…')}</p>
    {:else if results.length === 0}
      <p class="status">{t('找不到符合的筆記。')}</p>
    {:else}
      <p class="status">{results.length >= 100 ? t('超過 100 篇，只列出前 100 篇') : t('{0} 篇筆記', results.length)}</p>
      {#each results as result (result.file.id)}
        <div class="result">
          <button
            type="button"
            class="title"
            title={result.file.path}
            onclick={(event) => click(event, result.file, null)}
            onauxclick={(event) => aux(event, result.file, null)}
            onmousedown={(event) => event.button === 1 && event.preventDefault()}
          >
            <span class="name">{stripMd(result.file.name)}</span>
            {#if folderOf(result.file.path)}<span class="folder">{folderOf(result.file.path)}</span>{/if}
          </button>
          {#each result.snippets as snippet (snippet.line)}
            <button
              type="button"
              class="snippet"
              onclick={(event) => click(event, result.file, snippet.line)}
              onauxclick={(event) => aux(event, result.file, snippet.line)}
              onmousedown={(event) => event.button === 1 && event.preventDefault()}
            >
              {#each segments(snippet) as part, index (index)}{#if part.mark}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}
            </button>
          {/each}
          {#if result.count > result.snippets.length}
            <span class="more">{t('還有 {0} 處', result.count - result.snippets.length)}</span>
          {/if}
        </div>
      {/each}
    {/if}
  </div>
</div>

<style>
  .pane {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .search-box {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 10px 8px 4px;
    padding: 5px 8px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-muted);
  }

  .search-box:focus-within {
    border-color: var(--interactive-accent);
  }

  .search-box input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
  }

  .clear {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .clear:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .hint {
    margin: 0 12px 6px;
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  code {
    font-family: var(--font-monospace);
    font-size: 0.75rem;
  }

  .results {
    flex: 1;
    overflow: auto;
    padding: 0 6px 24px;
  }

  .status {
    margin: 8px 8px 4px;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .result {
    margin-bottom: 8px;
  }

  .title,
  .snippet {
    display: block;
    width: 100%;
    border: 0;
    border-radius: 4px;
    background: transparent;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .title {
    display: flex;
    align-items: baseline;
    gap: 6px;
    padding: 4px 8px;
    color: var(--text-normal);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .folder {
    flex: none;
    max-width: 45%;
    margin-left: auto;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 0.75rem;
    font-weight: 400;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .snippet {
    padding: 3px 8px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .title:hover,
  .snippet:hover {
    background: var(--background-modifier-hover);
  }

  mark {
    border-radius: 2px;
    background: var(--text-highlight-bg);
    color: var(--text-normal);
  }

  .more {
    display: block;
    padding: 0 8px;
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  /* 觸控裝置（手機、平板）：每一列至少 44px 高（手指的建議點擊尺寸），不容易點到隔壁那一列；用滑鼠時維持原本的密度 */
  @media (pointer: coarse) {
    .title {
      min-height: 44px;
    }

    .snippet {
      padding-top: 8px;
      padding-bottom: 8px;
    }

    .clear {
      width: 36px;
      height: 36px;
    }
  }
</style>
