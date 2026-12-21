<!--
  格式工具列（規格書 F-ED-11）：只插入標準 Markdown 語法。
  按下時不搶走編輯器的焦點與選取範圍；選字中、唯讀時不動作。

  顯示哪些按鈕、順序與分組由使用者自訂（layout，toolbar-layout.ts；對話框在 ToolbarCustomizer.svelte）。
  「Hn」按鈕點了往下展開 H4～H6（手機版往上，因為工具列貼著鍵盤）。

  手機版（mobile，規格書 F-UI-5）：放在畫面底部、貼著螢幕鍵盤上方，只排一列、左右滑動；
  預設常用的排前面（復原、縮排、內部連結、待辦），多了手機鍵盤沒有的「縮排／取消縮排」（沒有 Tab 鍵）
  與「[[ 內部連結」，最右邊固定一個「收起鍵盤」。
  電腦版最右邊有「隱藏工具列」（onhide）；要再顯示時從主題面板或命令面板打開。
-->
<script lang="ts">
  import { t } from '../i18n';
  import { roving } from './roving';
  import type { EditorView } from '@codemirror/view';
  import { ChevronDown, ChevronsUp, KeyboardOff } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { defaultToolbarLayout, toolbarGroups, type ToolbarLayout } from './toolbar-layout';
  import { type Tool, toolsFor } from './toolbar-tools';

  let {
    view,
    disabled = false,
    mobile = false,
    layout,
    onhide,
  }: {
    view: EditorView | null;
    disabled?: boolean;
    /** 手機版：一列、可左右滑動，多了「收起鍵盤」（見檔頭說明） */
    mobile?: boolean;
    /** 使用者自訂的按鈕順序與顯示（prefs.ts）；沒給時用預設值 */
    layout?: ToolbarLayout;
    /** 電腦版的「隱藏工具列」 */
    onhide?: () => void;
  } = $props();

  const groups = $derived(toolbarGroups(layout ?? defaultToolbarLayout(mobile ? 'mobile' : 'desktop')).map((group) => toolsFor(group)));

  /** 展開中的下拉選單（Hn）；手機版的按鈕列會左右捲動，選單要放在按鈕列外面、用固定位置，才不會被切掉 */
  let menu = $state.raw<{ tool: Tool; trigger: HTMLElement; left: number; top: number } | null>(null);
  let menuEl = $state<HTMLElement | null>(null);

  async function toggleMenu(tool: Tool, event: MouseEvent) {
    if (menu?.tool.label === tool.label) {
      menu = null;
      return;
    }
    const trigger = event.currentTarget as HTMLElement;
    const box = trigger.getBoundingClientRect();
    // 先用按鈕的位置畫出來，量到選單寬度後再夾進畫面裡（靠右的按鈕不會超出去）
    menu = { tool, trigger, left: box.left, top: mobile ? box.top - 4 : box.bottom + 4 };
    await tick();
    if (menu && menuEl) menu = { ...menu, left: Math.max(8, Math.min(box.left, window.innerWidth - menuEl.offsetWidth - 8)) };
    // 用鍵盤打開（click 的 detail 是 0）：焦點移到第一個項目
    if (event.detail === 0) menuEl?.querySelector('button')?.focus();
  }

  /** 關閉選單；焦點在選單裡（用鍵盤操作）時還給按鈕，不然焦點會掉到頁面最上面 */
  function closeMenu() {
    if (menu && menuEl?.contains(document.activeElement)) menu.trigger.focus();
    menu = null;
  }

  function runMenuItem(item: Tool) {
    if (view) item.run(view);
    closeMenu();
  }

  /** 收起螢幕鍵盤：讓編輯器失去焦點（手機版工具列也會跟著收起） */
  function hideKeyboard() {
    view?.contentDOM.blur();
  }

  function title(tool: Tool) {
    return tool.shortcut ? t('{0}（{1}）', tool.label, tool.shortcut) : tool.label;
  }

  /**
   * 手機版的按鈕列右邊還有按鈕（還沒滑到底）：右緣淡出，提示可以往左滑看更多（2026-11-02 polish）。
   * 捲動、視窗大小改變時重新判斷；滑到最右邊時淡出消失，最後一顆按鈕完整顯示
   */
  let more = $state(false);
  let toolsEl = $state<HTMLElement | null>(null);
  const updateMore = () => {
    if (toolsEl) more = toolsEl.scrollLeft + toolsEl.clientWidth < toolsEl.scrollWidth - 1;
  };
  // 自訂工具列後按鈕變多或變少：容器大小沒變，ResizeObserver 不會觸發，要自己重新判斷
  $effect(() => {
    void groups;
    updateMore();
  });
  function trackOverflow(node: HTMLElement) {
    const update = () => {
      updateMore();
      // 按鈕列捲動後選單就對不準按鈕了，先收起來
      menu = null;
    };
    const observer = new ResizeObserver(update);
    observer.observe(node);
    node.addEventListener('scroll', update, { passive: true });
    update();
    return {
      destroy() {
        observer.disconnect();
        node.removeEventListener('scroll', update);
      },
    };
  }
</script>

<!-- 整列只佔一個 Tab 停駐點，用 ←／→ 在按鈕之間移動（roving.ts） -->
<div class="toolbar" class:mobile role="toolbar" aria-label={t('格式工具列')} use:roving={{ selector: 'button' }}>
  <div bind:this={toolsEl} class="tools" class:more={mobile && more} use:trackOverflow>
  {#each groups as group, index (index)}
    <!-- 一組按鈕不拆開：視窗窄到放不下時整組換到下一列，不會只剩一顆按鈕孤零零在第二列（2026-11-02 polish） -->
    <span class="group">
    {#if index > 0}<span class="divider" aria-hidden="true"></span>{/if}
    {#each group as tool (tool.id)}
      {@const Icon = tool.icon}
      <button
        type="button"
        class:has-menu={!!tool.menu}
        class:open={menu?.tool.label === tool.label}
        title={title(tool)}
        aria-label={title(tool)}
        aria-haspopup={tool.menu ? 'menu' : undefined}
        aria-expanded={tool.menu ? menu?.tool.label === tool.label : undefined}
        disabled={disabled || !view}
        onmousedown={(event) => event.preventDefault()}
        onclick={(event) => {
          if (tool.menu) void toggleMenu(tool, event);
          else if (view) tool.run(view);
        }}
      >
        <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
        {#if tool.menu}<span class="caret"><ChevronDown size={10} strokeWidth={2.5} aria-hidden="true" /></span>{/if}
      </button>
    {/each}
    </span>
  {/each}
  </div>
  {#if onhide && !mobile}
    <button
      type="button"
      class="hide-toolbar"
      title={t('隱藏工具列（要再顯示：主題面板或命令面板）')}
      aria-label={t('隱藏工具列')}
      onmousedown={(event) => event.preventDefault()}
      onclick={onhide}
    >
      <ChevronsUp size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
  {#if mobile}
    <button
      type="button"
      class="hide-keyboard"
      title={t('收起鍵盤')}
      aria-label={t('收起鍵盤')}
      onmousedown={(event) => event.preventDefault()}
      onclick={hideKeyboard}
    >
      <KeyboardOff size={18} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
</div>

<!-- 點選單外面、按 Esc、捲動按鈕列、視窗大小改變都收起來 -->
<svelte:window
  onpointerdown={(event) => {
    const target = event.target as Node;
    if (menu && !menuEl?.contains(target) && !menu.trigger.contains(target)) menu = null;
  }}
  onkeydown={(event) => {
    if (menu && event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      closeMenu();
    }
  }}
  onresize={() => (menu = null)}
/>

{#if menu && !disabled}
  <div
    bind:this={menuEl}
    class="menu"
    class:mobile
    role="menu"
    tabindex="-1"
    aria-label={menu.tool.label}
    style:left="{menu.left}px"
    style:top="{menu.top}px"
    use:roving={{ selector: 'button' }}
  >
    {#each menu.tool.menu ?? [] as item (item.label)}
      {@const ItemIcon = item.icon}
      <button
        type="button"
        role="menuitem"
        title={title(item)}
        aria-label={title(item)}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => runMenuItem(item)}
      >
        <ItemIcon size={18} strokeWidth={1.75} aria-hidden="true" />
      </button>
    {/each}
  </div>
{/if}

<style>
  .toolbar {
    display: flex;
    align-items: center;
    padding: 4px 6px;
    border-bottom: 1px solid var(--background-modifier-border);
    background: var(--background-primary);
  }

  .tools {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    min-width: 0;
  }

  /* 一組按鈕（復原、標題、文字格式、清單、區塊）：組內不換行 */
  .group {
    display: flex;
    flex: none;
    align-items: center;
    gap: 2px;
  }

  /*
   * 手機版：在畫面底部（鍵盤上方），上面畫分隔線；只排一列，左右滑動看其餘按鈕（不顯示捲軸）；
   * 按鈕 44px（手指的建議點擊尺寸），「收起鍵盤」固定在最右邊、不跟著捲動
   */
  .toolbar.mobile {
    padding: 0 0 0 4px;
    border-top: 1px solid var(--background-modifier-border);
    border-bottom: 0;
    background: var(--background-secondary);
  }

  .mobile .tools {
    flex-wrap: nowrap;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }

  .mobile .tools::-webkit-scrollbar {
    display: none;
  }

  /* 右邊還有按鈕：最右邊約半顆按鈕寬淡出 */
  .mobile .tools.more {
    mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
  }

  .mobile button {
    flex: none;
    width: 44px;
    height: 44px;
  }

  .mobile .divider {
    flex: none;
    margin: 0 2px;
  }

  /* 隱藏工具列：放在最右邊、比格式按鈕淡，避免和格式按鈕搞混 */
  .hide-toolbar {
    flex: none;
    width: 24px;
    color: var(--text-faint);
  }

  .mobile .hide-keyboard {
    border-left: 1px solid var(--background-modifier-border);
    border-radius: 0;
  }

  .divider {
    width: 1px;
    height: 18px;
    margin: 0 1px;
    background: var(--background-modifier-border);
  }

  button {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition: background-color 150ms ease-out, color 150ms ease-out;
  }

  button:hover:not(:disabled),
  button.open {
    background: var(--background-modifier-hover);
    color: var(--text-normal);
  }

  /* 有下拉選單的按鈕：右下角一個小箭頭 */
  button.has-menu {
    position: relative;
  }

  .caret {
    position: absolute;
    right: 1px;
    bottom: 2px;
    display: grid;
  }

  /* 下拉選單：和 Hn 同樣大小的按鈕排成一列；手機版貼著鍵盤，往上展開 */
  .menu {
    position: fixed;
    z-index: 25;
    display: flex;
    gap: 2px;
    padding: 4px;
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    background: var(--background-primary);
    box-shadow: var(--shadow-overlay);
  }

  .menu.mobile {
    transform: translateY(-100%);
  }

  .menu.mobile button {
    width: 44px;
    height: 44px;
  }

  button:focus-visible {
    outline: 2px solid var(--interactive-accent);
    outline-offset: -2px;
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.4;
  }

  @media (prefers-reduced-motion: reduce) {
    button {
      transition: none;
    }
  }
</style>
