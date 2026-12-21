/**
 * 連結的拆解（規格書 3.3 節）：`[[路徑#標題|顯示文字]]`、`[文字](路徑.md#標題)`、外部網址。
 * 只讀取原文，不改寫（解析目標檔案見 vault/resolve.ts）。
 */
import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { isExternalUrl, type NoteTarget, parseMarkdownPath, parseWikiLink } from './link-syntax';

export * from './link-syntax';

export type LinkAt =
  | { kind: 'external'; url: string }
  /** markdown：Markdown 連結 `[文字](路徑)`（路徑先從目前檔案的資料夾找） */
  | { kind: 'note'; target: NoteTarget; embed: boolean; markdown: boolean }
  /** 標籤 `#讀書`：Ctrl＋點擊搜尋這個標籤（F-SYN-3）；tag 不含 # */
  | { kind: 'tag'; tag: string };

/** 游標（或滑鼠）位置上的連結；不是連結時回傳 null */
export function linkAt(state: EditorState, pos: number): LinkAt | null {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    const text = state.doc.sliceString(node.from, node.to);
    switch (node.name) {
      case 'WikiLink':
      case 'Embed': {
        const open = node.name === 'Embed' ? 3 : 2;
        const parts = parseWikiLink(text.slice(open, -2));
        return { kind: 'note', target: parts, embed: node.name === 'Embed', markdown: false };
      }
      case 'Link':
      case 'Image': {
        const url = node.getChild('URL');
        if (!url) return null;
        const href = state.doc.sliceString(url.from, url.to);
        if (isExternalUrl(href)) return { kind: 'external', url: href };
        return { kind: 'note', target: parseMarkdownPath(href), embed: node.name === 'Image', markdown: true };
      }
      case 'Tag':
        return { kind: 'tag', tag: text.slice(1) };
      case 'URL':
      case 'Autolink':
        if (node.parent?.name === 'Link' || node.parent?.name === 'Image') continue;
        return isExternalUrl(text.replace(/^<|>$/g, '')) ? { kind: 'external', url: text.replace(/^<|>$/g, '') } : null;
    }
  }
  return null;
}

/** 在瀏覽器新分頁開啟外部網址（不讓新頁面存取這個頁面） */
export function openExternal(url: string): void {
  const href = /^www\./i.test(url) ? `https://${url}` : url;
  window.open(href, '_blank', 'noopener,noreferrer');
}
