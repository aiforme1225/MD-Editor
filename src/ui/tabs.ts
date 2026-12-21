/**
 * 多分頁（規格書 F-UI-7）：App 內的筆記分頁清單（不是瀏覽器的分頁）。
 * 一次只有一篇筆記在編輯，切換分頁時先存回 Drive，再換成那一篇；游標與捲動位置會記住。
 * 分頁清單依 vault 記在這台電腦（localStorage），重新開啟 App 時還原。只整理資料，不碰 Drive。
 */

export interface NoteTab {
  /** Drive 的檔案 ID */
  id: string;
  /** 分頁上顯示的名稱（不含 .md） */
  title: string;
  /** 在 vault 中的路徑（切換時不用再往上找 vault） */
  path: string;
}

/** 開啟一篇筆記：已經有分頁就不動；否則 newTab 時插在目前分頁的右邊，不然取代目前的分頁（比照 Obsidian） */
export function openInTabs(tabs: readonly NoteTab[], currentId: string | null, tab: NoteTab, newTab: boolean): NoteTab[] {
  if (tabs.some((item) => item.id === tab.id)) return tabs.map((item) => (item.id === tab.id ? tab : item));
  const index = tabs.findIndex((item) => item.id === currentId);
  if (index < 0) return [...tabs, tab];
  if (newTab) return [...tabs.slice(0, index + 1), tab, ...tabs.slice(index + 1)];
  return tabs.map((item, i) => (i === index ? tab : item));
}

/** 關閉分頁；關的是目前的分頁時，回傳接下來要顯示的分頁（右邊的，沒有就左邊的） */
export function closeTab(tabs: readonly NoteTab[], id: string, currentId: string | null): { tabs: NoteTab[]; next: NoteTab | null } {
  const index = tabs.findIndex((item) => item.id === id);
  if (index < 0) return { tabs: [...tabs], next: null };
  const rest = tabs.filter((item) => item.id !== id);
  if (id !== currentId) return { tabs: rest, next: null };
  return { tabs: rest, next: rest[index] ?? rest[index - 1] ?? null };
}

/** 拖曳排序：把 from 位置的分頁移到 to 位置 */
export function moveTab(tabs: readonly NoteTab[], from: number, to: number): NoteTab[] {
  if (from === to || from < 0 || from >= tabs.length) return [...tabs];
  const next = [...tabs];
  const [moved] = next.splice(from, 1);
  if (moved) next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}

/** 相鄰的分頁（Ctrl+Alt+→／←），頭尾相接 */
export function neighborTab(tabs: readonly NoteTab[], currentId: string | null, step: 1 | -1): NoteTab | null {
  if (tabs.length < 2) return null;
  const index = tabs.findIndex((item) => item.id === currentId);
  return tabs[(index + step + tabs.length) % tabs.length] ?? null;
}

/**
 * 分頁右鍵「關閉其他分頁」：只留 id 這一個；目前的分頁被關掉時，回傳要換過去的分頁（就是留下的這個）
 */
export function closeOtherTabs(tabs: readonly NoteTab[], id: string, currentId: string | null): { tabs: NoteTab[]; next: NoteTab | null } {
  const keep = tabs.filter((item) => item.id === id);
  const kept = keep[0];
  if (!kept) return { tabs: [...tabs], next: null };
  return { tabs: keep, next: currentId === id ? null : kept };
}

/**
 * 分頁右鍵「關閉右側分頁」：留下 id 以及它左邊的分頁；目前的分頁被關掉時換到 id 這一個
 */
export function closeTabsToRight(tabs: readonly NoteTab[], id: string, currentId: string | null): { tabs: NoteTab[]; next: NoteTab | null } {
  const index = tabs.findIndex((item) => item.id === id);
  if (index < 0) return { tabs: [...tabs], next: null };
  const keep = tabs.slice(0, index + 1);
  const currentKept = currentId !== null && keep.some((item) => item.id === currentId);
  return { tabs: keep, next: currentKept ? null : (keep[index] ?? null) };
}
