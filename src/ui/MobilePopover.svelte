<!--
  手機（窄螢幕）用的彈出面板（規格書 F-UI-5）：標題列的「更多」選單、已開啟的筆記清單、狀態列的詳細資訊共用。
  - place='top'：貼在標題列下方；place='bottom'：貼在狀態列上方
  - 左右各留 8px、避開瀏海與底部手勢列（safe-area），內容太多時自己捲動
  - Esc 或點面板外面關閉；關閉後焦點回到打開它的按鈕
  打開它的按鈕要在 mousedown 時 stopPropagation（面板開著時），免得「點外面關閉」之後又馬上被打開。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { X } from '@lucide/svelte';
  import { onMount, type Snippet, tick } from 'svelte';

  let {
    label,
    place = 'top',
    onclose,
    children,
  }: {
    /** 面板標題（也給螢幕閱讀器唸） */
    label: string;
    place?: 'top' | 'bottom';
    onclose: () => void;
    children: Snippet;
  } = $props();

  let panel = $state<HTMLDivElement | null>(null);

  onMount(() => {
    const opener = document.activeElement;
    void tick().then(() => panel?.focus());
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  });
</script>

<svelte:window
  onmousedown={(event) => {
    if (panel && !panel.contains(event.target as Node)) onclose();
  }}
/>

<div
  bind:this={panel}
  class="popover {place}"
  role="dialog"
  aria-label={label}
  tabindex="-1"
  onkeydown={(event) => event.key === 'Escape' && (event.preventDefault(), onclose())}
>
  <header>
    <h2>{label}</h2>
    <button type="button" class="close" aria-label={t('關閉')} title={t('關閉')} onclick={onclose}>
      <X size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </header>
  <div class="body">
    {@render children()}
  </div>
</div>

<style>
  .popover {
    position: fixed;
    left: calc(8px + env(safe-area-inset-left));
    right: calc(8px + env(safe-area-inset-right));
    z-index: 25;
    display: flex;
    flex-direction: column;
    max-height: calc(var(--viewport-height, 100dvh) - 120px);
    border: 1px solid var(--background-modifier-border);
    border-radius: 8px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
    color: var(--text-normal);
    outline: none;
  }

  /* 標題列（約 48px）下方 */
  .popover.top {
    top: calc(var(--viewport-top, 0px) + env(safe-area-inset-top) + 52px);
  }

  /* 狀態列（約 44px＋底部手勢列）上方 */
  .popover.bottom {
    bottom: calc(env(safe-area-inset-bottom) + 52px);
  }

  header {
    display: flex;
    flex: none;
    align-items: center;
    padding: 4px 4px 0 16px;
  }

  h2 {
    flex: 1;
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .close {
    display: inline-grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .close:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: -4px;
  }

  .body {
    min-height: 0;
    padding: 0 6px 6px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  /* 面板裡的每一列（按鈕或連結）：44px 高，手指好點 */
  .body :global(.item) {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 0 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.9375rem;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }

  .body :global(.item:hover),
  .body :global(.item:active) {
    background: var(--background-modifier-hover);
  }

  .body :global(.item:focus-visible) {
    outline: 2px solid var(--interactive-accent);
    outline-offset: -2px;
  }

  .body :global(.item > svg) {
    flex: none;
    color: var(--text-muted);
  }
</style>
