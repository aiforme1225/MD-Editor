<!--
  自訂格式工具列（規格書 F-ED-11）：調整按鈕的順序與是否顯示，電腦版與手機版（窄螢幕）各一份。
  從主題面板或命令面板打開。改了馬上套用（工具列跟著變），只記在這台裝置的瀏覽器，不碰 Drive。
  移動方式：拖曳左邊的把手（滑鼠與手指都可以，用 Pointer Events）或按上移、下移（鍵盤可操作）。
  用瀏覽器原生的 <dialog>（showModal）：焦點留在視窗內、Esc 或點遮罩關閉（和快捷鍵一覽相同）。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { ChevronDown, ChevronUp, GripVertical, Plus, X } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import {
    addToolbarDivider,
    defaultToolbarLayout,
    DIVIDER,
    moveToolbarItem,
    removeToolbarDivider,
    sameToolbarLayout,
    setToolHidden,
    toolbarGroups,
    type ToolbarDevice,
    type ToolbarLayout,
  } from './toolbar-layout';
  import { TOOLS, toolsFor } from './toolbar-tools';

  let {
    device,
    layout,
    onchange,
    onclose,
  }: {
    device: ToolbarDevice;
    layout: ToolbarLayout;
    onchange: (layout: ToolbarLayout) => void;
    onclose: () => void;
  } = $props();

  let panel = $state<HTMLDialogElement | null>(null);
  let list = $state<HTMLOListElement | null>(null);
  /** 拖曳中的項目位置 */
  let dragFrom = $state<number | null>(null);
  /** 放開後會插入在第幾個項目之前（等於項目數＝最後面） */
  let dropAt = $state<number | null>(null);
  /** 給螢幕報讀軟體的移動結果 */
  let announcement = $state('');
  /** 「還原預設」按第一次先變成確認（排好的順序不能復原） */
  let confirmingReset = $state(false);

  const groups = $derived(toolbarGroups(layout).map((group) => toolsFor(group)));
  const isDefault = $derived(sameToolbarLayout(layout, defaultToolbarLayout(device)));
  /** 每一列的 key：按鈕用代號；分組線可以有很多條，用第幾條 */
  const rows = $derived.by(() => {
    let dividers = 0;
    return layout.order.map((id) => ({ id, key: id === DIVIDER ? `divider-${dividers++}` : id }));
  });

  function itemName(id: string): string {
    return id === DIVIDER ? t('分組線') : (TOOLS[id]?.label ?? id);
  }

  function move(from: number, to: number) {
    const id = layout.order[from];
    if (id === undefined) return;
    onchange(moveToolbarItem(layout, from, to));
    confirmingReset = false;
    announcement = t('{0}移到第 {1} 個', itemName(id), to + 1);
  }

  /** 依手指或滑鼠的高度，算出放開後會插入的位置：超過哪一列的中線就排在它後面 */
  function dropIndexAt(y: number): number {
    const items = list ? [...list.children] : [];
    const index = items.findIndex((item) => {
      const box = item.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    return index < 0 ? items.length : index;
  }

  /**
   * 拖曳：拖曳途中只畫插入線，放開才真的移動。途中不搬動 DOM：
   * 被按住的把手一旦被移動，手指的事件就斷了（pointer capture 會被釋放）。
   */
  function startDrag(event: PointerEvent, index: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    dragFrom = index;
    dropAt = index;
    let lastY = event.clientY;
    let frame = 0;

    /** 手指停在清單上下緣時持續捲動（清單比畫面長，手機上一定會用到） */
    const autoScroll = () => {
      if (list) {
        const box = list.getBoundingClientRect();
        const speed = lastY < box.top + 48 ? -8 : lastY > box.bottom - 48 ? 8 : 0;
        if (speed !== 0) {
          list.scrollTop += speed;
          dropAt = dropIndexAt(lastY);
        }
      }
      frame = requestAnimationFrame(autoScroll);
    };
    frame = requestAnimationFrame(autoScroll);

    const onMove = (next: PointerEvent) => {
      lastY = next.clientY;
      dropAt = dropIndexAt(lastY);
    };
    const finish = (commit: boolean) => {
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      const from = dragFrom;
      const at = dropAt;
      dragFrom = null;
      dropAt = null;
      if (!commit || from === null || at === null) return;
      // 插入點在自己後面時，拿掉自己之後位置會少一個
      const to = at > from ? at - 1 : at;
      if (to !== from) move(from, to);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
  }

  function reset() {
    if (!confirmingReset) {
      confirmingReset = true;
      return;
    }
    confirmingReset = false;
    onchange(defaultToolbarLayout(device));
    announcement = t('已還原預設的工具列');
  }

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
  aria-labelledby="toolbar-customizer-title"
  onmousedown={(event) => event.target === event.currentTarget && onclose()}
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
>
  <header>
    <h2 id="toolbar-customizer-title">{t('自訂格式工具列（{0}）', device === 'mobile' ? t('手機版') : t('電腦版'))}</h2>
    <button type="button" class="icon" aria-label={t('關閉')} title={t('關閉（Esc）')} onclick={onclose}>
      <X size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </header>

  <!-- 預覽：手機編輯時才看得到工具列，這裡先看排起來的樣子 -->
  <div class="preview" class:wrap={device === 'desktop'} aria-hidden="true">
    {#each groups as group, index (index)}
      {#if index > 0}<span class="preview-divider"></span>{/if}
      {#each group as tool (tool.id)}
        {@const Icon = tool.icon}
        <span class="preview-tool"><Icon size={18} strokeWidth={1.75} /></span>
      {/each}
    {:else}
      <span class="preview-empty">{t('所有按鈕都隱藏了')}</span>
    {/each}
  </div>

  <p class="hint">
    {t('拖曳')} <GripVertical size={14} strokeWidth={1.75} aria-hidden="true" class="inline-icon" /> {t('調整順序，取消勾選就不顯示。 分組線之間的按鈕是一組。{0}', device === 'mobile' ? t('「收起鍵盤」固定在最右邊。') : t('「隱藏工具列」固定在最右邊。'))}
  </p>

  <ol bind:this={list} class="rows" class:dragging={dragFrom !== null}>
    {#each rows as row, index (row.key)}
      {@const tool = TOOLS[row.id]}
      {@const hidden = layout.hidden.includes(row.id)}
      <li
        class="row"
        class:divider-row={row.id === DIVIDER}
        class:lifted={dragFrom === index}
        class:drop-before={dropAt === index && dragFrom !== null && dropAt !== dragFrom && dropAt !== dragFrom + 1}
        class:drop-after={dropAt === rows.length && index === rows.length - 1 && dragFrom !== rows.length - 1}
      >
        <span
          class="grip"
          role="presentation"
          title={t('拖曳調整順序')}
          onpointerdown={(event) => startDrag(event, index)}
        >
          <GripVertical size={16} strokeWidth={1.75} aria-hidden="true" />
        </span>

        {#if tool}
          {@const Icon = tool.icon}
          <label class="item" class:off={hidden}>
            <input type="checkbox" checked={!hidden} onchange={(event) => onchange(setToolHidden(layout, row.id, !event.currentTarget.checked))} />
            <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
            <span class="name">{tool.label}</span>
          </label>
        {:else}
          <span class="item divider-item">
            <span class="name">{t('分組線')}</span>
            <span class="rule" aria-hidden="true"></span>
          </span>
          <button type="button" class="icon" aria-label={t('刪除這條分組線')} title={t('刪除這條分組線')} onclick={() => onchange(removeToolbarDivider(layout, index))}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        {/if}

        <button type="button" class="icon" aria-label={t('{0}上移', itemName(row.id))} title={t('上移')} disabled={index === 0} onclick={() => move(index, index - 1)}>
          <ChevronUp size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button type="button" class="icon" aria-label={t('{0}下移', itemName(row.id))} title={t('下移')} disabled={index === rows.length - 1} onclick={() => move(index, index + 1)}>
          <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </li>
    {/each}
  </ol>

  <footer>
    <button
      type="button"
      class="text"
      onclick={() => {
        onchange(addToolbarDivider(layout));
        list?.scrollTo({ top: 0 });
      }}
    >
      <Plus size={16} strokeWidth={1.75} aria-hidden="true" />{t('新增分組線')}
    </button>
    <button type="button" class="text" class:confirm={confirmingReset} disabled={isDefault} onclick={reset} onblur={() => (confirmingReset = false)}>
      {confirmingReset ? t('確定還原？') : t('還原預設')}
    </button>
    <button type="button" class="text primary" onclick={onclose}>{t('完成')}</button>
  </footer>

  <div class="sr-only" aria-live="polite">{announcement}</div>
</dialog>

<style>
  .panel::backdrop {
    background: var(--scrim-light);
  }

  .panel[open] {
    display: flex;
    flex-direction: column;
    width: min(30rem, calc(100vw - 32px));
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
    padding: 12px 10px 8px 18px;
  }

  h2 {
    flex: 1;
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }

  /* 預覽：和工具列同樣的 32px 按鈕與 18px 分組線；放不下時左右滑動 */
  .preview {
    display: flex;
    flex: none;
    align-items: center;
    gap: 2px;
    min-height: 40px;
    margin: 0 18px;
    padding: 4px 6px;
    overflow-x: auto;
    scrollbar-width: thin;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-secondary);
  }

  /* 電腦版的工具列放不下時換行，手機版一列左右滑；預覽照實際的樣子 */
  .preview.wrap {
    flex-wrap: wrap;
    overflow-x: visible;
  }

  .preview-tool {
    display: grid;
    flex: none;
    place-items: center;
    width: 28px;
    height: 28px;
    color: var(--text-muted);
  }

  .preview-divider {
    flex: none;
    width: 1px;
    height: 18px;
    margin: 0 4px;
    background: var(--background-modifier-border);
  }

  .preview-empty {
    padding: 0 4px;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .hint {
    margin: 8px 18px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .hint :global(.inline-icon) {
    vertical-align: -2px;
  }

  .rows {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0 8px;
    overflow-y: auto;
    list-style: none;
    border-top: 1px solid var(--background-modifier-border);
    border-bottom: 1px solid var(--background-modifier-border);
  }

  /* 拖曳途中不要選到文字 */
  .rows.dragging {
    user-select: none;
  }

  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 36px;
    border-radius: 4px;
  }

  .row:hover {
    background: var(--background-modifier-hover);
  }

  .row.lifted {
    background: var(--background-modifier-hover);
    opacity: 0.6;
  }

  /* 插入線：放開後會排在這裡 */
  .row.drop-before::before,
  .row.drop-after::after {
    position: absolute;
    right: 0;
    left: 0;
    height: 2px;
    background: var(--interactive-accent);
    content: '';
  }

  .row.drop-before::before {
    top: -1px;
  }

  .row.drop-after::after {
    bottom: -1px;
  }

  /* 把手：touch-action none 才不會被瀏覽器當成捲動清單 */
  .grip {
    display: grid;
    flex: none;
    place-items: center;
    width: 28px;
    height: 32px;
    color: var(--text-faint);
    cursor: grab;
    touch-action: none;
  }

  .rows.dragging .grip {
    cursor: grabbing;
  }

  .item {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 32px;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .item input {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--interactive-accent);
  }

  .item.off {
    color: var(--text-muted);
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .divider-item {
    color: var(--text-muted);
    font-size: 0.8125rem;
    cursor: default;
  }

  .rule {
    flex: 1;
    height: 0;
    border-top: 1px dashed var(--text-faint);
  }

  .icon {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .icon:hover:not(:disabled) {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  .icon:disabled {
    opacity: 0.4;
    cursor: default;
  }

  footer {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 18px 12px;
  }

  /* 「完成」靠右，和左邊兩個次要按鈕分開 */
  footer .primary {
    margin-left: auto;
  }

  .text {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 32px;
    padding: 4px 10px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    background: var(--background-primary);
    color: var(--text-normal);
    font: inherit;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .text:hover:not(:disabled) {
    border-color: var(--text-faint);
  }

  .text:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .text.confirm {
    border-color: var(--interactive-accent);
    font-weight: 600;
  }

  .text.primary {
    border-color: var(--interactive-accent);
    background: var(--interactive-accent);
    color: var(--text-on-accent);
    font-weight: 600;
  }

  .text.primary:hover {
    background: var(--interactive-accent-hover);
  }

  button:focus-visible,
  .item input:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: 1px;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* 手機：對話框占滿整個畫面（避開瀏海與底部手勢列），清單自己捲動 */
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

  /* 觸控裝置：把手、按鈕放大到 44px，手指好點 */
  @media (pointer: coarse) {
    .row {
      min-height: 44px;
    }

    .grip {
      width: 40px;
      height: 44px;
    }

    .icon {
      width: 44px;
      height: 44px;
    }

    .item {
      min-height: 44px;
    }

    .item input {
      width: 20px;
      height: 20px;
    }

    .text {
      min-height: 44px;
    }
  }
</style>
