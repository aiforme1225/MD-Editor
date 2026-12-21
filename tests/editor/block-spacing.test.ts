/**
 * 區塊元素不能用上下 margin（2026-10-23 實測發現：點「第一行」結尾，游標跑到第二行）。
 *
 * CodeMirror 量每一行的高度時，只量元素本身（getBoundingClientRect），不含上下 margin；
 * 行內的區塊元素的 margin 也會穿出那一行（margin collapse）。margin 一多，CodeMirror 記的位置就比畫面上的高，
 * 越往下點，點擊位置偏得越多。間距一律改用 padding（或外層包一層加 padding）。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const EDITOR = join(import.meta.dirname, '../../src/editor');

/** 在畫面上佔整塊的元素：屬性面板、公式區塊、Mermaid、嵌入的預覽框與筆記 */
const BLOCKS: [string, string[]][] = [
  ['properties.ts', ['.cm-properties', '.cm-properties-wrap']],
  ['rich-blocks.ts', ['.cm-math-block', '.cm-mermaid']],
  ['embeds.ts', ['.cm-embed-preview', '.cm-embed-note']],
];

/** 取出某個選擇器的樣式物件文字（`'選擇器': { ... }`，只到第一個 `}`） */
function styleOf(source: string, selector: string): string | null {
  const start = source.indexOf(`'${selector}': {`);
  if (start < 0) return null;
  return source.slice(start, source.indexOf('}', start) + 1);
}

/** margin 的上下值是不是 0：`margin: '0'`、`'0 auto'`、`'0 0 0 8px'` 可以；`'4px 0'`、`'0 0 1em'` 不行 */
function hasVerticalMargin(style: string): boolean {
  if (/margin(Top|Bottom|Block)\s*:/.test(style)) return true;
  const value = /margin\s*:\s*'([^']*)'/.exec(style)?.[1];
  if (value === undefined) return false;
  const parts = value.trim().split(/\s+/);
  const top = parts[0];
  const bottom = parts.length >= 3 ? parts[2] : parts[0];
  return [top, bottom].some((part) => part !== undefined && !/^0(px|em|rem)?$/.test(part));
}

describe('區塊元素不用上下 margin（避免點擊位置偏掉）', () => {
  for (const [file, selectors] of BLOCKS) {
    const source = readFileSync(join(EDITOR, file), 'utf8');
    for (const selector of selectors) {
      it(`${file} 的 ${selector}`, () => {
        const style = styleOf(source, selector);
        expect(style, `找不到 ${selector} 的樣式`).not.toBeNull();
        expect(hasVerticalMargin(style ?? '')).toBe(false);
      });
    }
  }

  it('判斷方式本身正確', () => {
    expect(hasVerticalMargin("margin: '0 0 1.2em',")).toBe(true);
    expect(hasVerticalMargin("margin: '4px 0',")).toBe(true);
    expect(hasVerticalMargin("marginBottom: '6px',")).toBe(true);
    expect(hasVerticalMargin("margin: '0 auto',")).toBe(false);
    expect(hasVerticalMargin("padding: '0.5em 0',")).toBe(false);
  });
});
