import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { countChars, readingMinutes, selectedChars } from '../../src/ui/text-stats';

describe('字數與閱讀時間（F-UI-14）', () => {
  it('字數不算空白與換行；中文一字一個、表情符號算一個', () => {
    expect(countChars('中文 abc\n\t😀')).toBe(6);
    expect(countChars('   ')).toBe(0);
  });

  it('閱讀時間：每分鐘約 400 字，至少 1 分鐘；沒有內容是 0', () => {
    expect(readingMinutes(0)).toBe(0);
    expect(readingMinutes(50)).toBe(1);
    expect(readingMinutes(1000)).toBe(3);
  });

  it('選取的字數：多個選取範圍加總，空的範圍不算', () => {
    const doc = EditorState.create({ doc: '第一行 文字\n第二行' }).doc;
    expect(selectedChars(doc, [{ from: 0, to: 3 }])).toBe(3);
    expect(selectedChars(doc, [{ from: 0, to: 6 }, { from: 7, to: 10 }, { from: 2, to: 2 }])).toBe(8);
  });
});
