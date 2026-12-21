/**
 * 格式工具列的自訂版面（規格書 F-ED-11，2026-11-04 使用者要求）：哪些按鈕要顯示、排列順序、在哪裡分組。
 * 電腦版與手機版（窄螢幕）各有一份，記在這台裝置的瀏覽器（prefs.ts），不寫進 Vault（鐵則 S-2）。
 * 這裡只整理資料（按鈕的代號），不碰編輯器與畫面；按鈕的圖示與動作在 toolbar-tools.ts。
 */

export type ToolbarDevice = 'desktop' | 'mobile';

/** 順序清單裡代表「分組線」的記號：分組線之間的按鈕是一組，視窗太窄時整組換行，不會拆開 */
export const DIVIDER = '|';

export interface ToolbarLayout {
  /** 按鈕代號與分組線，由左到右；隱藏的按鈕也留在清單裡，重新顯示時回到原本的位置 */
  order: string[];
  /** 隱藏的按鈕代號 */
  hidden: string[];
}

/** 所有可以放上工具列的按鈕（代號要和 toolbar-tools.ts 一致，tests/ui/toolbar-layout.test.ts 會檢查） */
export const TOOL_IDS: readonly string[] = [
  'undo',
  'redo',
  'heading-1',
  'heading-2',
  'heading-3',
  'heading-more',
  'bold',
  'italic',
  'strikethrough',
  'highlight',
  'inline-code',
  'link',
  'bullet-list',
  'ordered-list',
  'task-list',
  'quote',
  'callout',
  'code-block',
  'table',
  'horizontal-rule',
  'outdent',
  'indent',
  'wikilink',
];

/** 預設版面。電腦版：和 Obsidian 的編輯工具列相近的分組；縮排與內部連結有快捷鍵或可以直接打，預設隱藏 */
const DESKTOP_DEFAULT: ToolbarLayout = {
  order: [
    'undo', 'redo', DIVIDER,
    'heading-1', 'heading-2', 'heading-3', 'heading-more', DIVIDER,
    'bold', 'italic', 'strikethrough', 'highlight', 'inline-code', 'link', DIVIDER,
    'bullet-list', 'ordered-list', 'task-list', 'quote', DIVIDER,
    'callout', 'code-block', 'table', 'horizontal-rule',
    'outdent', 'indent', 'wikilink',
  ],
  hidden: ['outdent', 'indent', 'wikilink'],
};

/** 手機版：最常用的排在一打開就看得到的前面，其餘往右滑 */
const MOBILE_DEFAULT: ToolbarLayout = {
  order: [
    'undo', 'redo', DIVIDER,
    'outdent', 'indent', DIVIDER,
    'wikilink', 'task-list', 'bullet-list', 'ordered-list', DIVIDER,
    'bold', 'italic', 'highlight', 'strikethrough', 'inline-code', 'link', DIVIDER,
    'heading-1', 'heading-2', 'heading-3', 'heading-more', DIVIDER,
    'quote', 'callout', 'code-block', 'table', 'horizontal-rule',
  ],
  hidden: [],
};

/** 取得預設版面（每次回傳新的陣列，呼叫端改了也不會影響預設值） */
export function defaultToolbarLayout(device: ToolbarDevice): ToolbarLayout {
  const layout = device === 'mobile' ? MOBILE_DEFAULT : DESKTOP_DEFAULT;
  return { order: [...layout.order], hidden: [...layout.hidden] };
}

/**
 * 使用者自訂之後才新增、而且屬於某個既有按鈕的新按鈕：直接排在那個按鈕後面，跟著它顯示或隱藏，
 * 不用到自訂清單的最後面找（例如 Hn 接在 H3 後面）
 */
const INSERT_AFTER: Readonly<Record<string, string>> = { 'heading-more': 'heading-3' };

/**
 * 把讀到的資料整理成可用的版面：格式不對（被手動改壞）時用預設值；
 * 不認得的代號（舊版留下的）丟掉、重複的只留第一個；
 * 之後新增的按鈕排到最後並先隱藏，不打亂使用者排好的工具列（INSERT_AFTER 列出的例外）。
 */
export function normalizeToolbarLayout(value: unknown, device: ToolbarDevice): ToolbarLayout {
  const raw = value as { order?: unknown; hidden?: unknown } | null;
  if (!raw || !Array.isArray(raw.order)) return defaultToolbarLayout(device);
  const seen = new Set<string>();
  const order: string[] = [];
  for (const id of raw.order) {
    if (id === DIVIDER) order.push(DIVIDER);
    else if (typeof id === 'string' && TOOL_IDS.includes(id) && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  const hidden = new Set(Array.isArray(raw.hidden) ? raw.hidden.filter((id): id is string => seen.has(id)) : []);
  for (const id of TOOL_IDS) {
    if (seen.has(id)) continue;
    const anchor = INSERT_AFTER[id];
    const at = anchor === undefined ? -1 : order.indexOf(anchor);
    if (at >= 0) {
      order.splice(at + 1, 0, id);
      if (anchor !== undefined && hidden.has(anchor)) hidden.add(id);
    } else {
      order.push(id);
      hidden.add(id);
    }
  }
  return { order, hidden: [...hidden] };
}

/** 把 from 位置的項目移到 to 位置（to 是移動後的位置）；位置超出範圍時不動 */
export function moveToolbarItem(layout: ToolbarLayout, from: number, to: number): ToolbarLayout {
  if (from === to || from < 0 || from >= layout.order.length || to < 0 || to >= layout.order.length) return layout;
  const order = [...layout.order];
  const [moved] = order.splice(from, 1);
  if (moved !== undefined) order.splice(to, 0, moved);
  return { ...layout, order };
}

/** 顯示或隱藏一個按鈕 */
export function setToolHidden(layout: ToolbarLayout, id: string, hidden: boolean): ToolbarLayout {
  const rest = layout.hidden.filter((item) => item !== id);
  return { ...layout, hidden: hidden ? [...rest, id] : rest };
}

/** 新增一條分組線（放在最前面，看得到、再移到想要的位置；清單很長，放最後要捲很遠才找得到） */
export function addToolbarDivider(layout: ToolbarLayout): ToolbarLayout {
  return { ...layout, order: [DIVIDER, ...layout.order] };
}

/** 刪除 index 位置的分組線；那個位置不是分組線時不動（按鈕只能隱藏，不能刪除） */
export function removeToolbarDivider(layout: ToolbarLayout, index: number): ToolbarLayout {
  if (layout.order[index] !== DIVIDER) return layout;
  return { ...layout, order: layout.order.filter((_, i) => i !== index) };
}

/** 工具列實際要畫的分組：去掉隱藏的按鈕；沒有按鈕的組不算（不會出現連續兩條分組線，或最前、最後多一條） */
export function toolbarGroups(layout: ToolbarLayout): string[][] {
  const hidden = new Set(layout.hidden);
  const groups: string[][] = [[]];
  for (const id of layout.order) {
    if (id === DIVIDER) groups.push([]);
    else if (!hidden.has(id)) groups[groups.length - 1]?.push(id);
  }
  return groups.filter((group) => group.length > 0);
}

/** 兩份版面是否相同（「還原預設」沒有東西可還原時停用） */
export function sameToolbarLayout(a: ToolbarLayout, b: ToolbarLayout): boolean {
  const hiddenA = [...a.hidden].sort();
  const hiddenB = [...b.hidden].sort();
  return a.order.join('\n') === b.order.join('\n') && hiddenA.join('\n') === hiddenB.join('\n');
}
