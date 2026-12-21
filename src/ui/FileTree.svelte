<!--
  左側欄的檔案樹（規格書 F-UI-1、F-UI-2、F-UI-4）：
  - 顯示 vault 的資料夾與檔案（隱藏資料夾已在列出時略過）；目前開啟的筆記反白，所在資料夾自動展開
  - 滑鼠停在檔案上：顯示完整路徑與最後修改時間（同名的筆記比較好分辨）
  - 點筆記：在這個分頁開啟；Ctrl＋點擊或中鍵：在新分頁開啟；點附件：在新分頁用 Drive 檢視
  - 右鍵選單只有「新增筆記」「新增資料夾」「在 Google Drive 中顯示」。不提供重新命名、移動、刪除（第 10 章），
    這些請回 Obsidian 做
  - 新增時在樹上直接輸入名稱；名稱檢查（S-17～S-20）由上層的 oncreate 處理，有問題時顯示原因、不建立
  資料來自 vault 索引；這個元件本身不呼叫 Drive。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { roving } from './roving';
  import { ChevronRight, ChevronsDownUp, ExternalLink, Eye, EyeOff, FilePlus, FolderPlus } from '@lucide/svelte';
  import { tick } from 'svelte';
  import type { VaultFile } from '../vault/resolve';
  import { displayName, fileTooltip, type FolderNode, type TreeNode } from './tree';

  let {
    root,
    vaultName,
    activeId,
    expanded,
    ontoggle,
    oncollapseall,
    onopen,
    oncreate,
    showAll,
    ontoggleshowall,
  }: {
    root: FolderNode;
    vaultName: string;
    /** 目前開啟的筆記（反白） */
    activeId: string | null;
    /** 展開的資料夾路徑 */
    expanded: ReadonlySet<string>;
    ontoggle: (path: string) => void;
    oncollapseall: () => void;
    onopen: (file: VaultFile, newTab: boolean) => void;
    /** 建立新筆記或資料夾；有問題時回傳給使用者看的原因，成功回傳 null */
    oncreate: (kind: 'note' | 'folder', folder: FolderNode, name: string) => Promise<string | null>;
    /** 顯示所有檔案（F-UI-1）；預設只顯示筆記與附件 */
    showAll: boolean;
    ontoggleshowall: () => void;
  } = $props();

  /** 正在輸入名稱的新項目 */
  let creating = $state.raw<{ kind: 'note' | 'folder'; folder: FolderNode } | null>(null);
  let draftName = $state('');
  let createError = $state('');
  let busy = $state(false);
  let nameInput = $state<HTMLInputElement | null>(null);

  /** 右鍵選單 */
  let menu = $state.raw<{ x: number; y: number; folder: FolderNode; target: { kind: 'file' | 'folder'; id: string } } | null>(null);
  let menuElement = $state<HTMLDivElement | null>(null);

  async function startCreate(kind: 'note' | 'folder', folder: FolderNode) {
    menu = null;
    if (folder.path !== '' && !expanded.has(folder.path)) ontoggle(folder.path);
    creating = { kind, folder };
    draftName = '';
    createError = '';
    await tick();
    nameInput?.focus();
  }

  async function confirmCreate() {
    const current = creating;
    if (!current || busy) return;
    busy = true;
    const problem = await oncreate(current.kind, current.folder, draftName);
    busy = false;
    if (problem) {
      createError = problem;
      nameInput?.focus();
      return;
    }
    creating = null;
  }

  function cancelCreate() {
    creating = null;
    createError = '';
  }

  function onNameKey(event: KeyboardEvent) {
    // 中文輸入法選字中的 Enter 是確認選字，不是送出（F-ED-6）
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void confirmCreate();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelCreate();
    }
  }

  async function openMenu(event: MouseEvent, folder: FolderNode, target: { kind: 'file' | 'folder'; id: string }) {
    event.preventDefault();
    // 用鍵盤打開（ContextMenu 鍵、Shift+F10）時沒有滑鼠座標：放在那一列的下方
    const row = event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null;
    const fromKeyboard = event.clientX === 0 && event.clientY === 0;
    const x = fromKeyboard && row ? row.left + 16 : event.clientX;
    const y = fromKeyboard && row ? row.bottom : event.clientY;
    menu = { x, y, folder, target };
    await tick();
    menuElement?.querySelector('button')?.focus();
  }

  function driveUrl(target: { kind: 'file' | 'folder'; id: string }): string {
    const id = encodeURIComponent(target.id);
    return target.kind === 'folder' ? `https://drive.google.com/drive/folders/${id}` : `https://drive.google.com/file/d/${id}/view`;
  }

  function onFileClick(event: MouseEvent, file: VaultFile) {
    onopen(file, event.ctrlKey || event.metaKey);
  }

  function onFileAuxClick(event: MouseEvent, file: VaultFile) {
    // 中鍵：在新分頁開啟（比照瀏覽器與 Obsidian）
    if (event.button !== 1) return;
    event.preventDefault();
    onopen(file, true);
  }

  function closeMenu(event: MouseEvent | KeyboardEvent) {
    if (!menu) return;
    if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
    if (event instanceof MouseEvent && menuElement?.contains(event.target as Node)) return;
    menu = null;
  }
