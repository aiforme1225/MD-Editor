<!--
  筆記分頁列（規格書 F-UI-7）：放在檔名列，取代單一檔名。
  - 點分頁切換；中鍵或 × 關閉（只剩一個分頁時不能關）；拖曳調整順序
  - 瀏覽器保留了 Ctrl+W、Ctrl+Tab（網頁攔不到），所以改用 Ctrl+Alt+W 關閉、Ctrl+Alt+←／→ 切換（在編輯器主畫面處理）
  - 右鍵選單：關閉、關閉其他分頁、關閉右側分頁、複製筆記路徑、在檔案樹中顯示（還沒建立的新筆記只能關閉）
  分頁清單的整理見 tabs.ts；這個元件不呼叫 Drive。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { roving } from './roving';
  import { Copy, Locate, X } from '@lucide/svelte';
  import { tick } from 'svelte';
  import type { NoteTab } from './tabs';

  let {
    tabs,
    activeId,
    onselect,
    onclose,
    onmove,
    pendingId = null,
    oncloseothers,
    oncloseright,
    oncopypath,
    onreveal,
  }: {
    tabs: readonly NoteTab[];
    activeId: string | null;
    onselect: (tab: NoteTab) => void;
    onclose: (tab: NoteTab) => void;
    onmove: (from: number, to: number) => void;
    /** 還沒在 Drive 建立的新筆記的分頁 ID：沒有連結可以複製、檔案樹裡也還沒有 */
    pendingId?: string | null;
    oncloseothers: (tab: NoteTab) => void;
    oncloseright: (tab: NoteTab) => void;
    oncopypath: (tab: NoteTab) => void;
    onreveal: (tab: NoteTab) => void;
  } = $props();

  /** 右鍵選單：哪個分頁、出現的位置 */
  let menu = $state<{ tab: NoteTab; index: number; x: number; y: number } | null>(null);
  let menuElement = $state<HTMLDivElement | null>(null);

  async function openMenu(event: MouseEvent, tab: NoteTab, index: number) {
    event.preventDefault();
    // 用鍵盤打開（ContextMenu 鍵、Shift+F10）時沒有滑鼠座標：放在分頁下方
    const box = event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null;
    const fromKeyboard = event.clientX === 0 && event.clientY === 0;
    // 不要超出視窗右邊（選單約 220px 寬）
    const x = Math.min(fromKeyboard && box ? box.left : event.clientX, window.innerWidth - 228);
    const y = fromKeyboard && box ? box.bottom : event.clientY;
    menu = { tab, index, x: Math.max(8, x), y };
    await tick();
    menuElement?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }

  function closeMenu(event: MouseEvent | KeyboardEvent) {
    if (!menu) return;
    if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
    if (event instanceof MouseEvent && menuElement?.contains(event.target as Node)) return;
    menu = null;
  }

  /** 執行選單項目：先關選單再做事（做的事可能換掉整個畫面） */
  function run(action: (tab: NoteTab) => void) {
    const target = menu?.tab;
    menu = null;
    if (target) action(target);
  }

  /** 拖曳中的分頁位置與放下的位置 */
  let dragging = $state<number | null>(null);
  let over = $state<number | null>(null);

  function onAux(event: MouseEvent, tab: NoteTab) {
    if (event.button !== 1 || tabs.length < 2) return;
    event.preventDefault();
    onclose(tab);
  }
</script>

<svelte:window onmousedown={closeMenu} onkeydown={closeMenu} onblur={() => (menu = null)} />

