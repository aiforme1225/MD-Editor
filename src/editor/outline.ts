/**
 * 大綱（規格書 F-UI-9）：目前這篇筆記的標題清單，從編輯器的語法樹即時取出（打字時跟著更新），
 * 程式碼區塊裡的 `#` 不會被當成標題。只讀取，不改寫內容。
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

export interface OutlineItem {
  level: number;
  text: string;
  /** 標題在文件中的位置（點擊後跳過去） */
  from: number;
}

/** 文件的所有標題（語法樹還沒解析完的長文件，最多等 50ms，之後的部分下次更新再補上） */
export function outlineOf(state: EditorState): OutlineItem[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
  const items: OutlineItem[] = [];
  tree.iterate({
    enter: (node) => {
      const match = /^(ATX|Setext)Heading([1-6])$/.exec(node.name);
      if (!match) return undefined;
      const raw = state.sliceDoc(node.from, node.to);
      const text =
        match[1] === 'Setext'
          ? (raw.split('\n')[0] ?? '').trim()
          : raw.replace(/^\s{0,3}#{1,6}\s*/, '').replace(/\s+#+\s*$/, '').trim();
      items.push({ level: Number(match[2]), text, from: node.from });
      return false;
    },
  });
  return items;
}

/** 游標所在的段落屬於哪個標題（大綱上反白）：游標之前最後一個標題；在第一個標題之前時回傳 -1 */
export function activeOutlineIndex(items: readonly OutlineItem[], pos: number): number {
  let active = -1;
  for (let i = 0; i < items.length; i++) {
    if ((items[i]?.from ?? Infinity) <= pos) active = i;
    else break;
  }
  return active;
}
