<!--
  選擇視窗（規格書 F-OPEN-10、F-OPEN-6、F-VAULT-4）：首頁的「開啟 vault…」「開啟筆記…」與狀態列的「指定 vault…」共用。
  - mode="vault"：只能選資料夾；有 .obsidian 的資料夾標上「vault」，可以直接開啟；
    選了沒有 .obsidian 的資料夾，先在視窗裡確認「會用預設的連結規則」
  - mode="note"：點進資料夾找 .md 筆記，也可以用檔名搜尋
  起點分成「我的雲端硬碟」與「與我共用」。資料來源只經過 drive/picker.ts 的 DriveBrowser（全部唯讀），
  日後改用 Google Picker 時換掉那一層即可（R3）。
  用瀏覽器原生的 <dialog>（showModal）：焦點留在視窗內、後面的頁面不能操作、Esc 關閉，關閉後焦點回到原本的按鈕。
-->
<script lang="ts">
  import { dateLocale, t } from '../i18n';
  import { ChevronRight, FileText, Folder, FolderOpen, LoaderCircle, Search, Vault, X } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import type { DriveBrowser, FolderCrumb, PickerEntry } from '../drive/picker';
  import { roving } from './roving';

  let {
    mode,
    browser,
    start = null,
    hint = '',
    onpickvault = () => null,
    onpicknote = () => undefined,
    onclose,
  }: {
    mode: 'vault' | 'note';
    browser: DriveBrowser;
    /** 一開始停在哪個資料夾（從最上層到那個資料夾的路徑）；沒給就從「我的雲端硬碟」開始 */
    start?: FolderCrumb[] | null;
    /** 標題下方的說明（例如手動指定 vault 時：要選這篇筆記的上層資料夾） */
    hint?: string;
    /** 選好 vault 資料夾；回傳錯誤訊息時留在視窗裡顯示（例如選的不是筆記的上層資料夾） */
    onpickvault?: (folder: FolderCrumb, hasObsidian: boolean) => string | null | Promise<string | null>;
    onpicknote?: (note: PickerEntry) => void;
    onclose: () => void;
  } = $props();

  const MY_DRIVE: FolderCrumb = { id: 'root', name: t('我的雲端硬碟') };

  /** 起點：mine＝我的雲端硬碟（可以點進資料夾）、shared＝與我共用（最上層是共用清單，不是資料夾） */
  let source = $state<'mine' | 'shared'>('mine');
  /** 目前的路徑；與我共用的最上層是空陣列 */
  let path = $state.raw<FolderCrumb[]>([MY_DRIVE]);
  let entries = $state.raw<PickerEntry[]>([]);
  let loading = $state(true);
  let error = $state('');
  /** 檔名搜尋（只有選筆記時） */
  let query = $state('');
  let searching = $state(false);
  /** 沒有 .obsidian 的資料夾：等使用者確認 */
  let confirming = $state.raw<FolderCrumb | null>(null);
  let picking = $state(false);
  let pickError = $state('');
  let panel = $state<HTMLDialogElement | null>(null);
  /** 每次換資料夾加 1：慢的請求回來時，如果已經換到別的資料夾就丟掉 */
  let request = 0;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  const current = $derived(path.at(-1) ?? null);
  const title = $derived(mode === 'vault' ? t('開啟 vault') : t('開啟筆記'));
  /** 選 vault 時只列出資料夾 */
  const shown = $derived(mode === 'vault' ? entries.filter((entry) => entry.kind === 'folder') : entries);

  onMount(() => {
    // 起點的路徑在 onMount 才讀，之後換資料夾不會被 props 蓋掉
    if (start && start.length > 0) path = start;
    void load();
    // 記下打開視窗的按鈕：視窗是直接從頁面移除（不是呼叫 close()），瀏覽器不會自動把焦點還回去
    const opener = document.activeElement;
    panel?.showModal();
    return () => {
      if (searchTimer) clearTimeout(searchTimer);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  });

  /** 讀取目前的資料夾（或與我共用的清單） */
  async function load() {
    // 換資料夾、換來源時，取消還在等待的搜尋（否則 300ms 後搜尋結果會蓋掉這裡的清單）
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = null;
    const id = ++request;
    loading = true;
    error = '';
    pickError = '';
    confirming = null;
    try {
      const folder = current;
      const list = folder ? await browser.listFolder(folder.id) : await browser.listShared();
      if (id !== request) return;
      entries = list;
    } catch (failure) {
      if (id !== request) return;
      entries = [];
      error = t('讀取失敗：{0}', failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (id === request) loading = false;
    }
  }

  function setSource(next: 'mine' | 'shared') {
    if (source === next && !query) return;
    source = next;
    query = '';
    path = next === 'mine' ? [MY_DRIVE] : [];
    void load();
  }

  function enter(folder: FolderCrumb) {
    query = '';
    path = [...path, { id: folder.id, name: folder.name }];
    void load();
  }

  /** 點麵包屑：回到那一層；index＝-1 是「與我共用」的最上層 */
  function goTo(index: number) {
    query = '';
    path = path.slice(0, index + 1);
    void load();
  }

  /** 打字停 300ms 才搜尋；清空就回到資料夾 */
  function onSearchInput() {
    if (searchTimer) clearTimeout(searchTimer);
    const text = query.trim();
    if (!text) {
      void load();
      return;
    }
    searchTimer = setTimeout(() => void search(text), 300);
  }

  async function search(text: string) {
    const id = ++request;
    searching = true;
    loading = true;
    error = '';
    try {
      const list = mode === 'vault' ? await browser.searchFolders(text) : await browser.searchNotes(text);
      if (id !== request) return;
      entries = list;
    } catch (failure) {
      if (id !== request) return;
      entries = [];
      error = t('搜尋失敗：{0}', failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (id === request) {
        loading = false;
        searching = false;
      }
    }
  }

  /** 選這個資料夾當 vault：有 .obsidian 直接開；沒有的先確認 */
  async function chooseVault(folder: FolderCrumb, isVault: boolean | null) {
    pickError = '';
    picking = true;
    try {
      const hasObsidian = isVault ?? (await browser.hasObsidian(folder.id));
      if (!hasObsidian && confirming?.id !== folder.id) {
        confirming = folder;
        return;
      }
      const problem = await onpickvault(folder, hasObsidian);
      if (problem) pickError = problem;
    } catch (failure) {
      pickError = failure instanceof Error ? failure.message : String(failure);
    } finally {
      picking = false;
    }
  }

  /** 搜尋結果裡的資料夾：換到那個資料夾（麵包屑從最上層算起） */
  async function enterFromSearch(folder: PickerEntry) {
    const id = ++request;
    loading = true;
    try {
      const chain = await browser.ancestors(folder.id);
      if (id !== request) return;
      query = '';
      source = 'mine';
      path = chain.length > 0 ? chain : [{ id: folder.id, name: folder.name }];
    } catch {
      if (id !== request) return;
      query = '';
      path = [{ id: folder.id, name: folder.name }];
    }
    void load();
  }

  function onRow(entry: PickerEntry) {
    if (entry.kind === 'folder' && query.trim()) void enterFromSearch(entry);
    else if (entry.kind === 'folder') enter(entry);
    else if (mode === 'note') onpicknote(entry);
  }

  function formatDate(value: string | undefined): string {
    if (!value) return '';
    return new Date(value).toLocaleDateString(dateLocale(), { year: 'numeric', month: 'numeric', day: 'numeric' });
  }
</script>

<!-- 點視窗外面（遮罩）關閉：點到的是 dialog 本身、不是裡面的內容 -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={panel}
  class="panel"
  aria-label={title}
  onmousedown={(event) => event.target === event.currentTarget && onclose()}
  oncancel={(event) => {
    // Esc：正在確認「沒有 .obsidian」時先取消確認，否則關閉視窗
    event.preventDefault();
    if (confirming) confirming = null;
    else onclose();
  }}
>
  <header>
    <h2>{title}</h2>
    <button type="button" class="icon" aria-label={t('關閉')} title={t('關閉（Esc）')} onclick={onclose}>
      <X size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </header>
  {#if hint}<p class="hint">{hint}</p>{/if}

  <div class="sources" role="tablist" aria-label={t('位置')} use:roving={{ selector: '[role=tab]' }}>
    <button type="button" role="tab" aria-selected={source === 'mine' && !query} onclick={() => setSource('mine')}>{t('我的雲端硬碟')}</button>
    <button type="button" role="tab" aria-selected={source === 'shared' && !query} onclick={() => setSource('shared')}>{t('與我共用')}</button>
  </div>

  <label class="search">
    <Search size={14} strokeWidth={1.75} aria-hidden="true" />
    <input
      type="search"
      placeholder={mode === 'vault' ? t('用名稱搜尋資料夾') : t('用檔名搜尋筆記')}
      aria-label={mode === 'vault' ? t('用名稱搜尋資料夾') : t('用檔名搜尋筆記')}
      bind:value={query}
      oninput={onSearchInput}
    />
  </label>

  {#if !query}
    <nav class="crumbs" aria-label={t('目前位置')}>
      {#if source === 'shared'}
        <button type="button" class="crumb" disabled={path.length === 0} onclick={() => goTo(-1)}>{t('與我共用')}</button>
      {/if}
      {#each path as crumb, index (crumb.id)}
        {#if source === 'shared' || index > 0}<ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />{/if}
        <button type="button" class="crumb" disabled={index === path.length - 1} onclick={() => goTo(index)}>{crumb.name}</button>
      {/each}
    </nav>
  {/if}

  <div class="list" aria-busy={loading}>
    {#if loading}
      <p class="status"><LoaderCircle size={16} class="spin" aria-hidden="true" />{searching ? t('搜尋中…') : t('讀取中…')}</p>
    {:else if error}
      <p class="status error" role="alert">{error}</p>
    {:else if shown.length === 0}
      <p class="status">
        {query ? (mode === 'vault' ? t('找不到名稱符合的資料夾') : t('找不到檔名符合的筆記')) : mode === 'vault' ? t('這裡沒有子資料夾') : t('這裡沒有資料夾或 .md 筆記')}
      </p>
    {:else}
      <ul>
        {#each shown as entry (entry.id)}
          <li>
            <button type="button" class="row" onclick={() => onRow(entry)}>
              {#if entry.kind === 'folder'}
                {#if entry.isVault}
                  <Vault size={16} strokeWidth={1.75} aria-hidden="true" class="accent" />
                {:else}
                  <Folder size={16} strokeWidth={1.75} aria-hidden="true" />
                {/if}
              {:else}
                <FileText size={16} strokeWidth={1.75} aria-hidden="true" />
              {/if}
              <span class="name">{entry.kind === 'note' ? entry.name.replace(/\.md$/i, '') : entry.name}</span>
              {#if entry.isVault}<span class="tag">vault</span>{/if}
              {#if entry.kind === 'note' && entry.modifiedTime}<span class="date">{formatDate(entry.modifiedTime)}</span>{/if}
            </button>
            {#if mode === 'vault' && entry.isVault}
              <button type="button" class="text" disabled={picking} onclick={() => void chooseVault(entry, true)}>{t('開啟')}</button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  {#if mode === 'vault'}
    <footer>
      {#if pickError}<p class="status error" role="alert">{pickError}</p>{/if}
      {#if confirming}
        <div class="confirm" role="alert">
          <p>
            {t('「{0}」裡沒有', confirming.name)} <code>.obsidian</code>{t('，不是 Obsidian vault。要把它當作 vault 開啟嗎？連結會用 Obsidian 的預設規則；App 不會在這個資料夾建立')} <code>.obsidian</code> {t('或任何檔案，只記在這台電腦上。')}
          </p>
          <div class="actions">
            <button type="button" class="primary" disabled={picking} onclick={() => confirming && void chooseVault(confirming, false)}>{t('確定開啟')}</button>
            <button type="button" class="text" onclick={() => (confirming = null)}>{t('取消')}</button>
          </div>
        </div>
      {:else if current && current.id !== MY_DRIVE.id}
        <button type="button" class="primary" disabled={picking || loading} onclick={() => current && void chooseVault(current, null)}>
          <FolderOpen size={16} strokeWidth={1.75} aria-hidden="true" />{t('把「{0}」當作 vault 開啟', current.name)}
        </button>
      {:else}
        <!-- 整個雲端硬碟不能當作 vault：索引會掃描所有檔案 -->
        <p class="status">
          {source === 'shared' ? t('點進一個共用的資料夾，再選擇它當作 vault。') : t('點進 vault 所在的資料夾，或直接按標有「vault」的資料夾旁的「開啟」。')}
        </p>
      {/if}
    </footer>
  {/if}
</dialog>

<style>
  .panel::backdrop {
    background: var(--scrim);
  }

  /* 手機上左右各留 16px，高度不超過畫面，清單自己捲動 */
  .panel[open] {
    display: flex;
    flex-direction: column;
    width: min(36rem, calc(100vw - 32px));
    padding: 0;
    max-height: min(40rem, calc(100dvh - 32px));
    border: 1px solid var(--background-modifier-border);
    border-radius: 8px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
    color: var(--text-normal);
    text-align: left;
    outline: none;
  }

  header {
    display: flex;
    align-items: center;
    padding: 12px 10px 4px 18px;
  }

  h2 {
    flex: 1;
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }

  .hint {
    margin: 0 18px 4px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .sources {
    display: flex;
    gap: 4px;
    padding: 8px 14px 0;
  }

  .sources button {
    padding: 6px 12px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .sources button[aria-selected='true'] {
    border-bottom-color: var(--interactive-accent);
    color: var(--text-normal);
    font-weight: 600;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 10px 18px 0;
    padding: 0 10px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    color: var(--text-muted);
  }

  .search:focus-within {
    border-color: var(--interactive-accent);
  }

  .search input {
    flex: 1;
    min-width: 0;
    padding: 8px 0;
    border: 0;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    outline: none;
  }

  .crumbs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    padding: 10px 14px 4px;
    color: var(--text-faint);
  }

  .crumb {
    max-width: 14rem;
    overflow: hidden;
    padding: 2px 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.8125rem;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }

  .crumb:hover:not(:disabled) {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .crumb:disabled {
    color: var(--text-normal);
    font-weight: 600;
    cursor: default;
  }

  .list {
    flex: 1;
    min-height: 12rem;
    overflow-y: auto;
    padding: 4px 8px 8px;
    border-top: 1px solid var(--background-modifier-border);
    margin-top: 6px;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .row {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 40px;
    padding: 6px 10px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    text-align: left;
    cursor: pointer;
  }

  .row:hover {
    background: var(--background-modifier-hover);
  }

  .row :global(svg) {
    flex: none;
    color: var(--text-muted);
  }

  .row :global(svg.accent) {
    color: var(--text-accent);
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tag {
    padding: 0 6px;
    border-radius: 1em;
    background: var(--tag-background);
    color: var(--text-accent);
    font-size: 0.75rem;
  }

  .date {
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .status {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 16px 10px;
    color: var(--text-muted);
    font-size: 0.875rem;
    line-height: 1.5;
  }

  .status.error {
    color: var(--status-danger);
  }

  .status :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .status :global(.spin) {
      animation: none;
    }
  }

  footer {
    display: grid;
    gap: 8px;
    padding: 12px 18px 16px;
    border-top: 1px solid var(--background-modifier-border);
  }

  footer .status {
    padding: 0;
  }

  .confirm p {
    margin: 0;
    font-size: 0.875rem;
    line-height: 1.6;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }

  code {
    font-family: var(--font-monospace);
    font-size: 0.85em;
  }

  .icon {
    display: inline-grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .icon:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 36px;
    padding: 6px 14px;
    border: 0;
    border-radius: 6px;
    background: var(--interactive-accent);
    color: var(--text-on-accent);
    font: inherit;
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
  }

  .primary:hover:not(:disabled) {
    background: var(--interactive-accent-hover);
  }

  .text {
    min-height: 32px;
    padding: 4px 12px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .text:hover:not(:disabled) {
    border-color: var(--text-muted);
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .crumb:disabled {
    opacity: 1;
  }

  button:focus-visible,
  .panel:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 2px;
  }

  /* 手機：對話框占滿整個畫面（避開瀏海與底部手勢列），內容自己捲動；網址列伸縮時高度用 dvh 才不會被切掉 */
  @media (max-width: 600px) {
    .panel[open] {
      width: 100%;
      max-width: none;
      height: 100dvh;
      max-height: none;
      margin: 0;
      padding-top: env(safe-area-inset-top);
      padding-bottom: env(safe-area-inset-bottom);
      border: 0;
      border-radius: 0;
    }
  }
</style>