<!-- 用 ←／→ 在分頁之間移動，Enter 切換；Delete 關閉（roving.ts）；右鍵或 Shift+F10 打開選單 -->
<div class="tabs" role="tablist" aria-label={t('開啟的筆記')} use:roving={{ selector: '.select' }}>
  {#each tabs as tab, index (tab.id)}
    <div
      class="tab"
      class:active={tab.id === activeId}
      class:drop-before={over === index && dragging !== null && dragging > index}
      class:drop-after={over === index && dragging !== null && dragging < index}
      role="presentation"
      draggable="true"
      ondragstart={(event) => {
        dragging = index;
        event.dataTransfer?.setData('text/plain', tab.title);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      }}
      ondragover={(event) => {
        if (dragging === null) return;
        event.preventDefault();
        over = index;
      }}
      ondragleave={() => (over = over === index ? null : over)}
      ondrop={(event) => {
        event.preventDefault();
        if (dragging !== null) onmove(dragging, index);
        dragging = null;
        over = null;
      }}
      ondragend={() => ((dragging = null), (over = null))}
      oncontextmenu={(event) => void openMenu(event, tab, index)}
    >
      <button
        type="button"
        class="select"
        role="tab"
        aria-selected={tab.id === activeId}
        title={tab.path}
        onclick={() => tab.id !== activeId && onselect(tab)}
        onkeydown={(event) => {
          if (event.key === 'Delete' && tabs.length > 1) {
            event.preventDefault();
            onclose(tab);
          }
        }}
        onauxclick={(event) => onAux(event, tab)}
        onmousedown={(event) => event.button === 1 && event.preventDefault()}
      >
        {tab.title}
      </button>
      {#if tabs.length > 1}
        <button type="button" class="close" tabindex="-1" aria-label={t('關閉「{0}」', tab.title)} title={t('關閉（Ctrl+Alt+W、Delete、中鍵）')} onclick={() => onclose(tab)}>
          <X size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      {/if}
    </div>
  {/each}
</div>

{#if menu}
  {@const pending = menu.tab.id === pendingId}
  <div
    bind:this={menuElement}
    class="menu"
    role="menu"
    aria-label={t('分頁「{0}」', menu.tab.title)}
    style:left="{menu.x}px"
    style:top="{menu.y}px"
    use:roving={{ selector: '[role=menuitem]:not(:disabled)', orientation: 'vertical' }}
  >
    <button type="button" role="menuitem" disabled={tabs.length < 2} onclick={() => run(onclose)}>
      <X size={16} strokeWidth={1.75} aria-hidden="true" />{t('關閉')}
    </button>
    <button type="button" role="menuitem" disabled={tabs.length < 2} onclick={() => run(oncloseothers)}>
      <span class="spacer" aria-hidden="true"></span>{t('關閉其他分頁')}
    </button>
    <button type="button" role="menuitem" disabled={menu.index >= tabs.length - 1} onclick={() => run(oncloseright)}>
      <span class="spacer" aria-hidden="true"></span>{t('關閉右側分頁')}
    </button>
    <div class="separator" role="separator"></div>
    <button type="button" role="menuitem" disabled={pending} onclick={() => run(oncopypath)}>
      <Copy size={16} strokeWidth={1.75} aria-hidden="true" />{t('複製筆記路徑')}
    </button>
    <button type="button" role="menuitem" disabled={pending} onclick={() => run(onreveal)}>
      <Locate size={16} strokeWidth={1.75} aria-hidden="true" />{t('在檔案樹中顯示')}
    </button>
  </div>
{/if}

<style>
  /* 分頁的右鍵選單：和檔案樹的右鍵選單同樣的外觀 */
  .menu {
    position: fixed;
    z-index: 30;
    min-width: 200px;
    padding: 4px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
  }

  .menu button {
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
    cursor: pointer;
  }

  .menu button:hover:not(:disabled),
  .menu button:focus-visible {
    background: var(--background-modifier-hover);
    outline: none;
  }

  .menu button:disabled {
    color: var(--text-faint);
    cursor: default;
  }

  .menu :global(svg) {
    flex: none;
    color: var(--text-muted);
  }

  /* 沒有圖示的項目：留同樣的寬度，文字對齊 */
  .spacer {
    flex: none;
    width: 16px;
  }

  .separator {
    height: 1px;
    margin: 4px 0;
    background: var(--background-modifier-border);
  }

  .tabs {
    display: flex;
    flex: 1;
    align-items: flex-end;
    align-self: stretch;
    gap: 2px;
    min-width: 0;
    padding-top: 6px;
    overflow-x: auto;
    scrollbar-width: thin;
  }

  .tab {
    position: relative;
    display: flex;
    flex: 0 1 auto;
    align-items: center;
    min-width: 5rem;
    max-width: 14rem;
    height: 34px;
    border-radius: 6px 6px 0 0;
    color: var(--text-muted);
  }

  .tab:hover {
    background: var(--background-modifier-hover);
  }

  /* 目前的分頁：和編輯區同一個底色，看起來連在一起 */
  .tab.active {
    background: var(--background-primary);
    color: var(--text-normal);
    box-shadow: 0 1px 0 var(--background-primary);
  }

  .tab.drop-before::before,
  .tab.drop-after::after {
    content: '';
    position: absolute;
    top: 6px;
    bottom: 6px;
    width: 2px;
    background: var(--interactive-accent);
  }

  .tab.drop-before::before {
    left: -2px;
  }

  .tab.drop-after::after {
    right: -2px;
  }

  .select {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 4px 0 12px;
    overflow: hidden;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.8125rem;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }

  .tab.active .select {
    font-weight: 600;
  }

  .close {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 20px;
    height: 20px;
    margin-right: 6px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: var(--text-muted);
    opacity: 0;
    cursor: pointer;
  }

  .tab:hover .close,
  .tab.active .close,
  .close:focus-visible {
    opacity: 1;
  }

  .close:hover {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  /* 觸控裝置（手機、平板）：每一列至少 44px 高（手指的建議點擊尺寸），不容易點到隔壁那一列；用滑鼠時維持原本的密度 */
  @media (pointer: coarse) {
    .close {
      width: 32px;
      height: 32px;
    }
  }
</style>
