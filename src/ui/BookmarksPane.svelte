<!--
  書籤分頁（規格書 F-PLUG-6）：列出 Obsidian 的書籤（`.obsidian/bookmarks.json`），**只能看、不能新增或刪除**。
  - 筆記：點了開啟（有標題或區塊時跳到那裡），Ctrl＋點擊或中鍵在新分頁開啟；找不到的筆記淡色顯示、不能點
  - 資料夾：在檔案樹展開；搜尋：帶入全文搜尋；網址：新分頁開啟；群組：可以收合
  - 其他類型（例如關係圖）列出但不能點，滑鼠停留說明原因
  只讀資料、呼叫上層傳進來的動作，不碰 Drive。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { Bookmark as BookmarkIcon, ChevronRight, FileText, Folder, Globe, Search } from '@lucide/svelte';
  import { type Bookmark, bookmarkLabel } from '../vault/bookmarks';
  import type { VaultFile } from '../vault/resolve';
  import type { Jump } from './routes';
  import { roving } from './roving';

  let {
    items,
    status,
    files,
    onopenfile,
    onfolder,
    onsearch,
  }: {
    items: readonly Bookmark[];
    /** loading＝第一次讀取中、ready、error＝讀不到 */
    status: 'loading' | 'ready' | 'error';
    files: readonly VaultFile[];
    onopenfile: (file: VaultFile, jump: Jump | null, newTab: boolean) => void;
    onfolder: (path: string) => void;
    onsearch: (query: string) => void;
  } = $props();

  /** 收起來的群組（用在清單中的位置當代號，例如 0/2） */
  let collapsed = $state<Set<string>>(new Set());

  /** 路徑 → 檔案（比照 Obsidian：完整路徑、大小寫相同才算） */
  const byPath = $derived(new Map(files.map((file) => [file.path.normalize('NFC'), file])));
  const findFile = (path: string) => byPath.get(path.normalize('NFC')) ?? null;

  function toggleGroup(key: string) {
    const next = new Set(collapsed);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    collapsed = next;
  }

  function openFile(event: MouseEvent, file: VaultFile, bookmark: Extract<Bookmark, { kind: 'file' }>) {
    const jump = bookmark.heading || bookmark.block ? { heading: bookmark.heading, block: bookmark.block } : null;
    onopenfile(file, jump, event.ctrlKey || event.metaKey || event.button === 1);
  }

  const OTHER_HINT = t('這種書籤（例如關係圖）只能在 Obsidian 使用');
</script>

