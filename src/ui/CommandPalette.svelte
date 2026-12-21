<!--
  命令面板（Ctrl+P，規格書 F-UI-8）：列出所有命令與快捷鍵，輸入文字模糊搜尋（含中文），最近用過的排前面。
  ↑↓ 選擇、Enter 執行、Esc 關閉；中文輸入法選字中按的 Enter、方向鍵不處理（F-ED-6）。
  外觀和快速切換相同。命令清單由編輯器主畫面提供（commands.ts）。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { Command } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { type PaletteCommand, rankCommands } from './commands';

  let {
    commands,
    recent,
    onrun,
    onclose,
  }: {
    commands: readonly PaletteCommand[];
    recent: readonly string[];
    onrun: (command: PaletteCommand) => void;
    onclose: () => void;
  } = $props();

  let query = $state('');
  let selected = $state(0);
  let input = $state<HTMLInputElement | null>(null);
  let list = $state<HTMLUListElement | null>(null);
  const items = $derived(rankCommands(commands, recent, query));

  onMount(() => input?.focus());

  $effect(() => {
    void query;
    selected = 0;
  });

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
      const command = items[selected];
      if (command) onrun(command);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onclose();
    }
  }

  function scrollSelected() {
    queueMicrotask(() => list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
  }
</script>

<div class="backdrop" role="presentation" onmousedown={(event) => event.target === event.currentTarget && onclose()}>
  <div class="palette" role="dialog" aria-modal="true" aria-label={t('命令面板')}>
    <label class="search">
      <Command size={16} strokeWidth={1.75} aria-hidden="true" />
      <input
        bind:this={input}
        bind:value={query}
        placeholder={t('輸入命令')}
        aria-label={t('輸入命令')}
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-results"
        aria-activedescendant={items.length > 0 ? `palette-item-${selected}` : undefined}
        autocomplete="off"
        spellcheck="false"
        onkeydown={onKey}
      />
    </label>
    <ul bind:this={list} id="palette-results" role="listbox" aria-label={t('命令')}>
      {#each items as command, index (command.id)}
        <li
          id="palette-item-{index}"
          role="option"
          aria-selected={index === selected}
          class:on={index === selected}
          onmousemove={() => (selected = index)}
          onmousedown={(event) => {
            event.preventDefault();
            onrun(command);
          }}
        >
          <span class="name">{command.name}</span>
          {#if command.shortcut}<kbd>{command.shortcut}</kbd>{/if}
        </li>
      {:else}
        <li class="empty">{t('找不到符合的命令')}</li>
      {/each}
    </ul>
    <footer>
      <span><kbd>↑</kbd><kbd>↓</kbd> {t('選擇')}</span>
      <span><kbd>Enter</kbd> {t('執行')}</span>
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

  .palette {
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
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 4px;
    font-size: 0.875rem;
    cursor: pointer;
  }

  li.on {
    background: var(--background-modifier-hover);
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .empty {
    color: var(--text-muted);
    cursor: default;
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
    color: var(--text-muted);
    font-family: var(--font-interface);
    font-size: 0.75rem;
  }

  /* 觸控裝置（手機、平板）：每一列至少 44px 高（手指的建議點擊尺寸），不容易點到隔壁那一列；用滑鼠時維持原本的密度 */
  @media (pointer: coarse) {
    li {
      min-height: 44px;
    }
  }

  /* 手機：貼在畫面上方，高度不超過扣掉螢幕鍵盤後的畫面；不顯示按鍵說明 */
  @media (max-width: 600px) {
    .backdrop {
      padding: calc(var(--viewport-top, 0px) + env(safe-area-inset-top) + 8px) 8px 0;
    }

    .palette {
      width: 100%;
      max-height: calc(var(--viewport-height, 100dvh) - env(safe-area-inset-top) - 16px);
    }

    footer {
      display: none;
    }
  }
</style>
