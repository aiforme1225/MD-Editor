<!--
  快速切換（Ctrl+O，規格書 F-UI-5）：依檔名、路徑、別名模糊搜尋（含中文），最近開過的排前面。
  - ↑↓ 選擇、Enter 開啟、Ctrl+Enter 在新分頁開啟、Esc 關閉
  - 找不到符合的筆記時，Enter 開啟一篇新筆記（同 F-LINK-3：開始輸入才在 Drive 建立檔案）
  - 中文輸入法選字中按的 Enter、方向鍵是給輸入法用的，不處理（F-ED-6）
  排序見 switcher.ts；這個元件本身不呼叫 Drive。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { FilePlus, Search } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { folderOf, stripMd, type VaultFile } from '../vault/resolve';
  import { rankSwitcher, switcherKey, type SwitcherItem } from './switcher';

  let {
    files,
    aliases,
    recent,
    onopen,
    oncreate,
    onclose,
    label = t('快速切換'),
    placeholder = t('輸入筆記名稱、路徑或別名'),
  }: {
    files: readonly VaultFile[];
    aliases: readonly { file: VaultFile; alias: string }[];
    recent: readonly string[];
    onopen: (file: VaultFile, newTab: boolean) => void;
    /** 用輸入的文字當檔名開新筆記；名稱有問題時回傳原因 */
    oncreate: (name: string) => string | null;
    onclose: () => void;
    /** 對話框的名稱與輸入框提示（插入範本時共用這個元件） */
    label?: string;
    placeholder?: string;
  } = $props();

  let query = $state('');
  let selected = $state(0);
  let createError = $state('');
  let input = $state<HTMLInputElement | null>(null);
  let list = $state<HTMLUListElement | null>(null);

  const items: SwitcherItem[] = $derived(rankSwitcher(files, aliases, recent, query));
  /** 找不到時多一個「建立新筆記」的選項 */
  const canCreate = $derived(query.trim() !== '' && items.length === 0);

  onMount(() => input?.focus());

  $effect(() => {
    // 搜尋文字改變：選回第一個、清掉錯誤
    void query;
    selected = 0;
    createError = '';
  });

  function choose(index: number, newTab: boolean) {
    const item = items[index];
    if (item) {
      onopen(item.file, newTab);
      return;
    }
    if (canCreate) {
      const problem = oncreate(query.trim());
      if (problem) createError = problem;
    }
  }

  function onKey(event: KeyboardEvent) {
    if (event.isComposing) return;
    const count = items.length;
    if (event.key === 'ArrowDown' && count > 0) {
      event.preventDefault();
      selected = (selected + 1) % count;
      scrollSelected();
    } else if (event.key === 'ArrowUp' && count > 0) {
      event.preventDefault();
      selected = (selected - 1 + count) % count;
      scrollSelected();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(selected, event.ctrlKey || event.metaKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onclose();
    }
  }

  function scrollSelected() {
    queueMicrotask(() => list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
  }
</script>

<!-- 點背景關閉 -->
<div class="backdrop" role="presentation" onmousedown={(event) => event.target === event.currentTarget && onclose()}>
  <div class="switcher" role="dialog" aria-modal="true" aria-label={label}>
    <label class="search">
      <Search size={16} strokeWidth={1.75} aria-hidden="true" />
      <input
        bind:this={input}
        bind:value={query}
        {placeholder}
        aria-label={placeholder}
        aria-controls="switcher-results"
        aria-activedescendant={items.length > 0 ? `switcher-item-${selected}` : undefined}
        role="combobox"
        aria-expanded="true"
        autocomplete="off"
        spellcheck="false"
        onkeydown={onKey}
      />
    </label>

    <ul bind:this={list} id="switcher-results" role="listbox" aria-label={t('符合的筆記')}>
      {#each items as item, index (switcherKey(item))}
        <li
          id="switcher-item-{index}"
          role="option"
          aria-selected={index === selected}
          class:on={index === selected}
          onmousemove={() => (selected = index)}
          onmousedown={(event) => {
            event.preventDefault();
            choose(index, event.ctrlKey || event.metaKey);
          }}
        >
          <span class="name">{item.alias ?? stripMd(item.file.name)}</span>
          <span class="path">{item.alias ? t('別名 → {0}', stripMd(item.file.path)) : folderOf(item.file.path)}</span>
        </li>
      {/each}
      {#if canCreate}
        <li role="option" aria-selected="true" class="on create" onmousedown={(event) => (event.preventDefault(), choose(0, false))}>
          <FilePlus size={16} strokeWidth={1.75} aria-hidden="true" />
          <span class="name">{t('建立新筆記「{0}」', query.trim())}</span>
          <span class="path">{t('開始輸入內容後才會在 Drive 建立')}</span>
        </li>
      {:else if items.length === 0}
        <li class="empty">{t('這個 vault 還沒有筆記')}</li>
      {/if}
    </ul>
    {#if createError}<p class="error" role="alert">{createError}</p>{/if}

    <footer>
      <span><kbd>↑</kbd><kbd>↓</kbd> {t('選擇')}</span>
      <span><kbd>Enter</kbd> {t('開啟')}</span>
      <span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> {t('在新分頁開啟')}</span>
      <span><kbd>Esc</kbd> {t('關閉')}</span>
    </footer>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 30;
    display: grid;
    align-items: start;
    justify-items: center;
    padding-top: 12vh;
    background: var(--scrim-light);
  }

  .switcher {
    display: flex;
    flex-direction: column;
    width: min(36rem, calc(100vw - 32px));
    max-height: 70vh;
    overflow: hidden;
    border: 1px solid var(--background-modifier-border);
    border-radius: 8px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
  }

  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 10px;
    padding: 6px 10px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    color: var(--text-muted);
  }

  .search:focus-within {
    border-color: var(--interactive-accent);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.9375rem;
  }

  ul {
    flex: 1;
    margin: 0;
    padding: 0 6px 6px;
    overflow: auto;
    list-style: none;
  }

  li {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 4px;
    font-size: 0.875rem;
    cursor: pointer;
  }

  li.on {
    background: var(--background-modifier-hover);
  }

  li.create {
    align-items: center;
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .path {
    flex: none;
    max-width: 50%;
    margin-left: auto;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 0.8125rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .empty {
    color: var(--text-muted);
    cursor: default;
  }

  .error {
    margin: 0 16px 8px;
    color: var(--status-danger);
    font-size: 0.8125rem;
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    padding: 6px 14px;
    border-top: 1px solid var(--background-modifier-border);
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  kbd {
    padding: 0 4px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 3px;
    font-family: var(--font-interface);
    font-size: 0.75rem;
  }

  /* 觸控裝置（手機、平板）：每一列至少 44px 高（手指的建議點擊尺寸），不容易點到隔壁那一列；用滑鼠時維持原本的密度 */
  @media (pointer: coarse) {
    li {
      min-height: 44px;
    }
  }

  /*
   * 手機：貼在畫面上方，高度不超過「看得到的畫面」（扣掉螢幕鍵盤，見 mobile.ts），
   * 輸入時清單底部不會被鍵盤蓋住；手機沒有實體鍵盤，不顯示底部的按鍵說明
   */
  @media (max-width: 600px) {
    .backdrop {
      padding: calc(var(--viewport-top, 0px) + env(safe-area-inset-top) + 8px) 8px 0;
    }

    .switcher {
      width: 100%;
      max-height: calc(var(--viewport-height, 100dvh) - env(safe-area-inset-top) - 16px);
    }

    footer {
      display: none;
    }
  }
</style>
