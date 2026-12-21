<!--
  vault 切換選單（規格書 F-VAULT-3、F-VAULT-4）：點狀態列中間的「vault：名稱」打開，
  列出最近用過的 vault，點一個就打開那個 vault 上次的分頁（或最近開過的筆記）。
  可以從清單移除（同時清除那個 vault 在這台電腦的索引與設定，不會動到 Drive 上的任何檔案）。
  要加入新的 vault：從首頁「開啟 vault…」選擇，或從 Google Drive 開啟那個 vault 裡的任何一篇筆記，就會自動加進來（和使用說明書 8.7 一致）。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { Trash2, X } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';

  let {
    vaults,
    currentId,
    onopen,
    onremove,
    onclose,
  }: {
    vaults: readonly { id: string; name: string }[];
    currentId: string | null;
    onopen: (vault: { id: string; name: string }) => void;
    onremove: (vault: { id: string; name: string }) => void;
    onclose: () => void;
  } = $props();

  let panel = $state<HTMLDivElement | null>(null);
  /** 按一次「移除」先問一次，避免誤按 */
  let confirming = $state<string | null>(null);

  onMount(() => void tick().then(() => panel?.focus()));
</script>

<svelte:window
  onmousedown={(event) => {
    if (panel && !panel.contains(event.target as Node)) onclose();
  }}
/>

<div
  bind:this={panel}
  class="panel"
  role="dialog"
  aria-label={t('切換 vault')}
  tabindex="-1"
  onkeydown={(event) => event.key === 'Escape' && (event.preventDefault(), onclose())}
>
  <header>
    <h2>{t('切換 vault')}</h2>
    <button type="button" class="icon" aria-label={t('關閉')} title={t('關閉（Esc）')} onclick={onclose}>
      <X size={14} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </header>
  <ul>
    {#each vaults as vault (vault.id)}
      <li class:current={vault.id === currentId}>
        <button type="button" class="open" disabled={vault.id === currentId} onclick={() => onopen(vault)}>
          {vault.name}{#if vault.id === currentId}<span class="tag">{t('目前')}</span>{/if}
        </button>
        {#if vault.id !== currentId}
          {#if confirming === vault.id}
            <button type="button" class="text" onclick={() => onremove(vault)}>{t('確定移除')}</button>
            <button type="button" class="text" onclick={() => (confirming = null)}>{t('取消')}</button>
          {:else}
            <button
              type="button"
              class="icon"
              aria-label={t('從清單移除「{0}」', vault.name)}
              title={t('從清單移除（清除這台電腦上的索引，不會動到 Drive）')}
              onclick={() => (confirming = vault.id)}
            >
              <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          {/if}
        {/if}
      </li>
    {/each}
  </ul>
  <p class="hint">{t('要加入其他 vault：回到首頁按「開啟 vault…」，或在 Google Drive 開啟那個 vault 裡的任何一篇筆記。')}</p>
</div>

<style>
  .panel {
    position: fixed;
    left: 50%;
    bottom: 36px;
    z-index: 25;
    width: min(22rem, calc(100vw - 24px));
    transform: translateX(-50%);
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
    outline: none;
  }

  header {
    display: flex;
    align-items: center;
    padding: 8px 8px 4px 14px;
  }

  h2 {
    flex: 1;
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
  }

  ul {
    margin: 0;
    padding: 0 6px 4px;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .open {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 6px 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-normal);
    font: inherit;
    font-size: 0.875rem;
    text-align: left;
    cursor: pointer;
  }

  .open:hover:not(:disabled) {
    background: var(--background-modifier-hover);
  }

  .open:disabled {
    cursor: default;
  }

  .tag {
    padding: 0 6px;
    border-radius: 1em;
    background: var(--tag-background);
    color: var(--text-accent);
    font-size: 0.75rem;
  }

  .icon {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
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

  .text {
    padding: 3px 8px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.75rem;
    cursor: pointer;
  }

  .hint {
    margin: 4px 14px 10px;
    color: var(--text-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  /* 觸控裝置（手機、平板）：每一列至少 44px 高（手指的建議點擊尺寸），不容易點到隔壁那一列；用滑鼠時維持原本的密度 */
  @media (pointer: coarse) {
    .open {
      min-height: 44px;
    }

    .icon {
      width: 40px;
      height: 40px;
    }
  }

  /* 手機：放在狀態列（含底部手勢列）上方 */
  @media (max-width: 768px) {
    .panel {
      bottom: calc(env(safe-area-inset-bottom) + 52px);
    }
  }
</style>
