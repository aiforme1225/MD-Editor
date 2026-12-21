import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type Block, type Inline, parseHelpDoc, plainText, slugify } from '../../src/ui/help-doc';

const ROOT = new URL('../../', import.meta.url);
const read = (file: string) => readFileSync(fileURLToPath(new URL(file, ROOT)), 'utf8');

/** 各語言的使用說明書（App 的 /help 顯示的就是這幾份）與架站說明 */
const DOCS = [
  { lang: '中文', guide: '使用說明書.md', hosting: 'docs/架站說明.md' },
  { lang: '英文', guide: 'docs/en/user-guide.md', hosting: 'docs/en/self-hosting.md' },
  { lang: '日文', guide: 'docs/ja/user-guide.md', hosting: 'docs/ja/self-hosting.md' },
  { lang: '韓文', guide: 'docs/ko/user-guide.md', hosting: 'docs/ko/self-hosting.md' },
];

/** 文件的骨架：標題層級、清單項目數、表格列數……，用來比對各語言的內容有沒有漏 */
function outline(source: string): string[] {
  return parseHelpDoc(source).blocks.map((block) => {
    if (block.t === 'heading') return `h${block.level}`;
    if (block.t === 'list') return `list ${block.items.length}`;
    if (block.t === 'table') return `table ${block.head.length}x${block.rows.length}`;
    return block.t;
  });
}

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

  for (const { lang, guide, hosting } of DOCS) {
    it(`${lang}：說明書與架站說明裡的每一個 #錨點 都找得到標題，連到的檔案都存在`, () => {
      for (const file of [guide, hosting]) {
        const source = read(file);
        const doc = parseHelpDoc(source);
        const ids = new Set(headingIds(doc.blocks));
        const anchors = links(doc.blocks).filter((href) => href.startsWith('#'));
        expect(anchors.length, file).toBeGreaterThan(10);
        for (const anchor of anchors) expect(ids, `${file} ${anchor}`).toContain(decodeURIComponent(anchor.slice(1)));
        // 相對連結（其他語言的版本等）：GitHub 上要打得開
        for (const [, path] of source.matchAll(/\]\(((?!https?:)[^)#]+\.md)\)/g)) {
          expect(existsSync(new URL(path!, new URL(file, ROOT))), `${file} → ${path}`).toBe(true);
        }
      }
    });

    it(`${lang}：側邊目錄列出每一章，不含「目錄」本身；開頭的目錄清單標成 toc`, () => {
      const doc = parseHelpDoc(read(guide));
      expect(doc.chapters.map((chapter) => parseInt(chapter.text, 10))).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
      expect(doc.blocks.some((block) => block.t === 'list' && block.toc)).toBe(true);
    });

    it(`${lang}：章節、表格、程式碼區塊和中文版一致（沒有漏翻的段落）`, () => {
      expect(outline(read(guide))).toEqual(outline(read(DOCS[0]!.guide)));
      expect(outline(read(hosting))).toEqual(outline(read(DOCS[0]!.hosting)));
    });
  }

  it('指向 repo 其他檔案的連結只顯示文字（網站上沒有那些檔案）', () => {
    const doc = parseHelpDoc('看 [架站說明](docs/a.md) 與 [外部](https://example.com)');
    expect(links(doc.blocks)).toEqual(['https://example.com']);
    expect(plainText((doc.blocks[0] as { c: Inline[] }).c)).toBe('看 架站說明 與 外部');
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
