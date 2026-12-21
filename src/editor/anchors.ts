/**
 * 連結的 `#標題` 與 `#^區塊ID`（規格書 F-LINK-2）：找出位置並捲動過去。
 */
import { EditorView } from '@codemirror/view';
import { nameKey } from '../vault/filename';

const HEADING = /^\s{0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/;

/** 標題、區塊或指定行的開頭位置；找不到時回傳 null。行號（從 0 起算）超過最後一行時跳到最後一行 */
export function findAnchor(text: string, anchor: { heading: string | null; block: string | null; line?: number | null }): number | null {
  if (anchor.line != null && !anchor.heading && !anchor.block) {
    const lines = text.split('\n');
    const target = Math.min(Math.max(anchor.line, 0), lines.length - 1);
    return lines.slice(0, target).reduce((sum, line) => sum + line.length + 1, 0);
  }
  let pos = 0;
  for (const line of text.split('\n')) {
    if (anchor.block && new RegExp(`\\s\\^${anchor.block.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`).test(line)) return pos;
    if (anchor.heading) {
      const match = HEADING.exec(line);
      if (match && nameKey(match[1] ?? '') === nameKey(anchor.heading)) return pos;
    }
    pos += line.length + 1;
  }
  return null;
}

/** 捲動到標題或區塊；找不到時回傳 false */
export function jumpToAnchor(view: EditorView, anchor: { heading: string | null; block: string | null; line?: number | null }): boolean {
  const pos = findAnchor(view.state.doc.toString(), anchor);
  if (pos === null) return false;
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 48 }) });
  view.focus();
  return true;
}
