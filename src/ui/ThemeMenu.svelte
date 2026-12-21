<!--
  主題面板（點標題列的「主題」按鈕打開，規格書 F-THEME-2、F-THEME-5）：
  - 主題：跟隨系統／淺色／深色
  - 介面語言（F-I18N）：換語言會重新載入頁面，先把筆記存回 Drive
  - 筆記字體大小（編輯、即時預覽、閱讀模式）與介面字體大小（側欄、選單、工具列、狀態列），兩者各自獨立
  - 手機開啟筆記時先用閱讀模式（F-UI-13）
  - 限制行寬（F-THEME-6）、顯示格式工具列（電腦版）、自訂格式工具列（F-ED-11）
  設定只記在這台裝置的瀏覽器（不寫進 Vault、不跨裝置同步）；改了馬上套用。
  Esc 或點面板外面關閉，關閉後焦點回到主題按鈕。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { Moon, RotateCcw, SlidersHorizontal, Sun, SunMoon, X } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import LanguageSelect from './LanguageSelect.svelte';
  import { NOTE_FONT_RANGE, type ThemePref, UI_FONT_RANGE } from './prefs';

  let {
    theme,
    noteSize,
    uiSize,
    mobileReading,
    readableWidth,
    toolbarVisible,
    ontheme,
    onnotesize,
    onuisize,
    onmobilereading,
    onreadablewidth,
    ontoolbar,
    oncustomizetoolbar,
    onlanguage,
    onclose,
  }: {
    theme: ThemePref;
    noteSize: number;
    uiSize: number;
    mobileReading: boolean;
    readableWidth: boolean;
    /** 格式工具列（只有電腦版有開關；手機的工具列只在打字時出現）；null＝不顯示這個選項 */
    toolbarVisible: boolean | null;
    ontheme: (theme: ThemePref) => void;
    onnotesize: (size: number) => void;
    onuisize: (size: number) => void;
    onmobilereading: (value: boolean) => void;
    onreadablewidth: (value: boolean) => void;
    ontoolbar: (value: boolean) => void;
    /** 打開「自訂格式工具列」對話框（電腦版、手機版都有） */
    oncustomizetoolbar: () => void;
    /** 換介面語言之前先存好筆記（會重新載入頁面）；回傳 false 表示還不能換 */
    onlanguage: () => Promise<boolean>;
    onclose: () => void;
  } = $props();

  let panel = $state<HTMLDivElement | null>(null);

  const THEME_OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
    { value: 'system', label: t('跟隨系統'), icon: SunMoon },
    { value: 'light', label: t('淺色'), icon: Sun },
    { value: 'dark', label: t('深色'), icon: Moon },
  ];

  onMount(() => {
    // 面板是直接從頁面移除的，關閉時自己把焦點還給打開它的按鈕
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

{#snippet sizeRow(label: string, id: string, value: number, range: { min: number; max: number; default: number }, onchange: (size: number) => void)}
  <div class="size">
    <div class="size-head">
      <label for={id}>{label}</label>
      <span class="value">{value}px{#if value === range.default}{t('（預設）')}{/if}</span>
    </div>
    <div class="size-controls">
      <button type="button" class="step" aria-label={t('{0}縮小', label)} title={t('縮小')} disabled={value <= range.min} onclick={() => onchange(value - 1)}>
        <span aria-hidden="true" class="a-small">A</span>
      </button>
      <input {id} type="range" min={range.min} max={range.max} step="1" {value} oninput={(event) => onchange(Number(event.currentTarget.value))} />
      <button type="button" class="step" aria-label={t('{0}放大', label)} title={t('放大')} disabled={value >= range.max} onclick={() => onchange(value + 1)}>
        <span aria-hidden="true" class="a-large">A</span>
      </button>
      <button type="button" class="step" aria-label={t('{0}重設為預設值', label)} title={t('重設（{0}px）', range.default)} disabled={value === range.default} onclick={() => onchange(range.default)}>
        <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  </div>
{/snippet}

<div
  bind:this={panel}
  class="panel"
  role="dialog"
  aria-label={t('主題')}
  tabindex="-1"
  onkeydown={(event) => event.key === 'Escape' && (event.preventDefault(), onclose())}
>
  <header>
    <h2>{t('主題')}</h2>
    <button type="button" class="icon" aria-label={t('關閉')} title={t('關閉（Esc）')} onclick={onclose}>
      <X size={14} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </header>

  <div class="themes" role="radiogroup" aria-label={t('深淺色')}>
    {#each THEME_OPTIONS as option (option.value)}
      <button type="button" role="radio" aria-checked={theme === option.value} class:on={theme === option.value} onclick={() => ontheme(option.value)}>
        <option.icon size={16} strokeWidth={1.75} aria-hidden="true" />{option.label}
      </button>
    {/each}
  </div>

  <div class="language-row">
    <span aria-hidden="true">{t('介面語言')}</span>
    <LanguageSelect onselect={onlanguage} />
  </div>

  {@render sizeRow(t('筆記字體大小'), 'note-font-size', noteSize, NOTE_FONT_RANGE, onnotesize)}
  {@render sizeRow(t('介面字體大小'), 'ui-font-size', uiSize, UI_FONT_RANGE, onuisize)}

  <label class="check first">
    <input type="checkbox" checked={readableWidth} onchange={(event) => onreadablewidth(event.currentTarget.checked)} />
    <span>{t('限制行寬')}<small>{t('筆記最寬約 46 個字，比較好讀；關掉後佔滿整個寬度（適合大螢幕、寬表格）')}</small></span>
  </label>

  {#if toolbarVisible !== null}
    <label class="check">
      <input type="checkbox" checked={toolbarVisible} onchange={(event) => ontoolbar(event.currentTarget.checked)} />
      <span>{t('顯示格式工具列')}<small>{t('熟悉快捷鍵的話可以收起來，多一列空間給筆記')}</small></span>
    </label>
  {/if}

  <button type="button" class="customize" onclick={oncustomizetoolbar}>
    <SlidersHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />{t('自訂格式工具列…')}
  </button>

  <label class="check">
    <input type="checkbox" checked={mobileReading} onchange={(event) => onmobilereading(event.currentTarget.checked)} />
    <span>{t('手機開啟筆記時先用閱讀模式')}<small>{t('點右下角的「編輯」才開始編輯，避免滑動時誤觸改到內容')}</small></span>
  </label>

  <p class="hint">{t('這些設定只記在這台裝置，手機和電腦可以各自設定。')}</p>
</div>

<style>
  /* 標題列下方、靠右（主題按鈕在右半邊）；手機上左右各留 12px */
  .panel {
    position: fixed;
    top: 44px;
    right: 12px;
    z-index: 25;
    width: min(20rem, calc(100vw - 24px));
    max-height: calc(var(--viewport-height, 100dvh) - 56px);
    overflow-y: auto;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
    color: var(--text-normal);
    outline: none;
  }

  header {
    display: flex;
    align-items: center;
    padding: 8px 6px 4px 14px;
  }

  h2 {
    flex: 1;
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .icon {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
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

  /* 三選一的分段按鈕 */
  .themes {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 2px;
    margin: 4px 14px 10px;
    padding: 2px;
    border-radius: 6px;
    background: var(--background-secondary);
  }

  .themes button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 32px;
    padding: 4px 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.8125rem;
    white-space: nowrap;
    cursor: pointer;
  }

  .themes button.on {
    background: var(--background-primary);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.12);
    color: var(--text-normal);
    font-weight: 600;
  }

  /* 介面語言：左邊標題、右邊下拉選單 */
  .language-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 14px 6px;
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .size {
    padding: 6px 14px;
  }

  .size-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.8125rem;
  }

  .size-head label {
    font-weight: 600;
  }

  .value {
    color: var(--text-muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .size-controls {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 4px;
  }

  .size-controls input {
    flex: 1;
    min-width: 0;
    accent-color: var(--interactive-accent);
  }

  .step {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    cursor: pointer;
  }

  .step:hover:not(:disabled) {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .step:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .a-small {
    font-size: 0.75rem;
    font-weight: 600;
  }

  .a-large {
    font-size: 1.125rem;
    font-weight: 600;
  }

  /* 勾選項目：整列都可以點 */
  .check {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 8px 14px 0;
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
  }

  /* 勾選項目的第一項上方畫分隔線，和字體大小分開 */
  .check.first {
    margin-top: 6px;
    padding-top: 10px;
    border-top: 1px solid var(--background-modifier-border);
  }

  .check input {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 2px 0 0;
    accent-color: var(--interactive-accent);
  }

  .check small {
    display: block;
    margin-top: 2px;
    color: var(--text-muted);
    font-size: 0.75rem;
    font-weight: 400;
    line-height: 1.5;
  }

  /* 打開「自訂格式工具列」：一般的文字按鈕（DESIGN.md） */
  .customize {
    display: flex;
    align-items: center;
    gap: 6px;
    width: calc(100% - 28px);
    min-height: 32px;
    margin: 10px 14px 0;
    padding: 4px 10px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .customize:hover {
    border-color: var(--text-faint);
  }

  /* 手機：左右各留 8px、寬度占滿（從標題列的「更多」選單打開，不必對齊右邊的按鈕） */
  @media (max-width: 600px) {
    .panel {
      right: calc(8px + env(safe-area-inset-right));
      left: calc(8px + env(safe-area-inset-left));
      width: auto;
    }
  }

  /* 觸控裝置：按鈕放大到 44px，手指好點；面板避開瀏海 */
  @media (pointer: coarse) {
    .panel {
      top: calc(env(safe-area-inset-top) + 52px);
    }

    .icon,
    .step {
      width: 44px;
      height: 44px;
    }

    .themes button,
    .customize {
      min-height: 44px;
    }

    .check input {
      width: 20px;
      height: 20px;
      margin-top: 0;
    }
  }

  .hint {
    margin: 4px 14px 12px;
    color: var(--text-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .themes button:focus-visible,
  .customize:focus-visible,
  .step:focus-visible,
  .icon:focus-visible,
  .size-controls input:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 1px;
  }
</style>
