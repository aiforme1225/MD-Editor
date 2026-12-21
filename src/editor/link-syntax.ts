/**
 * 連結文字的拆解（規格書 3.3 節）：`[[路徑#標題|顯示文字]]`、`[文字](路徑.md#標題)`、外部網址。
 * 純文字處理、不依賴 CodeMirror，編輯器（links.ts）和 vault 索引（index/parse.ts）共用。只讀取原文，不改寫。
 */

export interface NoteTarget {
  /** 檔案路徑（可能省略 `.md`），空字串代表同一篇（`[[#標題]]`） */
  path: string;
  /** `#標題` */
  heading: string | null;
  /** `#^區塊ID` */
  block: string | null;
}

export interface WikiLinkParts extends NoteTarget {
  /** `|` 後面的顯示文字 */
  alias: string | null;
  /** 顯示文字在原文中的位置（相對於 `[[` 之後）：有別名時是別名，否則是整個目標 */
  displayFrom: number;
}

/** 拆解 `#標題` 或 `#^區塊` */
function splitSubpath(target: string): NoteTarget {
  const hash = target.indexOf('#');
  if (hash < 0) return { path: target.trim(), heading: null, block: null };
  const path = target.slice(0, hash).trim();
  const sub = target.slice(hash + 1).trim();
  if (sub.startsWith('^')) return { path, heading: null, block: sub.slice(1) };
  return { path, heading: sub === '' ? null : sub, block: null };
}

/** 拆解 `[[` 與 `]]` 之間的文字 */
export function parseWikiLink(inner: string): WikiLinkParts {
  const pipe = inner.indexOf('|');
  const target = pipe < 0 ? inner : inner.slice(0, pipe);
  const alias = pipe < 0 ? null : inner.slice(pipe + 1);
  return { ...splitSubpath(target), alias, displayFrom: pipe < 0 ? 0 : pipe + 1 };
}

/** Markdown 連結的路徑：URL 解碼（`%20` 等），拆出 `#標題` */
export function parseMarkdownPath(url: string): NoteTarget {
  let decoded = url.trim();
  if (decoded.startsWith('<') && decoded.endsWith('>')) decoded = decoded.slice(1, -1);
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // 不是有效的 URL 編碼：照原文
  }
  return splitSubpath(decoded);
}

/** 外部網址（用瀏覽器新分頁開啟）：http、https、mailto */
export function isExternalUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(url.trim()) || /^www\./i.test(url.trim());
}
