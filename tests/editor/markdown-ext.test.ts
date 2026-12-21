import { describe, expect, it } from 'vitest';
import { obsidianMarkdown } from '../../src/editor/markdown-ext';

const parser = obsidianMarkdown().language.parser;

/** 列出某種節點的原文 */
function nodes(doc: string, name: string): string[] {
  const found: string[] = [];
  parser.parse(doc).iterate({
    enter: (node) => {
      if (node.name === name) found.push(doc.slice(node.from, node.to));
    },
  });
  return found;
}

describe('標籤（F-SYN-3）', () => {
  it('一般與巢狀標籤', () => {
    expect(nodes('#讀書 與 #專案/MD-Editor 和 #to_do', 'Tag')).toEqual(['#讀書', '#專案/MD-Editor', '#to_do']);
  });

  it('不是標籤：純數字、黏在文字後面、標題', () => {
    expect(nodes('#123 a#b\n# 標題', 'Tag')).toEqual([]);
  });

  it('連結網址裡的 # 不是標籤', () => {
    expect(nodes('[a](https://x.com/#frag)', 'Tag')).toEqual([]);
  });
});

describe('註解（F-SYN-7）', () => {
  it('行內註解', () => {
    expect(nodes('文字 %%註解%% 文字', 'Comment')).toEqual(['%%註解%%']);
  });

  it('跨行註解', () => {
    expect(nodes('前\n\n%%\n多行\n註解\n%%\n\n後', 'CommentBlock')).toEqual(['%%\n多行\n註解\n%%']);
  });

  it('沒有結尾：到檔案結尾都是註解', () => {
    expect(nodes('%%\n一直到最後', 'CommentBlock')).toEqual(['%%\n一直到最後']);
  });

  it('註解裡的語法不會被解析', () => {
    expect(nodes('%%\n**粗體** #標籤\n%%', 'StrongEmphasis')).toEqual([]);
  });
});

describe('雙向連結與嵌入（3.3 節）', () => {
  it('[[連結]] 與 ![[嵌入]]', () => {
    const doc = '看 [[筆記|別名]] 與 ![[圖片.png]]';
    expect(nodes(doc, 'WikiLink')).toEqual(['[[筆記|別名]]']);
    expect(nodes(doc, 'Embed')).toEqual(['![[圖片.png]]']);
  });

  it('沒有結尾的 [[ 不是連結', () => {
    expect(nodes('[[還沒打完', 'WikiLink')).toEqual([]);
  });

  it('Markdown 連結照常解析', () => {
    expect(nodes('[文字](筆記.md)', 'Link')).toEqual(['[文字](筆記.md)']);
  });
});

describe('程式碼區塊（F-SYN-11）', () => {
  it('記錄語言名稱，內容不被當成 Markdown', () => {
    const doc = '```python\n# 不是標題\n```';
    expect(nodes(doc, 'CodeInfo')).toEqual(['python']);
    expect(nodes(doc, 'ATXHeading1')).toEqual([]);
  });
});
