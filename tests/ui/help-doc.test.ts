import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type Block, type Inline, parseHelpDoc, plainText, slugify } from '../../src/ui/help-doc';

/** repo 根目錄的使用說明書（App 的 /help 顯示的就是這份） */
const manual = readFileSync(fileURLToPath(new URL('../../使用說明書.md', import.meta.url)), 'utf8');

/** 走過所有區塊與行內內容，收集連結 */
function links(blocks: Block[]): string[] {
  const out: string[] = [];
  const fromInlines = (nodes: Inline[]) => {
    for (const node of nodes) {
      if (node.t === 'link') out.push(node.href);
      if ('c' in node) fromInlines(node.c);
    }
  };
  for (const block of blocks) {
    if (block.t === 'heading' || block.t === 'p') fromInlines(block.c);
    else if (block.t === 'list') block.items.forEach((item) => out.push(...links(item)));
    else if (block.t === 'quote') out.push(...links(block.c));
    else if (block.t === 'table') [block.head, ...block.rows].forEach((row) => row.forEach(fromInlines));
  }
  return out;
}

function headingIds(blocks: Block[]): string[] {
  return blocks.flatMap((block) => (block.t === 'heading' ? [block.id] : []));
}

describe('使用說明頁（/help）', () => {
  it('標題錨點和 GitHub 相同', () => {
    expect(slugify('1. MD-Editor 是什麼')).toBe('1-md-editor-是什麼');
    expect(slugify('2. 分享給其他帳號或朋友（管理者操作）')).toBe('2-分享給其他帳號或朋友管理者操作');
    expect(slugify('7. 儲存、離線與衝突')).toBe('7-儲存離線與衝突');
  });

  it('說明書裡的每一個站內連結（#錨點）都找得到對應的標題', () => {
    const doc = parseHelpDoc(manual);
    const ids = new Set(headingIds(doc.blocks));
    const anchors = links(doc.blocks).filter((href) => href.startsWith('#'));
    expect(anchors.length).toBeGreaterThan(10);
    for (const anchor of anchors) expect(ids, anchor).toContain(decodeURIComponent(anchor.slice(1)));
  });

  it('側邊目錄列出每一章，不含「目錄」本身；開頭的目錄清單標成 toc', () => {
    const doc = parseHelpDoc(manual);
    expect(doc.chapters.length).toBeGreaterThanOrEqual(10);
    expect(doc.chapters.map((chapter) => chapter.text)).not.toContain('目錄');
    expect(doc.blocks.some((block) => block.t === 'list' && block.toc)).toBe(true);
  });

  it('提示框、表格、程式碼區塊、行內格式', () => {
    const doc = parseHelpDoc(
      [
        '> [!tip]',
        '> 按 **Ctrl+P** 找功能',
        '',
        '| 語法 | 範例 |',
        '|---|---|',
        '| 連結 | `[[筆記\\|文字]]` |',
        '',
        '```',
        '┌─┐',
        '└─┘',
        '```',
        '',
        '一段 *斜體* 與 [外部](https://example.com) 及 [站內](#一段)',
      ].join('\n'),
    );
    const [quote, table, code, paragraph] = doc.blocks;
    expect(quote).toMatchObject({ t: 'quote', callout: 'tip' });
    expect(quote?.t === 'quote' && plainText((quote.c[0] as { c: Inline[] }).c)).toBe('按 Ctrl+P 找功能');
    expect(table).toMatchObject({ t: 'table', rows: [[[{ t: 'text', v: '連結' }], [{ t: 'code', v: '[[筆記|文字]]' }]]] });
    expect(code).toEqual({ t: 'code', text: '┌─┐\n└─┘' });
    expect(paragraph).toMatchObject({
      t: 'p',
      c: [
        { t: 'text', v: '一段 ' },
        { t: 'em', c: [{ t: 'text', v: '斜體' }] },
        { t: 'text', v: ' 與 ' },
        { t: 'link', href: 'https://example.com', external: true, c: [{ t: 'text', v: '外部' }] },
        { t: 'text', v: ' 及 ' },
        { t: 'link', href: '#一段', external: false },
      ],
    });
  });

  it('一般引用不是提示框', () => {
    expect(parseHelpDoc('> 一般引用').blocks[0]).toMatchObject({ t: 'quote', callout: null });
  });
});