<div class="pane">
  <div class="head">
    <span>{t('書籤')}</span>
    <span class="hint" title={t('書籤存在 Obsidian 的設定裡，MD-Editor 只讀不寫；要新增、刪除或排序請在 Obsidian 操作')}>{t('在 Obsidian 管理')}</span>
  </div>
  <div class="list" role="tree" aria-label={t('書籤')} use:roving={{ selector: '.row:not([disabled])', orientation: 'vertical' }}>
    {#if status === 'loading' && items.length === 0}
      <p class="empty">{t('正在讀取書籤…')}</p>
    {:else if status === 'error' && items.length === 0}
      <p class="empty">{t('讀取書籤失敗，切回這個分頁時會再試一次。')}</p>
    {:else if items.length === 0}
      <p class="empty">{t('還沒有書籤。在 Obsidian 加入書籤後會顯示在這裡。')}</p>
    {:else}
      {@render list(items, '', 0)}
    {/if}
  </div>
</div>

{#snippet list(entries: readonly Bookmark[], prefix: string, depth: number)}
  {#each entries as bookmark, index (prefix + index)}
    {@const key = prefix + index}
    {@const indent = `${8 + depth * 14}px`}
    {#if bookmark.kind === 'group'}
      <button type="button" class="row group" role="treeitem" aria-selected="false" aria-expanded={!collapsed.has(key)} style:padding-left={indent} onclick={() => toggleGroup(key)}>
        <span class="chevron" class:open={!collapsed.has(key)}><ChevronRight size={14} aria-hidden="true" /></span>
        <span class="label">{bookmarkLabel(bookmark)}</span>
      </button>
      {#if !collapsed.has(key)}
        {@render list(bookmark.items, `${key}/`, depth + 1)}
      {/if}
    {:else if bookmark.kind === 'file'}
      {@const file = findFile(bookmark.path)}
      {#if file}
        <button
          type="button"
          class="row"
          role="treeitem"
          aria-selected="false"
          style:padding-left={indent}
          title={t('{0}（Ctrl＋點擊在新分頁開啟）', bookmark.path)}
          onclick={(event) => openFile(event, file, bookmark)}
          onauxclick={(event) => event.button === 1 && openFile(event, file, bookmark)}
          onmousedown={(event) => event.button === 1 && event.preventDefault()}
        >
          <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
          <span class="label">{bookmarkLabel(bookmark)}</span>
        </button>
      {:else}
        <button type="button" class="row missing" role="treeitem" aria-selected="false" style:padding-left={indent} disabled title={t('找不到「{0}」（可能已改名、移動或刪除）', bookmark.path)}>
          <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
          <span class="label">{bookmarkLabel(bookmark)}</span>
          <span class="note">{t('找不到')}</span>
        </button>
      {/if}
    {:else if bookmark.kind === 'folder'}
      <button type="button" class="row" role="treeitem" aria-selected="false" style:padding-left={indent} title={t('在檔案樹顯示「{0}」', bookmark.path)} onclick={() => onfolder(bookmark.path)}>
        <Folder size={14} strokeWidth={1.75} aria-hidden="true" />
        <span class="label">{bookmarkLabel(bookmark)}</span>
      </button>
    {:else if bookmark.kind === 'search'}
      <button type="button" class="row" role="treeitem" aria-selected="false" style:padding-left={indent} title={t('全文搜尋「{0}」（搜尋語法和 Obsidian 不完全相同）', bookmark.query)} onclick={() => onsearch(bookmark.query)}>
        <Search size={14} strokeWidth={1.75} aria-hidden="true" />
        <span class="label">{bookmarkLabel(bookmark)}</span>
      </button>
    {:else if bookmark.kind === 'url'}
      <button type="button" class="row" role="treeitem" aria-selected="false" style:padding-left={indent} title={t('在新分頁開啟 {0}', bookmark.url)} onclick={() => window.open(bookmark.url, '_blank', 'noopener,noreferrer')}>
        <Globe size={14} strokeWidth={1.75} aria-hidden="true" />
        <span class="label">{bookmarkLabel(bookmark)}</span>
      </button>
    {:else}
      <button type="button" class="row missing" role="treeitem" aria-selected="false" style:padding-left={indent} disabled title={OTHER_HINT}>
        <BookmarkIcon size={14} strokeWidth={1.75} aria-hidden="true" />
        <span class="label">{bookmarkLabel(bookmark)}</span>
        <span class="note">{t('只能在 Obsidian 使用')}</span>
      </button>
    {/if}
  {/each}
{/snippet}

<style>
  .pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px 4px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .hint {
    color: var(--text-faint);
    font-size: 0.75rem;
    font-weight: 400;
    cursor: help;
  }

  .list {
    flex: 1;
    overflow: auto;
    padding: 2px 6px 24px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-height: 26px;
    padding-right: 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }

  .row > :global(svg) {
    flex: none;
    color: var(--text-muted);
  }

  .row:hover:not([disabled]) {
    background: var(--background-modifier-hover);
  }

  .row:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: -2px;
  }

  .row.group {
    color: var(--text-muted);
    font-weight: 600;
  }

  /* 找不到的筆記、只能在 Obsidian 用的書籤：淡色、不能點 */
  .row.missing {
    color: var(--text-faint);
    cursor: default;
  }

  .label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .note {
    margin-left: auto;
    padding-left: 8px;
    color: var(--text-faint);
    font-size: 0.75rem;
  }

  .chevron {
    display: inline-grid;
    place-items: center;
    flex: none;
    color: var(--text-faint);
    transition: transform 150ms ease-out;
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  @media (prefers-reduced-motion: reduce) {
    .chevron {
      transition: none;
    }
  }

  .empty {
    margin: 8px 6px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.6;
  }

  /* 觸控裝置（手機、平板）：每一列至少 44px 高（手指的建議點擊尺寸），不容易點到隔壁那一列；用滑鼠時維持原本的密度 */
  @media (pointer: coarse) {
    .row {
      min-height: 44px;
    }
  }
</style>