</script>

<svelte:window onmousedown={closeMenu} onkeydown={closeMenu} onblur={() => (menu = null)} />

<div class="tree-pane">
  <div class="pane-header">
    <span class="vault-name" title={vaultName}>{vaultName}</span>
    <button type="button" class="icon-button" title={t('在根目錄新增筆記')} aria-label={t('在根目錄新增筆記')} onclick={() => startCreate('note', root)}>
      <FilePlus size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
    <button type="button" class="icon-button" title={t('在根目錄新增資料夾')} aria-label={t('在根目錄新增資料夾')} onclick={() => startCreate('folder', root)}>
      <FolderPlus size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
    <button
      type="button"
      class="icon-button"
      aria-pressed={showAll}
      title={showAll ? t('只顯示筆記與附件') : t('顯示所有檔案（含 .canvas、.json 等）')}
      aria-label={showAll ? t('只顯示筆記與附件') : t('顯示所有檔案')}
      onclick={ontoggleshowall}
    >
      {#if showAll}<Eye size={16} strokeWidth={1.75} aria-hidden="true" />{:else}<EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />{/if}
    </button>
    <button type="button" class="icon-button" title={t('全部收合')} aria-label={t('全部收合')} onclick={oncollapseall}>
      <ChevronsDownUp size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </div>

  <!-- 在空白處按右鍵＝在根目錄新增；鍵盤使用者可以用上方的按鈕做同樣的事 -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- 整棵樹只佔一個 Tab 停駐點：↑／↓ 移動、→ 展開、← 收合、Enter 開啟（roving.ts） -->
  <div
    class="tree"
    use:roving={{ selector: '.row', orientation: 'vertical' }}
    oncontextmenu={(event) => openMenu(event, root, { kind: 'folder', id: root.id })}
  >
    {@render children(root, 0)}
  </div>
</div>

{#snippet createRow(folder: FolderNode, depth: number)}
  {#if creating && creating.folder.path === folder.path}
    <div class="create" style:padding-left="{8 + depth * 14}px">
      <input
        bind:this={nameInput}
        bind:value={draftName}
        disabled={busy}
        placeholder={creating.kind === 'note' ? t('新筆記的名稱') : t('新資料夾的名稱')}
        aria-label={creating.kind === 'note' ? t('新筆記的名稱') : t('新資料夾的名稱')}
        aria-invalid={createError !== ''}
        onkeydown={onNameKey}
        onblur={() => {
          // 名稱是空的就當作取消；有輸入時保留，避免誤點別處就不見
          if (draftName.trim() === '' && !busy) cancelCreate();
        }}
      />
      {#if createError}
        <p class="create-error" role="alert">{createError}</p>
      {:else}
        <p class="create-hint">
          {t('Enter 確定，Esc 取消。{0}', creating.kind === 'note' ? t('開始輸入內容後才會在 Drive 建立檔案。') : t('確定後會在 Drive 建立這個資料夾。'))}
        </p>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet children(folder: FolderNode, depth: number)}
  {@render createRow(folder, depth)}
  {#each folder.children as child (child.kind === 'folder' ? `d:${child.path}` : `f:${child.file.id}`)}
    {@render node(child, folder, depth)}
  {/each}
{/snippet}

{#snippet node(child: TreeNode, parent: FolderNode, depth: number)}
  {#if child.kind === 'folder'}
    {@const open = expanded.has(child.path)}
    <button
      type="button"
      class="row folder"
      aria-expanded={open}
      style:padding-left="{6 + depth * 14}px"
      title={child.path}
      onclick={() => ontoggle(child.path)}
      onkeydown={(event) => {
        if ((event.key === 'ArrowRight' && !open) || (event.key === 'ArrowLeft' && open)) {
          event.preventDefault();
          ontoggle(child.path);
        }
      }}
      oncontextmenu={(event) => {
        event.stopPropagation();
        void openMenu(event, child, { kind: 'folder', id: child.id });
      }}
    >
      <span class="chevron" class:open><ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" /></span>
      <span class="label">{child.name}</span>
    </button>
    {#if open}
      {@render children(child, depth + 1)}
    {/if}
  {:else}
    {@const shown = displayName(child.file)}
    <button
      type="button"
      class="row file"
      class:active={child.file.id === activeId}
      aria-current={child.file.id === activeId ? 'page' : undefined}
      style:padding-left="{26 + depth * 14}px"
      title={fileTooltip(child.file)}
      data-path={child.file.path}
      onclick={(event) => onFileClick(event, child.file)}
      onauxclick={(event) => onFileAuxClick(event, child.file)}
      onmousedown={(event) => {
        // 中鍵按下時瀏覽器會進入自動捲動模式，先擋掉
        if (event.button === 1) event.preventDefault();
      }}
      oncontextmenu={(event) => {
        event.stopPropagation();
        void openMenu(event, parent, { kind: 'file', id: child.file.id });
      }}
    >
      <span class="label">{shown.name}</span>
      {#if shown.ext}<span class="ext">{shown.ext}</span>{/if}
    </button>
  {/if}
{/snippet}

{#if menu}
  <div
    bind:this={menuElement}
    class="menu"
    role="menu"
    style:left="{menu.x}px"
    style:top="{menu.y}px"
    use:roving={{ selector: '[role=menuitem]', orientation: 'vertical' }}
  >
    <button type="button" role="menuitem" onclick={() => menu && startCreate('note', menu.folder)}>
      <FilePlus size={16} strokeWidth={1.75} aria-hidden="true" />{t('在這裡新增筆記')}
    </button>
    <button type="button" role="menuitem" onclick={() => menu && startCreate('folder', menu.folder)}>
      <FolderPlus size={16} strokeWidth={1.75} aria-hidden="true" />{t('在這裡新增資料夾')}
    </button>
    <div class="separator" role="separator"></div>
    <a role="menuitem" href={driveUrl(menu.target)} target="_blank" rel="noopener noreferrer" onclick={() => (menu = null)}>
      <ExternalLink size={16} strokeWidth={1.75} aria-hidden="true" />{t('在 Google Drive 中顯示')}
    </a>
    <p class="hint">{t('重新命名、移動、刪除請回 Obsidian 做')}</p>
  </div>
{/if}

<style>
  /* 捲動清單裡的列：焦點框往內畫，免得被側欄裁掉 */
  .row:focus-visible {
    outline-offset: -2px;
  }

  .tree-pane {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .pane-header {
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 36px;
    padding: 4px 6px 4px 12px;
    border-bottom: 1px solid var(--background-modifier-border);
  }

  .vault-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .icon-button {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition:
      background-color 150ms ease-out,
      color 150ms ease-out;
  }

  .icon-button:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .tree {
    flex: 1;
    overflow: auto;
    padding: 6px 6px 24px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 4px;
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

  .row:hover {
    background: var(--background-modifier-hover);
  }

  .row.file {
    color: var(--text-muted);
  }

  /* 目前開啟的筆記（F-UI-4）：淡深青底＋主墨色，和文字選取同一個顏色 */
  .row.file.active {
    background: var(--text-selection);
    color: var(--text-normal);
  }

  .label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ext {
    margin-left: auto;
    padding-left: 8px;
    color: var(--text-muted);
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

  .create {
    padding: 2px 6px 4px;
  }

  .create input {
    width: 100%;
    padding: 3px 6px;
    border: 1px solid var(--interactive-accent);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
  }

  .create input[aria-invalid='true'] {
    border-color: var(--status-danger);
  }

  .create-hint,
  .create-error {
    margin: 4px 0 2px;
    font-size: 0.75rem;
    line-height: 1.4;
  }

  .create-hint {
    color: var(--text-muted);
  }

  .create-error {
    color: var(--status-danger);
  }

  .menu {
    position: fixed;
    z-index: 20;
    min-width: 200px;
    padding: 4px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
  }

  .menu button,
  .menu a {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 5px 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }

  .menu button:hover,
  .menu a:hover,
  .menu button:focus-visible,
  .menu a:focus-visible {
    background: var(--background-modifier-hover);
  }

  .separator {
    height: 1px;
    margin: 4px 2px;
    background: var(--background-modifier-border);
  }

  .hint {
    margin: 0;
    padding: 4px 8px 2px;
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .chevron,
    .icon-button {
      transition: none;
    }
  }

  /* 觸控裝置（手機、平板）：每一列至少 44px 高（手指的建議點擊尺寸），不容易點到隔壁那一列；用滑鼠時維持原本的密度 */
  @media (pointer: coarse) {
    .row {
      min-height: 44px;
    }

    .icon-button {
      width: 44px;
      height: 44px;
    }

    .menu button,
    .menu a {
      min-height: 44px;
    }
  }
</style>
