/**
 * 方向鍵在一組按鈕之間移動焦點（roving tabindex，WAI-ARIA 的 toolbar／tablist／tree／menu 標準做法，2026-10-23 critique）：
 * - 整組只佔一個 Tab 停駐點：按 Tab 進來停在「目前的那一個」（選中的分頁、目前的檔案，或上次停留的按鈕），再按 Tab 就離開這一組
 * - 組內用方向鍵移動，Home／End 跳到第一個／最後一個；停用的按鈕跳過
 * - 項目會變動（分頁開關、資料夾展開），用 MutationObserver 隨時重新整理 tabindex
 *
 * 用法（Svelte action）：<div role="toolbar" use:roving={{ selector: 'button' }}>
 */
export interface RovingOptions {
  /** 組內項目的選擇器（相對於容器） */
  selector: string;
  /** horizontal：←／→；vertical：↑／↓ */
  orientation?: 'horizontal' | 'vertical';
}

/** 沒有停用、看得到的項目 */
function itemsOf(node: HTMLElement, selector: string): HTMLElement[] {
  return [...node.querySelectorAll<HTMLElement>(selector)].filter(
    (item) => !(item as HTMLButtonElement).disabled && item.getAttribute('aria-disabled') !== 'true',
  );
}

/** 一開始停在哪一個：選中的分頁、目前開啟的檔案，否則第一個 */
function preferred(items: HTMLElement[]): HTMLElement | undefined {
  return (
    items.find((item) => item.getAttribute('aria-selected') === 'true' || item.getAttribute('aria-current') === 'page') ?? items[0]
  );
}

export function roving(node: HTMLElement, options: RovingOptions) {
  let opts = options;
  /** 上次停留（取得焦點）的項目 */
  let active: HTMLElement | null = null;

  const normalize = () => {
    const items = itemsOf(node, opts.selector);
    if (!active || !items.includes(active)) active = preferred(items) ?? null;
    // 選中的分頁換了（例如點了別的分頁）：Tab 進來時要停在新的那一個
    const selected = items.find((item) => item.getAttribute('aria-selected') === 'true');
    if (selected && !node.contains(document.activeElement)) active = selected;
    for (const item of node.querySelectorAll<HTMLElement>(opts.selector)) {
      const next = item === active ? '0' : '-1';
      if (item.getAttribute('tabindex') !== next) item.setAttribute('tabindex', next);
    }
  };

  const onKeydown = (event: KeyboardEvent) => {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    const items = itemsOf(node, opts.selector);
    const current = items.findIndex((item) => item === event.target);
    if (current < 0) return;
    const vertical = opts.orientation === 'vertical';
    let next = current;
    if (event.key === (vertical ? 'ArrowDown' : 'ArrowRight')) next = (current + 1) % items.length;
    else if (event.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) next = (current - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    active = items[next] ?? null;
    normalize();
    active?.focus();
  };

  const onFocusin = (event: FocusEvent) => {
    const target = event.target as HTMLElement;
    if (itemsOf(node, opts.selector).includes(target)) {
      active = target;
      normalize();
    }
  };

  const observer = new MutationObserver(normalize);
  observer.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-selected', 'aria-current', 'disabled'] });
  node.addEventListener('keydown', onKeydown);
  node.addEventListener('focusin', onFocusin);
  normalize();

  return {
    update(next: RovingOptions) {
      opts = next;
      normalize();
    },
    destroy() {
      observer.disconnect();
      node.removeEventListener('keydown', onKeydown);
      node.removeEventListener('focusin', onFocusin);
    },
  };
}
