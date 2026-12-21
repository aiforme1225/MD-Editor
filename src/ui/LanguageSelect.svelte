<!--
  介面語言選單（F-I18N）：首頁、使用說明頁、編輯器的「主題」面板共用。
  用瀏覽器原生的下拉選單：鍵盤、螢幕閱讀器、手機都能直接操作。
  onselect：換語言之前要做的事（編輯器先把筆記存回 Drive）；回傳 false 表示不換，選單會回到原本的語言。
-->
<script lang="ts">
  import { Languages } from '@lucide/svelte';
  import { getLocale, LOCALES, type Locale, setLocale, t } from '../i18n';

  let { onselect }: { onselect?: () => Promise<boolean> } = $props();

  let busy = $state(false);

  async function change(event: Event & { currentTarget: HTMLSelectElement }) {
    const select = event.currentTarget;
    const next = select.value as Locale;
    if (next === getLocale()) return;
    busy = true;
    if (onselect && !(await onselect())) {
      select.value = getLocale();
      busy = false;
      return;
    }
    setLocale(next);
  }
</script>

<label class="language" title={t('介面語言')}>
  <Languages size={16} strokeWidth={1.75} aria-hidden="true" />
  <span class="sr-only">{t('介面語言')}</span>
  <select value={getLocale()} disabled={busy} onchange={change}>
    {#each LOCALES as item (item.value)}
      <option value={item.value} lang={item.value === 'zh' ? 'zh-Hant' : item.value}>{item.name}</option>
    {/each}
  </select>
</label>

<style>
  .language {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 0 6px 0 12px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 1em;
    background: var(--background-primary);
    color: var(--text-normal);
    font-size: 0.875rem;
  }

  .language:hover {
    border-color: var(--interactive-accent);
  }

  .language:focus-within {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 1px;
  }

  .language :global(svg) {
    flex: none;
    color: var(--text-accent);
  }

  select {
    min-height: 34px;
    border: 0;
    outline: none;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  /* 深色主題時，展開的選項也要有底色（Windows 的下拉清單不會繼承） */
  option {
    background: var(--background-primary);
    color: var(--text-normal);
  }

  @media (pointer: coarse) {
    .language,
    select {
      min-height: 44px;
    }
  }
</style>
