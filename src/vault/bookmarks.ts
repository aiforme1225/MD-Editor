/**
 * 書籤（規格書 F-PLUG-6）：讀 Obsidian 書籤核心外掛的 `.obsidian/bookmarks.json`，**只讀**（鐵則 S-1），
 * 不能新增、刪除、排序（要回 Obsidian 做）。
 *
 * bookmarks.json 的格式（Obsidian 1.x）：`{ "items": [...] }`，每一項有 `type`：
 * - `file`：`path`（筆記或附件的路徑），可能有 `subpath`（`#標題`、`#^區塊`）與自訂 `title`
 * - `folder`：`path`
 * - `group`：`title` 與巢狀的 `items`
 * - `search`：`query`
 * - `url`：`url` 與 `title`
 * - 舊版還有 `heading`、`block`（`path`＋`subpath`），一樣當作筆記處理；其他類型（例如 `graph`）列出但不能點
 */
import { t } from '../i18n';
import type { DriveClient } from '../drive/client';
import { stripMd } from './resolve';
import { findConfigFolder } from './vault';

export type Bookmark =
  | { kind: 'file'; path: string; title: string | null; heading: string | null; block: string | null }
  | { kind: 'folder'; path: string; title: string | null }
  | { kind: 'group'; title: string; items: Bookmark[] }
  | { kind: 'search'; query: string; title: string | null }
  | { kind: 'url'; url: string; title: string | null }
  | { kind: 'other'; type: string; title: string | null };

/** 讀到的書籤檔：內容雜湊用來判斷要不要重新下載 */
export interface BookmarkFile {
  md5: string | null;
  items: Bookmark[];
}

export const EMPTY_BOOKMARKS: BookmarkFile = { md5: null, items: [] };

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null);

/**
 * `#標題`、`#^區塊`、巢狀標題 `#第一章#第一節`（取最後一層）→ 跳轉目標。
 */
export function parseSubpath(subpath: unknown): { heading: string | null; block: string | null } {
  const raw = text(subpath);
  if (!raw) return { heading: null, block: null };
  const parts = raw.split('#').filter((part) => part !== '');
  const last = parts.at(-1) ?? '';
  if (last.startsWith('^')) return { heading: null, block: last.slice(1) || null };
  return { heading: last || null, block: null };
}

function parseItem(raw: unknown, depth: number): Bookmark | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const type = typeof item.type === 'string' ? item.type : '';
  const title = text(item.title);
  switch (type) {
    case 'file':
    case 'heading':
    case 'block': {
      const path = text(item.path);
      return path ? { kind: 'file', path, title, ...parseSubpath(item.subpath) } : null;
    }
    case 'folder': {
      const path = text(item.path);
      return path ? { kind: 'folder', path, title } : null;
    }
    case 'group':
      // 防止壞掉的檔案無限巢狀
      if (depth > 20) return null;
      return { kind: 'group', title: title ?? t('未命名群組'), items: parseItems(item.items, depth + 1) };
    case 'search': {
      const query = text(item.query);
      return query ? { kind: 'search', query, title } : null;
    }
    case 'url': {
      const url = text(item.url);
      // 只接受 http(s)，避免 javascript: 之類的網址
      return url && /^https?:\/\//i.test(url) ? { kind: 'url', url, title } : null;
    }
    default:
      return type ? { kind: 'other', type, title } : null;
  }
}

function parseItems(raw: unknown, depth: number): Bookmark[] {
  return Array.isArray(raw) ? raw.map((item) => parseItem(item, depth)).filter((item): item is Bookmark => item !== null) : [];
}

/** 解析 bookmarks.json 的內容；格式不對時回傳空清單 */
export function parseBookmarks(json: string | null): Bookmark[] {
  if (!json) return [];
  try {
    const data = JSON.parse(json) as { items?: unknown };
    return parseItems(data?.items, 0);
  } catch {
    return [];
  }
}

/** 書籤的顯示名稱：有自訂標題用自訂標題，否則用檔名（去掉 .md）、資料夾名稱、搜尋條件或網址 */
export function bookmarkLabel(bookmark: Bookmark): string {
  switch (bookmark.kind) {
    case 'file': {
      if (bookmark.title) return bookmark.title;
      const name = stripMd(bookmark.path.split('/').pop() ?? bookmark.path);
      const target = bookmark.heading ?? (bookmark.block ? `^${bookmark.block}` : null);
      return target ? `${name} › ${target}` : name;
    }
    case 'folder':
      return bookmark.title ?? bookmark.path.split('/').pop() ?? bookmark.path;
    case 'group':
      return bookmark.title;
    case 'search':
      return bookmark.title ?? bookmark.query;
    case 'url':
      return bookmark.title ?? bookmark.url;
    case 'other':
      return bookmark.title ?? bookmark.type;
  }
}

type DriveReader = Pick<DriveClient, 'listChildren' | 'download'>;

/**
 * 讀取 vault 的書籤（只讀 `.obsidian/bookmarks.json`，鐵則 S-1）。
 * previous 的內容雜湊和 Drive 上一樣時不重新下載，直接沿用；沒有這個檔案（沒用書籤外掛）時回傳空清單。
 */
export async function loadBookmarks(drive: DriveReader, vaultId: string, previous: BookmarkFile = EMPTY_BOOKMARKS): Promise<BookmarkFile> {
  const configId = await findConfigFolder(drive, vaultId);
  if (!configId) return EMPTY_BOOKMARKS;
  const [file] = await drive.listChildren(configId, { name: 'bookmarks.json' });
  if (!file) return EMPTY_BOOKMARKS;
  const md5 = file.md5Checksum ?? null;
  if (md5 && md5 === previous.md5) return previous;
  return { md5, items: parseBookmarks(new TextDecoder().decode(await drive.download(file.id))) };
}

/** 這個瀏覽器分頁上次讀到的書籤（vault ID → 書籤）：換筆記時編輯器會重建，先顯示這份，不用等 Drive */
export const lastBookmarks = new Map<string, BookmarkFile>();
