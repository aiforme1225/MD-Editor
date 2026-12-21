<!--
  快捷鍵一覽（Ctrl+/，或狀態列右邊的鍵盤按鈕）：分組列出所有快捷鍵，資料在 shortcuts.ts（和規格書附錄 C 一致）。
  用瀏覽器原生的 <dialog>（showModal）：焦點留在視窗內、Esc 或點遮罩關閉，關閉後焦點回到原本的位置。
  只是說明，不做任何事、不碰 Drive。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { X } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { SHORTCUT_GROUPS } from './shortcuts';

  let { onclose }: { onclose: () => void } = $props();

  let panel = $state<HTMLDialogElement | null>(null);

  onMount(() => {
    // 視窗是直接從頁面移除（不是呼叫 close()），瀏覽器不會自動把焦點還回去，要自己記下來
    const opener = document.activeElement;
    panel?.showModal();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  });
</script>

<!-- 點視窗外面（遮罩）關閉：點到的是 dialog 本身、不是裡面的內容 -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={panel}
  class="panel"
  aria-labelledby="shortcuts-title"
  onmousedown={(event) => event.target === event.currentTarget && onclose()}
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
  onkeydown={(event) => {
    // 再按一次 Ctrl+/ 也能關閉（和打開的按法相同）
    if ((event.ctrlKey || event.metaKey) && (event.key === '/' || event.key === '?')) {
      event.preventDefault();
      event.stopPropagation();
      onclose();
    }
  }}
>
  <header>
    <h2 id="shortcuts-title">{t('快捷鍵')}</h2>
    <button type="button" class="icon" aria-label={t('關閉')} title={t('關閉（Esc）')} onclick={onclose}>
      <X size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </header>
  <p class="hint">{t('macOS 請把 Ctrl 換成 ⌘ Cmd。所有功能也都能從命令面板（Ctrl+P）找到。')}</p>

  <div class="groups">
    {#each SHORTCUT_GROUPS as group (group.title)}
      <section>
        <h3>{group.title}</h3>
        <dl>
          {#each group.items as item (item.label)}
            <div class="row">
              <dt>{item.label}</dt>
              <dd>
                <span class="combo">{#each item.keys as key, index (index)}{#if index > 0}<span class="plus" aria-hidden="true">+</span>{/if}<kbd>{key}</kbd>{/each}</span>
                {#if item.alt}
                  <span class="or">{t('或')}</span>
                  <span class="combo">{#each item.alt as key, index (index)}{#if index > 0}<span class="plus" aria-hidden="true">+</span>{/if}<kbd>{key}</kbd>{/each}</span>
                {/if}
              </dd>
            </div>
          {/each}
        </dl>
      </section>
    {/each}
  </div>
</dialog>

<style>
  .panel::backdrop {
    background: var(--scrim-light);
  }

  /* 手機上左右各留 16px、高度不超過畫面，內容自己捲動；寬螢幕分兩欄 */
  .panel[open] {
    display: flex;
    flex-direction: column;
    width: min(48rem, calc(100vw - 32px));
    max-height: min(44rem, calc(100dvh - 32px));
    padding: 0;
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
    margin: 0 18px 8px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .groups {
    display: grid;
    /* 寬度夠就兩欄；手機上一欄（min() 避免欄寬比視窗寬而出現橫向捲軸） */
    grid-template-columns: repeat(auto-fit, minmax(min(20rem, 100%), 1fr));
    gap: 4px 32px;
    padding: 4px 18px 18px;
    overflow: auto;
  }

  h3 {
    margin: 12px 0 4px;
    color: var(--text-muted);
    font-size: 0.75rem;
    font-weight: 600;
  }

  dl {
    margin: 0;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 0;
    border-bottom: 1px solid var(--background-modifier-border);
    font-size: 0.875rem;
  }

  dt {
    min-width: 0;
    line-height: 1.4;
  }

  dd {
    display: flex;
    flex-wrap: wrap;
    flex-shrink: 0;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    margin: 0;
  }

  .combo {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    white-space: nowrap;
  }

  .plus,
  .or {
    color: var(--text-faint);
    font-size: 0.75rem;
  }

  kbd {
    min-width: 1.5em;
    padding: 1px 5px;
    border: 1px solid var(--background-modifier-border);
    border-bottom-width: 2px;
    border-radius: 4px;
    background: var(--background-secondary);
    color: var(--text-normal);
    font-family: var(--font-interface);
    font-size: 0.75rem;
    text-align: center;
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
