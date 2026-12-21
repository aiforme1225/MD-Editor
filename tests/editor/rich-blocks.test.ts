import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { obsidianMarkdown } from '../../src/editor/markdown-ext';
import { computeRichBlocks, richBlocks } from '../../src/editor/rich-blocks';

/** 算出裝飾，回傳「被取代（畫出來）的原文」與「加上樣式的原文」；游標放在 cursor（預設在文件最後） */
function decorate(doc: string, cursor = doc.length) {
  const state = EditorState.create({ doc, selection: EditorSelection.cursor(cursor), extensions: [obsidianMarkdown()] });
  ensureSyntaxTree(state, doc.length, 5000);
  const replaced: string[] = [];
  const marked: { text: string; cls: string }[] = [];
  computeRichBlocks(state).between(0, doc.length, (from, to, value) => {
    const spec = value.spec as { widget?: unknown; class?: string };
    if (spec.class) marked.push({ text: doc.slice(from, to), cls: spec.class });
    else replaced.push(doc.slice(from, to));
  });
  return { replaced, marked };
}

describe('數學公式（F-SYN-9）', () => {
  it('行內 $...$ 與區塊 $$...$$ 畫出來；$ 後面是空白、金額、程式碼裡的不算', () => {
    const doc = '質能 $E=mc^2$ 公式\n\n$$\n\\int_0^1 x\\,dx\n$$\n\n價錢 $5 和 $10，`$x$` 不算\n\n結尾';
    const { replaced } = decorate(doc);
    expect(replaced).toEqual(['$E=mc^2$', '$$\n\\int_0^1 x\\,dx\n$$']);
  });

  it('游標在公式上時顯示原文', () => {
    const doc = '質能 $E=mc^2$ 公式';
    expect(decorate(doc, doc.indexOf('mc')).replaced).toEqual([]);
  });
});

describe('Mermaid（F-SYN-10）', () => {
  it('mermaid 程式碼區塊畫成圖；其他語言照原文', () => {
    const doc = '```mermaid\ngraph TD; A-->B\n```\n\n```js\nlet a = 1;\n```\n\n結尾';
    expect(decorate(doc).replaced).toEqual(['```mermaid\ngraph TD; A-->B\n```']);
  });
});

describe('註腳、區塊 ID、內嵌 HTML（F-SYN-8、F-SYN-12、F-SYN-13）', () => {
  it('註腳參照是上標、定義的標記淡化；區塊 ID 淡化', () => {
    const doc = '這句有註腳[^1]。\n\n[^1]: 註腳內容\n\n重點段落 ^key-point\n\n結尾';
    const { marked } = decorate(doc);
    expect(marked).toContainEqual({ text: '[^1]', cls: 'cm-footnote-ref' });
    expect(marked).toContainEqual({ text: '[^1]:', cls: 'cm-faint-mark' });
    expect(marked).toContainEqual({ text: '^key-point', cls: 'cm-faint-mark' });
  });

  it('簡單的成對標籤加上樣式並隱藏標籤；<br> 換行；不認得的標籤照原文', () => {
    const doc = '這是 <mark>重點</mark>，按 <kbd>Ctrl</kbd><br>下一行 <script>x</script>\n\n結尾';
    const { replaced, marked } = decorate(doc);
    expect(marked.map((item) => [item.text, item.cls])).toEqual([
      ['重點', 'cm-html-mark'],
      ['Ctrl', 'cm-html-kbd'],
    ]);
    expect(replaced).toEqual(['<mark>', '</mark>', '<kbd>', '</kbd>', '<br>']);
  });
});

describe('Callout 折疊（F-SYN-5）', () => {
  const fold = async (doc: string, cursor = 0) => {
    const { calloutFold } = await import('../../src/editor/callout-fold');
    const state = EditorState.create({ doc, selection: EditorSelection.cursor(cursor), extensions: [obsidianMarkdown(), calloutFold] });
    ensureSyntaxTree(state, doc.length, 5000);
    // 重新建立一次，讓折疊的計算用到完整的語法樹
    const ready = state.update({ selection: EditorSelection.cursor(cursor) }).state;
    const hidden: string[] = [];
    for (const field of ready.facet((await import('@codemirror/view')).EditorView.decorations)) {
      const set = typeof field === 'function' ? null : field;
      set?.between(0, doc.length, (from, to, value) => {
        if ((value.spec as { block?: boolean }).block) hidden.push(doc.slice(from, to));
      });
    }
    return hidden;
  };

  it('[!note]- 預設收合（只留標題）；[!note]+ 與沒有符號的預設展開；游標在內容裡時展開', async () => {
    const doc = '> [!note]- 標題\n> 內容一\n> 內容二\n\n> [!tip]+ 展開的\n> 內容\n\n結尾';
    expect(await fold(doc, doc.length)).toEqual(['> 內容一\n> 內容二']);
    expect(await fold(doc, doc.indexOf('內容一'))).toEqual([]);
  });
});

describe('移動游標不用重新掃描整份文件（第 4 批審查）', () => {
  it('只移動游標時沿用掃描結果，改了內容才重新掃描；畫出來的結果照樣跟著游標變', () => {
    const doc = '公式 $a+b$ 結尾\n\n第二行';
    let state = EditorState.create({ doc, selection: EditorSelection.cursor(doc.length), extensions: [obsidianMarkdown(), richBlocks] });
    const first = state.field(richBlocks);
    expect(first.decorations.size).toBe(1);
    // 游標移進公式：公式改顯示原文，但候選清單是同一份
    state = state.update({ selection: EditorSelection.cursor(5) }).state;
    expect(state.field(richBlocks).found).toBe(first.found);
    expect(state.field(richBlocks).decorations.size).toBe(0);
    // 改了內容：重新掃描
    state = state.update({ changes: { from: doc.length, insert: ' $c$' } }).state;
    expect(state.field(richBlocks).found).not.toBe(first.found);
  });
});
