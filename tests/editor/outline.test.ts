import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { findAnchor } from '../../src/editor/anchors';
import { obsidianMarkdown } from '../../src/editor/markdown-ext';
import { activeOutlineIndex, outlineOf } from '../../src/editor/outline';

const stateOf = (doc: string) => EditorState.create({ doc, extensions: [obsidianMarkdown()] });

describe('大綱（F-UI-9）', () => {
  it('取出 ATX 與 Setext 標題；程式碼區塊裡的 # 不算', () => {
    const doc = '# 一 #\n內容\n```\n# 不是標題\n```\n## 二\n三\n===\n';
    expect(outlineOf(stateOf(doc)).map(({ level, text }) => ({ level, text }))).toEqual([
      { level: 1, text: '一' },
      { level: 2, text: '二' },
      { level: 1, text: '三' },
    ]);
  });

  it('游標所在段落的標題：游標之前最後一個；在第一個標題之前是 -1', () => {
    const items = outlineOf(stateOf('前言\n# 一\n內容\n## 二\n'));
    expect(activeOutlineIndex(items, 0)).toBe(-1);
    expect(activeOutlineIndex(items, 6)).toBe(0);
    expect(activeOutlineIndex(items, 100)).toBe(1);
  });
});

describe('跳到指定的行（反向連結點過來）', () => {
  it('行號從 0 起算；超過最後一行時停在最後一行', () => {
    const text = '第一行\n第二行\n第三行';
    expect(findAnchor(text, { heading: null, block: null, line: 1 })).toBe(4);
    expect(findAnchor(text, { heading: null, block: null, line: 99 })).toBe(8);
    expect(findAnchor(text, { heading: null, block: null, line: 0 })).toBe(0);
  });
});
