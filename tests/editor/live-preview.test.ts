import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type Extension } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { computeLivePreview, linkStatus } from '../../src/editor/live-preview';
import { obsidianMarkdown } from '../../src/editor/markdown-ext';

function decorate(doc: string, ...cursors: number[]) {
  return decorateWith([], doc, ...cursors);
}

function decorateWith(extensions: Extension[], doc: string, ...cursors: number[]) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create(cursors.map((pos) => EditorSelection.cursor(pos))),
    extensions: [obsidianMarkdown(), EditorState.allowMultipleSelections.of(true), ...extensions],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  const set = computeLivePreview(state, [{ from: 0, to: state.doc.length }]);
  const hidden: string[] = [];
  const classes: string[] = [];
  const iter = set.iter();
  while (iter.value) {
    // 有 class 的是樣式（mark 或整行），沒有 class 的是隱藏符號的 replace
    if (iter.value.spec.class) classes.push(String(iter.value.spec.class));
    else hidden.push(doc.slice(iter.from, iter.to));
    iter.next();
  }
  return { hidden, classes };
}

describe('computeLivePreview（F-ED-2）', () => {
  const heading = '# 標題\n內文';

  it('游標不在標題行：隱藏「# 」並套用標題樣式', () => {
    const result = decorate(heading, heading.length);
    expect(result.hidden).toEqual(['# ']);
    expect(result.classes).toContain('cm-lp-h1');
  });

  it('游標在標題行：顯示原始碼，但仍套用標題樣式', () => {
    const result = decorate(heading, 1);
    expect(result.hidden).toEqual([]);
    expect(result.classes).toContain('cm-lp-h1');
  });

  it('標題層級對應樣式', () => {
    const doc = '### 三級\n';
    expect(decorate(doc, doc.length).classes).toContain('cm-lp-h3');
  });

  const bold = '前 **粗體** 後\n下一行';

  it('游標在別行：隱藏粗體符號', () => {
    const result = decorate(bold, bold.length);
    expect(result.hidden).toEqual(['**', '**']);
    expect(result.classes).toContain('cm-lp-strong');
  });

  it('游標在同一行：顯示粗體符號', () => {
    const result = decorate(bold, 3);
    expect(result.hidden).toEqual([]);
    expect(result.classes).toContain('cm-lp-strong');
  });

  it('斜體與行內程式碼', () => {
    const doc = '*斜* 與 `code`\n';
    const result = decorate(doc, doc.length);
    expect(result.hidden).toEqual(['*', '*', '`', '`']);
    expect(result.classes).toEqual(expect.arrayContaining(['cm-lp-em', 'cm-lp-code']));
  });

  it('刪除線（GFM）：隱藏 ~~ 並加上刪除線樣式', () => {
    const doc = '~~test~~\n';
    const result = decorate(doc, doc.length);
    expect(result.hidden).toEqual(['~~', '~~']);
    expect(result.classes).toContain('cm-lp-strike');
  });

  it('螢光（Obsidian）：隱藏 == 並加上螢光樣式', () => {
    const doc = '==重點==\n';
    const result = decorate(doc, doc.length);
    expect(result.hidden).toEqual(['==', '==']);
    expect(result.classes).toContain('cm-lp-highlight');
  });

  it('單一或三個 = 不是螢光', () => {
    const doc = 'a = b === c\n';
    expect(decorate(doc, doc.length).classes).not.toContain('cm-lp-highlight');
  });

  it('分隔線：游標在別行時畫成橫線，在同一行時顯示原始碼', () => {
    const doc = '上\n\n---\n\n下';
    expect(decorate(doc, doc.length).hidden).toEqual(['---']);
    expect(decorate(doc, 4).hidden).toEqual([]);
  });

  it('程式碼區塊的 ``` 不會被當成行內程式碼隱藏', () => {
    const doc = '```\ncode\n```\n\n下';
    expect(decorate(doc, doc.length).hidden).toEqual([]);
  });

  it('待辦：游標不在符號上時，「- [ ] 」畫成勾選框', () => {
    const doc = '- [ ] 買牛奶\n- [x] 已完成\n';
    const result = decorate(doc, doc.length);
    expect(result.hidden).toEqual(['- [ ] ', '- [x] ']);
    expect(result.classes).toContain('cm-lp-task-done');
  });

  it('待辦：按下工具列按鈕後（游標在「- [ ] 」後面）直接顯示勾選框', () => {
    const doc = '- [ ] ';
    expect(decorate(doc, doc.length).hidden).toEqual(['- [ ] ']);
  });

  it('待辦：游標在「[ ]」裡面時顯示原始碼', () => {
    expect(decorate('- [ ] 買牛奶', 3).hidden).toEqual([]);
  });

  it('項目清單的「-」畫成圓點，編號清單保留數字', () => {
    const doc = '- 一\n1. 二\n';
    expect(decorate(doc, doc.length).hidden).toEqual(['-']);
  });

  it('引用：隱藏「> 」並加上引用樣式', () => {
    const doc = '> 一段引用\n\n下';
    const result = decorate(doc, doc.length);
    expect(result.hidden).toEqual(['> ']);
    expect(result.classes).toContain('cm-lp-quote');
  });

  it('Callout：沒有標題時 [!note] 換成類型名稱', () => {
    const doc = '> [!note]\n> 內容\n\n下';
    const result = decorate(doc, doc.length);
    expect(result.hidden).toEqual(['> ', '[!note]', '> ']);
    expect(result.classes).toEqual(expect.arrayContaining(['cm-lp-callout cm-lp-callout-blue cm-lp-callout-title']));
  });

  it('Callout：有自訂標題時隱藏 [!type] 與折疊符號', () => {
    const doc = '> [!warning]- 小心\n> 內容\n\n下';
    expect(decorate(doc, doc.length).hidden).toEqual(['> ', '[!warning]- ', '> ']);
  });

  it('Markdown 連結：隱藏括號與網址，只顯示文字', () => {
    const doc = '看 [官網](https://example.com) 吧\n下';
    const result = decorate(doc, doc.length);
    expect(result.hidden).toEqual(['[', '](https://example.com)']);
    expect(result.classes).toContain('cm-lp-link');
  });

  it('雙向連結：有別名時只顯示別名', () => {
    const doc = '看 [[筆記#標題|別名]] 吧\n下';
    expect(decorate(doc, doc.length).hidden).toEqual(['[[筆記#標題|', ']]']);
  });

  it('雙向連結：游標在同一行時顯示原始碼', () => {
    const doc = '看 [[筆記]] 吧';
    expect(decorate(doc, 1).hidden).toEqual([]);
  });

  it('未建立的筆記以淡色顯示（F-LINK-1）', () => {
    const status = linkStatus.of((target) => (target.path === '不存在' ? 'unresolved' : 'resolved'));
    const doc = '[[存在]] [[不存在]]\n下';
    const classes = decorateWith([status], doc, doc.length).classes;
    expect(classes.filter((c) => c.includes('unresolved'))).toHaveLength(1);
  });

  it('標籤與註解的樣式', () => {
    const doc = '#標籤 %%註解%%\n下';
    expect(decorate(doc, doc.length).classes).toEqual(expect.arrayContaining(['cm-lp-tag', 'cm-lp-comment']));
  });

  it('程式碼區塊：每一行都有程式碼樣式，游標不在區塊內時 ``` 行變淡', () => {
    const doc = '```js\nx\n```\n\n下';
    const outside = decorate(doc, doc.length).classes;
    expect(outside.filter((c) => c.includes('cm-lp-codefence'))).toHaveLength(2);
    expect(outside.filter((c) => c === 'cm-lp-codeblock')).toHaveLength(1);
    const inside = decorate(doc, 7).classes;
    expect(inside.filter((c) => c.includes('cm-lp-codefence'))).toHaveLength(0);
  });

  it('多重選取：每個選取所在的行都顯示原始碼', () => {
    // 游標在第一行與第三行，只有第二行的「# 」被隱藏
    const doc = '# 一\n# 二\n# 三';
    expect(decorate(doc, 1, doc.length).hidden).toEqual(['# ']);
  });
});
